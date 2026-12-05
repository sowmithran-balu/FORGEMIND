"""Security & Governance data models."""

from __future__ import annotations

from datetime import datetime, timezone
from enum import Enum
from typing import Any
from pydantic import BaseModel, Field


class Permission(str, Enum):
    READ = "read"
    WRITE = "write"
    EXECUTE = "execute"
    NETWORK = "network"
    DEPLOY = "deploy"
    MEMORY_MANAGE = "memory_manage"
    APPROVE_DESTRUCTIVE = "approve_destructive"


class Role(str, Enum):
    ADMIN = "admin"
    MAINTAINER = "maintainer"
    DEVELOPER = "developer"
    VIEWER = "viewer"
    AGENT_PLANNER = "agent_planner"
    AGENT_RESEARCHER = "agent_researcher"
    AGENT_DEVELOPER = "agent_developer"
    AGENT_VERIFIER = "agent_verifier"
    AGENT_CRITIC = "agent_critic"


class ActorContext(BaseModel):
    actor_id: str
    role: Role
    workspace_root: str
    approved_tokens: set[str] = Field(default_factory=set)


class PolicyDecision(BaseModel):
    allowed: bool
    decision: str  # "allow" | "deny" | "require_approval"
    reason: str
    required_permission: Permission | None = None


class AuditEntry(BaseModel):
    audit_id: str
    actor_id: str
    actor_role: str
    action: str
    resource: str
    decision: str
    reason: str
    metadata: dict[str, Any] = Field(default_factory=dict)
    created_at: str = Field(default_factory=lambda: datetime.now(timezone.utc).isoformat())


class BudgetLimits(BaseModel):
    max_execution_seconds: int = 120
    max_model_cost_usd: float = 2.0
    max_repair_iterations: int = 3
    max_retries_per_step: int = 2


class RetentionPolicy(BaseModel):
    audit_log_days: int = 90
    episodic_memory_days: int = 180
    unverified_draft_days: int = 14
