"""Experience Memory System with PostgreSQL+pgvector support & human acceptance gate."""

from __future__ import annotations

import hashlib
import json
import math
import uuid
from datetime import datetime, timezone
from typing import Any

from ..db import check_postgres_health, get_database_url
from ..security import SecretRedactor
from .models import (
    MemoryClass,
    MemoryRecord,
    RetrievalEvaluation,
    RetrievalMatch,
    ReviewStatus,
    VerifiedLesson,
)


def compute_text_embedding(text: str, dims: int = 384) -> list[float]:
    """Deterministic local 384-d unit vector over token 3-grams for pgvector similarity."""
    clean = text.lower().strip()
    vec = [0.0] * dims
    if not clean:
        return vec
    tokens = clean.split()
    features: list[str] = list(tokens)
    for tok in tokens:
        if len(tok) >= 3:
            features.extend(tok[i : i + 3] for i in range(len(tok) - 2))
    for feat in features:
        digest = hashlib.sha256(feat.encode("utf-8")).digest()
        idx = int.from_bytes(digest[:4], "big") % dims
        sign = 1.0 if (digest[4] & 1) == 0 else -1.0
        vec[idx] += sign
    norm = math.sqrt(sum(v * v for v in vec))
    if norm == 0.0:
        return vec
    return [v / norm for v in vec]


def cosine_similarity(a: list[float], b: list[float]) -> float:
    if not a or not b or len(a) != len(b):
        return 0.0
    return sum(x * y for x, y in zip(a, b))


