from __future__ import annotations

import json
import sys
from pathlib import Path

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

    def complete(self, req: ModelRequest) -> ModelResponse:
        content = self._responses.pop(0)
        return ModelResponse(
            provider=req.provider,
            model=req.model,
            content=content,
            input_tokens=100,
            output_tokens=50,
            estimated_cost_usd=0.001,
        )


def test_orchestrator_refuses_fake_execution_without_provider_credentials(tmp_path: Path, monkeypatch) -> None:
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

    final_state = orch.approve_and_verify_run("run-e2e", reviewer="mithran")
    assert final_state["status"] == "completed"
    assert final_state["verifier"]["passed"] is True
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
    orch = MultiAgentOrchestrator(sec, truth, mem, graph, model_gateway=ScriptedBugfixGateway([bad_patch, bad_patch]))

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
    assert state["critic"]["verdict"] == "needs_repair"
    assert state["security_reviewer"]["approved"] is False
    assert truth.get_task(state["task_id"]).state != TaskState.VERIFIED
