"""Experience Memory System models (5 memory classes + VerifiedLesson schema)."""

from __future__ import annotations

from datetime import datetime, timezone
from enum import Enum
from typing import Any
from pydantic import BaseModel, Field


class MemoryClass(str, Enum):
    EPISODIC_TASK_MEMORY = "episodic_task_memory"
    VERIFIED_LESSON = "verified_lesson"
    PREVENTION_RULE = "prevention_rule"
    USER_PREFERENCE = "user_preference"
    DOMAIN_KNOWLEDGE = "domain_knowledge"


class ReviewStatus(str, Enum):
    PENDING_REVIEW = "pending_review"
    ACCEPTED = "accepted"
    REJECTED = "rejected"
    DISABLED = "disabled"
    STALE = "stale"


class VerifiedLesson(BaseModel):
    lesson_id: str
    task_id: str
    project_id: str
    repository_revision: str
    programming_language: str
    component: str
    failure_symptom: str
    root_cause: str
    accepted_correction: str
    prevention_rule: str
    enforcement_mechanism: str
    supporting_evidence: list[str] = Field(default_factory=list)
    confidence: float = Field(ge=0.0, le=1.0, default=0.7)
    applicability_scope: dict[str, Any] = Field(default_factory=dict)
    review_status: ReviewStatus = ReviewStatus.PENDING_REVIEW
    enabled: bool = True
    created_at: str = Field(default_factory=lambda: datetime.now(timezone.utc).isoformat())
    reviewed_at: str | None = None


class MemoryRecord(BaseModel):
    memory_id: str
    memory_class: MemoryClass
    project_id: str
    title: str
    content: dict[str, Any]
    enabled: bool = True
    review_status: ReviewStatus = ReviewStatus.PENDING_REVIEW
    confidence: float = Field(ge=0.0, le=1.0, default=0.5)
    applicability_scope: dict[str, Any] = Field(default_factory=dict)
    supersedes_id: str | None = None
    created_at: str = Field(default_factory=lambda: datetime.now(timezone.utc).isoformat())
    reviewed_at: str | None = None


class RetrievalMatch(BaseModel):
    lesson_id: str
    score: float
    reason: str
    lesson: VerifiedLesson


class RetrievalEvaluation(BaseModel):
    query: str
    precision_at_k: float
    retrieved_ids: list[str]
    relevant_ids: list[str]
    recurrence_before: int
    recurrence_after: int
    recurrence_reduction_pct: float
