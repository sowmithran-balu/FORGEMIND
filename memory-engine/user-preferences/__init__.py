"""Memory Engine user-preference firewall & confirmation workflow."""

from pathlib import Path
import sys

_BACKEND = str(Path(__file__).resolve().parents[2] / "backend")
if _BACKEND not in sys.path:
    sys.path.insert(0, _BACKEND)

from forgemind_engine.learning import (  # noqa: E402
    PreferenceScope,
    UserPreference,
    UserPreferenceService,
)

__all__ = [
    "PreferenceScope",
    "UserPreference",
    "UserPreferenceService",
]
