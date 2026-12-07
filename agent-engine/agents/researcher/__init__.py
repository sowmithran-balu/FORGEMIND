"""Researcher Agent role entrypoint."""

from pathlib import Path
import sys

_ROOT = Path(__file__).resolve().parents[3]
if str(_ROOT / "backend") not in sys.path:
    sys.path.insert(0, str(_ROOT / "backend"))

from forgemind_engine.agents import AgentRoleName, ResearcherOutput  # noqa: E402
from forgemind_engine.security.governance import AGENT_LEAST_PRIVILEGE  # noqa: E402

ROLE = AgentRoleName.RESEARCHER
PERMISSIONS = AGENT_LEAST_PRIVILEGE.get("researcher", set())
OUTPUT_SCHEMA = ResearcherOutput
