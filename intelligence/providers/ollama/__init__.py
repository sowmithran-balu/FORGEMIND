"""Ollama & local open-weight model provider entrypoint."""

from pathlib import Path
import sys

_ROOT = Path(__file__).resolve().parents[3]
for _p in (str(_ROOT / "backend"), str(_ROOT)):
    if _p not in sys.path:
        sys.path.insert(0, _p)

from forgemind_engine.providers import OllamaProvider, ProviderManager  # noqa: E402
from forgemind.providers.local_gpt_provider import LocalGPTProvider  # noqa: E402
from forgemind.providers.local_instruct_provider import LocalInstructProvider  # noqa: E402

__all__ = [
    "LocalGPTProvider",
    "LocalInstructProvider",
    "OllamaProvider",
    "ProviderManager",
]
