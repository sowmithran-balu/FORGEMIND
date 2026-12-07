"""Memory Engine pgvector/embedding retrieval & slow-loop learning evaluator."""

from pathlib import Path
import sys

_BACKEND = str(Path(__file__).resolve().parents[2] / "backend")
if _BACKEND not in sys.path:
    sys.path.insert(0, _BACKEND)

from forgemind_engine.learning import SlowLoopLearningEngine  # noqa: E402
from forgemind_engine.memory import (  # noqa: E402
    RetrievalEvaluation,
    RetrievalMatch,
    compute_text_embedding,
)

__all__ = [
    "RetrievalEvaluation",
    "RetrievalMatch",
    "SlowLoopLearningEngine",
    "compute_text_embedding",
]
