"""Memory-mapped uint16 token stream Dataset and high-throughput PyTorch DataLoaders."""

from __future__ import annotations

from pathlib import Path
from typing import Tuple

import numpy as np
import torch
from torch.utils.data import DataLoader, Dataset

try:
    from scripts.prepare_data import DataConfig
except ImportError:
    from prepare_data import DataConfig


class TokenStreamDataset(Dataset[tuple[torch.Tensor, torch.Tensor]]):
    """Slices (block_size + 1) windows from a uint16 memmap binary into next-token pairs (x, y)."""

    def __init__(
        self,
        bin_path: Path,
        block_size: int,
        *,
        is_train: bool,
        seed: int = 1337,
    ) -> None:
        if not bin_path.exists():
            raise FileNotFoundError(f"Token binary not found: {bin_path}")
        self.bin_path = bin_path
        self.block_size = block_size
        self.is_train = is_train
        self.seed = seed
        self._data: np.memmap | None = None
        self._length_tokens = int(bin_path.stat().st_size // np.dtype(np.uint16).itemsize)
        if self._length_tokens <= block_size:
            raise ValueError(
                f"Binary {bin_path} has {self._length_tokens} tokens, <= block_size={block_size}."
            )
        self._num_windows = (self._length_tokens - 1) // block_size
        self._max_start = self._length_tokens - block_size - 1
        self._rng = np.random.default_rng(seed)

    def _ensure_memmap(self) -> np.memmap:
        if self._data is None:
            self._data = np.memmap(self.bin_path, dtype=np.uint16, mode="r")
        return self._data

    def __len__(self) -> int:
        return self._num_windows

    def __getitem__(self, idx: int) -> tuple[torch.Tensor, torch.Tensor]:
        data = self._ensure_memmap()
        if self.is_train:
            start = int(self._rng.integers(0, self._max_start + 1))
        else:
            start = idx * self.block_size
        chunk = np.asarray(data[start : start + self.block_size + 1], dtype=np.int64)
        tensor = torch.from_numpy(chunk)
        return tensor[:-1], tensor[1:]


def get_dataloaders(
    cfg: DataConfig,
    project_root: Path | None = None,
) -> Tuple[DataLoader, DataLoader]:
    """Build train and validation DataLoaders over memmapped token binaries."""
    root = project_root or Path(__file__).resolve().parents[1]
    processed = root / cfg.processed_dir

    train_ds = TokenStreamDataset(
        processed / "train.bin",
        cfg.block_size,
        is_train=True,
        seed=cfg.seed,
    )
    val_ds = TokenStreamDataset(
        processed / "val.bin",
        cfg.block_size,
        is_train=False,
        seed=cfg.seed,
    )

    pin = torch.cuda.is_available()
    persistent = cfg.num_workers > 0

    train_loader = DataLoader(
        train_ds,
        batch_size=cfg.batch_size,
        shuffle=True,
        pin_memory=pin,
        drop_last=True,
        num_workers=cfg.num_workers,
        persistent_workers=persistent,
    )
    val_loader = DataLoader(
        val_ds,
        batch_size=cfg.batch_size,
        shuffle=False,
        pin_memory=pin,
        drop_last=False,
        num_workers=cfg.num_workers,
        persistent_workers=persistent,
    )
    return train_loader, val_loader
