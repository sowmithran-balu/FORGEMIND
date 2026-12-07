"""Inference runtime connecting cloud gateway & local GPT/LoRA inference."""

from pathlib import Path
import sys

_ROOT = Path(__file__).resolve().parents[2]
for _p in (str(_ROOT / "backend"), str(_ROOT)):
    if _p not in sys.path:
        sys.path.insert(0, _p)

from forgemind_engine.agents.gateway import ProviderNeutralModelGateway  # noqa: E402
from forgemind.providers.local_instruct_provider import LocalInstructProvider  # noqa: E402

__all__ = [
    "LocalInstructProvider",
    "ProviderNeutralModelGateway",
]