class ExperienceMemoryService:
    """Manages the 5 memory classes, VerifiedLesson workflow, and pgvector persistence."""

    def __init__(self, dsn: str | None = None) -> None:
        self.dsn = dsn or get_database_url()
        self._memories: dict[str, MemoryRecord] = {}
        self._lessons: dict[str, VerifiedLesson] = {}
        self._embeddings: dict[str, list[float]] = {}
        self._pg_health = check_postgres_health(self.dsn)

    def storage_status(self) -> dict[str, Any]:
        self._pg_health = check_postgres_health(self.dsn)
        return self._pg_health

    def _try_pg_upsert_lesson(self, lesson: VerifiedLesson, embedding: list[float]) -> None:
        if not self._pg_health.get("connected"):
            return
        try:
            import psycopg  # type: ignore

            with psycopg.connect(self.dsn, autocommit=True) as conn:
                with conn.cursor() as cur:
                    cur.execute(
                        """
                        INSERT INTO verified_lessons (
                          lesson_id, task_id, project_id, repository_revision,
                          programming_language, component, failure_symptom, root_cause,
                          accepted_correction, prevention_rule, enforcement_mechanism,
                          supporting_evidence, confidence, applicability_scope,
                          review_status, enabled, embedding, created_at, reviewed_at
                        ) VALUES (
                          %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s::jsonb,
                          %s, %s::jsonb, %s, %s, %s::vector, %s, %s
                        )
                        ON CONFLICT (lesson_id) DO UPDATE SET
                          review_status = EXCLUDED.review_status,
                          enabled = EXCLUDED.enabled,
                          accepted_correction = EXCLUDED.accepted_correction,
                          prevention_rule = EXCLUDED.prevention_rule,
                          confidence = EXCLUDED.confidence,
                          reviewed_at = EXCLUDED.reviewed_at
                        """,
                        (
                            lesson.lesson_id,
                            lesson.task_id,
                            lesson.project_id,
                            lesson.repository_revision,
                            lesson.programming_language,
                            lesson.component,
                            lesson.failure_symptom,
                            lesson.root_cause,
                            lesson.accepted_correction,
                            lesson.prevention_rule,
                            lesson.enforcement_mechanism,
                            json.dumps(lesson.supporting_evidence),
                            lesson.confidence,
                            json.dumps(lesson.applicability_scope),
                            lesson.review_status.value,
                            lesson.enabled,
                            "[" + ",".join(f"{x:.6f}" for x in embedding) + "]",
                            lesson.created_at,
                            lesson.reviewed_at,
                        ),
                    )
        except Exception:
            # Keep local mirror intact if Postgres write fails
            pass

    def store_memory(
        self,
        memory_class: MemoryClass,
        project_id: str,
        title: str,
        content: dict[str, Any],
        confidence: float = 0.5,
        applicability_scope: dict[str, Any] | None = None,
        supersedes_id: str | None = None,
        is_ai_suggestion: bool = True,
    ) -> MemoryRecord:
        """Store a memory item; unverified AI suggestions never auto-promote to accepted rules."""
        sanitized_content = json.loads(SecretRedactor.redact(json.dumps(content)))
        sanitized_title = SecretRedactor.redact(title)

        if memory_class == MemoryClass.PREVENTION_RULE and is_ai_suggestion:
            review_status = ReviewStatus.PENDING_REVIEW
        elif is_ai_suggestion:
            review_status = ReviewStatus.PENDING_REVIEW
        else:
            review_status = ReviewStatus.ACCEPTED

        record = MemoryRecord(
            memory_id=f"mem-{uuid.uuid4().hex[:10]}",
            memory_class=memory_class,
            project_id=project_id,
            title=sanitized_title,
            content=sanitized_content,
            review_status=review_status,
            confidence=confidence,
            applicability_scope=applicability_scope or {},
            supersedes_id=supersedes_id,
            reviewed_at=(
                datetime.now(timezone.utc).isoformat()
                if review_status == ReviewStatus.ACCEPTED
                else None
            ),
        )
        self._memories[record.memory_id] = record
        self._embeddings[record.memory_id] = compute_text_embedding(
            f"{sanitized_title} {json.dumps(sanitized_content)}"
        )
        if supersedes_id and supersedes_id in self._memories:
            self._memories[supersedes_id].review_status = ReviewStatus.STALE
        return record

    def capture_lesson_draft(
        self,
        *,
        task_id: str,
        project_id: str,
        repository_revision: str,
        programming_language: str,
        component: str,
        failure_symptom: str,
        root_cause: str,
        accepted_correction: str,
        prevention_rule: str,
        enforcement_mechanism: str,
        supporting_evidence: list[str],
        confidence: float = 0.75,
        applicability_scope: dict[str, Any] | None = None,
    ) -> VerifiedLesson:
        """Steps 1-6: Capture failure, evidence, root cause, correction & test as PENDING_REVIEW."""
        lesson = VerifiedLesson(
            lesson_id=f"les-{uuid.uuid4().hex[:10]}",
            task_id=task_id,
            project_id=project_id,
            repository_revision=repository_revision,
            programming_language=programming_language,
            component=component,
            failure_symptom=SecretRedactor.redact(failure_symptom),
            root_cause=SecretRedactor.redact(root_cause),
            accepted_correction=SecretRedactor.redact(accepted_correction),
            prevention_rule=SecretRedactor.redact(prevention_rule),
            enforcement_mechanism=SecretRedactor.redact(enforcement_mechanism),
            supporting_evidence=[SecretRedactor.redact(e) for e in supporting_evidence],
            confidence=confidence,
            applicability_scope=applicability_scope or {},
            review_status=ReviewStatus.PENDING_REVIEW,
            enabled=True,
        )
        vec = compute_text_embedding(
            f"{lesson.programming_language} {lesson.component} {lesson.failure_symptom} {lesson.root_cause} {lesson.prevention_rule}"
        )
        self._lessons[lesson.lesson_id] = lesson
        self._embeddings[lesson.lesson_id] = vec
        self._try_pg_upsert_lesson(lesson, vec)
        return lesson

    def accept_lesson(self, lesson_id: str, verification_passed: bool) -> VerifiedLesson:
        """Step 7-8: Require BOTH verification pass AND explicit human acceptance."""
        if lesson_id not in self._lessons:
            raise KeyError(f"Unknown lesson '{lesson_id}'")
        if not verification_passed:
            raise PermissionError(
                "Cannot accept lesson or promote prevention rule when verification has not passed."
            )
        lesson = self._lessons[lesson_id]
        lesson.review_status = ReviewStatus.ACCEPTED
        lesson.reviewed_at = datetime.now(timezone.utc).isoformat()
        vec = self._embeddings[lesson.lesson_id]
        self._try_pg_upsert_lesson(lesson, vec)

        # Also materialize an accepted Prevention Rule record
        self.store_memory(
            memory_class=MemoryClass.PREVENTION_RULE,
            project_id=lesson.project_id,
            title=f"Rule for {lesson.component}: {lesson.prevention_rule[:80]}",
            content={
                "lesson_id": lesson.lesson_id,
                "prevention_rule": lesson.prevention_rule,
                "enforcement_mechanism": lesson.enforcement_mechanism,
            },
            confidence=lesson.confidence,
            applicability_scope=lesson.applicability_scope,
            is_ai_suggestion=False,
        )
        return lesson

    def edit_lesson(self, lesson_id: str, updates: dict[str, Any]) -> VerifiedLesson:
        if lesson_id not in self._lessons:
            raise KeyError(f"Unknown lesson '{lesson_id}'")
        lesson = self._lessons[lesson_id]
        allowed_fields = {
            "component",
            "failure_symptom",
            "root_cause",
            "accepted_correction",
            "prevention_rule",
            "enforcement_mechanism",
            "applicability_scope",
            "confidence",
            "enabled",
            "review_status",
        }
        for key, value in updates.items():
            if key in allowed_fields:
                if isinstance(value, str):
                    value = SecretRedactor.redact(value)
                setattr(lesson, key, value)
        vec = compute_text_embedding(
            f"{lesson.programming_language} {lesson.component} {lesson.failure_symptom} {lesson.root_cause} {lesson.prevention_rule}"
        )
        self._embeddings[lesson_id] = vec
        self._try_pg_upsert_lesson(lesson, vec)
        return lesson

    def set_lesson_enabled(self, lesson_id: str, enabled: bool) -> VerifiedLesson:
        if lesson_id not in self._lessons:
            raise KeyError(f"Unknown lesson '{lesson_id}'")
        lesson = self._lessons[lesson_id]
        lesson.enabled = enabled
        if not enabled:
            lesson.review_status = ReviewStatus.DISABLED
        elif lesson.review_status == ReviewStatus.DISABLED:
            lesson.review_status = ReviewStatus.ACCEPTED
        return lesson

    def delete_lesson(self, lesson_id: str) -> bool:
        removed = self._lessons.pop(lesson_id, None)
        self._embeddings.pop(lesson_id, None)
        return removed is not None

    def delete_memory(self, memory_id: str) -> bool:
        removed = self._memories.pop(memory_id, None)
        self._embeddings.pop(memory_id, None)
        return removed is not None

    def list_lessons(self, include_unaccepted: bool = True) -> list[VerifiedLesson]:
        items = list(self._lessons.values())
        if not include_unaccepted:
            items = [l for l in items if l.review_status == ReviewStatus.ACCEPTED and l.enabled]
        return items

    def list_memories(self, memory_class: MemoryClass | None = None) -> list[MemoryRecord]:
        items = list(self._memories.values())
        if memory_class:
            items = [m for m in items if m.memory_class == memory_class]
        return items

    def retrieve_relevant_lessons(
        self,
        query: str,
        *,
        programming_language: str | None = None,
        component: str | None = None,
        min_confidence: float = 0.4,
        top_k: int = 5,
    ) -> list[RetrievalMatch]:
        """Steps 9-10: Retrieve accepted, enabled lessons and filter stale/contradictory entries."""
        q_vec = compute_text_embedding(query)
        candidates: list[RetrievalMatch] = []

        # Track latest lesson per (component, failure_symptom) to prevent contradictory duplicates
        seen_signatures: dict[tuple[str, str], VerifiedLesson] = {}

        for lesson in self._lessons.values():
            if not lesson.enabled:
                continue
            if lesson.review_status != ReviewStatus.ACCEPTED:
                continue
            if lesson.confidence < min_confidence:
                continue
            if programming_language and lesson.programming_language.lower() != programming_language.lower():
                continue
            if component and lesson.applicability_scope.get("component_strict") and lesson.component != component:
                continue

            sig = (lesson.component.lower(), lesson.failure_symptom.lower())
            prev = seen_signatures.get(sig)
            if prev is None or lesson.created_at > prev.created_at:
                seen_signatures[sig] = lesson

        for lesson in seen_signatures.values():
            vec = self._embeddings.get(lesson.lesson_id, [])
            sim = cosine_similarity(q_vec, vec)
            lexical_bonus = 0.25 if (component and component.lower() in lesson.component.lower()) else 0.0
            score = round(sim + lexical_bonus, 4)
            candidates.append(
                RetrievalMatch(
                    lesson_id=lesson.lesson_id,
                    score=score,
                    reason=f"Accepted lesson for {lesson.component} ({lesson.programming_language})",
                    lesson=lesson,
                )
            )

        candidates.sort(key=lambda m: m.score, reverse=True)
        return candidates[:top_k]

    def evaluate_retrieval(
        self,
        query: str,
        expected_relevant_ids: set[str],
        recurrence_before: int,
        recurrence_after: int,
        top_k: int = 5,
    ) -> RetrievalEvaluation:
        matches = self.retrieve_relevant_lessons(query, top_k=top_k)
        retrieved_ids = [m.lesson_id for m in matches]
        hits = [lid for lid in retrieved_ids if lid in expected_relevant_ids]
        precision = (len(hits) / len(retrieved_ids)) if retrieved_ids else 0.0
        reduction = (
            ((recurrence_before - recurrence_after) / recurrence_before) * 100.0
            if recurrence_before > 0
            else 0.0
        )
        return RetrievalEvaluation(
            query=query,
            precision_at_k=round(precision, 4),
            retrieved_ids=retrieved_ids,
            relevant_ids=hits,
            recurrence_before=recurrence_before,
            recurrence_after=recurrence_after,
            recurrence_reduction_pct=round(reduction, 2),
        )
