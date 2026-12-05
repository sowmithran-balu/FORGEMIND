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


def _extract_json_dict(raw: str) -> dict[str, Any]:
    text = raw.strip()
    fence = re.search(r"```(?:json)?\s*\r?\n([\s\S]*?)\r?\n```", text)
    if fence:
        text = fence.group(1).strip()
    start = text.find("{")
    end = text.rfind("}")
    if start == -1 or end == -1 or end <= start:
        return {}
    try:
        parsed = json.loads(text[start : end + 1])
        return parsed if isinstance(parsed, dict) else {}
    except Exception:
        return {}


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
        raw_steps = data.get("steps") or []
        steps: list[PlanStep] = []
        for idx, s in enumerate(raw_steps, start=1):
            if isinstance(s, dict):
                steps.append(
                    PlanStep(
                        step_id=str(s.get("step_id") or f"s{idx}"),
                        description=str(s.get("description") or task),
                        target_files=[str(f) for f in (s.get("target_files") or [])],
                        acceptance_criteria=[str(a) for a in (s.get("acceptance_criteria") or [])],
                    )
                )
        if not steps:
            steps = [PlanStep(step_id="s1", description=task, acceptance_criteria=["Verification checks pass"])]
        return ExecutionPlan(goal=task, steps=steps)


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
        files = {
            str(k).replace("\\", "/").lstrip("/"): str(v)
            for k, v in (data.get("files") or {}).items()
            if isinstance(k, str) and isinstance(v, str)
        }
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
        issues: list[CriticFinding] = []
        for raw_issue in data.get("issues") or []:
            if isinstance(raw_issue, dict) and raw_issue.get("issue"):
                issues.append(
                    CriticFinding(
                        severity=str(raw_issue.get("severity") or "medium"),
                        issue=str(raw_issue["issue"]),
                        file=str(raw_issue.get("file") or ""),
                    )
                )
            elif isinstance(raw_issue, str):
                issues.append(CriticFinding(issue=raw_issue))
        return CriticVerdict(
            approved=bool(data.get("approved", True)) and not any(i.severity == "critical" for i in issues),
            issues=issues,
            counterexamples=[str(c) for c in (data.get("counterexamples") or [])],
            reason=str(data.get("reason") or ("Approved" if not issues else "Issues found")),
            tokens_used=resp.input_tokens + resp.output_tokens,
        )
