"""Agent Engine task lifecycle & cancellation management."""

from pathlib import Path
import sys

_BACKEND = str(Path(__file__).resolve().parents[2] / "backend")
if _BACKEND not in sys.path:
    sys.path.insert(0, _BACKEND)

from forgemind_engine.agents import WorktreeManager  # noqa: E402
from forgemind_engine.security.governance import CancellationRegistry  # noqa: E402

__all__ = [
    "CancellationRegistry",
    "WorktreeManager",
]
