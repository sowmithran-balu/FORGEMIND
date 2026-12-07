"""LoRA fine-tuning on Qwen2.5-Coder-0.5B-Instruct for ChatGPT + Antigravity conversations on 4GB GPU."""

from __future__ import annotations

import argparse
import json
import math
import os
import random
import sys
import time
from dataclasses import dataclass
from pathlib import Path
from typing import Any

PROJECT_ROOT = Path(__file__).resolve().parents[1]
if str(PROJECT_ROOT) not in sys.path:
    sys.path.insert(0, str(PROJECT_ROOT))

os.environ.setdefault("MPLCONFIGDIR", str(PROJECT_ROOT / "outputs" / ".mplconfig"))
os.environ.setdefault("HF_HUB_DISABLE_XET", "1")
os.environ.setdefault("HF_HUB_DISABLE_SYMLINKS_WARNING", "1")
import torch
from peft import LoraConfig, get_peft_model
from torch.utils.data import DataLoader, Dataset
from tqdm import tqdm
from transformers import AutoModelForCausalLM, AutoTokenizer

from scripts.train import compute_lr, plot_training_curves


@dataclass
class LoraTrainConfig:
    base_model: str = "Qwen/Qwen2.5-Coder-0.5B-Instruct"
    train_jsonl: str = "data/sft/train.jsonl"
    val_jsonl: str = "data/sft/val.jsonl"
    adapter_dir: str = "models/lora_antigravity"
    plots_dir: str = "outputs/plots"
    max_seq_len: int = 512
    epochs: int = 2
    micro_batch: int = 2
    grad_accum: int = 8
    lr: float = 2e-4
    min_lr: float = 2e-5
    warmup_steps: int = 15
    eval_every: int = 25
    max_steps: int | None = None
    lora_r: int = 16
    lora_alpha: int = 32
    seed: int = 1337


def encode_qwen_chat_with_mask(
    messages: list[dict[str, str]],
    tok: Any,
    max_len: int,
) -> tuple[list[int], list[int]] | None:
    """Encode multi-turn messages via tokenizer.apply_chat_template, masking all non-assistant tokens."""
    input_ids: list[int] = []
    labels: list[int] = []

    for i, msg in enumerate(messages):
        prefix_ids = tok.apply_chat_template(
            messages[: i + 1],
            tokenize=True,
            add_generation_prompt=False,
        )
        # transformers v5 may return BatchEncoding or list[int]
        if hasattr(prefix_ids, "get"):
            prefix_ids = list(prefix_ids["input_ids"])
        else:
            prefix_ids = list(prefix_ids)

        prev_len = len(input_ids)
        if prev_len == 0:
            # First message starts at 0
            span_start = 0
        else:
            span_start = prev_len

        if msg.get("role") == "assistant":
            prompt_ids = tok.apply_chat_template(
                messages[:i],
                tokenize=True,
                add_generation_prompt=True,
            )
            prompt_list = list(prompt_ids["input_ids"]) if hasattr(prompt_ids, "get") else list(prompt_ids)
            assistant_start = min(len(prompt_list), len(prefix_ids))
            # Mask prompt prefix portion emitted for this assistant header
            for tid in prefix_ids[span_start:assistant_start]:
                input_ids.append(int(tid))
                labels.append(-100)
            for tid in prefix_ids[assistant_start:]:
                input_ids.append(int(tid))
                labels.append(int(tid))
        else:
            for tid in prefix_ids[span_start:]:
                input_ids.append(int(tid))
                labels.append(-100)

        if len(input_ids) >= max_len:
            break

    input_ids = input_ids[:max_len]
    labels = labels[:max_len]
    if len(input_ids) < 8 or not any(lbl != -100 for lbl in labels):
        return None
    return input_ids, labels


class QwenChatDataset(Dataset[tuple[list[int], list[int], str]]):
    def __init__(self, jsonl_path: Path, tok: Any, max_len: int) -> None:
        self.items: list[tuple[list[int], list[int], str]] = []
        for raw in jsonl_path.read_text(encoding="utf-8").splitlines():
            if not raw.strip():
                continue
            row = json.loads(raw)
            pair = encode_qwen_chat_with_mask(row["messages"], tok, max_len)
            if pair is not None:
                self.items.append((pair[0], pair[1], str(row.get("source") or "unknown")))

    def __len__(self) -> int:
        return len(self.items)

    def __getitem__(self, idx: int) -> tuple[list[int], list[int], str]:
        return self.items[idx]


