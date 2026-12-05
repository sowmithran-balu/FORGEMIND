"""GPU-optimized training loop for ForgemindGPT with AMP, grad accumulation, checkpointing, and loss plots."""

from __future__ import annotations

import argparse
import contextlib
import json
import math
import os
import sys
import time
from dataclasses import asdict, dataclass
from pathlib import Path
from typing import Any

PROJECT_ROOT = Path(__file__).resolve().parents[1]
if str(PROJECT_ROOT) not in sys.path:
    sys.path.insert(0, str(PROJECT_ROOT))

os.environ.setdefault("MPLCONFIGDIR", str(PROJECT_ROOT / "outputs" / ".mplconfig"))
import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt
import torch
from torch.utils.data import DataLoader
from tqdm import tqdm

from models.forgemind_gpt import ForgemindGPT, GPTConfig, get_preset, save_checkpoint
from scripts.dataset import get_dataloaders
from scripts.prepare_data import DataConfig, load_yaml_config


@dataclass
class TrainConfig:
    preset: str = "forgemind-42m"
    data_config: str = "configs/data.yaml"
    checkpoints_dir: str = "models/checkpoints"
    plots_dir: str = "outputs/plots"
    runs_dir: str = "outputs/tensorboard"
    epochs: int = 3
    micro_batch: int = 8
    grad_accum: int = 4
    block_size: int = 256
    lr: float = 6e-4
    min_lr: float = 6e-5
    warmup_steps: int = 50
    weight_decay: float = 0.1
    grad_clip: float = 1.0
    amp_dtype: str = "auto"  # auto | bf16 | fp16 | fp32
    grad_checkpointing: bool = False
    compile_model: bool = False
    pad_vocab_to: int = 64
    checkpoint_every: int = 200
    eval_every: int = 100
    eval_batches: int = 64
    patience: int = 6
    min_delta: float = 0.005
    early_stop: bool = True
    min_steps_before_stop: int = 300
    max_steps: int | None = None
    seed: int = 1337
    resume: str | None = None
    tensorboard: bool = False
    save_optimizer_every_ckpt: bool = False


def round_up_vocab(vocab_size: int, multiple: int) -> int:
    """Round vocabulary size up to a Tensor Core friendly multiple."""
    if multiple <= 1:
        return vocab_size
    return int(math.ceil(vocab_size / multiple) * multiple)


def compute_lr(
    step: int,
    total_steps: int,
    warmup_steps: int,
    max_lr: float,
    min_lr: float,
) -> float:
    """Linear warmup followed by cosine decay down to min_lr."""
    if warmup_steps > 0 and step < warmup_steps:
        return max_lr * float(step + 1) / float(warmup_steps)
    if total_steps <= warmup_steps:
        return min_lr
    progress = min(1.0, float(step - warmup_steps) / float(max(1, total_steps - warmup_steps)))
    coeff = 0.5 * (1.0 + math.cos(math.pi * progress))
    return min_lr + coeff * (max_lr - min_lr)


def resolve_amp(device: torch.device, requested: str) -> tuple[torch.dtype | None, bool]:
    """Select optimal mixed-precision dtype and whether GradScaler is needed."""
    if device.type != "cuda" or requested == "fp32":
        return None, False
    if requested == "bf16":
        return torch.bfloat16, False
    if requested == "fp16":
        return torch.float16, True
    if torch.cuda.is_bf16_supported():
        return torch.bfloat16, False
    return torch.float16, True


def _autocast_ctx(device: torch.device, amp_dtype: torch.dtype | None) -> contextlib.AbstractContextManager[Any]:
    if device.type == "cuda" and amp_dtype is not None:
        return torch.amp.autocast(device_type="cuda", dtype=amp_dtype)
    return contextlib.nullcontext()


