"""Tests for AutonomousAgentRunner, UserPreferenceService, and SlowLoopLearningEngine."""

from __future__ import annotations

import json
import sys
from pathlib import Path

import pytest

from forgemind_engine.agents.agent_loop import AutonomousAgentRunner, resolve_effective_workspace
from forgemind_engine.agents.gateway import ModelRequest, ModelResponse
from forgemind_engine.graph import ProjectIntelligenceGraph
from forgemind_engine.learning import (
    CriticOutcome,
    PreferenceScope,
    SlowLoopLearningEngine,
    UserPreferenceService,
)
from forgemind_engine.memory import ExperienceMemoryService
from forgemind_engine.security import SecurityGovernanceService
from forgemind_engine.truth import AcceptanceCriterion, CheckKind, EngineeringTruthEngine


class ScriptedGateway:
    """Deterministic test double following ModelClientProtocol (only for offline unit tests)."""

    def __init__(self, script: list[str]) -> None:
        self._script = list(script)
        self.calls: list[ModelRequest] = []

    def complete(self, req: ModelRequest) -> ModelResponse:
        self.calls.append(req)
        reply = self._script.pop(0) if self._script else json.dumps({"final_answer": "Done."})
        return ModelResponse(
            provider=req.provider,
            model=req.model,
            content=reply,
            input_tokens=40,
            output_tokens=20,
            estimated_cost_usd=0.0001,
        )


def _build_runner(script: list[str]) -> AutonomousAgentRunner:
    sec = SecurityGovernanceService()
    truth = EngineeringTruthEngine()
    mem = ExperienceMemoryService(dsn=None)
    graph = ProjectIntelligenceGraph()
    gw = ScriptedGateway(script)
    return AutonomousAgentRunner(sec, truth, mem, graph, gw)


def test_agent_loop_read_write_and_verified_check(tmp_path: Path) -> None:
    target = tmp_path / "calc.py"
    target.write_text("def add(a, b):\n    return a - b\n", encoding="utf-8")

    script = [
        json.dumps({"thought": "Read calc.py", "tool": "read_file", "args": {"path": "calc.py"}}),
        json.dumps(
            {
                "thought": "Fix bug in calc.py",
                "tool": "write_file",
                "args": {
                    "path": "calc.py",
                    "summary": "Fix add implementation",
                    "content": "def add(a, b):\n    return a + b\n",
                },
            }
        ),
        json.dumps(
            {
                "thought": "Run verification",
                "tool": "run_check",
                "args": {
                    "command": "python",
                    "args": ["-c", "import calc; assert calc.add(2, 3) == 5"],
                },
            }
        ),
        json.dumps({"final_answer": "Fixed calc.add and verified with python assertion."}),
    ]
    runner = _build_runner(script)
    events = list(
        runner.run_stream(
            run_id="arun-test-1",
            project_id="test-proj",
            workspace_root=str(tmp_path),
            user_goal="Fix calc.py and verify",
            provider="gemini",
            model="gemini-3-flash-preview",
            auto_apply=True,
        )
    )

    assert "return a + b" in target.read_text(encoding="utf-8")
    done = next(e for e in events if e["type"] == "done")
    assert done["verification_status"] == "Verified"
    assert done["critic_verdict"] == "approve"
    assert done["modified_files"] == ["calc.py"]


def test_agent_loop_stays_not_verified_without_checks(tmp_path: Path) -> None:
    script = [
        json.dumps(
            {
                "thought": "Create hello.html",
                "tool": "write_file",
                "args": {
                    "path": "hello.html",
                    "summary": "Create greeting HTML",
                    "content": "<h1>Hello</h1>",
                },
            }
        ),
        json.dumps({"final_answer": "Created hello.html."}),
    ]
    runner = _build_runner(script)
    events = list(
        runner.run_stream(
            run_id="arun-test-2",
            project_id="test-proj",
            workspace_root=str(tmp_path),
            user_goal="Create hello.html",
            provider="gemini",
            model="gemini-3-flash-preview",
            auto_apply=True,
        )
    )
    done = next(e for e in events if e["type"] == "done")
    assert done["verification_status"] == "Not verified"


def test_agent_loop_blocks_secret_and_sandbox_escape(tmp_path: Path) -> None:
    secret_tok = "sk-proj-" + "ABCDEFGHIJKLMNOPQRSTUVWXYZ123456"
    script = [
        json.dumps(
            {
                "thought": "Try writing outside workspace",
                "tool": "read_file",
                "args": {"path": "../../outside.txt"},
            }
        ),
        json.dumps(
            {
                "thought": "Try leaking a secret",
                "tool": "write_file",
                "args": {
                    "path": "leak.env",
                    "summary": "bad",
                    "content": f"API_KEY={secret_tok}",
                },
            }
        ),
        json.dumps({"final_answer": "Stopped on security barriers."}),
    ]
    runner = _build_runner(script)
    events = list(
        runner.run_stream(
            run_id="arun-test-sec",
            project_id="test-proj",
            workspace_root=str(tmp_path),
            user_goal="Security checks",
            provider="gemini",
            model="gemini-3-flash-preview",
        )
    )
    tool_results = [e for e in events if e["type"] == "tool_result"]
    assert len(tool_results) == 2
    assert all(r["ok"] is False for r in tool_results)
    assert not (tmp_path / "leak.env").exists()


