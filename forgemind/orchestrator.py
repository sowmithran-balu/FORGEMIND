"""Hybrid Orchestrator: Planner -> Context -> Generator -> Critic -> Scratch Verifier -> Approval -> Memory."""

from __future__ import annotations

import argparse
import difflib
import json
import shutil
import sys
import tempfile
from collections.abc import Callable
from pathlib import Path, PurePosixPath, PureWindowsPath
from typing import Any

from .agents import CriticAgent, GeneratorAgent, PatchProposal, PlannerAgent
from .context import RepositoryIndexer
from .memory import MemoryStore
from .router import ModelRouter
from .verification import DeterministicVerifier, Evidence


PROTECTED_WRITE_DIRS = {".git", ".venv", ".forgemind"}


def _validate_rel_path(root: Path, rel: str) -> tuple[str, Path]:
    if not isinstance(rel, str):
        raise ValueError(f"Invalid path type: {type(rel).__name__}")
    norm = rel.replace("\\", "/").strip()
    if not norm or norm == "." or norm.endswith("/"):
        raise ValueError(f"Empty or directory target path is not allowed: {rel!r}")
    if (
        norm.startswith("/")
        or Path(rel).is_absolute()
        or PurePosixPath(norm).is_absolute()
        or PureWindowsPath(rel).is_absolute()
        or bool(PureWindowsPath(rel).drive)
    ):
        raise ValueError(f"Absolute path is not allowed: {rel!r}")
    dest = (root / norm).resolve()
    rel_resolved = dest.relative_to(root)  # raises ValueError on traversal
    if dest == root:
        raise ValueError(f"Target path resolves to workspace root: {rel!r}")
    if dest.exists() and dest.is_dir():
        raise ValueError(f"Target path is a directory: {rel!r}")
    if any(part in PROTECTED_WRITE_DIRS for part in rel_resolved.parts):
        raise ValueError(f"Writing to protected directory is forbidden: {rel!r}")
    return rel_resolved.as_posix(), dest


def _apply_files_to_dir(target_dir: Path, files: dict[str, str]) -> dict[str, str]:
    """Write proposed files strictly inside target_dir and return computed unified diffs."""
    diffs: dict[str, str] = {}
    original_texts: dict[str, str] = {}
    root = target_dir.resolve()
    for rel, new_text in files.items():
        clean_rel, dest = _validate_rel_path(root, rel)
        if clean_rel not in original_texts:
            original_texts[clean_rel] = dest.read_text(encoding="utf-8", errors="ignore") if dest.exists() else ""
        dest.parent.mkdir(parents=True, exist_ok=True)
        dest.write_text(new_text, encoding="utf-8")
        diff_lines = difflib.unified_diff(
            original_texts[clean_rel].splitlines(keepends=True),
            new_text.splitlines(keepends=True),
            fromfile=f"a/{clean_rel}",
            tofile=f"b/{clean_rel}",
        )
        diffs[clean_rel] = "".join(diff_lines)
    return diffs


def _evidence_signature(evidence: list[Evidence]) -> str:
    parts: list[str] = []
    for e in evidence:
        if e.passed:
            detail: Any = "ok"
        elif e.parsed_failures:
            detail = e.parsed_failures
        else:
            detail = [ln.strip() for ln in e.log_excerpt.splitlines() if ln.strip()][-5:]
        parts.append(f"{e.command}:{e.exit_code}:{detail}")
    return "|".join(parts)


def _copy_workspace_to_scratch(src: Path, dst: Path) -> None:
    ignore = shutil.ignore_patterns(".git", "node_modules", ".venv", "dist", "build", "__pycache__", ".forgemind")
    shutil.copytree(src, dst, ignore=ignore, dirs_exist_ok=True)


