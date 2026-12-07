"""Workspace Engine command execution & attribution enforcement layer."""

from pathlib import Path
import sys

_BACKEND = str(Path(__file__).resolve().parents[2] / "backend")
if _BACKEND not in sys.path:
    sys.path.insert(0, _BACKEND)

from forgemind_engine.security import SandboxPolicy  # noqa: E402
from forgemind_engine.workspace_api import run_workspace_code  # noqa: E402

__all__ = [
    "SandboxPolicy",
    "run_workspace_code",
]
