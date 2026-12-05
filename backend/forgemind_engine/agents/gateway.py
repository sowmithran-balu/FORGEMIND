"""Provider-neutral model gateway with zero fake/simulated responses."""

from __future__ import annotations

import os
import re
from dataclasses import dataclass
from typing import Protocol

import httpx

from ..providers.provider_manager import ProviderManager
from ..security import SecretRedactor


class ModelProviderNotConfiguredError(RuntimeError):
    """Raised when a model call is attempted without real configured provider credentials/URL."""


class ModelBudgetExceededError(RuntimeError):
    """Raised when accumulated model spend exceeds BudgetLimits.max_model_cost_usd."""


@dataclass
class ModelRequest:
    provider: str  # "openai" | "anthropic" | "gemini" | "openai_compatible"
    model: str
    system_prompt: str
    user_prompt: str
    temperature: float = 0.1
    max_tokens: int = 1200


@dataclass
class ModelResponse:
    provider: str
    model: str
    content: str
    input_tokens: int
    output_tokens: int
    estimated_cost_usd: float


class ModelClientProtocol(Protocol):
    def complete(self, req: ModelRequest) -> ModelResponse: ...


def _extract_http_error(resp: httpx.Response) -> str:
    try:
        data = resp.json()
        if isinstance(data, dict):
            err = data.get("error")
            if isinstance(err, dict) and err.get("message"):
                return f"HTTP {resp.status_code}: {err['message']}"
            if isinstance(err, str):
                return f"HTTP {resp.status_code}: {err}"
    except Exception:
        pass
    return f"HTTP {resp.status_code}: {resp.text[:300]}"


