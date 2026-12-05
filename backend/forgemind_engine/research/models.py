"""Research Studio models (11-section structured research report)."""

from __future__ import annotations

from datetime import datetime, timezone
from pydantic import BaseModel, Field


class SourceRecord(BaseModel):
    source_id: str
    url: str
    title: str
    publication_date: str | None = None
    detected_version: str | None = None
    credibility_tier: str  # "official_docs" | "standards_body" | "registry" | "community" | "unverified"
    credibility_score: float
    fetched_ok: bool
    fetch_error: str | None = None
    retrieved_at: str = Field(default_factory=lambda: datetime.now(timezone.utc).isoformat())


class EvidenceRow(BaseModel):
    evidence_id: str
    source_id: str
    claim: str
    excerpt: str
    publication_date: str | None = None


class ConflictNote(BaseModel):
    topic: str
    source_a: str
    source_b: str
    description: str


class AlternativeOption(BaseModel):
    name: str
    pros: list[str]
    cons: list[str]


class ResearchReport(BaseModel):
    report_id: str
    project_id: str
    research_objective: str
    scope_and_assumptions: list[str] = Field(default_factory=list)
    sources: list[SourceRecord] = Field(default_factory=list)
    evidence_table: list[EvidenceRow] = Field(default_factory=list)
    confirmed_facts: list[str] = Field(default_factory=list)
    interpretations: list[str] = Field(default_factory=list)
    unknowns: list[str] = Field(default_factory=list)
    conflicting_evidence: list[ConflictNote] = Field(default_factory=list)
    technical_recommendations: list[str] = Field(default_factory=list)
    alternatives_and_tradeoffs: list[AlternativeOption] = Field(default_factory=list)
    further_experiments: list[str] = Field(default_factory=list)
    related_lesson_ids: list[str] = Field(default_factory=list)
    project_context_files: list[str] = Field(default_factory=list)
    created_at: str = Field(default_factory=lambda: datetime.now(timezone.utc).isoformat())
