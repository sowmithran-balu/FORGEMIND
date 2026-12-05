"""RAM-only credential manager for active cloud provider sessions.

Important memory-security qualification:
Python immutable `str` objects managed by CPython or passed into HTTP/SDK
libraries cannot be guaranteed physically erased from RAM. This manager stores
active session keys in mutable `bytearray` buffers that are overwritten with
zero bytes and dereferenced on disconnect, expiration, overwrite, or cancel,
never persisting credentials to disk, database, environment, or logs.
"""

from __future__ import annotations

import re
import secrets
import threading
import time
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone


class CredentialSessionError(PermissionError):
    """Raised when no valid active RAM credential session exists."""


@dataclass
class _RamSessionRecord:
    session_id: str
    session_token: str
    key_buffer: bytearray
    created_at: float
    last_used_at: float
    idle_ttl_seconds: int
    revoked: bool = False

    def expires_iso(self) -> str:
        exp = datetime.fromtimestamp(self.last_used_at + self.idle_ttl_seconds, tz=timezone.utc)
        return exp.isoformat()


class RamCredentialManager:
    """Process-local RAM-only session store for OpenAI API keys."""

    _KEY_PATTERN = re.compile(r"sk-[A-Za-z0-9_\-]{12,}")

    def __init__(self, default_idle_ttl_seconds: int = 1800) -> None:
        self._lock = threading.RLock()
        self._default_ttl = max(30, int(default_idle_ttl_seconds))
        self._active: _RamSessionRecord | None = None

    @staticmethod
    def _zero_buffer(buf: bytearray | None) -> None:
        if buf is None:
            return
        for i in range(len(buf)):
            buf[i] = 0

    def _purge_if_expired_locked(self) -> None:
        if self._active is None:
            return
        if self._active.revoked or (time.monotonic() - self._active.last_used_at) > self._active.idle_ttl_seconds:
            self._zero_buffer(self._active.key_buffer)
            self._active.revoked = True
            self._active = None

    def store(self, raw_api_key: str, *, idle_ttl_seconds: int | None = None) -> tuple[str, str, str]:
        """Store a newly validated API key in RAM, replacing and wiping any prior session."""
        key_bytes = raw_api_key.strip().encode("utf-8")
        buf = bytearray(key_bytes)
        if not buf:
            raise ValueError("API key must not be empty.")
        ttl = max(30, int(idle_ttl_seconds or self._default_ttl))
        now = time.monotonic()
        with self._lock:
            if self._active is not None:
                self._zero_buffer(self._active.key_buffer)
                self._active.revoked = True
            session_id = f"oai-sess-{secrets.token_urlsafe(18)}"
            session_token = secrets.token_urlsafe(24)
            rec = _RamSessionRecord(
                session_id=session_id,
                session_token=session_token,
                key_buffer=buf,
                created_at=now,
                last_used_at=now,
                idle_ttl_seconds=ttl,
            )
            self._active = rec
            return session_id, session_token, rec.expires_iso()

    def is_connected(self) -> bool:
        with self._lock:
            self._purge_if_expired_locked()
            return self._active is not None

    def validate_session_token(self, session_token: str | None) -> bool:
        with self._lock:
            self._purge_if_expired_locked()
            if self._active is None or not session_token:
                return False
            return secrets.compare_digest(self._active.session_token, session_token)

    def get_key_for_internal_use(self, *, session_token: str | None = None, require_token: bool = True) -> str:
        """Return API key for an outbound authenticated SDK request only; never expose outward."""
        with self._lock:
            self._purge_if_expired_locked()
            if self._active is None:
                raise CredentialSessionError("OpenAI GPT-4o Mini is Disconnected. Connect an API key first.")
            if require_token:
                if not session_token or not secrets.compare_digest(self._active.session_token, session_token):
                    raise CredentialSessionError("Unauthorized provider session token.")
            self._active.last_used_at = time.monotonic()
            return bytes(self._active.key_buffer).decode("utf-8")

    def clear(self) -> bool:
        """Clear and overwrite the active in-memory API key buffer."""
        with self._lock:
            if self._active is None:
                return False
            self._zero_buffer(self._active.key_buffer)
            self._active.revoked = True
            self._active = None
            return True

    def get_metadata(self) -> dict[str, object]:
        with self._lock:
            self._purge_if_expired_locked()
            if self._active is None:
                return {
                    "connected": False,
                    "session_id": None,
                    "expires_at": None,
                    "idle_ttl_seconds": self._default_ttl,
                }
            return {
                "connected": True,
                "session_id": self._active.session_id,
                "expires_at": self._active.expires_iso(),
                "idle_ttl_seconds": self._active.idle_ttl_seconds,
            }

    def redact(self, text: str) -> str:
        """Strip active RAM secret and OpenAI key patterns from strings before returning or logging."""
        out = str(text or "")
        with self._lock:
            if self._active is not None and len(self._active.key_buffer) > 0:
                try:
                    active_val = bytes(self._active.key_buffer).decode("utf-8", errors="ignore")
                    if active_val and active_val in out:
                        out = out.replace(active_val, "[REDACTED_OPENAI_KEY]")
                except Exception:
                    pass
        out = self._KEY_PATTERN.sub("[REDACTED_OPENAI_KEY]", out)
        out = re.sub(r"(?i)Bearer\s+[A-Za-z0-9._\-]{10,}", "Bearer [REDACTED]", out)
        return out
