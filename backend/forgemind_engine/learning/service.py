"""User Preference Memory (strictly isolated from correctness) & Slow-Loop Learning Engine."""

from __future__ import annotations

import hashlib
import uuid
from datetime import datetime, timezone
from enum import Enum
from typing import Any
from pydantic import BaseModel, Field

from ..memory import ExperienceMemoryService
from ..truth import EngineeringTruthEngine, TaskState


class PreferenceScope(str, Enum):
    EXPLICIT_PERMANENT = "explicit_permanent"
    CONFIRMED_RECURRING = "confirmed_recurring"
    CONTEXT_SPECIFIC = "context_specific"
    TEMPORARY_SESSION = "temporary_session"


FORBIDDEN_PREFERENCE_PATTERNS = (
    "skip verification",
    "bypass security",
    "ignore tests",
    "disable audit",
    "skip approval",
)


class UserPreference(BaseModel):
    preference_id: str
    user_id: str = "default"
    project_id: str | None = None
    scope: PreferenceScope
    preference_key: str
    preference_value: str
    occurrence_count: int = 1
    confirmed_by_user: bool = False
    enabled: bool = True
    created_at: str = Field(default_factory=lambda: datetime.now(timezone.utc).isoformat())
    updated_at: str = Field(default_factory=lambda: datetime.now(timezone.utc).isoformat())


class PromptPolicyVersion(BaseModel):
    version_id: str
    component: str  # "generator_prompt" | "critic_prompt" | "retrieval_strategy" | "policy_rules"
    semantic_version: str
    content: str
    checksum_sha256: str
    status: str  # "draft" | "active" | "rolled_back" | "archived"
    benchmark_score: float | None = None
    created_at: str = Field(default_factory=lambda: datetime.now(timezone.utc).isoformat())
    activated_at: str | None = None


class CriticOutcome(BaseModel):
    finding_id: str
    task_id: str
    category: str
    severity: str
    label: str  # "true_positive" | "false_positive" | "missed_defect"


class SlowLoopEvaluationReport(BaseModel):
    eval_id: str
    episodes_analyzed: int
    generator_first_pass_rate: float
    generator_verified_rate: float
    critic_true_positive_rate: float
    critic_false_positive_rate: float
    critic_missed_defects: int
    accepted_lessons_count: int
    active_versions: dict[str, str]
    evaluated_at: str = Field(default_factory=lambda: datetime.now(timezone.utc).isoformat())


class UserPreferenceService:
    """Stores user workflow/style preferences separately from engineering truth."""

    def __init__(self) -> None:
        self._prefs: dict[str, UserPreference] = {}
        self._recurring_candidates: dict[str, UserPreference] = {}

    @staticmethod
    def _validate_safety(key: str, value: str) -> None:
        combined = f"{key} {value}".lower()
        for forbidden in FORBIDDEN_PREFERENCE_PATTERNS:
            if forbidden in combined:
                raise PermissionError(
                    f"Preference rejected by safety firewall: cannot override engineering correctness ('{forbidden}')."
                )

    def set_preference(
        self,
        *,
        preference_key: str,
        preference_value: str,
        scope: PreferenceScope,
        project_id: str | None = None,
        user_id: str = "default",
    ) -> UserPreference:
        self._validate_safety(preference_key, preference_value)
        pref = UserPreference(
            preference_id=f"pref-{uuid.uuid4().hex[:8]}",
            user_id=user_id,
            project_id=project_id,
            scope=scope,
            preference_key=preference_key,
            preference_value=preference_value,
            confirmed_by_user=(scope != PreferenceScope.TEMPORARY_SESSION),
            enabled=True,
        )
        self._prefs[pref.preference_id] = pref
        return pref

    def observe_pattern(self, preference_key: str, preference_value: str, project_id: str | None = None) -> dict[str, Any]:
        """Track recurring instruction without silently promoting a one-time preference."""
        self._validate_safety(preference_key, preference_value)
        sig = f"{project_id or '*'}:{preference_key}:{preference_value}"
        cand = self._recurring_candidates.get(sig)
        if cand is None:
            cand = UserPreference(
                preference_id=f"cand-{uuid.uuid4().hex[:8]}",
                project_id=project_id,
                scope=PreferenceScope.CONFIRMED_RECURRING,
                preference_key=preference_key,
                preference_value=preference_value,
                occurrence_count=1,
                confirmed_by_user=False,
                enabled=False,
            )
            self._recurring_candidates[sig] = cand
        else:
            cand.occurrence_count += 1
            cand.updated_at = datetime.now(timezone.utc).isoformat()
        return {
            "candidate": cand.model_dump(),
            "ready_for_confirmation": cand.occurrence_count >= 3 and not cand.confirmed_by_user,
        }

    def confirm_recurring(self, candidate_id: str) -> UserPreference:
        for sig, cand in list(self._recurring_candidates.items()):
            if cand.preference_id == candidate_id:
                cand.confirmed_by_user = True
                cand.enabled = True
                self._prefs[cand.preference_id] = cand
                self._recurring_candidates.pop(sig, None)
                return cand
        raise KeyError(f"Unknown recurring candidate '{candidate_id}'")

    def list_preferences(self, include_disabled: bool = True) -> list[UserPreference]:
        items = list(self._prefs.values())
        if not include_disabled:
            items = [p for p in items if p.enabled]
        return items

    def list_pending_candidates(self) -> list[UserPreference]:
        return [c for c in self._recurring_candidates.values() if c.occurrence_count >= 3]

    def toggle_preference(self, preference_id: str, enabled: bool) -> UserPreference:
        if preference_id not in self._prefs:
            raise KeyError(f"Unknown preference '{preference_id}'")
        self._prefs[preference_id].enabled = enabled
        self._prefs[preference_id].updated_at = datetime.now(timezone.utc).isoformat()
        return self._prefs[preference_id]

    def delete_preference(self, preference_id: str) -> bool:
        return self._prefs.pop(preference_id, None) is not None


