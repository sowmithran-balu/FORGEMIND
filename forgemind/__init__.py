"""FORGEMIND model-agnostic hybrid engineering intelligence stack."""

from __future__ import annotations

from importlib import import_module
from typing import TYPE_CHECKING, Any

if TYPE_CHECKING:
    from .agents import CriticAgent, CriticVerdict, ExecutionPlan, GeneratorAgent, PatchProposal, PlannerAgent
    from .context import RepositoryIndexer
    from .memory import MemoryStore
    from .orchestrator import HybridOrchestrator
    from .router import ModelRouter
    from .verification import DeterministicVerifier, Evidence

_EXPORTS: dict[str, tuple[str, str]] = {
    "ModelRouter": (".router", "ModelRouter"),
    "PlannerAgent": (".agents", "PlannerAgent"),
    "GeneratorAgent": (".agents", "GeneratorAgent"),
    "CriticAgent": (".agents", "CriticAgent"),
    "ExecutionPlan": (".agents", "ExecutionPlan"),
    "PatchProposal": (".agents", "PatchProposal"),
    "CriticVerdict": (".agents", "CriticVerdict"),
    "RepositoryIndexer": (".context", "RepositoryIndexer"),
    "DeterministicVerifier": (".verification", "DeterministicVerifier"),
    "Evidence": (".verification", "Evidence"),
    "MemoryStore": (".memory", "MemoryStore"),
    "HybridOrchestrator": (".orchestrator", "HybridOrchestrator"),
}

__all__ = list(_EXPORTS.keys())


def __getattr__(name: str) -> Any:
    target = _EXPORTS.get(name)
    if target is None:
        raise AttributeError(f"module {__name__!r} has no attribute {name!r}")
    mod_name, attr_name = target
    module = import_module(mod_name, __name__)
    value = getattr(module, attr_name)
    globals()[name] = value
    return value


def __dir__() -> list[str]:
    return sorted(set(globals()) | set(__all__))
