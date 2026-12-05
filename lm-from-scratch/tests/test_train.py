"""Tests for the GPU-optimized training loop, checkpointing, validation, and visualization."""

from __future__ import annotations

import sys
from pathlib import Path

import torch
from torch.utils.data import DataLoader, TensorDataset

PROJECT_ROOT = Path(__file__).resolve().parents[1]
if str(PROJECT_ROOT) not in sys.path:
    sys.path.insert(0, str(PROJECT_ROOT))

from models.forgemind_gpt import GPTConfig, load_checkpoint
from scripts.train import TrainConfig, compute_lr, train


def test_cosine_lr_warmup_and_decay() -> None:
    assert abs(compute_lr(0, 100, 10, 1e-3, 1e-4) - 1e-4) < 1e-9
    assert abs(compute_lr(9, 100, 10, 1e-3, 1e-4) - 1e-3) < 1e-9
    assert abs(compute_lr(100, 100, 10, 1e-3, 1e-4) - 1e-4) < 1e-9


def test_training_loop_decreases_loss_checkpoints_and_plots(tmp_path: Path) -> None:
    torch.manual_seed(7)
    seq_len = 32
    vocab = 128
    base = torch.arange(seq_len + 1, dtype=torch.long) % vocab
    xs = base[:-1].unsqueeze(0).repeat(16, 1)
    ys = base[1:].unsqueeze(0).repeat(16, 1)

    train_loader = DataLoader(TensorDataset(xs, ys), batch_size=4, shuffle=False)
    val_loader = DataLoader(TensorDataset(xs[:8], ys[:8]), batch_size=4, shuffle=False)

    small_cfg = GPTConfig(
        vocab_size=vocab,
        n_layer=2,
        n_head=2,
        n_embd=64,
        ffn_dim=128,
        block_size=seq_len,
    )
    train_cfg = TrainConfig(
        preset="forgemind-42m",
        epochs=4,
        micro_batch=4,
        grad_accum=2,
        block_size=seq_len,
        lr=3e-3,
        min_lr=1e-3,
        warmup_steps=2,
        checkpoint_every=4,
        eval_every=2,
        eval_batches=2,
        max_steps=8,
        early_stop=False,
        checkpoints_dir="models/checkpoints",
        plots_dir="outputs/plots",
    )
    # Create dummy configs/data.yaml so load_yaml_config uses defaults cleanly
    (tmp_path / "configs").mkdir(parents=True, exist_ok=True)
    (tmp_path / "configs" / "data.yaml").write_text("block_size: 32\nbatch_size: 4\n", encoding="utf-8")

    metrics = train(train_cfg, project_root=tmp_path, loaders=(train_loader, val_loader), gpt_cfg_override=small_cfg)

    assert metrics["steps"] == 8
    losses = metrics["history"]["train_losses"]
    assert losses[-1] < losses[0]
    assert len(metrics["history"]["val_losses"]) >= 2

    assert (tmp_path / "models" / "checkpoints" / "ckpt_step_4.pt").exists()
    assert (tmp_path / "models" / "checkpoints" / "ckpt_step_8.pt").exists()
    assert (tmp_path / "models" / "checkpoints" / "best.pt").exists()
    assert (tmp_path / "models" / "checkpoints" / "latest.pt").exists()
    assert (tmp_path / "outputs" / "plots" / "training_loss.png").exists()
    assert (tmp_path / "outputs" / "plots" / "training_metrics.json").exists()

    restored = load_checkpoint(tmp_path / "models" / "checkpoints" / "best.pt", map_location="cpu")
    assert restored.cfg.vocab_size == vocab