@torch.no_grad()
def evaluate_loss(
    model: torch.nn.Module,
    val_loader: DataLoader[Any],
    device: torch.device,
    amp_dtype: torch.dtype | None,
    max_batches: int | None = None,
) -> tuple[float, float]:
    """Compute average cross-entropy validation loss and perplexity without gradient tracking."""
    was_training = model.training
    model.eval()
    total_loss = 0.0
    batches = 0
    for bx, by in val_loader:
        bx = bx.to(device, non_blocking=(device.type == "cuda"))
        by = by.to(device, non_blocking=(device.type == "cuda"))
        with _autocast_ctx(device, amp_dtype):
            _, loss = model(bx, by)
        assert loss is not None
        total_loss += float(loss.item())
        batches += 1
        if max_batches is not None and batches >= max_batches:
            break
    if was_training:
        model.train()
    mean_loss = total_loss / max(1, batches)
    ppl = math.exp(min(mean_loss, 20.0))
    return mean_loss, ppl


def _ema(values: list[float], alpha: float = 0.1) -> list[float]:
    if not values:
        return []
    out = [values[0]]
    for val in values[1:]:
        out.append(alpha * val + (1.0 - alpha) * out[-1])
    return out


def plot_training_curves(history: dict[str, Any], out_path: Path) -> Path:
    """Render training/validation loss curves, validation perplexity, and LR schedule via matplotlib."""
    out_path.parent.mkdir(parents=True, exist_ok=True)
    steps: list[int] = history.get("train_steps", [])
    train_losses: list[float] = history.get("train_losses", [])
    lrs: list[float] = history.get("lrs", [])
    val_steps: list[int] = history.get("val_steps", [])
    val_losses: list[float] = history.get("val_losses", [])
    val_ppls: list[float] = history.get("val_ppls", [])

    fig, (ax_loss, ax_right) = plt.subplots(1, 2, figsize=(12, 4.8))

    if steps and train_losses:
        ax_loss.plot(steps, train_losses, color="#60A5FA", alpha=0.35, linewidth=1.0, label="Train Loss (raw)")
        ax_loss.plot(steps, _ema(train_losses, 0.12), color="#2563EB", linewidth=2.0, label="Train Loss (EMA)")
    if val_steps and val_losses:
        ax_loss.plot(val_steps, val_losses, color="#F97316", marker="o", linewidth=2.0, label="Val Loss")
        best_idx = int(min(range(len(val_losses)), key=lambda i: val_losses[i]))
        ax_loss.scatter(
            [val_steps[best_idx]],
            [val_losses[best_idx]],
            color="#10B981",
            s=80,
            zorder=5,
            label=f"Best Val ({val_losses[best_idx]:.3f} @ {val_steps[best_idx]})",
        )
    ax_loss.set_title("Training & Validation Loss")
    ax_loss.set_xlabel("Optimizer Step")
    ax_loss.set_ylabel("Cross-Entropy Loss")
    ax_loss.grid(True, alpha=0.25)
    ax_loss.legend(loc="best", fontsize=8.5)

    if val_steps and val_ppls:
        ax_right.plot(val_steps, val_ppls, color="#10B981", marker="s", linewidth=2.0, label="Val Perplexity")
        ax_right.set_ylabel("Perplexity", color="#10B981")
        ax_right.tick_params(axis="y", labelcolor="#10B981")
    if steps and lrs:
        ax_lr = ax_right.twinx()
        ax_lr.plot(steps, lrs, color="#8B5CF6", linestyle="--", linewidth=1.5, alpha=0.85, label="Learning Rate")
        ax_lr.set_ylabel("Learning Rate", color="#8B5CF6")
        ax_lr.tick_params(axis="y", labelcolor="#8B5CF6")

    ax_right.set_title("Validation Perplexity & Cosine LR")
    ax_right.set_xlabel("Optimizer Step")
    ax_right.grid(True, alpha=0.25)

    fig.tight_layout()
    fig.savefig(out_path, dpi=140)
    plt.close(fig)
    return out_path


def _save_snapshot(
    raw_model: ForgemindGPT,
    path: Path,
    *,
    step: int,
    epoch: int,
    best_val_loss: float,
    history: dict[str, Any],
    optimizer: torch.optim.Optimizer | None = None,
    scaler: torch.amp.GradScaler | None = None,
) -> Path:
    extra: dict[str, Any] = {
        "step": step,
        "epoch": epoch,
        "best_val_loss": best_val_loss,
        "history": history,
    }
    if optimizer is not None:
        extra["optimizer"] = optimizer.state_dict()
    if scaler is not None and scaler.is_enabled():
        extra["scaler"] = scaler.state_dict()
    return save_checkpoint(raw_model, path, extra=extra)


