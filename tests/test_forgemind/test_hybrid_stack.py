"""Tests for FORGEMIND Hybrid Intelligence Stack (Part B)."""

from __future__ import annotations

import json
import sqlite3
from pathlib import Path

import pytest

from forgemind.memory import MemoryStore
from forgemind.orchestrator import HybridOrchestrator
from forgemind.providers import MockProvider
from forgemind.router import ModelRouter
from forgemind.verification import DeterministicVerifier, Evidence


def _create_buggy_repo(repo: Path) -> None:
    (repo / "calc.py").write_text("def add(a: int, b: int) -> int:\n    return a - b\n", encoding="utf-8")
    (repo / "test_calc.py").write_text(
        "from calc import add\n\ndef test_add() -> None:\n    assert add(2, 3) == 5\n",
        encoding="utf-8",
    )


def test_full_loop_fixes_seeded_bug_and_stores_verified_outcome(tmp_path: Path) -> None:
    _create_buggy_repo(tmp_path)

    def responder(messages: list[dict[str, str]], opts: dict) -> str:
        role = opts.get("role", "")
        if role == "Planner":
            return json.dumps(
                {
                    "steps": [
                        {
                            "step_id": "s1",
                            "description": "Fix add bug in calc.py",
                            "target_files": ["calc.py"],
                            "acceptance_criteria": ["pytest test_calc.py passes"],
                        }
                    ]
                }
            )
        if role == "Critic":
            return json.dumps({"approved": True, "issues": [], "counterexamples": [], "reason": "Verified diff."})
        return json.dumps(
            {
                "summary": "Replace subtraction with addition in calc.py",
                "files": {"calc.py": "def add(a: int, b: int) -> int:\n    return a + b\n"},
            }
        )

    router = ModelRouter({"mock": MockProvider(responder=responder)}, {"planning": {"primary": "mock"}, "codegen": {"primary": "mock"}, "review": {"primary": "mock"}})
    orch = HybridOrchestrator(tmp_path, router, tools=["pytest"])
    res = orch.run("Fix calc.add bug")

    assert res["status"] == "completed"
    assert "calc.py" in res["applied_files"]
    assert "return a + b" in (tmp_path / "calc.py").read_text(encoding="utf-8")
    assert all(ev["passed"] for ev in res["evidence"])
    recalled = orch.memory.recall("calc.add", k=3)
    assert len(recalled) == 1


def test_critic_rejection_triggers_regeneration(tmp_path: Path) -> None:
    _create_buggy_repo(tmp_path)
    gen_calls = 0
    critic_calls = 0

    def responder(messages: list[dict[str, str]], opts: dict) -> str:
        nonlocal gen_calls, critic_calls
        role = opts.get("role", "")
        if role == "Planner":
            return json.dumps({"steps": [{"step_id": "s1", "description": "Fix calc.py", "target_files": ["calc.py"], "acceptance_criteria": ["pytest"]}]})
        if role == "Generator":
            gen_calls += 1
            if gen_calls == 1:
                return json.dumps({"summary": "Bad patch", "files": {"calc.py": "def add(a, b):\n    return a * b\n"}})
            return json.dumps({"summary": "Good patch", "files": {"calc.py": "def add(a: int, b: int) -> int:\n    return a + b\n"}})
        critic_calls += 1
        if critic_calls == 1:
            return json.dumps({"approved": False, "issues": [{"severity": "high", "issue": "Uses multiplication instead of addition"}], "counterexamples": ["add(2,3)==6"], "reason": "Wrong operator"})
        return json.dumps({"approved": True, "issues": [], "counterexamples": [], "reason": "Operator corrected"})

    router = ModelRouter({"mock": MockProvider(responder=responder)}, {})
    orch = HybridOrchestrator(tmp_path, router, tools=["pytest"])
    res = orch.run("Fix calc.py")

    assert res["status"] == "completed"
    assert gen_calls == 2
    assert critic_calls == 2


def test_failing_test_blocks_patch_from_workspace(tmp_path: Path) -> None:
    _create_buggy_repo(tmp_path)

    def responder(messages: list[dict[str, str]], opts: dict) -> str:
        role = opts.get("role", "")
        if role == "Planner":
            return json.dumps({"steps": [{"step_id": "s1", "description": "Update calc.py", "target_files": ["calc.py"], "acceptance_criteria": ["pytest"]}]})
        if role == "Critic":
            return json.dumps({"approved": True, "issues": [], "reason": "Ok"})
        return json.dumps({"summary": "Still broken", "files": {"calc.py": "def add(a, b):\n    return 0\n"}})

    router = ModelRouter({"mock": MockProvider(responder=responder)}, {})
    orch = HybridOrchestrator(tmp_path, router, tools=["pytest"], max_repair_rounds=1)
    res = orch.run("Fix calc.py")

    assert res["status"] in ("no_progress", "verification_failed")
    assert res["applied_files"] == []
    # Original buggy file remains untouched on disk
    assert "return a - b" in (tmp_path / "calc.py").read_text(encoding="utf-8")


def test_memory_stores_only_verified_outcomes(tmp_path: Path) -> None:
    store = MemoryStore(tmp_path)
    failing_ev = [Evidence(command="pytest -q", exit_code=1, duration_ms=10, status="failed", passed=False)]
    with pytest.raises(ValueError):
        store.record_verified_outcome(task="t1", patch="diff", evidence=failing_ev, verdict="verified")
    with pytest.raises(ValueError):
        store.record_verified_outcome(
            task="t1",
            patch="diff",
            evidence=[Evidence(command="pytest -q", exit_code=0, duration_ms=10, status="passed", passed=True)],
            verdict="rejected",
        )

    store.record_verified_outcome(
        task="Fix calc.py",
        patch="return a + b",
        evidence=[Evidence(command="pytest -q", exit_code=0, duration_ms=10, status="passed", passed=True)],
        verdict="verified",
    )
    with sqlite3.connect(store.db_path) as conn:
        count = conn.execute("SELECT COUNT(*) FROM verified_outcomes").fetchone()[0]
    assert count == 1


def test_router_falls_back_on_primary_error() -> None:
    failing = MockProvider(scripted=[RuntimeError("rate limit 429")])
    backup = MockProvider(scripted=["fallback reply ok"])
    router = ModelRouter(
        providers={"primary_p": failing, "backup_p": backup},
        routing={"codegen": {"primary": "primary_p", "fallback": ["backup_p"]}},
    )
    resp = router.route("codegen", [{"role": "user", "content": "hi"}])
    assert resp.content == "fallback reply ok"
    assert resp.provider == "mock"


def test_verifier_cannot_escape_workspace(tmp_path: Path) -> None:
    verifier = DeterministicVerifier(tmp_path)
    with pytest.raises(PermissionError):
        verifier.run_tool("pytest", subdir="../outside")
    unavail = verifier.run_tool("nonexistent_tool_xyz")
    assert unavail.status == "unavailable"
    assert unavail.passed is False
