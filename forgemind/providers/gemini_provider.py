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

        system_parts = [m["content"] for m in messages if m.get("role") == "system"]
        user_turns = [m["content"] for m in messages if m.get("role") != "system"]
        prompt = "\n\n".join(user_turns)

        cfg = types.GenerateContentConfig(
            system_instruction="\n\n".join(system_parts) if system_parts else None,
            temperature=float(opts.get("temperature", 0.2)),
        )
        resp = client.models.generate_content(model=model, contents=prompt, config=cfg)
        text = resp.text or ""
        usage = getattr(resp, "usage_metadata", None)
        return ProviderResponse(
            content=text,
            provider=self.name,
            model=model,
            input_tokens=int(getattr(usage, "prompt_token_count", 0) or 0),
            output_tokens=int(getattr(usage, "candidates_token_count", 0) or 0),
            latency_ms=(time.perf_counter() - t0) * 1000.0,
        )
