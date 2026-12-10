"""Local ForgemindGPT checkpoint provider."""

from __future__ import annotations

import importlib.util
import sys
import time
from pathlib import Path
from typing import Any

from .base import LLMProvider, ProviderResponse


class LocalGPTProvider(LLMProvider):
    """Loads a local ForgemindGPT checkpoint from models/checkpoints/ for offline generation."""

    name = "local_gpt"

    def __init__(self, checkpoint_path: str | Path) -> None:
        p = Path(checkpoint_path)
        if not p.is_absolute() and not p.exists():
            repo_candidate = Path(__file__).resolve().parents[2] / p
            if repo_candidate.exists():
                p = repo_candidate
        self.checkpoint_path = p
        self._model = None
        self._tok = None

    @staticmethod
    def _load_forgemind_gpt_module() -> Any:
        mod_name = "_forgemind_lm_gpt"
        if mod_name in sys.modules:
            return sys.modules[mod_name]
        pkg_dir = Path(__file__).resolve().parents[2] / "lm-from-scratch" / "models" / "forgemind_gpt"
        init_path = pkg_dir / "__init__.py"
        spec = importlib.util.spec_from_file_location(
            mod_name,
            str(init_path),
            submodule_search_locations=[str(pkg_dir)],
        )
        if spec is None or spec.loader is None:
            raise ImportError(f"Could not load forgemind_gpt package from {pkg_dir}")
        module = importlib.util.module_from_spec(spec)
        sys.modules[mod_name] = module
        spec.loader.exec_module(module)
        return module

    def _ensure_loaded(self) -> tuple[Any, Any]:
        if self._model is not None and self._tok is not None:
            return self._model, self._tok
        if not self.checkpoint_path.exists():
            raise FileNotFoundError(f"LocalGPT checkpoint not found: {self.checkpoint_path}")

        import torch
        from transformers import AutoTokenizer

        gpt_pkg = self._load_forgemind_gpt_module()
        device = "cuda" if torch.cuda.is_available() else "cpu"
        model = gpt_pkg.load_checkpoint(self.checkpoint_path, map_location=device)
        model.eval()
        self._model = model
        if self._tok is None:
            self._tok = AutoTokenizer.from_pretrained("gpt2")
        return self._model, self._tok

    def generate(
        self,
        messages: list[dict[str, str]],
        tools: list[dict[str, Any]] | None = None,
        **opts: Any,
    ) -> ProviderResponse:
        import torch

        t0 = time.perf_counter()
        model, tok = self._ensure_loaded()
        device = next(model.parameters()).device
        prompt = "\n".join(m.get("content", "") for m in messages)[-1024:]
        ids = tok.encode(prompt, add_special_tokens=False)
        if not ids:
            ids = [tok.eos_token_id or 0]
        clipped_ids = ids[-model.cfg.block_size :]
        idx = torch.tensor([clipped_ids], dtype=torch.long, device=device)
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
            input_tokens=int(idx.size(1)),
            output_tokens=len(new_ids),
            latency_ms=(time.perf_counter() - t0) * 1000.0,
        )
