"""Developer Agent role entrypoint."""

from pathlib import Path
import sys

_ROOT = Path(__file__).resolve().parents[3]
if str(_ROOT / "backend") not in sys.path:
    sys.path.insert(0, str(_ROOT / "backend"))

from forgemind_engine.agents import AgentRoleName, DeveloperOutput  # noqa: E402
from forgemind_engine.security.governance import AGENT_LEAST_PRIVILEGE  # noqa: E402

ROLE = AgentRoleName.DEVELOPER
PERMISSIONS = AGENT_LEAST_PRIVILEGE.get("developer", set())
OUTPUT_SCHEMA = DeveloperOutput
