"""Agent Engine structured events, message schemas & tool routing."""

from pathlib import Path
import sys

_BACKEND = str(Path(__file__).resolve().parents[2] / "backend")
if _BACKEND not in sys.path:
    sys.path.insert(0, _BACKEND)

from forgemind_engine.agents import (  # noqa: E402
    AgentEvent,
    AgentRoleName,
    AgentTaskInput,
    ProposedFileEdit,
    ToolRouter,
)

__all__ = [
    "AgentEvent",
    "AgentRoleName",
    "AgentTaskInput",
    "ProposedFileEdit",
    "ToolRouter",
]
