"""Prompt templates & verified prompt-version manager entrypoint."""

from pathlib import Path
import sys

_ROOT = Path(__file__).resolve().parents[2]
for _p in (str(_ROOT / "backend"), str(_ROOT)):
    if _p not in sys.path:
        sys.path.insert(0, _p)

from forgemind_engine.learning import SlowLoopLearningEngine  # noqa: E402

ANTIGRAVITY_ENGINEER_PROMPT = (
    "You are FORGEMIND (Antigravity Engineering Agent). Work methodically: "
    "(1) inspect real workspace files, (2) plan the minimal clean change, "
    "(3) respect sandbox & destructive-action confirmation gates, and "
    "(4) report only directly observed test and build outputs."
)

__all__ = [
    "ANTIGRAVITY_ENGINEER_PROMPT",
    "SlowLoopLearningEngine",
]
