"""Gemini API provider using the google-genai SDK with env-based key management."""

from __future__ import annotations

import os
import time
from typing import Any

from .base import LLMProvider, ProviderResponse


class GeminiProvider(LLMProvider):
    """Calls Gemini models via google.genai SDK using GEMINI_API_KEY from environment."""

    name = "gemini"

    def __init__(self, model: str = "gemini-3-flash-preview", api_key_env: str = "GEMINI_API_KEY") -> None:
        self.default_model = model
        self.api_key_env = api_key_env

    def generate(
        self,
        messages: list[dict[str, str]],
        tools: list[dict[str, Any]] | None = None,
        **opts: Any,
    ) -> ProviderResponse:
        api_key = os.environ.get(self.api_key_env, "").strip()
        if not api_key:
            raise RuntimeError(f"Environment variable '{self.api_key_env}' is not set.")

        from google import genai  # type: ignore[import-untyped]
        from google.genai import types  # type: ignore[import-untyped]

        t0 = time.perf_counter()
        client = genai.Client(api_key=api_key)
        model = str(opts.get("model") or self.default_model)

        system_parts = [m.get("content", "") for m in messages if m.get("role") == "system" and m.get("content")]
        non_system = [m for m in messages if m.get("role") != "system"]
        if len(non_system) == 1 and non_system[0].get("role", "user") == "user":
            prompt = non_system[0].get("content", "")
        else:
            prompt = "\n\n".join(
                f"{str(m.get('role', 'user')).upper()}: {m.get('content', '')}"
                for m in non_system
            )

        cfg = types.GenerateContentConfig(
            system_instruction="\n\n".join(system_parts) if system_parts else None,
            temperature=float(opts.get("temperature", 0.2)),
        )
        resp = client.models.generate_content(model=model, contents=prompt, config=cfg)
        try:
            text = resp.text or ""
        except ValueError:
            candidates = getattr(resp, "candidates", None) or []
            parts_text: list[str] = []
            for cand in candidates:
                content = getattr(cand, "content", None)
                for part in getattr(content, "parts", None) or []:
                    part_text = getattr(part, "text", None)
                    if part_text:
                        parts_text.append(str(part_text))
            text = "\n".join(parts_text)
        usage = getattr(resp, "usage_metadata", None)
        return ProviderResponse(
            content=text,
            provider=self.name,
            model=model,
            input_tokens=int(getattr(usage, "prompt_token_count", 0) or 0),
            output_tokens=int(getattr(usage, "candidates_token_count", 0) or 0),
            latency_ms=(time.perf_counter() - t0) * 1000.0,
        )
