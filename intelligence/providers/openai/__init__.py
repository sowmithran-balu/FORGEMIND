"""OpenAI RAM-only provider & ephemeral session manager entrypoint."""

from pathlib import Path
import sys

_ROOT = Path(__file__).resolve().parents[3]
if str(_ROOT / "backend") not in sys.path:
    sys.path.insert(0, str(_ROOT / "backend"))

from forgemind_engine.providers import (  # noqa: E402
    OpenAIConnectionService,
    OpenAIProvider,
    OpenAIProviderError,
    RamCredentialManager,
)

__all__ = [
    "OpenAIConnectionService",
    "OpenAIProvider",
    "OpenAIProviderError",
    "RamCredentialManager",
]
