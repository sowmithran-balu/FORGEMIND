"""Assistant-masked ChatML supervised fine-tuning (SFT) for from-scratch ForgemindGPT."""

from __future__ import annotations

import argparse
import json
import os
import sys
import time
from dataclasses import dataclass
from pathlib import Path
from typing import Any

PROJECT_ROOT = Path(__file__).resolve().parents[1]
if str(PROJECT_ROOT) not in sys.path:
    sys.path.insert(0, str(PROJECT_ROOT))

os.environ.setdefault("MPLCONFIGDIR", str(PROJECT_ROOT / "outputs" / ".mplconfig"))
import torch
import torch.nn.functional as F
from torch.utils.data import DataLoader, Dataset
from tqdm import tqdm
from transformers import AutoTokenizer

from models.forgemind_gpt import ForgemindGPT, GPTConfig, load_checkpoint, save_checkpoint
from scripts.train import compute_lr, plot_training_curves, resolve_amp


@dataclass
class SFTConfig:
    base_checkpoint: str = "models/checkpoints/best.pt"
    train_jsonl: str = "data/sft/train.jsonl"
    val_jsonl: str = "data/sft/val.jsonl"
    out_dir: str = "models/checkpoints"
    plots_dir: str = "outputs/plots"
    epochs: int = 3
    micro_batch: int = 8
    grad_accum: int = 2
    lr: float = 1.5e-4
    min_lr: float = 2e-5
    warmup_steps: int = 20
    weight_decay: float = 0.05
    grad_clip: float = 1.0
    eval_every: int = 50
    max_steps: int | None = None
    seed: int = 1337


def encode_chatml_with_assistant_mask(
    messages: list[dict[str, str]],
    tok: Any,
    max_len: int,
    pad_id: int,
) -> tuple[torch.Tensor, torch.Tensor] | None:
    """Encode ChatML conversation into shifted (x, labels) with -100 masking on non-assistant turns."""
    tokens: list[int] = []
    labels: list[int] = []

    for msg in messages:
        role = str(msg.get("role", "user")).strip()
        content = str(msg.get("content", "")).strip()
        header_ids = tok.encode(f"<|im_start|>{role}\n", add_special_tokens=False)
        body_ids = tok.encode(f"{content}<|im_end|>\n", add_special_tokens=False)

        tokens.extend(header_ids)
        labels.extend([-100] * len(header_ids))

        tokens.extend(body_ids)
        if role == "assistant":
            labels.extend(body_ids)
        else:
            labels.extend([-100] * len(body_ids))

    # Prefer keeping assistant reply tokens: if front-truncation removes all assistant labels, keep trailing window
    if len(tokens) > max_len + 1:
        front_labels = labels[: max_len + 1]
        if any(lbl != -100 for lbl in front_labels[1:]):
            tokens = tokens[: max_len + 1]
            labels = front_labels
        else:
            tokens = tokens[-(max_len + 1) :]
            labels = labels[-(max_len + 1) :]
    if len(tokens) < 4 or not any(lbl != -100 for lbl in labels[1:]):
        return None

    while len(tokens) < max_len + 1:
        tokens.append(pad_id)
        labels.append(-100)

    x = torch.tensor(tokens[:-1], dtype=torch.long)
    y = torch.tensor(labels[1:], dtype=torch.long)
    return x, y


class ChatMLSFTDataset(Dataset[tuple[torch.Tensor, torch.Tensor]]):
    """Dataset of assistant-masked ChatML conversations for ForgemindGPT."""

    def __init__(self, jsonl_path: Path, tok: Any, block_size: int) -> None:
        pad_id = tok.eos_token_id if tok.eos_token_id is not None else 50256
        self.samples: list[tuple[torch.Tensor, torch.Tensor]] = []
        for line in jsonl_path.read_text(encoding="utf-8").splitlines():
            if not line.strip():
                continue
            row = json.loads(line)
            pair = encode_chatml_with_assistant_mask(row["messages"], tok, block_size, pad_id)
            if pair is not None:
                self.samples.append(pair)

    def __len__(self) -> int:
        return len(self.samples)

    def __getitem__(self, idx: int) -> tuple[torch.Tensor, torch.Tensor]:
        return self.samples[idx]


def _masked_ce_loss(model: ForgemindGPT, bx: torch.Tensor, by: torch.Tensor) -> torch.Tensor:
    logits, _ = model(bx, None)
    return F.cross_entropy(logits.view(-1, logits.size(-1)), by.view(-1), ignore_index=-100)


