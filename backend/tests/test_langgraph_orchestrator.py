from __future__ import annotations

import json
import sys
from pathlib import Path

import pytest

from forgemind_engine.agents import (
    AgentTaskInput,
    ModelRequest,
    ModelResponse,
    MultiAgentOrchestrator,
)
from forgemind_engine.graph import ProjectIntelligenceGraph
from forgemind_engine.memory import ExperienceMemoryService
from forgemind_engine.security import SecurityGovernanceService
from forgemind_engine.truth import AcceptanceCriterion, CheckKind, EngineeringTruthEngine, TaskState


class ScriptedBugfixGateway:
    """Test-only ModelClientProtocol simulating a real LLM JSON response without faking production gateway."""

    def __init__(self, responses: list[str]) -> None:
        self._responses = list(responses)
        self.requests: list[ModelRequest] = []

    def complete(self, req: ModelRequest) -> ModelResponse:
        if not self._responses:
            raise AssertionError("ScriptedBugfixGateway responses exhausted before completion.")
        self.requests.append(req)
        content = self._responses.pop(0)
        return ModelResponse(
            provider=req.provider,
            model=req.model,
            content=content,
            input_tokens=100,
            output_tokens=50,
            estimated_cost_usd=0.001,
        )


def test_orchestrator_refuses_fake_execution_without_provider_credentials(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.delenv("OPENAI_API_KEY", raising=False)
    monkeypatch.delenv("ANTHROPIC_API_KEY", raising=False)
    monkeypatch.delenv("GEMINI_API_KEY", raising=False)
    monkeypatch.delenv("FORGEMIND_LOCAL_MODEL_URL", raising=False)

    sec = SecurityGovernanceService()
    truth = EngineeringTruthEngine()
    mem = ExperienceMemoryService()
    graph = ProjectIntelligenceGraph()
    orch = MultiAgentOrchestrator(sec, truth, mem, graph)

    (tmp_path / "math_bug.py").write_text("def add(a, b):\n    return a - b\n", encoding="utf-8")

    state = orch.start_bugfix_run(
        AgentTaskInput(
            run_id="run-no-key",
            task_id="",
            project_id="p1",
            workspace_root=str(tmp_path),
            bug_description="add(2, 3) returns -1 instead of 5",
            target_files=["math_bug.py"],
        ),
        criteria=[
            AcceptanceCriterion(
                criterion_id="c1",
                description="Verify add(2, 3) == 5",
                check_kind=CheckKind.UNIT_TEST,
                command=sys.executable,
                args=["-c", "from math_bug import add; assert add(2, 3) == 5"],
                required=True,
            )
        ],
    )
    assert state["status"] == "failed"
    assert "OPENAI_API_KEY is not set" in (state.get("error") or "")
    assert state.get("architect") is not None
    assert state.get("debugger") is not None
    assert truth.get_task(state["task_id"]).state == TaskState.BLOCKED


def test_orchestrator_end_to_end_bugfix_with_human_approval_and_truth_engine(tmp_path: Path) -> None:
    (tmp_path / "math_bug.py").write_text("def add(a, b):\n    return a - b\n", encoding="utf-8")

    patch_json = json.dumps(
        {
            "explanation": "Fix subtraction operator to addition in add().",
            "edits": [
                {
                    "relative_path": "math_bug.py",
                    "new_content": "def add(a, b):\n    return a + b\n",
                    "rationale": "Use + instead of -",
                }
            ],
        }
    )

    sec = SecurityGovernanceService()
    truth = EngineeringTruthEngine()
    mem = ExperienceMemoryService()
    graph = ProjectIntelligenceGraph()
    graph.index_workspace("p1", str(tmp_path))

    orch = MultiAgentOrchestrator(sec, truth, mem, graph, model_gateway=ScriptedBugfixGateway([patch_json]))
    state = orch.start_bugfix_run(
        AgentTaskInput(
            run_id="run-e2e",
            task_id="",
            project_id="p1",
            workspace_root=str(tmp_path),
            bug_description="add(2, 3) returns -1 instead of 5",
            target_files=["math_bug.py"],
            require_human_approval=True,
        ),
        criteria=[
            AcceptanceCriterion(
                criterion_id="verify-add",
                description="add(2, 3) must equal 5",
                check_kind=CheckKind.UNIT_TEST,
                command=sys.executable,
                args=["-c", "from math_bug import add; assert add(2, 3) == 5"],
                required=True,
            )
        ],
    )
    assert state["status"] == "awaiting_approval"
    assert truth.get_task(state["task_id"]).state == TaskState.AWAITING_APPROVAL
    # Edits must stay staged and NOT be written before human approval
    assert (tmp_path / "math_bug.py").read_text(encoding="utf-8") == "def add(a, b):\n    return a - b\n"

    final_state = orch.approve_and_verify_run("run-e2e", reviewer="mithran")
    assert final_state["status"] == "completed"
    assert final_state["approved_by"] == "mithran"
    assert "verifier" in final_state["history"]
    assert final_state["verifier"]["passed"] is True
    assert truth.get_task(final_state["task_id"]).state == TaskState.VERIFIED
    assert "return a + b" in (tmp_path / "math_bug.py").read_text(encoding="utf-8")

    # Cancelling an already terminal VERIFIED run must not crash or overwrite state
    post_cancel = orch.cancel_run("run-e2e")
    assert post_cancel["status"] == "completed"
    assert truth.get_task(final_state["task_id"]).state == TaskState.VERIFIED


def test_critic_blocks_secret_leaking_patch_and_bounds_repair_loop(tmp_path: Path) -> None:
    (tmp_path / "app.py").write_text("x = 1\n", encoding="utf-8")
    bad_patch = json.dumps(
        {
            "explanation": "Oops hardcoded secret",
            "edits": [
                {
                    "relative_path": "app.py",
                    "new_content": "TOKEN = 'ghp_123456789012345678901234567890'\n",
                    "rationale": "bad",
                }
            ],
        }
    )
    sec = SecurityGovernanceService()
    sec.budgets.max_repair_iterations = 1
    truth = EngineeringTruthEngine()
    mem = ExperienceMemoryService()
    graph = ProjectIntelligenceGraph()
    gw = ScriptedBugfixGateway([bad_patch, bad_patch])
    orch = MultiAgentOrchestrator(sec, truth, mem, graph, model_gateway=gw)

    state = orch.start_bugfix_run(
        AgentTaskInput(
            run_id="run-critic-reject",
            task_id="",
            project_id="p1",
            workspace_root=str(tmp_path),
            bug_description="Fix config",
            target_files=["app.py"],
            require_human_approval=False,
        ),
        criteria=[
            AcceptanceCriterion(
                criterion_id="c1",
                description="ok",
                check_kind=CheckKind.UNIT_TEST,
                command=sys.executable,
                args=["-c", "print('ok')"],
                required=True,
            )
        ],
    )
    assert state["status"] == "failed"
    assert state["repair_iteration"] == 1
    assert len(gw._responses) == 0
    assert len(gw.requests) == 2
    assert "Prior critic issues_found" in gw.requests[1].user_prompt
    assert "Prior security_reviewer findings" in gw.requests[1].user_prompt
    assert state["critic"]["verdict"] == "needs_repair"
    assert state["security_reviewer"]["approved"] is False
    # Critic-rejected edits must NEVER stay on disk
    assert (tmp_path / "app.py").read_text(encoding="utf-8") == "x = 1\n"
    assert truth.get_task(state["task_id"]).state == TaskState.NEEDS_REPAIR

    # Transition to CANCELLED works from NEEDS_REPAIR, and repeat cancel does not crash
    cancelled = orch.cancel_run("run-critic-reject")
    assert cancelled["status"] == "cancelled"
    assert truth.get_task(state["task_id"]).state == TaskState.CANCELLED
    repeat_cancel = orch.cancel_run("run-critic-reject")
    assert repeat_cancel["status"] == "cancelled"
    assert truth.get_task(state["task_id"]).state == TaskState.CANCELLED


def test_repair_loop_executes_once_on_verification_failure_and_strips_fences(tmp_path: Path) -> None:
    (tmp_path / "math_bug.py").write_text("def add(a, b):\n    return a - b\n", encoding="utf-8")

    wrong_patch = "```json\n" + json.dumps(
        {
            "explanation": "Try multiplication",
            "edits": [
                {
                    "relative_path": "math_bug.py",
                    "new_content": "def add(a, b):\n    return a * b\n",
                    "rationale": "wrong op",
                }
            ],
        }
    ) + "\n```"
    right_patch = "```json\n" + json.dumps(
        {
            "explanation": "Use addition",
            "edits": [
                {
                    "relative_path": "math_bug.py",
                    "new_content": "def add(a, b):\n    return a + b\n",
                    "rationale": "correct op",
                }
            ],
        }
    ) + "\n```"

    sec = SecurityGovernanceService()
    sec.budgets.max_repair_iterations = 1
    truth = EngineeringTruthEngine()
    mem = ExperienceMemoryService()
    graph = ProjectIntelligenceGraph()
    gw = ScriptedBugfixGateway([wrong_patch, right_patch])
    orch = MultiAgentOrchestrator(sec, truth, mem, graph, model_gateway=gw)

    state = orch.start_bugfix_run(
        AgentTaskInput(
            run_id="run-repair-pass",
            task_id="",
            project_id="p1",
            workspace_root=str(tmp_path),
            bug_description="add(2, 3) returns -1 instead of 5",
            target_files=["math_bug.py"],
            require_human_approval=False,
        ),
        criteria=[
            AcceptanceCriterion(
                criterion_id="verify-add",
                description="add(2, 3) == 5",
                check_kind=CheckKind.UNIT_TEST,
                command=sys.executable,
                args=["-B", "-c", "from math_bug import add; assert add(2, 3) == 5"],
                required=True,
            )
        ],
    )
    assert state["status"] == "completed"
    assert state["repair_iteration"] == 1
    assert len(gw._responses) == 0
    assert "Prior verifier failure" in gw.requests[1].user_prompt
    assert truth.get_task(state["task_id"]).state == TaskState.VERIFIED
    assert "return a + b" in (tmp_path / "math_bug.py").read_text(encoding="utf-8")


def test_developer_rejects_path_traversal_and_out_of_target_edits(tmp_path: Path) -> None:
    (tmp_path / "app.py").write_text("x = 1\n", encoding="utf-8")
    (tmp_path / "other.py").write_text("y = 2\n", encoding="utf-8")

    for run_id, bad_rel in [("run-trav", "../escape.py"), ("run-out", "other.py")]:
        sec = SecurityGovernanceService()
        truth = EngineeringTruthEngine()
        mem = ExperienceMemoryService()
        graph = ProjectIntelligenceGraph()
        bad_patch = json.dumps(
            {
                "explanation": "Unauthorized edit path",
                "edits": [{"relative_path": bad_rel, "new_content": "pwn = 1\n", "rationale": "bad"}],
            }
        )
        orch = MultiAgentOrchestrator(sec, truth, mem, graph, model_gateway=ScriptedBugfixGateway([bad_patch]))
        state = orch.start_bugfix_run(
            AgentTaskInput(
                run_id=run_id,
                task_id="",
                project_id="p1",
                workspace_root=str(tmp_path),
                bug_description="Fix app.py",
                target_files=["app.py"],
                require_human_approval=False,
            ),
            criteria=[],
        )
        assert state["status"] == "failed"
        assert truth.get_task(state["task_id"]).state == TaskState.NEEDS_REPAIR
    assert not (tmp_path.parent / "escape.py").exists()
    assert (tmp_path / "other.py").read_text(encoding="utf-8") == "y = 2\n"


def test_verifier_failure_reaches_terminal_state_and_cancel_is_safe(tmp_path: Path) -> None:
    (tmp_path / "math_bug.py").write_text("def add(a, b):\n    return a - b\n", encoding="utf-8")
    wrong_patch = json.dumps(
        {
            "explanation": "Wrong operator",
            "edits": [
                {
                    "relative_path": "math_bug.py",
                    "new_content": "def add(a, b):\n    return a * b\n",
                    "rationale": "wrong",
                }
            ],
        }
    )
    sec = SecurityGovernanceService()
    sec.budgets.max_repair_iterations = 0
    truth = EngineeringTruthEngine()
    mem = ExperienceMemoryService()
    graph = ProjectIntelligenceGraph()
    orch = MultiAgentOrchestrator(sec, truth, mem, graph, model_gateway=ScriptedBugfixGateway([wrong_patch]))

    state = orch.start_bugfix_run(
        AgentTaskInput(
            run_id="run-vfail",
            task_id="",
            project_id="p1",
            workspace_root=str(tmp_path),
            bug_description="add(2, 3) == 5",
            target_files=["math_bug.py"],
            require_human_approval=False,
        ),
        criteria=[
            AcceptanceCriterion(
                criterion_id="c1",
                description="add(2, 3) == 5",
                check_kind=CheckKind.UNIT_TEST,
                command=sys.executable,
                args=["-c", "from math_bug import add; assert add(2, 3) == 5"],
                required=True,
            )
        ],
    )
    assert state["status"] == "failed"
    assert truth.get_task(state["task_id"]).state == TaskState.VERIFICATION_FAILED

    post_cancel = orch.cancel_run("run-vfail")
    assert post_cancel["status"] == "failed"
    assert truth.get_task(state["task_id"]).state == TaskState.VERIFICATION_FAILED


def test_approve_and_verify_checks_reviewer_and_cancellation(tmp_path: Path) -> None:
    (tmp_path / "math_bug.py").write_text("def add(a, b):\n    return a - b\n", encoding="utf-8")
    patch_json = json.dumps(
        {
            "explanation": "Fix add",
            "edits": [
                {
                    "relative_path": "math_bug.py",
                    "new_content": "def add(a, b):\n    return a + b\n",
                    "rationale": "use +",
                }
            ],
        }
    )
    sec = SecurityGovernanceService()
    truth = EngineeringTruthEngine()
    mem = ExperienceMemoryService()
    graph = ProjectIntelligenceGraph()
    orch = MultiAgentOrchestrator(sec, truth, mem, graph, model_gateway=ScriptedBugfixGateway([patch_json]))
    state = orch.start_bugfix_run(
        AgentTaskInput(
            run_id="run-approve-guards",
            task_id="",
            project_id="p1",
            workspace_root=str(tmp_path),
            bug_description="add",
            target_files=["math_bug.py"],
            require_human_approval=True,
        ),
        criteria=[
            AcceptanceCriterion(
                criterion_id="c1",
                description="ok",
                check_kind=CheckKind.UNIT_TEST,
                command=sys.executable,
                args=["-c", "from math_bug import add; assert add(2, 3) == 5"],
                required=True,
            )
        ],
    )
    assert state["status"] == "awaiting_approval"

    with pytest.raises(ValueError):
        orch.approve_and_verify_run("run-approve-guards", reviewer="   ")

    sec.cancellation.trigger_emergency_stop()
    try:
        with pytest.raises(InterruptedError):
            orch.approve_and_verify_run("run-approve-guards", reviewer="mithran")
    finally:
        sec.cancellation.reset_emergency_stop()

    assert orch.get_run("run-approve-guards")["status"] == "cancelled"
    assert truth.get_task(state["task_id"]).state == TaskState.CANCELLED
