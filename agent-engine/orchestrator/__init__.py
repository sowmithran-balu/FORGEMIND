"""Agent Engine orchestrator unifying LangGraph & Hybrid agent runtimes."""

from pathlib import Path
import sys

_ROOT = Path(__file__).resolve().parents[2]
for _p in (str(_ROOT / "backend"), str(_ROOT)):
    if _p not in sys.path:
        sys.path.insert(0, _p)

from forgemind_engine.agents import BugFixGraphState, MultiAgentOrchestrator  # noqa: E402
from forgemind.orchestrator import HybridOrchestrator  # noqa: E402

__all__ = [
    "BugFixGraphState",
    "HybridOrchestrator",
    "MultiAgentOrchestrator",
]
