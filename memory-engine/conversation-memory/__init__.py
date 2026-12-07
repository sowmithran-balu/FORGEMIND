"""Memory Engine conversation history & PostgreSQL persistence."""

from pathlib import Path
import sys

_BACKEND = str(Path(__file__).resolve().parents[2] / "backend")
if _BACKEND not in sys.path:
    sys.path.insert(0, _BACKEND)

from forgemind_engine import persistence  # noqa: E402

__all__ = ["persistence"]