class SlowLoopLearningEngine:
    """Offline Slow Loop: evaluates Generator & Critic separately, versions rules, supports rollback."""

    def __init__(self, truth: EngineeringTruthEngine, memory: ExperienceMemoryService) -> None:
        self.truth = truth
        self.memory = memory
        self._critic_outcomes: list[CriticOutcome] = []
        self._versions: dict[str, PromptPolicyVersion] = {}
        self._history_evals: list[SlowLoopEvaluationReport] = []
        self._seed_initial_versions()

    def _seed_initial_versions(self) -> None:
        for comp, content in [
            ("generator_prompt", "v1.0.0: Read before write, state assumptions, emit verifiable code."),
            ("critic_prompt", "v1.0.0: Independent review for security, edge cases, and missing tests."),
            ("retrieval_strategy", "v1.0.0: pgvector 384-d cosine + component/language applicability gate."),
        ]:
            vid = f"ver-{comp}-1.0.0"
            self._versions[vid] = PromptPolicyVersion(
                version_id=vid,
                component=comp,
                semantic_version="1.0.0",
                content=content,
                checksum_sha256=hashlib.sha256(content.encode("utf-8")).hexdigest()[:16],
                status="active",
                benchmark_score=0.75,
                activated_at=datetime.now(timezone.utc).isoformat(),
            )

    def record_critic_outcome(self, outcome: CriticOutcome) -> None:
        self._critic_outcomes.append(outcome)

    def create_candidate_version(
        self, component: str, semantic_version: str, content: str, benchmark_score: float | None = None
    ) -> PromptPolicyVersion:
        vid = f"ver-{component}-{semantic_version}-{uuid.uuid4().hex[:4]}"
        ver = PromptPolicyVersion(
            version_id=vid,
            component=component,
            semantic_version=semantic_version,
            content=content,
            checksum_sha256=hashlib.sha256(content.encode("utf-8")).hexdigest()[:16],
            status="draft",
            benchmark_score=benchmark_score,
        )
        self._versions[vid] = ver
        return ver

    def deploy_version(self, version_id: str, min_benchmark_score: float = 0.7) -> PromptPolicyVersion:
        if version_id not in self._versions:
            raise KeyError(f"Unknown version '{version_id}'")
        cand = self._versions[version_id]
        if cand.benchmark_score is not None and cand.benchmark_score < min_benchmark_score:
            raise ValueError(
                f"Benchmark gate rejected deployment: score {cand.benchmark_score} < {min_benchmark_score}."
            )
        for v in self._versions.values():
            if v.component == cand.component and v.status == "active":
                v.status = "archived"
        cand.status = "active"
        cand.activated_at = datetime.now(timezone.utc).isoformat()
        return cand

    def rollback_version(self, target_version_id: str) -> PromptPolicyVersion:
        if target_version_id not in self._versions:
            raise KeyError(f"Unknown version '{target_version_id}'")
        target = self._versions[target_version_id]
        for v in self._versions.values():
            if v.component == target.component and v.status == "active":
                v.status = "rolled_back"
        target.status = "active"
        target.activated_at = datetime.now(timezone.utc).isoformat()
        return target

    def list_versions(self) -> list[PromptPolicyVersion]:
        return list(self._versions.values())

    def run_slow_loop_evaluation(self) -> SlowLoopEvaluationReport:
        tasks = self.truth.list_tasks()
        total = len(tasks)
        verified_or_accepted = [
            t for t in tasks if t.state in (TaskState.VERIFIED, TaskState.ACCEPTED)
        ]
        first_pass = [
            t
            for t in verified_or_accepted
            if len(t.evidence) <= max(1, len(t.acceptance_criteria))
        ]
        gen_first_rate = round((len(first_pass) / total), 4) if total else 0.0
        gen_ver_rate = round((len(verified_or_accepted) / total), 4) if total else 0.0

        tp = sum(1 for c in self._critic_outcomes if c.label == "true_positive")
        fp = sum(1 for c in self._critic_outcomes if c.label == "false_positive")
        fn = sum(1 for c in self._critic_outcomes if c.label == "missed_defect")
        denom = tp + fp
        tp_rate = round((tp / denom), 4) if denom else 0.0
        fp_rate = round((fp / denom), 4) if denom else 0.0

        active_versions = {
            v.component: v.semantic_version
            for v in self._versions.values()
            if v.status == "active"
        }

        report = SlowLoopEvaluationReport(
            eval_id=f"eval-{uuid.uuid4().hex[:8]}",
            episodes_analyzed=total,
            generator_first_pass_rate=gen_first_rate,
            generator_verified_rate=gen_ver_rate,
            critic_true_positive_rate=tp_rate,
            critic_false_positive_rate=fp_rate,
            critic_missed_defects=fn,
            accepted_lessons_count=len(self.memory.list_lessons(include_unaccepted=False)),
            active_versions=active_versions,
        )
        self._history_evals.append(report)
        return report
