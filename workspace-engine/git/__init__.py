"""Workspace Engine Git diff & status bridge."""

from pathlib import Path
import sys

_BACKEND = str(Path(__file__).resolve().parents[2] / "backend")
if _BACKEND not in sys.path:
    sys.path.insert(0, _BACKEND)

from forgemind_engine.workspace_api import get_workspace_git_diff, get_workspace_git_status  # noqa: E402

__all__ = [
    "get_workspace_git_diff",
    "get_workspace_git_status",
]