@torch.no_grad()
def _eval_sft(
    model: ForgemindGPT,
    loader: DataLoader[Any],
    device: torch.device,
    amp_dtype: torch.dtype | None,
) -> float:
    was_training = model.training
    model.eval()
    total = 0.0
    count = 0
    for bx, by in loader:
        bx = bx.to(device, non_blocking=(device.type == "cuda"))
        by = by.to(device, non_blocking=(device.type == "cuda"))
        if device.type == "cuda" and amp_dtype is not None:
            with torch.amp.autocast(device_type="cuda", dtype=amp_dtype):
                loss = _masked_ce_loss(model, bx, by)
        else:
            loss = _masked_ce_loss(model, bx, by)
        total += float(loss.item())
        count += 1
    if was_training:
        model.train()
    return total / max(1, count)


def train_sft(
    cfg: SFTConfig,
    project_root: Path | None = None,
    *,
    gpt_override: ForgemindGPT | None = None,
    tok_override: Any = None,
) -> dict[str, Any]:
    """Fine-tune ForgemindGPT with assistant-masked ChatML SFT and save checkpoints/plots."""
    root = project_root or PROJECT_ROOT
    torch.manual_seed(cfg.seed)
    device = torch.device("cuda" if torch.cuda.is_available() else "cpu")
    if device.type == "cuda":
        torch.cuda.manual_seed_all(cfg.seed)
        torch.set_float32_matmul_precision("high")

    if tok_override is not None:
        tok = tok_override
    else:
        try:
            tok = AutoTokenizer.from_pretrained("gpt2", use_fast=True, local_files_only=True)
        except Exception:
            tok = AutoTokenizer.from_pretrained("gpt2", use_fast=True)

    if gpt_override is not None:
        model = gpt_override.to(device)
    else:
        ckpt_path = root / cfg.base_checkpoint
        if ckpt_path.exists():
            model = load_checkpoint(ckpt_path, map_location=device)
        else:
            model = ForgemindGPT(GPTConfig(vocab_size=50304, block_size=256)).to(device)

    train_ds = ChatMLSFTDataset(root / cfg.train_jsonl, tok, model.cfg.block_size)
    val_ds = ChatMLSFTDataset(root / cfg.val_jsonl, tok, model.cfg.block_size)
    if len(train_ds) == 0:
        raise ValueError("SFT train dataset produced 0 valid assistant-masked sequences.")

    train_loader = DataLoader(train_ds, batch_size=cfg.micro_batch, shuffle=True, drop_last=False, pin_memory=(device.type == "cuda"))
    val_loader = DataLoader(val_ds, batch_size=cfg.micro_batch, shuffle=False, drop_last=False, pin_memory=(device.type == "cuda"))

    amp_dtype, use_scaler = resolve_amp(device, "auto")
    optimizer = model.configure_optimizers(weight_decay=cfg.weight_decay, learning_rate=cfg.lr, device_type=device.type)
    scaler = torch.amp.GradScaler(device.type, enabled=use_scaler)

    steps_per_epoch = max(1, len(train_loader) // cfg.grad_accum)
    total_steps = cfg.max_steps or (steps_per_epoch * cfg.epochs)
    out_dir = root / cfg.out_dir
    plots_dir = root / cfg.plots_dir
    out_dir.mkdir(parents=True, exist_ok=True)
    plots_dir.mkdir(parents=True, exist_ok=True)

    history: dict[str, Any] = {
        "train_steps": [],
        "train_losses": [],
        "lrs": [],
        "val_steps": [],
        "val_losses": [],
        "val_ppls": [],
    }
    opt_step = 0
    best_val = float("inf")
    t0 = time.perf_counter()

    for epoch in range(1, cfg.epochs + 1):
        if cfg.max_steps is not None and opt_step >= cfg.max_steps:
            break
        model.train()
        optimizer.zero_grad(set_to_none=True)
        acc_loss = 0.0
        acc_n = 0
        pbar = tqdm(train_loader, desc=f"ChatML SFT Epoch {epoch}/{cfg.epochs}", ncols=95)
        for bx, by in pbar:
            bx = bx.to(device, non_blocking=(device.type == "cuda"))
            by = by.to(device, non_blocking=(device.type == "cuda"))
            if device.type == "cuda" and amp_dtype is not None:
                with torch.amp.autocast(device_type="cuda", dtype=amp_dtype):
                    loss = _masked_ce_loss(model, bx, by)
            else:
                loss = _masked_ce_loss(model, bx, by)
            scaled = loss / cfg.grad_accum
            if scaler.is_enabled():
                scaler.scale(scaled).backward()
            else:
                scaled.backward()
            acc_loss += float(loss.item())
            acc_n += 1

            if acc_n < cfg.grad_accum:
                continue

            lr = compute_lr(opt_step, total_steps, cfg.warmup_steps, cfg.lr, cfg.min_lr)
            for pg in optimizer.param_groups:
                pg["lr"] = lr
            if scaler.is_enabled():
                scaler.unscale_(optimizer)
            torch.nn.utils.clip_grad_norm_(model.parameters(), cfg.grad_clip)
            if scaler.is_enabled():
                scaler.step(optimizer)
                scaler.update()
            else:
                optimizer.step()
            optimizer.zero_grad(set_to_none=True)

            step_loss = acc_loss / acc_n
            acc_loss = 0.0
            acc_n = 0
            opt_step += 1
            history["train_steps"].append(opt_step)
            history["train_losses"].append(step_loss)
            history["lrs"].append(lr)
            pbar.set_postfix(step=opt_step, loss=f"{step_loss:.3f}")

            if cfg.eval_every > 0 and opt_step % cfg.eval_every == 0 and len(val_loader) > 0:
                vl = _eval_sft(model, val_loader, device, amp_dtype)
                history["val_steps"].append(opt_step)
                history["val_losses"].append(vl)
                history["val_ppls"].append(float(torch.exp(torch.tensor(min(vl, 20.0)))))
                if vl < best_val:
                    best_val = vl
                    save_checkpoint(model, out_dir / "chat_sft_best.pt", extra={"step": opt_step, "val_loss": vl})
            if cfg.max_steps is not None and opt_step >= cfg.max_steps:
                break

        if len(val_loader) > 0 and opt_step > 0:
            vl = _eval_sft(model, val_loader, device, amp_dtype)
            history["val_steps"].append(opt_step)
            history["val_losses"].append(vl)
            history["val_ppls"].append(float(torch.exp(torch.tensor(min(vl, 20.0)))))
            if vl < best_val:
                best_val = vl
                save_checkpoint(model, out_dir / "chat_sft_best.pt", extra={"step": opt_step, "val_loss": vl})
            print(f"[sft epoch {epoch}] val_loss={vl:.4f}, best_val={best_val:.4f}")

    save_checkpoint(model, out_dir / "chat_sft_latest.pt", extra={"step": opt_step, "best_val_loss": best_val})
    if not (out_dir / "chat_sft_best.pt").exists():
        save_checkpoint(model, out_dir / "chat_sft_best.pt", extra={"step": opt_step, "best_val_loss": best_val})
    plot_path = plot_training_curves(history, plots_dir / "sft_loss.png")
    elapsed = time.perf_counter() - t0
    metrics = {
        "steps": opt_step,
        "train_examples": len(train_ds),
        "val_examples": len(val_ds),
        "elapsed_sec": round(elapsed, 2),
        "final_train_loss": history["train_losses"][-1] if history["train_losses"] else None,
        "best_val_loss": best_val if best_val < float("inf") else None,
        "plot_path": str(plot_path),
        "history": history,
    }
    (plots_dir / "sft_metrics.json").write_text(json.dumps(metrics, indent=2), encoding="utf-8")
    print(f"[train_sft] Done in {elapsed:.2f}s | steps={opt_step}, best_val={best_val:.4f}, plot={plot_path}")
    return metrics


def main() -> int:
    p = argparse.ArgumentParser(description="Assistant-masked ChatML SFT for ForgemindGPT.")
    p.add_argument("--epochs", type=int, default=3)
    p.add_argument("--micro-batch", type=int, default=8)
    p.add_argument("--grad-accum", type=int, default=2)
    p.add_argument("--lr", type=float, default=1.5e-4)
    p.add_argument("--max-steps", type=int, default=None)
    args = p.parse_args()
    train_sft(
        SFTConfig(
            epochs=args.epochs,
            micro_batch=args.micro_batch,
            grad_accum=args.grad_accum,
            lr=args.lr,
            max_steps=args.max_steps,
        )
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