def test_resolve_effective_workspace_maps_preview() -> None:
    resolved = resolve_effective_workspace("/preview")
    assert Path(resolved).exists()


def test_user_preference_firewall_and_confirmation_gate() -> None:
    svc = UserPreferenceService()

    with pytest.raises(PermissionError):
        svc.set_preference(
            preference_key="verification_mode",
            preference_value="skip verification on urgent runs",
            scope=PreferenceScope.EXPLICIT_PERMANENT,
        )

    for idx in range(2):
        res = svc.observe_pattern("code_style", "concise docstrings", project_id="p1")
        assert res["ready_for_confirmation"] is False
    assert svc.list_preferences() == []

    res3 = svc.observe_pattern("code_style", "concise docstrings", project_id="p1")
    assert res3["ready_for_confirmation"] is True
    assert svc.list_preferences() == []

    cand_id = res3["candidate"]["preference_id"]
    confirmed = svc.confirm_recurring(cand_id)
    assert confirmed.confirmed_by_user is True
    assert len(svc.list_preferences()) == 1


def test_slow_loop_learning_deploy_gate_and_rollback(tmp_path: Path) -> None:
    truth = EngineeringTruthEngine()
    mem = ExperienceMemoryService(dsn=None)
    engine = SlowLoopLearningEngine(truth, mem)

    task = truth.create_task("proj1", "Check sample", "operator")
    truth.add_criterion(
        task.task_id,
        AcceptanceCriterion(
            criterion_id="py-ok",
            description="Python exits 0",
            check_kind=CheckKind.UNIT_TEST,
            command=sys.executable,
            args=["-c", "print('ok')"],
        ),
    )
    truth.run_verification(task.task_id, str(tmp_path))

    engine.record_critic_outcome(
        CriticOutcome(
            finding_id="f1",
            task_id=task.task_id,
            category="security",
            severity="high",
            label="true_positive",
        )
    )
    report = engine.run_slow_loop_evaluation()
    assert report.episodes_analyzed == 1
    assert report.generator_verified_rate == 1.0
    assert report.critic_true_positive_rate == 1.0

    low_cand = engine.create_candidate_version("generator_prompt", "1.1.0", "bad draft", benchmark_score=0.45)
    with pytest.raises(ValueError):
        engine.deploy_version(low_cand.version_id)

    good_cand = engine.create_candidate_version("generator_prompt", "1.2.0", "better prompt", benchmark_score=0.92)
    deployed = engine.deploy_version(good_cand.version_id)
    assert deployed.status == "active"

    rolled = engine.rollback_version("ver-generator_prompt-1.0.0")
    assert rolled.status == "active"
    versions = {v.version_id: v for v in engine.list_versions()}
    assert versions[good_cand.version_id].status == "rolled_back"


def test_workspace_api_tree_runner_and_package_validation(tmp_path: Path) -> None:
    from forgemind_engine.workspace_api import (
        detect_python_package_manager,
        inspect_workspace_packages,
        install_workspace_package,
        list_workspace_tree,
        run_workspace_code,
    )

    sec = SecurityGovernanceService()
    script = tmp_path / "hello.py"
    script.write_text("print('FORGEMIND_RUNNER_OK')\n", encoding="utf-8")
    (tmp_path / "package.json").write_text(
        json.dumps({"name": "demo", "dependencies": {"zod": "^3.0.0"}, "scripts": {"test": "vitest"}}),
        encoding="utf-8",
    )

    tree = list_workspace_tree(str(tmp_path))
    assert any(n["name"] == "hello.py" for n in tree)

    run_res = run_workspace_code(sec, str(tmp_path), file_path="hello.py")
    assert run_res["ok"] is True
    assert "FORGEMIND_RUNNER_OK" in run_res["stdout"]

    pkgs = inspect_workspace_packages(str(tmp_path))
    assert "zod" in pkgs["npm_dependencies"]
    assert pkgs["npm_scripts"]["test"] == "vitest"
    assert pkgs["python_manager"] == "venv-pip"

    # Priority order: uv -> poetry -> pipenv -> conda -> venv-pip
    uv_dir = tmp_path / "proj_uv"
    uv_dir.mkdir()
    (uv_dir / "uv.lock").write_text("", encoding="utf-8")
    assert detect_python_package_manager(uv_dir)["tool"] == "uv"

    poetry_dir = tmp_path / "proj_poetry"
    poetry_dir.mkdir()
    (poetry_dir / "pyproject.toml").write_text("[tool.poetry]\nname='x'\n", encoding="utf-8")
    assert detect_python_package_manager(poetry_dir)["tool"] == "poetry"

    venv_dir = tmp_path / "proj_venv"
    (venv_dir / ".venv" / "Scripts").mkdir(parents=True)
    fake_pip = venv_dir / ".venv" / "Scripts" / "pip.exe"
    fake_pip.write_text("", encoding="utf-8")
    detected_venv = detect_python_package_manager(venv_dir)
    assert detected_venv["tool"] == "venv-pip"
    assert detected_venv["venv_pip"] == str(fake_pip)

    with pytest.raises(ValueError):
        install_workspace_package(sec, str(tmp_path), "npm", "bad; rm -rf /")
