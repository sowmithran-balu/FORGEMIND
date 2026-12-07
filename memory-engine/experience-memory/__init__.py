"""Memory Engine 5-class structured experience memory."""

from pathlib import Path
import sys

_BACKEND = str(Path(__file__).resolve().parents[2] / "backend")
if _BACKEND not in sys.path:
    sys.path.insert(0, _BACKEND)

from forgemind_engine.memory import (  # noqa: E402
    ExperienceMemoryService,
    MemoryClass,
    MemoryRecord,
    ReviewStatus,
    VerifiedLesson,
)

__all__ = [
    "ExperienceMemoryService",
    "MemoryClass",
    "MemoryRecord",
    "ReviewStatus",
    "VerifiedLesson",
]
