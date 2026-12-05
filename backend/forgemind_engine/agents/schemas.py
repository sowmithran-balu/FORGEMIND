"""Structured input/output schemas for all 8 specialist agents and run events."""

from __future__ import annotations

from datetime import datetime, timezone
from enum import Enum
from typing import Any
from pydantic import BaseModel, Field

from ..truth import VerificationReview


class AgentRoleName(str, Enum):
    ARCHITECT = "architect"
    RESEARCHER = "researcher"
    DEVELOPER = "developer"
    DEBUGGER = "debugger"
    TESTER = "tester"
    SECURITY_REVIEWER = "security_reviewer"
    CRITIC = "critic"
    VERIFIER = "verifier"


class AgentTaskInput(BaseModel):
    run_id: str
    task_id: str
    project_id: str
    workspace_root: str
    bug_description: str
    target_files: list[str] = Field(default_factory=list)
    provider: str = "openai"
    model: str = "gpt-4o-mini"
    require_human_approval: bool = True
    use_isolated_worktree: bool = False


class SubTaskPlan(BaseModel):
    step_id: str
    title: str
    assigned_agent: AgentRoleName
    target_files: list[str] = Field(default_factory=list)


class ArchitectOutput(BaseModel):
    summary: str
    subtasks: list[SubTaskPlan]
    affected_files: list[str]


class ResearcherOutput(BaseModel):
    related_lesson_ids: list[str] = Field(default_factory=list)
    notes: str


class ProposedFileEdit(BaseModel):
    relative_path: str
    new_content: str
    rationale: str


class DeveloperOutput(BaseModel):
    edits: list[ProposedFileEdit] = Field(default_factory=list)
    explanation: str
    claimed_fixed: bool = False


class DebuggerOutput(BaseModel):
    root_cause_hypothesis: str
    reproduction_notes: str


class TesterOutput(BaseModel):
    test_command: str
    test_args: list[str] = Field(default_factory=list)
    regression_test_added: bool = False


class SecurityReviewerOutput(BaseModel):
    approved: bool
    findings: list[str] = Field(default_factory=list)


class CriticOutput(BaseModel):
    verdict: str  # "approve" | "needs_repair" | "reject"
    issues_found: list[str] = Field(default_factory=list)
    rationale: str


class VerifierOutput(BaseModel):
    review: VerificationReview


class AgentEvent(BaseModel):
    event_id: str
    run_id: str
    agent: str
    event_type: str  # "state_transition" | "agent_started" | "agent_completed" | "approval_required" | "error"
    message: str
    payload: dict[str, Any] = Field(default_factory=dict)
    timestamp: str = Field(default_factory=lambda: datetime.now(timezone.utc).isoformat())
