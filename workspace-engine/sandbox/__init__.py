"""Workspace Engine sandboxing, destructive-command gates, and deterministic verifier."""

from pathlib import Path
import sys

_ROOT = Path(__file__).resolve().parents[2]
for _p in (str(_ROOT / "backend"), str(_ROOT)):
    if _p not in sys.path:
        sys.path.insert(0, _p)

from forgemind_engine.security import SandboxPolicy, SecurityGovernanceService  # noqa: E402
from forgemind_engine.security.governance import DESTRUCTIVE_PATTERNS  # noqa: E402
from forgemind.verification.verifier import DeterministicVerifier, Evidence  # noqa: E402

__all__ = [
    "DESTRUCTIVE_PATTERNS",
    "DeterministicVerifier",
    "Evidence",
    "SandboxPolicy",
    "SecurityGovernanceService",
]
