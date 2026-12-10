"""Typed Pydantic agent roles (Planner, Generator, Critic) built over ModelRouter."""

from __future__ import annotations

import json
import re
from typing import Any

from pydantic import BaseModel, Field

from .router import ModelRouter


class PlanStep(BaseModel):
    step_id: str
    description: str
    target_files: list[str] = Field(default_factory=list)
    acceptance_criteria: list[str] = Field(default_factory=list)


class ExecutionPlan(BaseModel):
    goal: str
    steps: list[PlanStep] = Field(default_factory=list)
    tokens_used: int = 0


class PatchProposal(BaseModel):
    summary: str
    files: dict[str, str] = Field(default_factory=dict)
    diff: str = ""
    tokens_used: int = 0


class CriticFinding(BaseModel):
    severity: str = "medium"
    issue: str
    file: str = ""


class CriticVerdict(BaseModel):
    approved: bool
    issues: list[CriticFinding] = Field(default_factory=list)
    counterexamples: list[str] = Field(default_factory=list)
    reason: str = ""
    tokens_used: int = 0


def _try_parse_json_dict(text: str) -> dict[str, Any] | None:
    stripped = text.strip()
    if not stripped:
        return None
    try:
        parsed = json.loads(stripped)
        if isinstance(parsed, dict):
            return parsed
    except json.JSONDecodeError:
        pass
    decoder = json.JSONDecoder()
    for idx, ch in enumerate(stripped):
        if ch != "{":
            continue
        try:
            parsed, _ = decoder.raw_decode(stripped, idx)
            if isinstance(parsed, dict):
                return parsed
        except json.JSONDecodeError:
            continue
    return None


def _extract_json_dict(raw: str) -> dict[str, Any]:
    if not raw:
        return {}
    for fence in re.finditer(r"```(?:json)?\s*\r?\n([\s\S]*?)\r?\n```", raw):
        parsed = _try_parse_json_dict(fence.group(1))
        if parsed is not None:
            return parsed
    return _try_parse_json_dict(raw) or {}


class PlannerAgent:
    """Produces an ordered execution plan with acceptance criteria."""

    def __init__(self, router: ModelRouter) -> None:
        self.router = router

    def plan(self, task: str, context_summary: str) -> ExecutionPlan:
        messages = [
            {
                "role": "system",
                "content": (
                    "You are the PlannerAgent. Return strict JSON: "
                    '{"steps": [{"step_id": "s1", "description": "...", "target_files": ["..."], "acceptance_criteria": ["..."]}]}.'
                ),
            },
            {"role": "user", "content": f"Task: {task}\n\nRepository Context:\n{context_summary}"},
        ]
        resp = self.router.route("planning", messages, role="Planner")
        data = _extract_json_dict(resp.content)
        raw_steps = data.get("steps")
        steps: list[PlanStep] = []
        if isinstance(raw_steps, list):
            for idx, s in enumerate(raw_steps, start=1):
                if isinstance(s, dict):
                    raw_targets = s.get("target_files")
                    raw_criteria = s.get("acceptance_criteria")
                    steps.append(
                        PlanStep(
                            step_id=str(s.get("step_id") or f"s{idx}"),
                            description=str(s.get("description") or task),
                            target_files=[str(f) for f in raw_targets] if isinstance(raw_targets, list) else [],
                            acceptance_criteria=[str(a) for a in raw_criteria] if isinstance(raw_criteria, list) else [],
                        )
                    )
        if not steps:
            steps = [PlanStep(step_id="s1", description=task, acceptance_criteria=["Verification checks pass"])]
        return ExecutionPlan(
            goal=task,
            steps=steps,
            tokens_used=resp.input_tokens + resp.output_tokens,
        )