def _make_collate_fn(pad_id: int):
    def collate(batch: list[tuple[list[int], list[int], str]]) -> tuple[torch.Tensor, torch.Tensor, torch.Tensor, list[str]]:
        max_b = max(len(x[0]) for x in batch)
        input_ids = torch.full((len(batch), max_b), pad_id, dtype=torch.long)
        labels = torch.full((len(batch), max_b), -100, dtype=torch.long)
        attn_mask = torch.zeros((len(batch), max_b), dtype=torch.long)
        sources: list[str] = []
        for i, (ids, lbls, src) in enumerate(batch):
            n = len(ids)
            input_ids[i, :n] = torch.tensor(ids, dtype=torch.long)
            labels[i, :n] = torch.tensor(lbls, dtype=torch.long)
            attn_mask[i, :n] = 1
            sources.append(src)
        return input_ids, attn_mask, labels, sources

    return collate


def bootstrap_ci(values: list[float], n_resamples: int = 200, seed: int = 1337) -> tuple[float, float]:
    """Compute a 95% bootstrap confidence interval for mean metric stability."""
    if not values:
        return (0.0, 0.0)
    if len(values) == 1:
        return (round(values[0], 4), round(values[0], 4))
    rng = random.Random(seed)
    n = len(values)
    means: list[float] = []
    for _ in range(n_resamples):
        sample = [values[rng.randrange(n)] for _ in range(n)]
        means.append(sum(sample) / n)
    means.sort()
    low = means[max(0, int(0.025 * len(means)))]
    high = means[min(len(means) - 1, int(0.975 * len(means)))]
    return (round(low, 4), round(high, 4))


@torch.no_grad()
def _eval_lora(
    model: Any,
    loader: DataLoader[Any],
    device: torch.device,
    *,
    max_eval_batches: int | None = None,
) -> dict[str, Any]:
    was_train = model.training
    model.eval()
    batch_losses: list[float] = []
    slice_losses: dict[str, list[float]] = {}
    for n, (ids, mask, lbls, sources) in enumerate(loader):
        if max_eval_batches is not None and n >= max_eval_batches:
            break
        ids = ids.to(device, non_blocking=(device.type == "cuda"))
        mask = mask.to(device, non_blocking=(device.type == "cuda"))
        lbls = lbls.to(device, non_blocking=(device.type == "cuda"))
        with torch.amp.autocast(device_type="cuda", dtype=torch.bfloat16) if device.type == "cuda" else torch.enable_grad():
            out = model(input_ids=ids, attention_mask=mask, labels=lbls)
        loss_val = float(out.loss.item())
        if math.isfinite(loss_val):
            batch_losses.append(loss_val)
            for src in set(sources):
                slice_losses.setdefault(src, []).append(loss_val)
    if was_train:
        model.train()
    mean_loss = sum(batch_losses) / max(1, len(batch_losses))
    ci_low, ci_high = bootstrap_ci(batch_losses)
    slices = {
        src: round(sum(vals) / len(vals), 4)
        for src, vals in sorted(slice_losses.items())
        if vals
    }
    return {
        "loss": mean_loss,
        "ci95": [ci_low, ci_high],
        "slices": slices,
        "batches_evaluated": len(batch_losses),
    }


