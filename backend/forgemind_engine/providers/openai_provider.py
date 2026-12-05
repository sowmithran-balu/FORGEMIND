"""OpenAI GPT-4o Mini provider built on the official OpenAI SDK Responses API."""

from __future__ import annotations

import threading
from typing import Any, Callable, Iterator, Protocol

import httpx
import openai

from .credential_manager import CredentialSessionError, RamCredentialManager
from .schemas import ModelProviderInfo


class OpenAIProviderError(RuntimeError):
    """Sanitized OpenAI provider error carrying explicit classification."""

    def __init__(self, code: str, message: str, status_code: int = 502) -> None:
        super().__init__(message)
        self.code = code
        self.status_code = status_code


class ModelProvider(Protocol):
    """Common provider interface registered in the FORGEMIND Model Gateway."""

    provider_name: str
    model_id: str

    def is_connected(self) -> bool: ...
    def validate_connection(self) -> dict[str, Any]: ...
    def generate_response(self, messages: list[dict[str, str]], **opts: Any) -> dict[str, Any]: ...
    def generate_stream(self, messages: list[dict[str, str]], **opts: Any) -> Iterator[dict[str, Any]]: ...
    def get_model_info(self) -> ModelProviderInfo: ...
    def disconnect(self) -> bool: ...