class HybridOrchestrator:
    """Coordinates planning, patch synthesis, independent Critic review, and scratch verification."""

    def __init__(
        self,
        workspace_root: str | Path,
        router: ModelRouter,
        *,
        tools: list[str] | None = None,
        max_critic_rounds: int = 2,
        max_repair_rounds: int = 2,
        max_token_budget: int = 60000,
    ) -> None:
        self.root = Path(workspace_root).resolve()
        self.router = router
        self.tools = list(tools) if tools is not None else ["pytest"]
        self.max_critic_rounds = max_critic_rounds
        self.max_repair_rounds = max_repair_rounds
        self.max_token_budget = max_token_budget
        self.planner = PlannerAgent(router)
        self.generator = GeneratorAgent(router)
        self.critic = CriticAgent(router)
        self.indexer = RepositoryIndexer(self.root)
        self.memory = MemoryStore(self.root)

    def run(
        self,
        task: str,
        *,
        on_event: Callable[[dict[str, Any]], None] | None = None,
        approve_callback: Callable[[dict[str, Any]], bool] | None = None,
    ) -> dict[str, Any]:
        events: list[dict[str, Any]] = []
        tokens_spent = 0

        def emit(kind: str, payload: dict[str, Any]) -> None:
            ev = {"type": kind, **payload}
            events.append(ev)
            if on_event is not None:
                on_event(ev)

        self.indexer.build_and_save()
        recalled = self.memory.recall(task, k=2)
        context_summary = self.indexer.retrieve(task, token_budget=1800)
        if recalled:
            context_summary += "\n\nVerified Memory Recall:\n" + "\n".join(r["task"] for r in recalled)

        plan = self.planner.plan(task, context_summary)
        tokens_spent += plan.tokens_used
        emit("plan", {"plan": plan.model_dump()})

        applied_files: list[str] = []
        all_evidence: list[Evidence] = []
        pending_commits: list[dict[str, Any]] = []
        final_status = "completed"

        for step in plan.steps:
            step_context = self.indexer.retrieve(f"{task} {step.description} {' '.join(step.target_files)}")
            verify_feedback = ""
            critic_feedback = ""
            prev_failure_sig: str | None = None
            step_verified = False
            verified_proposal: PatchProposal | None = None
            verified_diffs: dict[str, str] = {}
            step_evidence: list[Evidence] = []

            for repair_round in range(self.max_repair_rounds + 1):
                if tokens_spent >= self.max_token_budget:
                    final_status = "budget_exhausted"
                    emit("stopped", {"reason": "token_budget_exceeded", "tokens_spent": tokens_spent})
                    break

                proposal: PatchProposal | None = None
                critic_ok = False
                budget_hit = False

                # Critic loop
                for critic_round in range(self.max_critic_rounds + 1):
                    if tokens_spent >= self.max_token_budget:
                        final_status = "budget_exhausted"
                        emit("stopped", {"reason": "token_budget_exceeded", "tokens_spent": tokens_spent})
                        budget_hit = True
                        break

                    combined_feedback = "\n\n".join(p for p in (verify_feedback, critic_feedback) if p)
                    proposal = self.generator.propose_patch(step, step_context, feedback=combined_feedback)
                    tokens_spent += proposal.tokens_used
                    emit(
                        "generate",
                        {
                            "step_id": step.step_id,
                            "round": repair_round + 1,
                            "critic_round": critic_round + 1,
                            "summary": proposal.summary,
                            "files": list(proposal.files.keys()),
                        },
                    )
                    if tokens_spent >= self.max_token_budget:
                        final_status = "budget_exhausted"
                        emit("stopped", {"reason": "token_budget_exceeded", "tokens_spent": tokens_spent})
                        budget_hit = True
                        break

                    verdict = self.critic.review(step, proposal, step_context)
                    tokens_spent += verdict.tokens_used
                    emit(
                        "critic",
                        {
                            "step_id": step.step_id,
                            "approved": verdict.approved,
                            "reason": verdict.reason,
                            "issues": [i.model_dump() for i in verdict.issues],
                            "counterexamples": verdict.counterexamples,
                        },
                    )
                    if verdict.approved:
                        critic_ok = True
                        break
                    issues_txt = "; ".join(i.issue for i in verdict.issues) or verdict.reason
                    critic_feedback = f"Critic rejected patch: {issues_txt}"

                if budget_hit:
                    break

                if not critic_ok or proposal is None:
                    final_status = "critic_rejected"
                    emit("blocked", {"step_id": step.step_id, "reason": "Critic rejected all rounds"})
                    break

                # Verify inside isolated scratch directory (never touch real workspace until checks pass)
                with tempfile.TemporaryDirectory(prefix="fg-verify-") as tmpdir:
                    scratch = Path(tmpdir)
                    _copy_workspace_to_scratch(self.root, scratch)
                    for staged in pending_commits:
                        _apply_files_to_dir(scratch, staged["files"])
                    try:
                        diffs = _apply_files_to_dir(scratch, proposal.files)
                    except ValueError as sec_exc:
                        final_status = "security_blocked"
                        emit("blocked", {"step_id": step.step_id, "reason": str(sec_exc)})
                        break

                    verifier = DeterministicVerifier(scratch)
                    step_evidence = verifier.run_applicable_checks(self.tools)
                    checks_passed = bool(step_evidence) and all(e.passed for e in step_evidence)
                    emit(
                        "verify",
                        {
                            "step_id": step.step_id,
                            "evidence": [e.model_dump() for e in step_evidence],
                            "passed": checks_passed,
                        },
                    )

                if checks_passed:
                    step_verified = True
                    verified_proposal = proposal
                    verified_diffs = diffs
                    break

                failure_sig = _evidence_signature(step_evidence)
                if prev_failure_sig is not None and failure_sig == prev_failure_sig:
                    final_status = "no_progress"
                    emit("blocked", {"step_id": step.step_id, "reason": "Identical verification failure repeated"})
                    break
                prev_failure_sig = failure_sig
                verify_feedback = "\n".join(
                    f"Command `{e.command}` failed (exit {e.exit_code}): {e.log_excerpt[:800]}"
                    for e in step_evidence
                    if not e.passed
                )
                critic_feedback = ""

            if not step_verified or verified_proposal is None:
                if final_status == "completed":
                    final_status = "verification_failed"
                break

            if not verified_proposal.files:
                all_evidence.extend(step_evidence)
                emit("skipped", {"step_id": step.step_id, "reason": "empty_proposal"})
                continue

            approved_by_user = True
            if approve_callback is not None:
                approved_by_user = approve_callback(
                    {
                        "step_id": step.step_id,
                        "summary": verified_proposal.summary,
                        "files": verified_proposal.files,
                        "diffs": verified_diffs,
                        "evidence": [e.model_dump() for e in step_evidence],
                    }
                )

            if not approved_by_user:
                final_status = "rejected_by_user"
                emit("rejected", {"step_id": step.step_id})
                break

            pending_commits.append(
                {
                    "step": step,
                    "summary": verified_proposal.summary,
                    "files": verified_proposal.files,
                    "diffs": verified_diffs,
                    "evidence": step_evidence,
                }
            )

        if final_status == "completed":
            for commit in pending_commits:
                applied_diffs = _apply_files_to_dir(self.root, commit["files"])
                for fpath in applied_diffs:
                    if fpath not in applied_files:
                        applied_files.append(fpath)
                all_evidence.extend(commit["evidence"])
                combined_diff = "\n".join(commit["diffs"].values())
                self.memory.record_verified_outcome(
                    task=f"{task} :: {commit['step'].description}",
                    patch=combined_diff or commit["summary"],
                    evidence=commit["evidence"],
                    verdict="verified",
                )
                emit("applied", {"step_id": commit["step"].step_id, "files": list(applied_diffs.keys())})

        emit(
            "done",
            {
                "status": final_status,
                "applied_files": applied_files,
                "tokens_spent": tokens_spent,
            },
        )
        return {
            "status": final_status,
            "plan": plan.model_dump(),
            "applied_files": applied_files,
            "evidence": [e.model_dump() for e in all_evidence],
            "events": events,
            "tokens_spent": tokens_spent,
        }


def _stdio_main() -> int:
    parser = argparse.ArgumentParser(description="Run FORGEMIND HybridOrchestrator over JSON-lines stdio.")
    parser.add_argument("--workspace", required=True)
    parser.add_argument("--task", required=True)
    parser.add_argument("--tools", nargs="*", default=["pytest"])
    args = parser.parse_args()

    router = ModelRouter.from_yaml()
    orch = HybridOrchestrator(args.workspace, router, tools=args.tools)

    def emit_line(ev: dict[str, Any]) -> None:
        print(json.dumps(ev), flush=True)

    def wait_approval(req: dict[str, Any]) -> bool:
        emit_line({"type": "approval_required", **req})
        line = sys.stdin.readline()
        if not line:
            return False
        try:
            payload = json.loads(line)
        except json.JSONDecodeError:
            return False
        return isinstance(payload, dict) and bool(payload.get("approved", False))

    result = orch.run(args.task, on_event=emit_line, approve_callback=wait_approval)
    return 0 if result.get("status") == "completed" else 1


if __name__ == "__main__":
    raise SystemExit(_stdio_main())