def _create_tb_writer(enabled: bool, runs_dir: Path) -> Any:
    if not enabled:
        return None
    try:
        from torch.utils.tensorboard import SummaryWriter  # type: ignore[import-not-found]

        runs_dir.mkdir(parents=True, exist_ok=True)
        return SummaryWriter(log_dir=str(runs_dir))
    except Exception as exc:
        print(f"[train] TensorBoard unavailable ({exc}); continuing with matplotlib plots.")
        return None


def _build_gpt_config(cfg: TrainConfig, data_cfg: DataConfig, project_root: Path) -> GPTConfig:
    meta_path = project_root / data_cfg.processed_dir / "meta.json"
    vocab_size = 50257
    if meta_path.exists():
        meta = json.loads(meta_path.read_text(encoding="utf-8"))
        vocab_size = int(meta.get("vocab_size", vocab_size))
    padded_vocab = round_up_vocab(vocab_size, cfg.pad_vocab_to)
    return get_preset(
        cfg.preset,
        vocab_size=padded_vocab,
        block_size=max(cfg.block_size, data_cfg.block_size),
        grad_checkpointing=cfg.grad_checkpointing,
    )


def train(
    cfg: TrainConfig,
    project_root: Path | None = None,
    *,
    loaders: tuple[DataLoader[Any], DataLoader[Any]] | None = None,
    gpt_cfg_override: GPTConfig | None = None,
) -> dict[str, Any]:
    """Run the full mixed-precision training loop with checkpointing, validation, and visualization."""
    root = project_root or PROJECT_ROOT
    torch.manual_seed(cfg.seed)
    device = torch.device("cuda" if torch.cuda.is_available() else "cpu")

    if device.type == "cuda":
        torch.cuda.manual_seed_all(cfg.seed)
        torch.set_float32_matmul_precision("high")
        torch.backends.cuda.matmul.allow_tf32 = True
        torch.backends.cudnn.allow_tf32 = True

    data_cfg = load_yaml_config(root / cfg.data_config)
    data_cfg.batch_size = cfg.micro_batch
    data_cfg.block_size = cfg.block_size
    data_cfg.seed = cfg.seed

    if loaders is None:
        train_loader, val_loader = get_dataloaders(data_cfg, root)
    else:
        train_loader, val_loader = loaders

    if len(train_loader) < cfg.grad_accum:
        raise ValueError(
            f"Train loader has {len(train_loader)} micro-batches, fewer than grad_accum={cfg.grad_accum}."
        )

    gpt_cfg = gpt_cfg_override or _build_gpt_config(cfg, data_cfg, root)
    raw_model = ForgemindGPT(gpt_cfg).to(device)
    model: torch.nn.Module = raw_model
    if cfg.compile_model and hasattr(torch, "compile"):
        try:
            model = torch.compile(raw_model)  # type: ignore[assignment]
        except Exception as exc:
            print(f"[train] torch.compile skipped ({exc}); using eager execution.")
            model = raw_model

    amp_dtype, use_scaler = resolve_amp(device, cfg.amp_dtype)
    optimizer = raw_model.configure_optimizers(
        weight_decay=cfg.weight_decay,
        learning_rate=cfg.lr,
        device_type=device.type,
    )
    scaler = torch.amp.GradScaler(device.type, enabled=use_scaler)

    steps_per_epoch = max(1, len(train_loader) // cfg.grad_accum)
    planned_total_steps = cfg.max_steps or (steps_per_epoch * cfg.epochs)

    start_epoch = 1
    opt_step = 0
    best_val_loss = float("inf")
    stale_evals = 0
    history: dict[str, Any] = {
        "train_steps": [],
        "train_losses": [],
        "lrs": [],
        "val_steps": [],
        "val_losses": [],
        "val_ppls": [],
    }

    if cfg.resume:
        ckpt_path = Path(cfg.resume)
        ckpt = torch.load(ckpt_path, map_location=device, weights_only=False)
        raw_model.load_state_dict(ckpt["state_dict"])
        extra = ckpt.get("extra", {})
        if "optimizer" in extra:
            optimizer.load_state_dict(extra["optimizer"])
        if "scaler" in extra and extra["scaler"] is not None and scaler.is_enabled():
            scaler.load_state_dict(extra["scaler"])
        opt_step = int(extra.get("step", 0))
        start_epoch = int(extra.get("epoch", 1))
        best_val_loss = float(extra.get("best_val_loss", float("inf")))
        if isinstance(extra.get("history"), dict):
            history = extra["history"]
        print(f"[train] Resumed from {ckpt_path} at step={opt_step}, epoch={start_epoch}, best_val={best_val_loss:.4f}")

    ckpt_dir = root / cfg.checkpoints_dir
    plots_dir = root / cfg.plots_dir
    ckpt_dir.mkdir(parents=True, exist_ok=True)
    plots_dir.mkdir(parents=True, exist_ok=True)
    tb_writer = _create_tb_writer(cfg.tensorboard, root / cfg.runs_dir)

    print(
        f"[train] Device={device} | AMP={amp_dtype or 'fp32'} | Preset={cfg.preset} "
        f"({raw_model.num_parameters(non_embedding=True):,} non-pos-emb / {raw_model.num_parameters():,} total params, vocab={gpt_cfg.vocab_size})"
    )
    print(
        f"[train] micro_batch={cfg.micro_batch} x grad_accum={cfg.grad_accum} "
        f"(eff_batch={cfg.micro_batch * cfg.grad_accum}, block={gpt_cfg.block_size}) | "
        f"epochs={cfg.epochs}, steps/epoch={steps_per_epoch}, planned_steps={planned_total_steps}"
    )

    t_start = time.perf_counter()
    tokens_processed = 0
    stop_early = False
    stop_reason = "completed_epochs"

    for epoch in range(start_epoch, cfg.epochs + 1):
        if stop_early or (cfg.max_steps is not None and opt_step >= cfg.max_steps):
            break

        model.train()
        optimizer.zero_grad(set_to_none=True)
        accum_loss = 0.0
        accum_count = 0

        pbar = tqdm(
            train_loader,
            desc=f"Epoch {epoch}/{cfg.epochs}",
            total=len(train_loader),
            ncols=105,
        )
        for batch_x, batch_y in pbar:
            batch_x = batch_x.to(device, non_blocking=(device.type == "cuda"))
            batch_y = batch_y.to(device, non_blocking=(device.type == "cuda"))

            with _autocast_ctx(device, amp_dtype):
                _, loss = model(batch_x, batch_y)
                assert loss is not None
                scaled_loss = loss / cfg.grad_accum

            if scaler.is_enabled():
                scaler.scale(scaled_loss).backward()
            else:
                scaled_loss.backward()

            accum_loss += float(loss.item())
            accum_count += 1
            tokens_processed += int(batch_x.numel())

            if accum_count < cfg.grad_accum:
                continue

            lr = compute_lr(opt_step, planned_total_steps, cfg.warmup_steps, cfg.lr, cfg.min_lr)
            for group in optimizer.param_groups:
                group["lr"] = lr

            if scaler.is_enabled():
                scaler.unscale_(optimizer)
            torch.nn.utils.clip_grad_norm_(raw_model.parameters(), cfg.grad_clip)

            if scaler.is_enabled():
                scaler.step(optimizer)
                scaler.update()
            else:
                optimizer.step()
            optimizer.zero_grad(set_to_none=True)

            step_loss = accum_loss / accum_count
            accum_loss = 0.0
            accum_count = 0
            opt_step += 1

            history["train_steps"].append(opt_step)
            history["train_losses"].append(step_loss)
            history["lrs"].append(lr)
            if tb_writer is not None:
                tb_writer.add_scalar("train/loss", step_loss, opt_step)
                tb_writer.add_scalar("train/lr", lr, opt_step)

            elapsed = max(1e-6, time.perf_counter() - t_start)
            tok_s = tokens_processed / elapsed
            vram_str = (
                f"{torch.cuda.max_memory_allocated(device) / (1024 ** 3):.2f}GB"
                if device.type == "cuda"
                else "cpu"
            )
            pbar.set_postfix(step=opt_step, loss=f"{step_loss:.3f}", lr=f"{lr:.1e}", tok_s=f"{tok_s:.0f}", vram=vram_str)

            # Periodic checkpointing
            if cfg.checkpoint_every > 0 and opt_step % cfg.checkpoint_every == 0:
                step_ckpt = ckpt_dir / f"ckpt_step_{opt_step}.pt"
                _save_snapshot(
                    raw_model,
                    step_ckpt,
                    step=opt_step,
                    epoch=epoch,
                    best_val_loss=best_val_loss,
                    history=history,
                    optimizer=optimizer if cfg.save_optimizer_every_ckpt else None,
                    scaler=scaler if cfg.save_optimizer_every_ckpt else None,
                )
                _save_snapshot(
                    raw_model,
                    ckpt_dir / "latest.pt",
                    step=opt_step,
                    epoch=epoch,
                    best_val_loss=best_val_loss,
                    history=history,
                    optimizer=optimizer,
                    scaler=scaler,
                )

            # Periodic validation + stabilization tracking
            if cfg.eval_every > 0 and opt_step % cfg.eval_every == 0:
                val_loss, val_ppl = evaluate_loss(model, val_loader, device, amp_dtype, max_batches=cfg.eval_batches)
                history["val_steps"].append(opt_step)
                history["val_losses"].append(val_loss)
                history["val_ppls"].append(val_ppl)
                if tb_writer is not None:
                    tb_writer.add_scalar("val/loss", val_loss, opt_step)
                    tb_writer.add_scalar("val/perplexity", val_ppl, opt_step)

                improved = val_loss < (best_val_loss - cfg.min_delta)
                if val_loss < best_val_loss:
                    best_val_loss = val_loss
                    _save_snapshot(
                        raw_model,
                        ckpt_dir / "best.pt",
                        step=opt_step,
                        epoch=epoch,
                        best_val_loss=best_val_loss,
                        history=history,
                    )
                stale_evals = 0 if improved else stale_evals + 1
                tqdm.write(
                    f"[eval] step={opt_step} val_loss={val_loss:.4f} val_ppl={val_ppl:.2f} "
                    f"best_val={best_val_loss:.4f} stale={stale_evals}/{cfg.patience}"
                )

                if cfg.early_stop and opt_step >= cfg.min_steps_before_stop and stale_evals >= cfg.patience:
                    stop_early = True
                    stop_reason = f"loss_stabilized_at_step_{opt_step}"
                    break

            if cfg.max_steps is not None and opt_step >= cfg.max_steps:
                stop_reason = f"reached_max_steps_{cfg.max_steps}"
                break

        # End-of-epoch full validation & latest checkpoint
        if not stop_early and opt_step > 0:
            val_loss, val_ppl = evaluate_loss(model, val_loader, device, amp_dtype, max_batches=None)
            history["val_steps"].append(opt_step)
            history["val_losses"].append(val_loss)
            history["val_ppls"].append(val_ppl)
            if tb_writer is not None:
                tb_writer.add_scalar("val/epoch_loss", val_loss, opt_step)
                tb_writer.add_scalar("val/epoch_perplexity", val_ppl, opt_step)
            if val_loss < best_val_loss:
                best_val_loss = val_loss
                _save_snapshot(
                    raw_model,
                    ckpt_dir / "best.pt",
                    step=opt_step,
                    epoch=epoch,
                    best_val_loss=best_val_loss,
                    history=history,
                )
            _save_snapshot(
                raw_model,
                ckpt_dir / "latest.pt",
                step=opt_step,
                epoch=epoch,
                best_val_loss=best_val_loss,
                history=history,
                optimizer=optimizer,
                scaler=scaler,
            )
            print(f"[epoch {epoch}] full val_loss={val_loss:.4f}, val_ppl={val_ppl:.2f}, best_val={best_val_loss:.4f}")

    # Always save final latest.pt and loss plots
    _save_snapshot(
        raw_model,
        ckpt_dir / "latest.pt",
        step=opt_step,
        epoch=min(cfg.epochs, start_epoch + cfg.epochs - 1),
        best_val_loss=best_val_loss,
        history=history,
        optimizer=optimizer,
        scaler=scaler,
    )

    plot_path = plot_training_curves(history, plots_dir / "training_loss.png")
    total_sec = time.perf_counter() - t_start
    metrics = {
        "preset": cfg.preset,
        "device": str(device),
        "amp_dtype": str(amp_dtype or "fp32"),
        "steps": opt_step,
        "tokens_processed": tokens_processed,
        "elapsed_sec": round(total_sec, 2),
        "tokens_per_sec": round(tokens_processed / max(1e-6, total_sec), 1),
        "peak_vram_gb": round(torch.cuda.max_memory_allocated(device) / (1024 ** 3), 3)
        if device.type == "cuda"
        else 0.0,
        "final_train_loss": history["train_losses"][-1] if history["train_losses"] else None,
        "final_val_loss": history["val_losses"][-1] if history["val_losses"] else None,
        "best_val_loss": best_val_loss if best_val_loss < float("inf") else None,
        "stop_reason": stop_reason,
        "plot_path": str(plot_path),
        "latest_checkpoint": str(ckpt_dir / "latest.pt"),
        "best_checkpoint": str(ckpt_dir / "best.pt"),
        "config": asdict(cfg),
        "history": history,
    }
    (plots_dir / "training_metrics.json").write_text(json.dumps(metrics, indent=2), encoding="utf-8")

    if tb_writer is not None:
        tb_writer.close()

    best_val_str = f"{best_val_loss:.4f}" if best_val_loss < float("inf") else "nan"
    print(
        f"[train] Done ({stop_reason}) in {total_sec:.2f}s | steps={opt_step}, "
        f"throughput={metrics['tokens_per_sec']:.0f} tok/s, peak_vram={metrics['peak_vram_gb']:.2f} GB, "
        f"best_val={best_val_str}"
    )
    print(f"[train] Plot saved: {plot_path}")
    return metrics


def parse_args() -> TrainConfig:
    p = argparse.ArgumentParser(description="Train ForgemindGPT on prepared token binaries.")
    p.add_argument("--preset", default="forgemind-42m", choices=["forgemind-42m", "forgemind-100m", "forgemind-1b"])
    p.add_argument("--epochs", type=int, default=3)
    p.add_argument("--micro-batch", type=int, default=8)
    p.add_argument("--grad-accum", type=int, default=4)
    p.add_argument("--block-size", type=int, default=256)
    p.add_argument("--lr", type=float, default=6e-4)
    p.add_argument("--min-lr", type=float, default=6e-5)
    p.add_argument("--warmup-steps", type=int, default=50)
    p.add_argument("--checkpoint-every", type=int, default=200)
    p.add_argument("--eval-every", type=int, default=100)
    p.add_argument("--eval-batches", type=int, default=64)
    p.add_argument("--patience", type=int, default=6)
    p.add_argument("--max-steps", type=int, default=None)
    p.add_argument("--amp-dtype", default="auto", choices=["auto", "bf16", "fp16", "fp32"])
    p.add_argument("--grad-checkpointing", action="store_true")
    p.add_argument("--compile", action="store_true")
    p.add_argument("--no-early-stop", action="store_true")
    p.add_argument("--tensorboard", action="store_true")
    p.add_argument("--resume", default=None)
    args = p.parse_args()
    return TrainConfig(
        preset=args.preset,
        epochs=args.epochs,
        micro_batch=args.micro_batch,
        grad_accum=args.grad_accum,
        block_size=args.block_size,
        lr=args.lr,
        min_lr=args.min_lr,
        warmup_steps=args.warmup_steps,
        checkpoint_every=args.checkpoint_every,
        eval_every=args.eval_every,
        eval_batches=args.eval_batches,
        patience=args.patience,
        max_steps=args.max_steps,
        amp_dtype=args.amp_dtype,
        grad_checkpointing=args.grad_checkpointing,
        compile_model=args.compile,
        early_stop=not args.no_early_stop,
        tensorboard=args.tensorboard,
        resume=args.resume,
    )


if __name__ == "__main__":
    train(parse_args())
