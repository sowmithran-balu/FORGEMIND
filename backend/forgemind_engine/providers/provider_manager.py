"""ModelProvider registry unifying OllamaProvider and RAM-only OpenAIProvider."""

from __future__ import annotations

import os
from typing import Any, Iterator

import httpx

from .connection_service import OpenAIConnectionService
from .schemas import ModelProviderInfo


class OllamaProvider:
    """Local Ollama provider implementing the unified ModelProvider interface."""

    provider_name = "ollama"

    def __init__(self, base_url: str | None = None, model: str | None = None) -> None:
        self.base_url = (base_url or os.environ.get("OLLAMA_BASE_URL") or "http://127.0.0.1:11434").rstrip("/")
        self.model_id = model or os.environ.get("OLLAMA_MODEL", "qwen3:4b")

    def is_connected(self) -> bool:
        return bool(self.validate_connection().get("valid"))

    def validate_connection(self) -> dict[str, Any]:
        try:
            with httpx.Client(timeout=0.35) as client:
                r = client.get(f"{self.base_url}/api/tags")
                if r.status_code == 200:
                    models = [m.get("name", "") for m in (r.json().get("models") or []) if m.get("name")]
                    return {"valid": True, "models": models}
                return {"valid": False, "models": [], "error": f"HTTP {r.status_code}"}
        except Exception as exc:
            return {"valid": False, "models": [], "error": str(exc)}

    def generate_response(self, messages: list[dict[str, str]], **opts: Any) -> dict[str, Any]:
        with httpx.Client(timeout=90.0) as client:
            r = client.post(
                f"{self.base_url}/api/chat",
                json={
                    "model": opts.get("model") or self.model_id,
                    "stream": False,
                    "messages": messages,
                },
            )
            r.raise_for_status()
            data = r.json()
        return {
            "provider": self.provider_name,
            "model": opts.get("model") or self.model_id,
            "content": (data.get("message") or {}).get("content", ""),
            "input_tokens": int(data.get("prompt_eval_count", 0) or 0),
            "output_tokens": int(data.get("eval_count", 0) or 0),
        }

    def generate_stream(self, messages: list[dict[str, str]], **opts: Any) -> Iterator[dict[str, Any]]:
        res = self.generate_response(messages, **opts)
        yield {"type": "delta", "delta": res["content"]}
        yield {"type": "done", **res}

    def get_model_info(self) -> ModelProviderInfo:
        val = self.validate_connection()
        return ModelProviderInfo(
            provider=self.provider_name,
            model=self.model_id,
            provider_type="Local AI",
            connected=bool(val.get("valid")),
            supports_streaming=True,
            supports_responses_api=False,
            credential_storage="None required (local)",
            details=val,
        )

    def disconnect(self) -> bool:
        return True


class ProviderManager:
    """Registry holding OpenAIProvider (RAM-only) and OllamaProvider cleanly."""

    def __init__(self, openai_service: OpenAIConnectionService | None = None) -> None:
        self.openai_service = openai_service or OpenAIConnectionService()
        self.ollama_provider = OllamaProvider()
        self.providers: dict[str, Any] = {
            "openai": self.openai_service.provider,
            "ollama": self.ollama_provider,
        }

    def list_providers(self) -> list[dict[str, Any]]:
        return [p.get_model_info().model_dump() for p in self.providers.values()]
