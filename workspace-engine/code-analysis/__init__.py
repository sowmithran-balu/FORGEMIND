"""Workspace Engine static code & security analysis bridge."""

from pathlib import Path
import sys

_BACKEND = str(Path(__file__).resolve().parents[2] / "backend")
if _BACKEND not in sys.path:
    sys.path.insert(0, _BACKEND)

from forgemind_engine.graph import ProjectIntelligenceGraph  # noqa: E402
from forgemind_engine.workspace_api import detect_project_framework, inspect_workspace_packages  # noqa: E402

__all__ = [
    "ProjectIntelligenceGraph",
    "detect_project_framework",
    "inspect_workspace_packages",
]
