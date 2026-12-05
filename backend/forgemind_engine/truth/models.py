"""Engineering Truth Engine models and state machine."""

from __future__ import annotations

from datetime import datetime, timezone
from enum import Enum
from typing import Any
from pydantic import BaseModel, Field


class TaskState(str, Enum):
    DRAFT = "Draft"
    PLANNED = "Planned"
    RUNNING = "Running"
    AWAITING_APPROVAL = "Awaiting Approval"
    VERIFYING = "Verifying"
    NEEDS_REPAIR = "Needs Repair"
    VERIFIED = "Verified"
    ACCEPTED = "Accepted"
    REJECTED = "Rejected"
    CANCELLED = "Cancelled"
    BLOCKED = "Blocked"
    VERIFICATION_FAILED = "Verification Failed"


class CheckKind(str, Enum):
    BUILD = "build"
    UNIT_TEST = "unit_test"
    INTEGRATION_TEST = "integration_test"
    LINT = "lint"
    TYPECHECK = "typecheck"
    SECURITY = "security"


class AcceptanceCriterion(BaseModel):
    criterion_id: str
    description: str
    check_kind: CheckKind
    command: str
    args: list[str] = Field(default_factory=list)
    required: bool = True
    version_cmd: list[str] | None = None


class EvidenceRecord(BaseModel):
    evidence_id: str
    task_id: str
    criterion_id: str
    check_kind: CheckKind
    command: str
    tool_version: str
    environment_info: dict[str, Any]
    exit_code: int
    passed: bool
    duration_ms: int
    stdout_excerpt: str
    stderr_excerpt: str
    artifact_sha256: str
    provenance: str
    recorded_at: str = Field(default_factory=lambda: datetime.now(timezone.utc).isoformat())


class VerificationReview(BaseModel):
    task_id: str
    state: TaskState
    passed: bool
    summary: str
    missing_required_checks: list[str] = Field(default_factory=list)
    failed_checks: list[str] = Field(default_factory=list)
    passed_checks: list[str] = Field(default_factory=list)
    evidence_count: int = 0


class TruthTask(BaseModel):
    task_id: str
    project_id: str
    title: str
    state: TaskState = TaskState.DRAFT
    acceptance_criteria: list[AcceptanceCriterion] = Field(default_factory=list)
    evidence: list[EvidenceRecord] = Field(default_factory=list)
    created_by: str
    reviewed_by: str | None = None
    review_notes: str | None = None
    created_at: str = Field(default_factory=lambda: datetime.now(timezone.utc).isoformat())
    updated_at: str = Field(default_factory=lambda: datetime.now(timezone.utc).isoformat())
