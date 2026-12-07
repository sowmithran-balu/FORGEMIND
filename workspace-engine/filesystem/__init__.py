"""Workspace Engine filesystem & safe tree read/write operations."""

from pathlib import Path
import sys

_BACKEND = str(Path(__file__).resolve().parents[2] / "backend")
if _BACKEND not in sys.path:
    sys.path.insert(0, _BACKEND)

from forgemind_engine.security import SandboxPolicy  # noqa: E402
from forgemind_engine.workspace_api import (  # noqa: E402
    list_workspace_tree,
    read_workspace_file,
    write_workspace_file,
)

__all__ = [
    "SandboxPolicy",
    "list_workspace_tree",
    "read_workspace_file",
    "write_workspace_file",
]
