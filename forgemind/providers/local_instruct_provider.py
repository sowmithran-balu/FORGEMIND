"""Local Qwen2.5-Coder LoRA Instruct provider for FORGEMIND hybrid intelligence stack."""

from __future__ import annotations

import time
from pathlib import Path
from typing import Any

from .base import LLMProvider, ProviderResponse


class LocalInstructProvider(LLMProvider):
    """Runs Qwen2.5-Coder-0.5B-Instruct with optional fine-tuned FORGEMIND LoRA adapter."""

    name = "local_instruct"

    def __init__(
        self,
        base_model: str = "Qwen/Qwen2.5-Coder-0.5B-Instruct",
        adapter_dir: str | Path = "lm-from-scratch/models/lora_antigravity",
    ) -> None:
        self.base_model = base_model
        p = Path(adapter_dir)
        if not p.is_absolute() and not p.exists():
            repo_candidate = Path(__file__).resolve().parents[2] / p
            if repo_candidate.exists():
                p = repo_candidate
        self.adapter_dir = p
        self._model = None
        self._tok = None

    def _ensure_loaded(self) -> tuple[Any, Any]:
        if self._model is not None and self._tok is not None:
            return self._model, self._tok
        if not self.adapter_dir.exists():
            raise FileNotFoundError(f"LoRA adapter directory not found: {self.adapter_dir}")

        import torch
        from peft import PeftModel
        from transformers import AutoModelForCausalLM, AutoTokenizer

        device = "cuda" if torch.cuda.is_available() else "cpu"
        dtype = torch.bfloat16 if device == "cuda" else torch.float32
        try:
            tok = AutoTokenizer.from_pretrained(str(self.adapter_dir), local_files_only=True)
        except Exception:
            tok = AutoTokenizer.from_pretrained(self.base_model)
        try:
            base = AutoModelForCausalLM.from_pretrained(self.base_model, dtype=dtype, local_files_only=True)
        except Exception:
            base = AutoModelForCausalLM.from_pretrained(self.base_model, dtype=dtype)
        model = PeftModel.from_pretrained(base, str(self.adapter_dir)).to(device)
        model.eval()
        self._model, self._tok = model, tok
        return model, tok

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
        prompt_ids = tok.apply_chat_template(messages, tokenize=True, add_generation_prompt=True)
        ids_list = list(prompt_ids["input_ids"]) if hasattr(prompt_ids, "get") else list(prompt_ids)
        inp = torch.tensor([ids_list[-1024:]], dtype=torch.long, device=device)

        with torch.no_grad():
            out = model.generate(
                input_ids=inp,
                max_new_tokens=int(opts.get("max_tokens", 256)),
                do_sample=float(opts.get("temperature", 0.3)) > 0,
                temperature=max(0.05, float(opts.get("temperature", 0.3))),
                pad_token_id=tok.eos_token_id,
            )
        gen_ids = out[0][inp.shape[1] :].tolist()
        text = str(tok.decode(gen_ids, skip_special_tokens=True)).strip()
        return ProviderResponse(
            content=text,
            provider=self.name,
            model=f"{self.base_model}+lora",
            input_tokens=int(inp.shape[1]),
            output_tokens=len(gen_ids),
            latency_ms=(time.perf_counter() - t0) * 1000.0,
        )
