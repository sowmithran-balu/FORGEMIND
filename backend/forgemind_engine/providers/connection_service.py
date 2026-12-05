"""Connection lifecycle, rate-limiting, pending validation cancellation, and status service."""

from __future__ import annotations

import secrets
import threading
import time
from collections import deque
from typing import Any, Iterator

from .credential_manager import RamCredentialManager
from .openai_provider import OpenAIProvider, OpenAIProviderError
from .schemas import OpenAIConnectResponse, OpenAIDisconnectResponse, ProviderConnectionStatus


class RateLimitExceededError(RuntimeError):
    """Raised when local provider endpoints exceed per-minute request budget."""


class OpenAIConnectionService:
    """Manages RAM-only OpenAI GPT-4o Mini sessions, pending cancellations, and rate limits."""

    def __init__(
        self,
        *,
        idle_ttl_seconds: int = 1800,
        max_requests_per_minute: int = 60,
        openai_provider: OpenAIProvider | None = None,
    ) -> None:
        if openai_provider is not None:
            self.credentials = openai_provider.credentials
            self.provider = openai_provider
        else:
            self.credentials = RamCredentialManager(default_idle_ttl_seconds=idle_ttl_seconds)
            self.provider = OpenAIProvider(self.credentials)
        self._lock = threading.RLock()
        self._pending_attempts: dict[str, threading.Event] = {}
        self._state_label: str = "Disconnected"
        self._last_error: str | None = None
        self._rate_window: deque[float] = deque(maxlen=256)
        self._max_rpm = max_requests_per_minute

    def enforce_rate_limit(self) -> None:
        now = time.monotonic()
        with self._lock:
            while self._rate_window and (now - self._rate_window[0]) > 60.0:
                self._rate_window.popleft()
            if len(self._rate_window) >= self._max_rpm:
                raise RateLimitExceededError("Rate limit exceeded on OpenAI provider endpoints.")
            self._rate_window.append(now)

    def connect(
        self,
        api_key: str,
        *,
        attempt_id: str | None = None,
        idle_ttl_seconds: int = 1800,
    ) -> OpenAIConnectResponse:
        self.enforce_rate_limit()
        aid = attempt_id or f"att-{secrets.token_hex(6)}"
        cancel_ev = threading.Event()
        with self._lock:
            self._pending_attempts[aid] = cancel_ev
            self._state_label = "Connecting"
            self._last_error = None
        try:
            res = self.provider.connect(
                api_key,
                idle_ttl_seconds=idle_ttl_seconds,
                cancel_event=cancel_ev,
            )
            with self._lock:
                # Double-check cancellation wasn't triggered right at completion boundary
                if cancel_ev.is_set():
                    self.provider.disconnect()
                    self._state_label = "Disconnected"
                    raise OpenAIProviderError("cancelled", "Connection attempt was cancelled.", status_code=499)
                self._state_label = "Connected"
                self._last_error = None
            return OpenAIConnectResponse(
                provider="openai",
                model=res["model"],
                provider_type="Cloud AI",
                connected=True,
                status="Connected",
                credential_storage="Python backend RAM only",
                model_available=True,
                session_id=res["session_id"],
                session_token=res["session_token"],
                expires_at=res["expires_at"],
                idle_ttl_seconds=idle_ttl_seconds,
            )
        except Exception as exc:
            msg = self.credentials.redact(str(exc))
            with self._lock:
                self._state_label = "Connected" if self.provider.is_connected() else "Disconnected"
                self._last_error = msg
            if isinstance(exc, OpenAIProviderError):
                raise
            raise OpenAIProviderError("connect_failed", msg, status_code=502) from exc
        finally:
            with self._lock:
                self._pending_attempts.pop(aid, None)

    def cancel(self, *, attempt_id: str | None = None) -> OpenAIDisconnectResponse:
        """Abort any pending connection attempt AND clear any active RAM session."""
        with self._lock:
            if attempt_id and attempt_id in self._pending_attempts:
                self._pending_attempts[attempt_id].set()
            else:
                for ev in self._pending_attempts.values():
                    ev.set()
            cleared = self.provider.disconnect()
            self._state_label = "Disconnected"
            self._last_error = None
        return OpenAIDisconnectResponse(disconnected=bool(cleared or True))

    def disconnect(self) -> OpenAIDisconnectResponse:
        return self.cancel()

    def test_connection(self, *, session_token: str | None = None, require_token: bool = True) -> ProviderConnectionStatus:
        self.enforce_rate_limit()
        try:
            self.provider.validate_connection(session_token=session_token, require_token=require_token)
            return self.get_status()
        except Exception as exc:
            msg = self.credentials.redact(str(exc))
            with self._lock:
                self._last_error = msg
            if isinstance(exc, OpenAIProviderError):
                raise
            raise OpenAIProviderError("test_failed", msg, status_code=401) from exc

    def get_status(self) -> ProviderConnectionStatus:
        meta = self.credentials.get_metadata()
        connected = bool(meta["connected"])
        with self._lock:
            if connected:
                status_val = "Connected"
            elif self._pending_attempts and self._state_label == "Connecting":
                status_val = "Connecting"
            else:
                status_val = "Disconnected"
            return ProviderConnectionStatus(
                provider="openai",
                model=self.provider.model_id,
                provider_type="Cloud AI",
                connected=connected,
                status=status_val,  # type: ignore[arg-type]
                credential_storage="Python backend RAM only",
                model_available=bool(connected and self.provider._model_available),
                session_id=meta["session_id"],  # type: ignore[arg-type]
                expires_at=meta["expires_at"],  # type: ignore[arg-type]
                idle_ttl_seconds=int(meta["idle_ttl_seconds"]),
                error=self._last_error,
            )

    def chat(
        self,
        *,
        messages: list[dict[str, str]],
        system_prompt: str | None = None,
        temperature: float = 0.2,
        max_output_tokens: int = 1200,
        session_token: str | None = None,
        require_token: bool = True,
    ) -> dict[str, Any]:
        self.enforce_rate_limit()
        gen_id = f"gen-{secrets.token_hex(6)}"
        return self.provider.generate_response(
            messages,
            system_prompt=system_prompt,
            temperature=temperature,
            max_output_tokens=max_output_tokens,
            session_token=session_token,
            require_token=require_token,
            generation_id=gen_id,
        )

    def stream(
        self,
        *,
        messages: list[dict[str, str]],
        system_prompt: str | None = None,
        temperature: float = 0.2,
        max_output_tokens: int = 1200,
        session_token: str | None = None,
        require_token: bool = True,
    ) -> Iterator[dict[str, Any]]:
        self.enforce_rate_limit()
        gen_id = f"stream-{secrets.token_hex(6)}"
        return self.provider.generate_stream(
            messages,
            system_prompt=system_prompt,
            temperature=temperature,
            max_output_tokens=max_output_tokens,
            session_token=session_token,
            require_token=require_token,
            generation_id=gen_id,
        )
