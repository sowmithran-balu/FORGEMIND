"""Engineering Truth Engine — deterministic verification & task state governance."""

from __future__ import annotations

import hashlib
import os
import platform
import subprocess
import time
import uuid
from datetime import datetime, timezone

from ..security import SecretRedactor
from .models import (
    AcceptanceCriterion,
    EvidenceRecord,
    TaskState,
    TruthTask,
    VerificationReview,
)

VALID_TRANSITIONS: dict[TaskState, set[TaskState]] = {
    TaskState.DRAFT: {TaskState.PLANNED, TaskState.CANCELLED, TaskState.BLOCKED},
    TaskState.PLANNED: {TaskState.RUNNING, TaskState.AWAITING_APPROVAL, TaskState.CANCELLED, TaskState.BLOCKED},
    TaskState.RUNNING: {
        TaskState.AWAITING_APPROVAL,
        TaskState.VERIFYING,
        TaskState.NEEDS_REPAIR,
        TaskState.CANCELLED,
        TaskState.BLOCKED,
    },
    TaskState.AWAITING_APPROVAL: {
        TaskState.RUNNING,
        TaskState.VERIFYING,
        TaskState.REJECTED,
        TaskState.CANCELLED,
    },
    TaskState.VERIFYING: {
        TaskState.VERIFIED,
        TaskState.VERIFICATION_FAILED,
        TaskState.NEEDS_REPAIR,
        TaskState.CANCELLED,
    },
    TaskState.NEEDS_REPAIR: {TaskState.RUNNING, TaskState.VERIFYING, TaskState.CANCELLED, TaskState.BLOCKED},
    TaskState.VERIFICATION_FAILED: {TaskState.NEEDS_REPAIR, TaskState.RUNNING, TaskState.VERIFYING, TaskState.REJECTED},
    TaskState.VERIFIED: {TaskState.ACCEPTED, TaskState.REJECTED},
    TaskState.ACCEPTED: set(),
    TaskState.REJECTED: {TaskState.NEEDS_REPAIR, TaskState.DRAFT},
    TaskState.CANCELLED: set(),
    TaskState.BLOCKED: {TaskState.PLANNED, TaskState.RUNNING, TaskState.CANCELLED},
}


