"""Software Engineering domain pack."""

from pathlib import Path
import sys

_BACKEND = str(Path(__file__).resolve().parents[2] / "backend")
if _BACKEND not in sys.path:
    sys.path.insert(0, _BACKEND)

from forgemind_engine.domains.service import BUILTIN_DOMAIN_PACKS  # noqa: E402

PACK_ID = "software_engineering"


def get_manifest():
    return BUILTIN_DOMAIN_PACKS[PACK_ID]
