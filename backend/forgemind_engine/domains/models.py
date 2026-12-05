"""Domain Pack Manager models (10 declared engineering domains)."""

from __future__ import annotations

from datetime import datetime, timezone
from typing import Any
from pydantic import BaseModel, Field


class DomainPackManifest(BaseModel):
    pack_id: str
    name: str
    version: str
    implemented: bool = False
    supported_project_types: list[str]
    tools_and_sdks: list[str]
    supported_versions: dict[str, str]
    required_environment: list[str]
    permissions: list[str]
    input_schema: dict[str, Any]
    output_schema: dict[str, Any]
    available_agents: list[str]
    verification_commands: list[list[str]]
    artifact_types: list[str]
    limitations: list[str]
    authorization_constraints: list[str] = Field(default_factory=list)


class InstalledDomainPack(BaseModel):
    pack_id: str
    version: str
    enabled: bool = True
    config: dict[str, Any] = Field(default_factory=dict)
    installed_at: str = Field(default_factory=lambda: datetime.now(timezone.utc).isoformat())
    updated_at: str = Field(default_factory=lambda: datetime.now(timezone.utc).isoformat())
