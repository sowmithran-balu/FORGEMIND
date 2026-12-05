"""Local ForgemindGPT checkpoint provider."""

from __future__ import annotations

import sys
import time
from pathlib import Path
from typing import Any

from .base import LLMProvider, ProviderResponse


class LocalGPTProvider(LLMProvider):
    """Loads a local ForgemindGPT checkpoint from models/checkpoints/ for offline generation."""

    name = "local_gpt"

    def __init__(self, checkpoint_path: str | Path) -> None:
        self.checkpoint_path = Path(checkpoint_path)
        self._model = None

    def _ensure_loaded(self) -> Any:
        if self._model is not None:
            return self._model
        if not self.checkpoint_path.exists():
            raise FileNotFoundError(f"LocalGPT checkpoint not found: {self.checkpoint_path}")

        lm_root = Path(__file__).resolve().parents[2] / "lm-from-scratch"
        if str(lm_root) not in sys.path:
            sys.path.insert(0, str(lm_root))
        from models.forgemind_gpt import load_checkpoint  # type: ignore[import-not-found]
        import torch

        device = "cuda" if torch.cuda.is_available() else "cpu"
        self._model = load_checkpoint(self.checkpoint_path, map_location=device)
        self._model.eval()
        return self._model

    def generate(
        self,
        messages: list[dict[str, str]],
        tools: list[dict[str, Any]] | None = None,
        **opts: Any,
    ) -> ProviderResponse:
        import torch
        from transformers import AutoTokenizer

        t0 = time.perf_counter()
        model = self._ensure_loaded()
        device = next(model.parameters()).device
        tok = AutoTokenizer.from_pretrained("gpt2")
        prompt = "\n".join(m.get("content", "") for m in messages)[-1024:]
        ids = tok.encode(prompt, add_special_tokens=False)
        if not ids:
            ids = [tok.eos_token_id or 0]
        idx = torch.tensor([ids[-model.cfg.block_size :]], dtype=torch.long, device=device)
        out = model.generate(
            idx,
            max_new_tokens=int(opts.get("max_tokens", 64)),
            temperature=float(opts.get("temperature", 0.8)),
            top_k=int(opts.get("top_k", 40)),
        )
        new_ids = out[0, idx.size(1) :].tolist()
        text = tok.decode(new_ids)
        return ProviderResponse(
            content=text,
            provider=self.name,
            model=self.checkpoint_path.name,
            input_tokens=len(ids),
            output_tokens=len(new_ids),
            latency_ms=(time.perf_counter() - t0) * 1000.0,
        )
