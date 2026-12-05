"""Configuration dataclass and size presets for ForgemindGPT."""

from __future__ import annotations

from dataclasses import dataclass, replace
from typing import Literal


NormType = Literal["layernorm", "rmsnorm"]
ActivationType = Literal["gelu", "swiglu"]
PosEmbType = Literal["learned", "rope"]


@dataclass
class GPTConfig:
    vocab_size: int = 32000
    n_layer: int = 8
    n_head: int = 8
    n_embd: int = 512
    ffn_dim: int = 2048
    block_size: int = 512
    dropout: float = 0.0
    bias: bool = False
    tie_weights: bool = True
    norm: NormType = "layernorm"
    activation: ActivationType = "gelu"
    pos_emb: PosEmbType = "learned"
    grad_checkpointing: bool = False

    def __post_init__(self) -> None:
        if self.n_embd % self.n_head != 0:
            raise ValueError(
                f"n_embd ({self.n_embd}) must be divisible by n_head ({self.n_head})."
            )
        if self.norm not in ("layernorm", "rmsnorm"):
            raise ValueError(f"Unsupported norm: {self.norm}")
        if self.activation not in ("gelu", "swiglu"):
            raise ValueError(f"Unsupported activation: {self.activation}")
        if self.pos_emb not in ("learned", "rope"):
            raise ValueError(f"Unsupported pos_emb: {self.pos_emb}")
        if self.vocab_size <= 0 or self.block_size <= 0:
            raise ValueError("vocab_size and block_size must be positive.")

    @property
    def head_dim(self) -> int:
        return self.n_embd // self.n_head


PRESETS: dict[str, GPTConfig] = {
    "forgemind-42m": GPTConfig(
        vocab_size=32000,
        n_layer=8,
        n_head=8,
        n_embd=512,
        ffn_dim=2048,
        block_size=512,
    ),
    "forgemind-100m": GPTConfig(
        vocab_size=32000,
        n_layer=12,
        n_head=10,
        n_embd=640,
        ffn_dim=2560,
        block_size=1024,
    ),
    "forgemind-1b": GPTConfig(
        vocab_size=32000,
        n_layer=32,
        n_head=24,
        n_embd=1536,
        ffn_dim=6144,
        block_size=2048,
    ),
}


def get_preset(name: str, **overrides: object) -> GPTConfig:
    """Return a validated GPTConfig preset with optional overrides."""
    if name not in PRESETS:
        raise KeyError(f"Unknown preset '{name}'. Available: {list(PRESETS.keys())}")
    base = PRESETS[name]
    if name == "forgemind-1b" and overrides.get("activation") == "swiglu" and "ffn_dim" not in overrides:
        overrides["ffn_dim"] = 4096
    return replace(base, **overrides)  # type: ignore[arg-type]
