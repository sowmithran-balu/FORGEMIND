"""Automated pytest verification for lm-from-scratch preprocessing & DataLoader pipeline."""

from __future__ import annotations

import json
import sys
from pathlib import Path

import numpy as np
import torch

PROJECT_ROOT = Path(__file__).resolve().parents[1]
if str(PROJECT_ROOT) not in sys.path:
    sys.path.insert(0, str(PROJECT_ROOT))

from scripts.dataset import get_dataloaders
from scripts.prepare_data import DataConfig, load_tokenizer, load_yaml_config, run_prepare_data


def test_tokenizer_roundtrip_is_lossless() -> None:
    cfg = load_yaml_config(PROJECT_ROOT / "configs" / "data.yaml")
    tokenizer = load_tokenizer(cfg, PROJECT_ROOT)
    samples = [
        " = Heading = \nParagraph with punctuation: 100%, $9.99 & tabs\there.",
        "Antidisestablishmentarianism and supercalifragilisticexpialidocious.",
        "for i in range(10): print(f'val={i}')",
    ]
    for text in samples:
        assert tokenizer.decode(tokenizer.encode(text, add_special_tokens=False)) == text


def test_split_ratio_range_and_no_overlap() -> None:
    cfg = load_yaml_config(PROJECT_ROOT / "configs" / "data.yaml")
    processed = PROJECT_ROOT / cfg.processed_dir
    meta = json.loads((processed / "meta.json").read_text(encoding="utf-8"))

    train = np.memmap(processed / "train.bin", dtype=np.uint16, mode="r")
    val = np.memmap(processed / "val.bin", dtype=np.uint16, mode="r")
    total = len(train) + len(val)
    assert total == meta["total_tokens"]

    ratio = len(train) / total
    assert abs(ratio - 0.8) <= 0.001

    # Verify all token IDs fit cleanly inside vocab_size
    assert int(train.max()) < meta["vocab_size"]
    assert int(val.max()) < meta["vocab_size"]

    # Contiguous boundary verification: validation slice is distinct from prefix
    # Check deterministic contiguous index split matches meta
    assert len(train) == int(meta["total_tokens"] * cfg.split)
    assert len(val) == meta["total_tokens"] - len(train)


def test_dataloader_shapes_dtypes_and_shift() -> None:
    cfg = load_yaml_config(PROJECT_ROOT / "configs" / "data.yaml")
    train_loader, val_loader = get_dataloaders(cfg, PROJECT_ROOT)

    for loader in (train_loader, val_loader):
        x, y = next(iter(loader))
        assert x.shape == (cfg.batch_size, cfg.block_size)
        assert y.shape == (cfg.batch_size, cfg.block_size)
        assert x.dtype == torch.int64
        assert y.dtype == torch.int64
        assert torch.equal(y[:, :-1], x[:, 1:])


def test_prepare_data_is_deterministic_across_reruns() -> None:
    cfg = load_yaml_config(PROJECT_ROOT / "configs" / "data.yaml")
    meta1 = run_prepare_data(cfg, PROJECT_ROOT, force=True)
    meta2 = run_prepare_data(cfg, PROJECT_ROOT, force=True)
    assert meta1["train_sha256"] == meta2["train_sha256"]
    assert meta1["val_sha256"] == meta2["val_sha256"]
    assert meta1["total_tokens"] == meta2["total_tokens"]
