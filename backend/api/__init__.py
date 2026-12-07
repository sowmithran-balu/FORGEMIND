"""Backend FastAPI entrypoint layer re-exporting FORGEMIND API & Extensions routers."""

from forgemind_engine.api import app
from forgemind_engine.extensions_api import (
    call_mcp_tool_python,
    discover_mcp_tools_python,
    list_antigravity_extensions,
    save_antigravity_customization,
)

__all__ = [
    "app",
    "list_antigravity_extensions",
    "save_antigravity_customization",
    "discover_mcp_tools_python",
    "call_mcp_tool_python",
]