class ProviderNeutralModelGateway:
    """Routes completions to real configured LLM providers; never simulates success."""

    def __init__(
        self, max_cost_usd: float = 2.0, provider_manager: ProviderManager | None = None
    ) -> None:
        self.max_cost_usd = max_cost_usd
        self.total_cost_usd = 0.0
        self._runtime_keys: dict[str, str] = {}
        self._runtime_urls: dict[str, str] = {}
        self.provider_manager = provider_manager or ProviderManager()

    def configure_runtime_provider(
        self, provider: str, api_key: str | None = None, base_url: str | None = None
    ) -> None:
        p = provider.lower()
        if api_key is not None:
            clean_key = api_key.strip()
            if clean_key:
                self._runtime_keys[p] = clean_key
            else:
                self._runtime_keys.pop(p, None)
        if base_url is not None:
            clean_url = base_url.strip()
            if clean_url:
                self._runtime_urls[p] = clean_url
            else:
                self._runtime_urls.pop(p, None)

    def _get_key(self, provider: str, env_var: str) -> str | None:
        return self._runtime_keys.get(provider) or os.environ.get(env_var)

    def _get_url(self, provider: str, env_var: str, default_url: str | None = None) -> str | None:
        return self._runtime_urls.get(provider) or os.environ.get(env_var) or default_url

    def available_providers(self) -> dict[str, bool]:
        ollama_status = self.probe_ollama()
        local_lora_available = self._has_local_lora_adapter()
        openai_ram_connected = self.provider_manager.openai_service.provider.is_connected()
        return {
            "openai": bool(openai_ram_connected or self._get_key("openai", "OPENAI_API_KEY")),
            "anthropic": bool(self._get_key("anthropic", "ANTHROPIC_API_KEY")),
            "gemini": bool(self._get_key("gemini", "GEMINI_API_KEY")),
            "openai_compatible": bool(self._get_url("openai_compatible", "FORGEMIND_LOCAL_MODEL_URL")),
            "ollama": ollama_status["reachable"],
            "local_instruct": local_lora_available,
        }

    def probe_ollama(self) -> dict[str, object]:
        import time

        base_url = self._get_url("ollama", "OLLAMA_BASE_URL", "http://127.0.0.1:11434") or "http://127.0.0.1:11434"
        now = time.monotonic()
        cached = getattr(self, "_ollama_probe_cache", None)
        if cached and cached[0] == base_url and (now - cached[1]) < 10.0:
            return cached[2]
        try:
            with httpx.Client(timeout=0.35) as client:
                r = client.get(f"{base_url.rstrip('/')}/api/tags")
                if r.status_code == 200:
                    models = [m.get("name", "") for m in (r.json().get("models") or []) if m.get("name")]
                    res: dict[str, object] = {"reachable": True, "base_url": base_url, "models": models, "error": None}
                else:
                    res = {"reachable": False, "base_url": base_url, "models": [], "error": f"HTTP {r.status_code}"}
        except Exception as exc:
            res = {"reachable": False, "base_url": base_url, "models": [], "error": str(exc)}
        self._ollama_probe_cache = (base_url, now, res)
        return res

    @staticmethod
    def _has_local_lora_adapter() -> bool:
        from pathlib import Path

        repo_root = Path(__file__).resolve().parents[3]
        adapter = repo_root / "lm-from-scratch" / "models" / "lora_antigravity"
        return (adapter / "adapter_config.json").exists()

    @staticmethod
    def _is_text_chat_gemini_model(short_name: str) -> bool:
        low = short_name.lower()
        if "gemini" not in low:
            return False
        excluded = ("-tts", "image", "audio", "embedding", "robotics", "computer-use", "deep-research")
        return not any(tag in low for tag in excluded)

    @staticmethod
    def _gemini_rank_key(short_name: str) -> tuple[int, int, str]:
        low = short_name.lower()
        gen = 0
        if "gemini-3.1" in low:
            gen = 5
        elif "gemini-3" in low:
            gen = 4
        elif "gemini-2.5" in low:
            gen = 3
        elif "gemini-2.0" in low:
            gen = 2
        elif "gemini-1.5" in low:
            gen = 1
        tier = 2 if "flash" in low and "lite" not in low else (1 if "pro" in low else 0)
        return (-gen, -tier, low)

    def list_gemini_models(self, api_key: str | None = None) -> list[str]:
        key = api_key or self._get_key("gemini", "GEMINI_API_KEY")
        if not key:
            return []
        try:
            with httpx.Client(timeout=15.0) as client:
                r = client.get(
                    "https://generativelanguage.googleapis.com/v1beta/models",
                    headers={"x-goog-api-key": key},
                )
                if r.status_code >= 400:
                    return []
                data = r.json()
            models: list[str] = []
            for m in data.get("models", []):
                methods = m.get("supportedGenerationMethods") or []
                name = str(m.get("name", ""))
                if "generateContent" in methods and name:
                    short = name.removeprefix("models/")
                    if self._is_text_chat_gemini_model(short):
                        models.append(short)
            models.sort(key=self._gemini_rank_key)
            return models
        except Exception:
            return []

    @staticmethod
    def _ranked_gemini_fallbacks(requested: str, error_body: str, available: list[str]) -> list[str]:
        candidates: list[str] = []
        # 1. Honor replacement model suggested directly in Google's 404 message
        suggested = re.findall(r"use\s+models/([A-Za-z0-9._-]+)", error_body, flags=re.IGNORECASE)
        for s in suggested:
            if s != requested and s not in candidates:
                candidates.append(s)

        # 2. Try curated newest-generation defaults + ranked ListModels output
        defaults = [
            "gemini-3-flash-preview",
            "gemini-3.1-pro-preview",
            "gemini-3.1-flash-lite-preview",
            "gemini-3-pro-preview",
            "gemini-2.5-flash",
            "gemini-2.5-pro",
            "gemini-2.0-flash",
        ]
        for cand in [*defaults, *available]:
            if cand != requested and cand not in candidates and ProviderNeutralModelGateway._is_text_chat_gemini_model(cand):
                candidates.append(cand)
        return candidates[:8]

    def complete(self, req: ModelRequest) -> ModelResponse:
        if self.total_cost_usd >= self.max_cost_usd:
            raise ModelBudgetExceededError(
                f"Model cost budget (${self.max_cost_usd:.2f}) exhausted."
            )

        safe_sys = SecretRedactor.redact(req.system_prompt)
        safe_user = SecretRedactor.redact(req.user_prompt)

        provider = req.provider.lower()
        if provider == "openai":
            resp = self._call_openai(req.model, safe_sys, safe_user, req.temperature, req.max_tokens)
        elif provider == "anthropic":
            resp = self._call_anthropic(req.model, safe_sys, safe_user, req.temperature, req.max_tokens)
        elif provider == "gemini":
            resp = self._call_gemini(req.model, safe_sys, safe_user, req.temperature, req.max_tokens)
        elif provider == "openai_compatible":
            resp = self._call_openai_compatible(req.model, safe_sys, safe_user, req.temperature, req.max_tokens)
        elif provider == "ollama":
            resp = self._call_ollama(req.model, safe_sys, safe_user, req.temperature, req.max_tokens)
        elif provider == "local_instruct":
            resp = self._call_local_instruct(req.model, safe_sys, safe_user, req.temperature, req.max_tokens)
        else:
            raise ModelProviderNotConfiguredError(f"Unsupported model provider '{req.provider}'.")

        self.total_cost_usd += resp.estimated_cost_usd
        return resp

    def _call_openai(
        self, model: str, sys_prompt: str, user_prompt: str, temperature: float, max_tokens: int
    ) -> ModelResponse:
        # Prefer RAM-only OpenAIProvider session (Responses API, gpt-4o-mini)
        if self.provider_manager.openai_service.provider.is_connected():
            res = self.provider_manager.openai_service.chat(
                messages=[{"role": "user", "content": user_prompt}],
                system_prompt=sys_prompt,
                temperature=temperature,
                max_output_tokens=max_tokens,
                require_token=False,
            )
            return ModelResponse(
                provider="openai",
                model=str(res.get("model") or model or "gpt-4o-mini"),
                content=str(res.get("content") or ""),
                input_tokens=int(res.get("input_tokens", 0) or 0),
                output_tokens=int(res.get("output_tokens", 0) or 0),
                estimated_cost_usd=float(res.get("estimated_cost_usd", 0.0) or 0.0),
            )

        api_key = self._get_key("openai", "OPENAI_API_KEY")
        if not api_key:
            raise ModelProviderNotConfiguredError(
                "OPENAI_API_KEY is not set; OpenAI GPT-4o Mini is Disconnected. Connect an API key in RAM to run completions."
            )
        base_url = (self._get_url("openai", "OPENAI_BASE_URL", "https://api.openai.com/v1") or "").rstrip("/")
        with httpx.Client(timeout=45.0) as client:
            r = client.post(
                f"{base_url}/chat/completions",
                headers={"Authorization": f"Bearer {api_key}"},
                json={
                    "model": model,
                    "temperature": temperature,
                    "max_tokens": max_tokens,
                    "messages": [
                        {"role": "system", "content": sys_prompt},
                        {"role": "user", "content": user_prompt},
                    ],
                },
            )
            if r.status_code >= 400:
                raise RuntimeError(SecretRedactor.redact(_extract_http_error(r)))
            data = r.json()
        usage = data.get("usage") or {}
        in_tok = int(usage.get("prompt_tokens", 0))
        out_tok = int(usage.get("completion_tokens", 0))
        return ModelResponse(
            provider="openai",
            model=model,
            content=data["choices"][0]["message"]["content"],
            input_tokens=in_tok,
            output_tokens=out_tok,
            estimated_cost_usd=round((in_tok * 0.000003) + (out_tok * 0.000015), 6),
        )

    def _call_anthropic(
        self, model: str, sys_prompt: str, user_prompt: str, temperature: float, max_tokens: int
    ) -> ModelResponse:
        api_key = self._get_key("anthropic", "ANTHROPIC_API_KEY")
        if not api_key:
            raise ModelProviderNotConfiguredError(
                "ANTHROPIC_API_KEY is not set; configure Anthropic key to run completions."
            )
        with httpx.Client(timeout=45.0) as client:
            r = client.post(
                "https://api.anthropic.com/v1/messages",
                headers={
                    "x-api-key": api_key,
                    "anthropic-version": "2023-06-01",
                },
                json={
                    "model": model,
                    "system": sys_prompt,
                    "max_tokens": max_tokens,
                    "temperature": temperature,
                    "messages": [{"role": "user", "content": user_prompt}],
                },
            )
            if r.status_code >= 400:
                raise RuntimeError(SecretRedactor.redact(_extract_http_error(r)))
            data = r.json()
        usage = data.get("usage") or {}
        in_tok = int(usage.get("input_tokens", 0))
        out_tok = int(usage.get("output_tokens", 0))
        text_parts = [b.get("text", "") for b in data.get("content", []) if b.get("type") == "text"]
        return ModelResponse(
            provider="anthropic",
            model=model,
            content="\n".join(text_parts),
            input_tokens=in_tok,
            output_tokens=out_tok,
            estimated_cost_usd=round((in_tok * 0.000003) + (out_tok * 0.000015), 6),
        )

    def _post_gemini_generate(
        self, api_key: str, model: str, sys_prompt: str, user_prompt: str, temperature: float, max_tokens: int
    ) -> httpx.Response:
        clean_model = model.removeprefix("models/")
        url = f"https://generativelanguage.googleapis.com/v1beta/models/{clean_model}:generateContent"
        with httpx.Client(timeout=45.0) as client:
            return client.post(
                url,
                headers={"x-goog-api-key": api_key},
                json={
                    "systemInstruction": {"parts": [{"text": sys_prompt}]},
                    "contents": [{"role": "user", "parts": [{"text": user_prompt}]}],
                    "generationConfig": {"temperature": temperature, "maxOutputTokens": max_tokens},
                },
            )

    def _call_gemini(
        self, model: str, sys_prompt: str, user_prompt: str, temperature: float, max_tokens: int
    ) -> ModelResponse:
        api_key = self._get_key("gemini", "GEMINI_API_KEY")
        if not api_key:
            raise ModelProviderNotConfiguredError(
                "GEMINI_API_KEY is not set; configure Gemini key to run completions."
            )

        active_model = model.removeprefix("models/")
        r = self._post_gemini_generate(api_key, active_model, sys_prompt, user_prompt, temperature, max_tokens)

        if r.status_code == 404:
            available = self.list_gemini_models(api_key)
            fallbacks = self._ranked_gemini_fallbacks(active_model, _extract_http_error(r), available)
            for cand in fallbacks:
                r = self._post_gemini_generate(api_key, cand, sys_prompt, user_prompt, temperature, max_tokens)
                if r.status_code != 404:
                    active_model = cand
                    break

        if r.status_code >= 400:
            raise RuntimeError(SecretRedactor.redact(_extract_http_error(r)))

        data = r.json()
        cand = (data.get("candidates") or [{}])[0]
        parts = ((cand.get("content") or {}).get("parts")) or []
        text = "\n".join(p.get("text", "") for p in parts)
        meta = data.get("usageMetadata") or {}
        in_tok = int(meta.get("promptTokenCount", 0))
        out_tok = int(meta.get("candidatesTokenCount", 0))
        return ModelResponse(
            provider="gemini",
            model=active_model,
            content=text,
            input_tokens=in_tok,
            output_tokens=out_tok,
            estimated_cost_usd=round((in_tok * 0.000001) + (out_tok * 0.000005), 6),
        )

    def _call_openai_compatible(
        self, model: str, sys_prompt: str, user_prompt: str, temperature: float, max_tokens: int
    ) -> ModelResponse:
        base_url = self._get_url("openai_compatible", "FORGEMIND_LOCAL_MODEL_URL")
        if not base_url:
            raise ModelProviderNotConfiguredError(
                "FORGEMIND_LOCAL_MODEL_URL is not set; configure local model URL (e.g. http://localhost:11434/v1)."
            )
        with httpx.Client(timeout=60.0) as client:
            r = client.post(
                f"{base_url.rstrip('/')}/chat/completions",
                json={
                    "model": model,
                    "temperature": temperature,
                    "max_tokens": max_tokens,
                    "messages": [
                        {"role": "system", "content": sys_prompt},
                        {"role": "user", "content": user_prompt},
                    ],
                },
            )
            if r.status_code >= 400:
                raise RuntimeError(SecretRedactor.redact(_extract_http_error(r)))
            data = r.json()
        return ModelResponse(
            provider="openai_compatible",
            model=model,
            content=data["choices"][0]["message"]["content"],
            input_tokens=0,
            output_tokens=0,
            estimated_cost_usd=0.0,
        )

    def _call_ollama(
        self, model: str, sys_prompt: str, user_prompt: str, temperature: float, max_tokens: int
    ) -> ModelResponse:
        base_url = self._get_url("ollama", "OLLAMA_BASE_URL", "http://localhost:11434") or "http://localhost:11434"
        target_model = model or os.environ.get("OLLAMA_MODEL", "qwen3:4b")
        try:
            with httpx.Client(timeout=90.0) as client:
                r = client.post(
                    f"{base_url.rstrip('/')}/api/chat",
                    json={
                        "model": target_model,
                        "stream": False,
                        "options": {"temperature": temperature, "num_predict": max_tokens},
                        "messages": [
                            {"role": "system", "content": sys_prompt},
                            {"role": "user", "content": user_prompt},
                        ],
                    },
                )
        except httpx.RequestError as exc:
            raise ModelProviderNotConfiguredError(
                f"Ollama is unreachable at {base_url} ({exc}). Start Ollama or configure another provider."
            ) from exc
        if r.status_code >= 400:
            raise RuntimeError(SecretRedactor.redact(_extract_http_error(r)))
        data = r.json()
        msg = (data.get("message") or {}).get("content", "")
        return ModelResponse(
            provider="ollama",
            model=target_model,
            content=msg,
            input_tokens=int(data.get("prompt_eval_count", 0) or 0),
            output_tokens=int(data.get("eval_count", 0) or 0),
            estimated_cost_usd=0.0,
        )

    def _call_local_instruct(
        self, model: str, sys_prompt: str, user_prompt: str, temperature: float, max_tokens: int
    ) -> ModelResponse:
        from pathlib import Path

        repo_root = Path(__file__).resolve().parents[3]
        adapter_dir = repo_root / "lm-from-scratch" / "models" / "lora_antigravity"
        if not (adapter_dir / "adapter_config.json").exists():
            raise ModelProviderNotConfiguredError(
                f"Local LoRA adapter not found at {adapter_dir}."
            )
        try:
            from forgemind.providers.local_instruct_provider import LocalInstructProvider
        except Exception as exc:
            raise ModelProviderNotConfiguredError(
                f"LocalInstructProvider dependencies missing in backend venv ({exc})."
            ) from exc

        if not hasattr(self, "_local_instruct_instance") or self._local_instruct_instance is None:
            self._local_instruct_instance = LocalInstructProvider(
                base_model=model or "Qwen/Qwen2.5-Coder-0.5B-Instruct",
                adapter_dir=adapter_dir,
            )
        resp = self._local_instruct_instance.generate(
            messages=[
                {"role": "system", "content": sys_prompt},
                {"role": "user", "content": user_prompt},
            ],
            temperature=temperature,
            max_tokens=min(max_tokens, 1024),
        )
        return ModelResponse(
            provider="local_instruct",
            model=resp.model,
            content=resp.text,
            input_tokens=int(resp.tokens_used),
            output_tokens=0,
            estimated_cost_usd=0.0,
        )