class GeneratorAgent:
    """Proposes concrete code patches (full file outputs + unified diff) for a plan step."""

    def __init__(self, router: ModelRouter) -> None:
        self.router = router

    def propose_patch(
        self,
        step: PlanStep,
        context_pack: str,
        feedback: str = "",
    ) -> PatchProposal:
        user_msg = (
            f"Step ({step.step_id}): {step.description}\n"
            f"Acceptance criteria: {', '.join(step.acceptance_criteria)}\n\n"
            f"Context:\n{context_pack}\n"
        )
        if feedback:
            user_msg += f"\nFeedback / Failing Evidence to fix:\n{feedback}\n"

        messages = [
            {
                "role": "system",
                "content": (
                    "You are the GeneratorAgent. Produce strict JSON: "
                    '{"summary": "...", "files": {"relative/path.py": "full file content"}, "diff": "optional unified diff"}.'
                ),
            },
            {"role": "user", "content": user_msg},
        ]
        resp = self.router.route("codegen", messages, role="Generator")
        data = _extract_json_dict(resp.content)
        raw_files = data.get("files")
        files = (
            {
                str(k).replace("\\", "/"): str(v)
                for k, v in raw_files.items()
                if isinstance(k, str) and isinstance(v, str)
            }
            if isinstance(raw_files, dict)
            else {}
        )
        return PatchProposal(
            summary=str(data.get("summary") or f"Patch for {step.step_id}"),
            files=files,
            diff=str(data.get("diff") or ""),
            tokens_used=resp.input_tokens + resp.output_tokens,
        )


class CriticAgent:
    """Independent adversarial reviewer using the 'review' route and distinct prompt."""

    def __init__(self, router: ModelRouter) -> None:
        self.router = router

    def review(self, step: PlanStep, proposal: PatchProposal, context_pack: str) -> CriticVerdict:
        messages = [
            {
                "role": "system",
                "content": (
                    "You are the independent Critic / Discriminator. Challenge edge cases, bugs, security gaps, "
                    "and requirement adherence without trusting Generator claims. Return strict JSON: "
                    '{"approved": true|false, "issues": [{"severity": "high|medium|low", "issue": "...", "file": "..."}], '
                    '"counterexamples": ["..."], "reason": "..."}.'
                ),
            },
            {
                "role": "user",
                "content": (
                    f"Step: {step.description}\nCriteria: {', '.join(step.acceptance_criteria)}\n"
                    f"Proposed summary: {proposal.summary}\nProposed files:\n{json.dumps(proposal.files, indent=2)}\n"
                    f"Context excerpt:\n{context_pack[:2500]}"
                ),
            },
        ]
        resp = self.router.route("review", messages, role="Critic")
        data = _extract_json_dict(resp.content)
        raw_issues = data.get("issues")
        issues: list[CriticFinding] = []
        if isinstance(raw_issues, list):
            for raw_issue in raw_issues:
                if isinstance(raw_issue, dict) and raw_issue.get("issue"):
                    issues.append(
                        CriticFinding(
                            severity=str(raw_issue.get("severity") or "medium"),
                            issue=str(raw_issue["issue"]),
                            file=str(raw_issue.get("file") or ""),
                        )
                    )
                elif isinstance(raw_issue, str) and raw_issue.strip():
                    issues.append(CriticFinding(issue=raw_issue))
        raw_counterexamples = data.get("counterexamples")
        counterexamples = (
            [str(c) for c in raw_counterexamples]
            if isinstance(raw_counterexamples, list)
            else []
        )
        has_blocking_issue = any(
            i.severity.strip().lower() in {"high", "critical"} for i in issues
        )
        has_explicit_approval = "approved" in data
        approved = has_explicit_approval and bool(data.get("approved", False)) and not has_blocking_issue
        default_reason = (
            "Approved"
            if approved
            else ("Invalid or unparseable critic response" if not has_explicit_approval else "Issues found")
        )
        return CriticVerdict(
            approved=approved,
            issues=issues,
            counterexamples=counterexamples,
            reason=str(data.get("reason") or default_reason),
            tokens_used=resp.input_tokens + resp.output_tokens,
        )
