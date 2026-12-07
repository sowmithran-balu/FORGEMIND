"""Backend project-manager package delegating to persistence & framework detection."""

from pathlib import Path
import sys

_BACKEND_DIR = str(Path(__file__).resolve().parents[1])
if _BACKEND_DIR not in sys.path:
    sys.path.insert(0, _BACKEND_DIR)

from forgemind_engine import persistence  # noqa: E402
from forgemind_engine.workspace_api import detect_project_framework, inspect_workspace_packages  # noqa: E402

__all__ = [
    "persistence",
    "detect_project_framework",
    "inspect_workspace_packages",
]
