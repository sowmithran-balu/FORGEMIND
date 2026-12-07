"""Agent Engine repository context indexing & intelligence graph."""

from pathlib import Path
import sys

_ROOT = Path(__file__).resolve().parents[2]
for _p in (str(_ROOT / "backend"), str(_ROOT)):
    if _p not in sys.path:
        sys.path.insert(0, _p)

from forgemind_engine.agents import resolve_effective_workspace  # noqa: E402
from forgemind_engine.graph.service import ProjectIntelligenceGraph  # noqa: E402
from forgemind.context.indexer import RepositoryIndexer  # noqa: E402

__all__ = [
    "ProjectIntelligenceGraph",
    "RepositoryIndexer",
    "resolve_effective_workspace",
]