class EngineeringTruthEngine:
    """Determines objectively whether engineering tasks passed verification."""

    def __init__(self) -> None:
        self._tasks: dict[str, TruthTask] = {}

    def create_task(
        self,
        project_id: str,
        title: str,
        created_by: str,
        criteria: list[AcceptanceCriterion] | None = None,
    ) -> TruthTask:
        task = TruthTask(
            task_id=f"task-{uuid.uuid4().hex[:10]}",
            project_id=project_id,
            title=title,
            state=TaskState.DRAFT,
            acceptance_criteria=criteria or [],
            created_by=created_by,
        )
        self._tasks[task.task_id] = task
        return task

    def get_task(self, task_id: str) -> TruthTask:
        if task_id not in self._tasks:
            raise KeyError(f"Unknown task '{task_id}'")
        return self._tasks[task_id]

    def list_tasks(self) -> list[TruthTask]:
        return list(self._tasks.values())

    def add_criterion(self, task_id: str, criterion: AcceptanceCriterion) -> TruthTask:
        task = self.get_task(task_id)
        task.acceptance_criteria.append(criterion)
        task.updated_at = datetime.now(timezone.utc).isoformat()
        return task

    def transition(self, task_id: str, next_state: TaskState, reason: str | None = None) -> TruthTask:
        task = self.get_task(task_id)
        allowed = VALID_TRANSITIONS.get(task.state, set())
        if next_state not in allowed:
            raise ValueError(f"Invalid transition from '{task.state.value}' to '{next_state.value}'")

        if next_state == TaskState.VERIFIED:
            review = self.build_review(task_id)
            if not review.passed:
                raise PermissionError(
                    f"Cannot mark task Verified: {review.summary}"
                )

        if next_state == TaskState.ACCEPTED and task.state != TaskState.VERIFIED:
            raise PermissionError("Cannot accept a task that has not reached Verified state.")

        task.state = next_state
        if reason:
            task.review_notes = reason
        task.updated_at = datetime.now(timezone.utc).isoformat()
        return task

    def _probe_tool_version(self, criterion: AcceptanceCriterion, cwd: str) -> str:
        cmd = criterion.version_cmd or [criterion.command, "--version"]
        try:
            proc = subprocess.run(
                cmd,
                cwd=cwd,
                capture_output=True,
                text=True,
                timeout=5,
                shell=(os.name == "nt" and criterion.command in ("npm", "npx")),
            )
            out = (proc.stdout or proc.stderr or "").strip().splitlines()
            return out[0][:120] if out else "unknown"
        except Exception:
            return "unavailable"

    def run_verification(self, task_id: str, workspace_root: str, timeout_sec: int = 60) -> VerificationReview:
        task = self.get_task(task_id)
        if task.state in (TaskState.DRAFT, TaskState.PLANNED, TaskState.RUNNING, TaskState.AWAITING_APPROVAL, TaskState.NEEDS_REPAIR, TaskState.VERIFICATION_FAILED):
            task.state = TaskState.VERIFYING

        if not task.acceptance_criteria:
            task.state = TaskState.VERIFICATION_FAILED
            task.updated_at = datetime.now(timezone.utc).isoformat()
            return self.build_review(task_id)

        for criterion in task.acceptance_criteria:
            started = time.perf_counter()
            tool_version = self._probe_tool_version(criterion, workspace_root)
            env_info = {
                "os": platform.platform(),
                "python": platform.python_version(),
                "cwd": workspace_root,
            }
            try:
                proc = subprocess.run(
                    [criterion.command, *criterion.args],
                    cwd=workspace_root,
                    capture_output=True,
                    text=True,
                    timeout=timeout_sec,
                    shell=(os.name == "nt" and criterion.command in ("npm", "npx")),
                )
                exit_code = proc.returncode
                stdout = SecretRedactor.redact(proc.stdout or "")[:8000]
                stderr = SecretRedactor.redact(proc.stderr or "")[:8000]
            except subprocess.TimeoutExpired as exc:
                exit_code = 124
                stdout = SecretRedactor.redact(str(exc.stdout or ""))[:8000]
                stderr = f"Verification timed out after {timeout_sec}s"
            except Exception as exc:
                exit_code = 127
                stdout = ""
                stderr = SecretRedactor.redact(str(exc))

            duration_ms = int((time.perf_counter() - started) * 1000)
            digest_payload = f"{task_id}|{criterion.criterion_id}|{exit_code}|{stdout}|{stderr}".encode("utf-8")
            artifact_sha256 = hashlib.sha256(digest_payload).hexdigest()

            record = EvidenceRecord(
                evidence_id=f"ev-{uuid.uuid4().hex[:10]}",
                task_id=task_id,
                criterion_id=criterion.criterion_id,
                check_kind=criterion.check_kind,
                command=f"{criterion.command} {' '.join(criterion.args)}".strip(),
                tool_version=tool_version,
                environment_info=env_info,
                exit_code=exit_code,
                passed=(exit_code == 0),
                duration_ms=duration_ms,
                stdout_excerpt=stdout,
                stderr_excerpt=stderr,
                artifact_sha256=artifact_sha256,
                provenance=f"local-subprocess:{criterion.command}",
            )
            task.evidence.append(record)

        review = self.build_review(task_id)
        task.state = TaskState.VERIFIED if review.passed else TaskState.VERIFICATION_FAILED
        task.updated_at = datetime.now(timezone.utc).isoformat()
        return review

    def record_external_evidence(self, task_id: str, record: EvidenceRecord) -> TruthTask:
        task = self.get_task(task_id)
        task.evidence.append(record)
        task.updated_at = datetime.now(timezone.utc).isoformat()
        return task

    def human_review(self, task_id: str, reviewer: str, accept: bool, notes: str = "") -> TruthTask:
        task = self.get_task(task_id)
        if accept:
            if task.state != TaskState.VERIFIED:
                raise PermissionError("Human acceptance requires task to be Verified first.")
            task.reviewed_by = reviewer
            task.review_notes = notes or "Accepted after objective verification."
            task.state = TaskState.ACCEPTED
        else:
            task.reviewed_by = reviewer
            task.review_notes = notes or "Rejected during review."
            task.state = TaskState.REJECTED
        task.updated_at = datetime.now(timezone.utc).isoformat()
        return task

    def build_review(self, task_id: str) -> VerificationReview:
        task = self.get_task(task_id)
        latest_by_criterion: dict[str, EvidenceRecord] = {}
        for ev in task.evidence:
            latest_by_criterion[ev.criterion_id] = ev

        missing: list[str] = []
        failed: list[str] = []
        passed_list: list[str] = []

        for crit in task.acceptance_criteria:
            ev = latest_by_criterion.get(crit.criterion_id)
            if ev is None:
                if crit.required:
                    missing.append(f"{crit.criterion_id} ({crit.description})")
                continue
            if ev.passed:
                passed_list.append(f"{crit.criterion_id} (exit 0, {ev.duration_ms}ms)")
            elif crit.required:
                failed.append(f"{crit.criterion_id} (exit {ev.exit_code})")

        if not task.acceptance_criteria:
            return VerificationReview(
                task_id=task_id,
                state=task.state,
                passed=False,
                summary="No acceptance criteria defined; verification cannot pass.",
                evidence_count=len(task.evidence),
            )

        all_ok = len(missing) == 0 and len(failed) == 0 and len(passed_list) > 0
        if all_ok:
            summary = f"All {len(passed_list)} required check(s) passed with objective execution evidence."
        else:
            reasons = []
            if missing:
                reasons.append(f"Missing required checks: {', '.join(missing)}")
            if failed:
                reasons.append(f"Failed required checks: {', '.join(failed)}")
            summary = "; ".join(reasons) or "Verification incomplete."

        return VerificationReview(
            task_id=task_id,
            state=task.state,
            passed=all_ok,
            summary=summary,
            missing_required_checks=missing,
            failed_checks=failed,
            passed_checks=passed_list,
            evidence_count=len(task.evidence),
        )