class OpenAIProvider:
    """GPT-4o Mini provider using official OpenAI Responses API & RAM-only credentials."""

    provider_name = "openai"
    model_id = "gpt-4o-mini"

    def __init__(
        self,
        credential_manager: RamCredentialManager,
        *,
        connect_timeout: float = 8.0,
        request_timeout: float = 45.0,
        max_retries: int = 2,
        default_max_output_tokens: int = 1200,
        client_factory: Callable[..., Any] | None = None,
    ) -> None:
        self.credentials = credential_manager
        self.connect_timeout = connect_timeout
        self.request_timeout = request_timeout
        self.max_retries = max_retries
        self.default_max_output_tokens = default_max_output_tokens
        self._client_factory = client_factory
        self._lock = threading.RLock()
        self._model_available = False
        self._active_generations: dict[str, threading.Event] = {}

    def _build_client(self, api_key: str) -> Any:
        timeout = httpx.Timeout(self.request_timeout, connect=self.connect_timeout)
        if self._client_factory is not None:
            return self._client_factory(
                api_key=api_key,
                timeout=timeout,
                max_retries=self.max_retries,
            )
        return openai.OpenAI(
            api_key=api_key,
            timeout=timeout,
            max_retries=self.max_retries,
        )

    def _classify_error(self, exc: Exception) -> OpenAIProviderError:
        raw = self.credentials.redact(str(exc))
        low = raw.lower()
        if isinstance(exc, CredentialSessionError):
            return OpenAIProviderError("session_invalid", raw, status_code=401)
        if isinstance(exc, openai.AuthenticationError) or "invalid_api_key" in low or "incorrect api key" in low:
            return OpenAIProviderError("invalid_api_key", "OpenAI rejected the API key.", status_code=401)
        if isinstance(exc, openai.RateLimitError):
            if "quota" in low or "insufficient_quota" in low or "billing" in low:
                return OpenAIProviderError(
                    "insufficient_quota",
                    "OpenAI account has insufficient credits or exceeded billing quota.",
                    status_code=402,
                )
            return OpenAIProviderError("rate_limit", "OpenAI rate limit reached; retry shortly.", status_code=429)
        if isinstance(exc, openai.APITimeoutError):
            return OpenAIProviderError("timeout", "OpenAI request timed out.", status_code=504)
        if isinstance(exc, openai.APIConnectionError):
            return OpenAIProviderError("network_error", "Network connection to OpenAI failed.", status_code=503)
        if isinstance(exc, openai.NotFoundError):
            return OpenAIProviderError("model_unavailable", f"Model {self.model_id} is unavailable.", status_code=404)
        if isinstance(exc, openai.APIStatusError):
            return OpenAIProviderError("api_error", f"OpenAI API returned HTTP {exc.status_code}.", status_code=502)
        return OpenAIProviderError("provider_error", raw or "OpenAI provider request failed.", status_code=502)

    @staticmethod
    def _to_responses_input(messages: list[dict[str, str]], system_prompt: str | None = None) -> tuple[str | None, list[dict[str, Any]]]:
        instructions = system_prompt
        items: list[dict[str, Any]] = []
        for msg in messages:
            role = str(msg.get("role") or "user")
            content = str(msg.get("content") or "")
            if role == "system":
                instructions = f"{instructions}\n\n{content}".strip() if instructions else content
                continue
            items.append({"role": role if role in ("user", "assistant") else "user", "content": content})
        if not items:
            items.append({"role": "user", "content": "Hello"})
        return instructions, items

    @staticmethod
    def _extract_response_text(resp: Any) -> str:
        text = getattr(resp, "output_text", None)
        if isinstance(text, str) and text:
            return text
        out_parts: list[str] = []
        for item in getattr(resp, "output", None) or []:
            for content in getattr(item, "content", None) or []:
                t = getattr(content, "text", None)
                if t:
                    out_parts.append(str(t))
        return "\n".join(out_parts).strip()

    @staticmethod
    def _extract_usage(resp: Any) -> tuple[int, int]:
        usage = getattr(resp, "usage", None)
        if not usage:
            return 0, 0
        return int(getattr(usage, "input_tokens", 0) or 0), int(getattr(usage, "output_tokens", 0) or 0)

    def validate_key_remote(self, candidate_api_key: str, cancel_event: threading.Event | None = None) -> dict[str, Any]:
        """Perform a minimal live Responses API probe using the supplied key without saving it yet."""
        if not candidate_api_key or not candidate_api_key.strip().startswith("sk-"):
            raise OpenAIProviderError("invalid_format", "OpenAI API key must start with 'sk-'.", status_code=400)
        if cancel_event and cancel_event.is_set():
            raise OpenAIProviderError("cancelled", "Connection validation was cancelled.", status_code=499)

        client = self._build_client(candidate_api_key.strip())
        try:
            resp = client.responses.create(
                model=self.model_id,
                input="Reply with OK.",
                max_output_tokens=16,
            )
            if cancel_event and cancel_event.is_set():
                raise OpenAIProviderError("cancelled", "Connection validation was cancelled.", status_code=499)
            return {
                "valid": True,
                "model": getattr(resp, "model", self.model_id) or self.model_id,
                "response_id": getattr(resp, "id", None),
            }
        except OpenAIProviderError:
            raise
        except Exception as exc:
            raise self._classify_error(exc) from exc
        finally:
            try:
                client.close()
            except Exception:
                pass

    def connect(
        self,
        api_key: str,
        *,
        idle_ttl_seconds: int = 1800,
        cancel_event: threading.Event | None = None,
    ) -> dict[str, Any]:
        validation = self.validate_key_remote(api_key, cancel_event=cancel_event)
        if cancel_event and cancel_event.is_set():
            raise OpenAIProviderError("cancelled", "Connection cancelled prior to session activation.", status_code=499)
        session_id, session_token, expires_at = self.credentials.store(
            api_key, idle_ttl_seconds=idle_ttl_seconds
        )
        with self._lock:
            self._model_available = True
        return {
            "session_id": session_id,
            "session_token": session_token,
            "expires_at": expires_at,
            "model": validation["model"],
        }

    def validate_connection(self, *, session_token: str | None = None, require_token: bool = False) -> dict[str, Any]:
        key = self.credentials.get_key_for_internal_use(session_token=session_token, require_token=require_token)
        try:
            res = self.validate_key_remote(key)
            with self._lock:
                self._model_available = True
            return res
        except Exception:
            with self._lock:
                self._model_available = False
            raise

    def is_connected(self) -> bool:
        return self.credentials.is_connected()

    def get_model_info(self) -> ModelProviderInfo:
        meta = self.credentials.get_metadata()
        connected = bool(meta["connected"])
        return ModelProviderInfo(
            provider=self.provider_name,
            model=self.model_id,
            provider_type="Cloud AI",
            connected=connected,
            supports_streaming=True,
            supports_responses_api=True,
            credential_storage="Python backend RAM only",
            details={
                "model_available": self._model_available if connected else False,
                "session_id": meta["session_id"],
                "expires_at": meta["expires_at"],
            },
        )

    def generate_response(
        self,
        messages: list[dict[str, str]],
        *,
        system_prompt: str | None = None,
        temperature: float = 0.2,
        max_output_tokens: int | None = None,
        session_token: str | None = None,
        require_token: bool = False,
        generation_id: str | None = None,
    ) -> dict[str, Any]:
        key = self.credentials.get_key_for_internal_use(session_token=session_token, require_token=require_token)
        cancel_ev = threading.Event()
        if generation_id:
            with self._lock:
                self._active_generations[generation_id] = cancel_ev

        client = self._build_client(key)
        instructions, input_items = self._to_responses_input(messages, system_prompt)
        try:
            if cancel_ev.is_set() or not self.is_connected():
                raise OpenAIProviderError("disconnected", "Provider disconnected before request dispatch.", status_code=401)
            kwargs: dict[str, Any] = {
                "model": self.model_id,
                "input": input_items,
                "temperature": temperature,
                "max_output_tokens": max_output_tokens or self.default_max_output_tokens,
            }
            if instructions:
                kwargs["instructions"] = instructions
            resp = client.responses.create(**kwargs)
            if cancel_ev.is_set() or not self.is_connected():
                raise OpenAIProviderError("disconnected", "Provider disconnected during generation.", status_code=499)
            text = self.credentials.redact(self._extract_response_text(resp))
            in_tok, out_tok = self._extract_usage(resp)
            return {
                "provider": self.provider_name,
                "model": getattr(resp, "model", self.model_id) or self.model_id,
                "content": text,
                "input_tokens": in_tok,
                "output_tokens": out_tok,
                "estimated_cost_usd": round((in_tok * 0.00000015) + (out_tok * 0.0000006), 6),
            }
        except OpenAIProviderError:
            raise
        except Exception as exc:
            raise self._classify_error(exc) from exc
        finally:
            if generation_id:
                with self._lock:
                    self._active_generations.pop(generation_id, None)
            try:
                client.close()
            except Exception:
                pass

    def generate_stream(
        self,
        messages: list[dict[str, str]],
        *,
        system_prompt: str | None = None,
        temperature: float = 0.2,
        max_output_tokens: int | None = None,
        session_token: str | None = None,
        require_token: bool = False,
        generation_id: str | None = None,
    ) -> Iterator[dict[str, Any]]:
        key = self.credentials.get_key_for_internal_use(session_token=session_token, require_token=require_token)
        cancel_ev = threading.Event()
        if generation_id:
            with self._lock:
                self._active_generations[generation_id] = cancel_ev

        client = self._build_client(key)
        instructions, input_items = self._to_responses_input(messages, system_prompt)
        try:
            kwargs: dict[str, Any] = {
                "model": self.model_id,
                "input": input_items,
                "temperature": temperature,
                "max_output_tokens": max_output_tokens or self.default_max_output_tokens,
                "stream": True,
            }
            if instructions:
                kwargs["instructions"] = instructions

            stream = client.responses.create(**kwargs)
            full_parts: list[str] = []
            in_tok = 0
            out_tok = 0

            for event in stream:
                if cancel_ev.is_set() or not self.is_connected():
                    yield {"type": "error", "code": "disconnected", "message": "Stream aborted due to disconnect or cancellation."}
                    return
                ev_type = getattr(event, "type", "")
                if ev_type == "response.output_text.delta":
                    delta = self.credentials.redact(str(getattr(event, "delta", "") or ""))
                    if delta:
                        full_parts.append(delta)
                        yield {"type": "delta", "delta": delta}
                elif ev_type == "response.completed":
                    resp_obj = getattr(event, "response", None)
                    if resp_obj is not None:
                        in_tok, out_tok = self._extract_usage(resp_obj)
                        if not full_parts:
                            fallback_txt = self.credentials.redact(self._extract_response_text(resp_obj))
                            if fallback_txt:
                                full_parts.append(fallback_txt)
                                yield {"type": "delta", "delta": fallback_txt}

            yield {
                "type": "done",
                "provider": self.provider_name,
                "model": self.model_id,
                "content": "".join(full_parts),
                "input_tokens": in_tok,
                "output_tokens": out_tok,
            }
        except OpenAIProviderError as exc:
            yield {"type": "error", "code": exc.code, "message": str(exc)}
        except Exception as exc:
            classified = self._classify_error(exc)
            yield {"type": "error", "code": classified.code, "message": str(classified)}
        finally:
            if generation_id:
                with self._lock:
                    self._active_generations.pop(generation_id, None)
            try:
                client.close()
            except Exception:
                pass

    def cancel_active_generations(self) -> int:
        with self._lock:
            count = len(self._active_generations)
            for ev in self._active_generations.values():
                ev.set()
            return count

    def disconnect(self) -> bool:
        self.cancel_active_generations()
        with self._lock:
            self._model_available = False
        return self.credentials.clear()
