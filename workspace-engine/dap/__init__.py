"""Workspace Engine DAP integration descriptor pointing to Electron debugService."""

from pathlib import Path

ELECTRON_DEBUG_SERVICE = Path(__file__).resolve().parents[2] / "electron" / "debugService.cjs"

__all__ = ["ELECTRON_DEBUG_SERVICE"]