def train_lora(cfg: LoraTrainConfig, project_root: Path | None = None) -> dict[str, Any]:
    root = project_root or PROJECT_ROOT
    torch.manual_seed(cfg.seed)
    device = torch.device("cuda" if torch.cuda.is_available() else "cpu")
    if device.type == "cuda":
        torch.cuda.manual_seed_all(cfg.seed)
        torch.set_float32_matmul_precision("high")

    try:
        tok = AutoTokenizer.from_pretrained(cfg.base_model, local_files_only=True)
    except Exception:
        tok = AutoTokenizer.from_pretrained(cfg.base_model)
    if tok.pad_token_id is None:
        tok.pad_token = tok.eos_token

    try:
        base = AutoModelForCausalLM.from_pretrained(
            cfg.base_model,
            dtype=torch.bfloat16 if device.type == "cuda" else torch.float32,
            local_files_only=True,
        )
    except Exception:
        base = AutoModelForCausalLM.from_pretrained(
            cfg.base_model,
            dtype=torch.bfloat16 if device.type == "cuda" else torch.float32,
        )

    base.config.use_cache = False
    base.gradient_checkpointing_enable()
    base.enable_input_require_grads()

    lora_cfg = LoraConfig(
        r=cfg.lora_r,
        lora_alpha=cfg.lora_alpha,
        lora_dropout=0.05,
        bias="none",
        task_type="CAUSAL_LM",
        target_modules=["q_proj", "k_proj", "v_proj", "o_proj", "gate_proj", "up_proj", "down_proj"],
    )
    model = get_peft_model(base, lora_cfg).to(device)
    model.print_trainable_parameters()

    train_ds = QwenChatDataset(root / cfg.train_jsonl, tok, cfg.max_seq_len)
    val_ds = QwenChatDataset(root / cfg.val_jsonl, tok, cfg.max_seq_len)
    collate_fn = _make_collate_fn(tok.pad_token_id)

    train_loader = DataLoader(train_ds, batch_size=cfg.micro_batch, shuffle=True, collate_fn=collate_fn)
    val_loader = DataLoader(val_ds, batch_size=cfg.micro_batch, shuffle=False, collate_fn=collate_fn)

    optimizer = torch.optim.AdamW(
        [p for p in model.parameters() if p.requires_grad],
        lr=cfg.lr,
        weight_decay=0.01,
        fused=(device.type == "cuda"),
    )

    steps_per_epoch = max(1, len(train_loader) // cfg.grad_accum)
    total_steps = cfg.max_steps or (steps_per_epoch * cfg.epochs)
    adapter_dir = root / cfg.adapter_dir
    plots_dir = root / cfg.plots_dir
    adapter_dir.mkdir(parents=True, exist_ok=True)
    plots_dir.mkdir(parents=True, exist_ok=True)

    history: dict[str, Any] = {
        "train_steps": [],
        "train_losses": [],
        "lrs": [],
        "val_steps": [],
        "val_losses": [],
        "val_ppls": [],
        "val_ci95": [],
    }
    opt_step = 0
    best_val = float("inf")
    best_eval_detail: dict[str, Any] = {}
    t0 = time.perf_counter()

    baseline_eval = _eval_lora(model, val_loader, device) if len(val_loader) > 0 else {"loss": None, "ci95": [0.0, 0.0], "slices": {}}
    if baseline_eval["loss"] is not None:
        tqdm.write(
            f"[lora baseline] val_loss={baseline_eval['loss']:.4f} ci95={baseline_eval['ci95']}"
        )

    for epoch in range(1, cfg.epochs + 1):
        if cfg.max_steps is not None and opt_step >= cfg.max_steps:
            break
        model.train()
        optimizer.zero_grad(set_to_none=True)
        acc_loss = 0.0
        acc_n = 0
        pbar = tqdm(train_loader, desc=f"LoRA Epoch {epoch}/{cfg.epochs}", ncols=100)
        for ids, mask, lbls, _sources in pbar:
            ids = ids.to(device, non_blocking=(device.type == "cuda"))
            mask = mask.to(device, non_blocking=(device.type == "cuda"))
            lbls = lbls.to(device, non_blocking=(device.type == "cuda"))

            if device.type == "cuda":
                with torch.amp.autocast(device_type="cuda", dtype=torch.bfloat16):
                    out = model(input_ids=ids, attention_mask=mask, labels=lbls)
                    loss = out.loss
            else:
                out = model(input_ids=ids, attention_mask=mask, labels=lbls)
                loss = out.loss

            (loss / cfg.grad_accum).backward()
            acc_loss += float(loss.item())
            acc_n += 1

            if acc_n < cfg.grad_accum:
                continue

            lr = compute_lr(opt_step, total_steps, cfg.warmup_steps, cfg.lr, cfg.min_lr)
            for pg in optimizer.param_groups:
                pg["lr"] = lr
            torch.nn.utils.clip_grad_norm_(model.parameters(), 1.0)
            optimizer.step()
            optimizer.zero_grad(set_to_none=True)

            step_loss = acc_loss / acc_n
            acc_loss = 0.0
            acc_n = 0
            opt_step += 1

            history["train_steps"].append(opt_step)
            history["train_losses"].append(step_loss)
            history["lrs"].append(lr)
            vram_str = f"{torch.cuda.max_memory_allocated(device) / (1024 ** 3):.2f}GB" if device.type == "cuda" else "cpu"
            pbar.set_postfix(step=opt_step, loss=f"{step_loss:.3f}", lr=f"{lr:.1e}", vram=vram_str)

            if cfg.eval_every > 0 and opt_step % cfg.eval_every == 0 and len(val_loader) > 0:
                ev = _eval_lora(model, val_loader, device)
                vl = float(ev["loss"])
                history["val_steps"].append(opt_step)
                history["val_losses"].append(vl)
                history["val_ppls"].append(float(torch.exp(torch.tensor(min(vl, 20.0)))))
                history["val_ci95"].append(ev["ci95"])
                if vl < best_val:
                    best_val = vl
                    best_eval_detail = ev
                    model.save_pretrained(adapter_dir)
                    tok.save_pretrained(adapter_dir)
                tqdm.write(f"[lora eval] step={opt_step} val_loss={vl:.4f} ci95={ev['ci95']} best_val={best_val:.4f}")

            if cfg.max_steps is not None and opt_step >= cfg.max_steps:
                break

        if len(val_loader) > 0 and opt_step > 0:
            ev = _eval_lora(model, val_loader, device)
            vl = float(ev["loss"])
            history["val_steps"].append(opt_step)
            history["val_losses"].append(vl)
            history["val_ppls"].append(float(torch.exp(torch.tensor(min(vl, 20.0)))))
            history["val_ci95"].append(ev["ci95"])
            if vl < best_val:
                best_val = vl
                best_eval_detail = ev
                model.save_pretrained(adapter_dir)
                tok.save_pretrained(adapter_dir)
            print(f"[lora epoch {epoch}] val_loss={vl:.4f}, ci95={ev['ci95']}, best_val={best_val:.4f}")

    if best_val == float("inf"):
        model.save_pretrained(adapter_dir)
        tok.save_pretrained(adapter_dir)

    plot_path = plot_training_curves(history, plots_dir / "lora_sft_loss.png")
    elapsed = time.perf_counter() - t0
    baseline_loss = baseline_eval.get("loss")
    metrics = {
        "base_model": cfg.base_model,
        "steps": opt_step,
        "train_examples": len(train_ds),
        "val_examples": len(val_ds),
        "elapsed_sec": round(elapsed, 2),
        "peak_vram_gb": round(torch.cuda.max_memory_allocated(device) / (1024 ** 3), 3) if device.type == "cuda" else 0.0,
        "baseline_val_loss": round(float(baseline_loss), 4) if baseline_loss is not None else None,
        "final_train_loss": history["train_losses"][-1] if history["train_losses"] else None,
        "best_val_loss": round(best_val, 4) if best_val < float("inf") else None,
        "best_val_ci95": best_eval_detail.get("ci95"),
        "val_loss_delta": (
            round(float(baseline_loss) - best_val, 4)
            if baseline_loss is not None and best_val < float("inf")
            else None
        ),
        "slice_val_losses": best_eval_detail.get("slices", {}),
        "adapter_dir": str(adapter_dir),
        "plot_path": str(plot_path),
        "history": history,
    }
    (plots_dir / "lora_sft_metrics.json").write_text(json.dumps(metrics, indent=2), encoding="utf-8")
    print(f"[train_lora] Done in {elapsed:.2f}s | steps={opt_step}, peak_vram={metrics['peak_vram_gb']:.2f}GB, best_val={best_val:.4f}")
    return metrics


def main() -> int:
    p = argparse.ArgumentParser(description="LoRA fine-tune Qwen2.5-Coder-0.5B-Instruct on RTX 3050 4GB.")
    p.add_argument("--epochs", type=int, default=2)
    p.add_argument("--micro-batch", type=int, default=2)
    p.add_argument("--grad-accum", type=int, default=8)
    p.add_argument("--max-seq-len", type=int, default=512)
    p.add_argument("--lr", type=float, default=2e-4)
    p.add_argument("--max-steps", type=int, default=None)
    args = p.parse_args()
    train_lora(
        LoraTrainConfig(
            epochs=args.epochs,
            micro_batch=args.micro_batch,
            grad_accum=args.grad_accum,
            max_seq_len=args.max_seq_len,
            lr=args.lr,
            max_steps=args.max_steps,
        )
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
