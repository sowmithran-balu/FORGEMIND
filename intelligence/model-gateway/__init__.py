"""Intelligence Model Gateway re-exporting ProviderNeutralModelGateway."""

from pathlib import Path
import sys

_ROOT = Path(__file__).resolve().parents[2]
for _p in (str(_ROOT / "backend"), str(_ROOT)):
    if _p not in sys.path:
        sys.path.insert(0, _p)

from forgemind_engine.agents.gateway import (  # noqa: E402
    ModelBudgetExceededError,
    ModelProviderNotConfiguredError,
    ModelRequest,
    ModelResponse,
    ProviderNeutralModelGateway,
)
from forgemind.router import ModelRouter  # noqa: E402

__all__ = [
    "ModelBudgetExceededError",
    "ModelProviderNotConfiguredError",
    "ModelRequest",
    "ModelResponse",
    "ModelRouter",
    "ProviderNeutralModelGateway",
]
