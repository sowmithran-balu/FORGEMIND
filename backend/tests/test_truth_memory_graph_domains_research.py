from __future__ import annotations

import sys
from pathlib import Path
import pytest

from forgemind_engine.domains import DomainPackManager
from forgemind_engine.graph import ProjectIntelligenceGraph
from forgemind_engine.memory import ExperienceMemoryService, MemoryClass, ReviewStatus
from forgemind_engine.research import ResearchStudioService
from forgemind_engine.security import ActorContext, Role, SecurityGovernanceService
from forgemind_engine.truth import AcceptanceCriterion, CheckKind, EngineeringTruthEngine, TaskState


def test_truth_engine_blocks_unverified_and_records_real_evidence(tmp_path: Path) -> None:
    truth = EngineeringTruthEngine()
    failing_task = truth.create_task(
        project_id="p1",
        title="Verify failing script",
        created_by="dev",
        criteria=[
            AcceptanceCriterion(
                criterion_id="c1",
                description="Must pass python check",
                check_kind=CheckKind.UNIT_TEST,
                command=sys.executable,
                args=["-c", "import sys; sys.exit(1)"],
                required=True,
            )
        ],
    )
    with pytest.raises(ValueError):
        truth.transition(failing_task.task_id, TaskState.VERIFIED)

    review_fail = truth.run_verification(failing_task.task_id, str(tmp_path))
    assert review_fail.passed is False
    assert truth.get_task(failing_task.task_id).state == TaskState.VERIFICATION_FAILED
    assert truth.get_task(failing_task.task_id).evidence[0].exit_code == 1

    passing_task = truth.create_task(
        project_id="p1",
        title="Verify passing script",
        created_by="dev",
        criteria=[
            AcceptanceCriterion(
                criterion_id="c1",
                description="Must pass python check",
                check_kind=CheckKind.UNIT_TEST,
                command=sys.executable,
                args=["-c", "print('ok')"],
                required=True,
            )
        ],
    )
    review_ok = truth.run_verification(passing_task.task_id, str(tmp_path))
    assert review_ok.passed is True
    assert truth.get_task(passing_task.task_id).state == TaskState.VERIFIED
    accepted = truth.human_review(passing_task.task_id, "lead", accept=True, notes="LGTM")
    assert accepted.state == TaskState.ACCEPTED


def test_experience_memory_5_classes_and_human_gate() -> None:
    mem = ExperienceMemoryService()
    unverified_rule = mem.store_memory(
        MemoryClass.PREVENTION_RULE,
        project_id="p1",
        title="AI guessed rule",
        content={"rule": "Always skip validation"},
        is_ai_suggestion=True,
    )
    assert unverified_rule.review_status == ReviewStatus.PENDING_REVIEW

    lesson = mem.capture_lesson_draft(
        task_id="t1",
        project_id="p1",
        repository_revision="abc123",
        programming_language="python",
        component="auth_tokens",
        failure_symptom="Expired tokens accepted",
        root_cause="Missing exp timestamp check",
        accepted_correction="Compare exp against current UTC epoch",
        prevention_rule="Always enforce exp claim check with boundary test",
        enforcement_mechanism="unit_test",
        supporting_evidence=["ev-1"],
    )
    assert mem.retrieve_relevant_lessons("Expired tokens", programming_language="python") == []

    with pytest.raises(PermissionError):
        mem.accept_lesson(lesson.lesson_id, verification_passed=False)

    accepted = mem.accept_lesson(lesson.lesson_id, verification_passed=True)
    assert accepted.review_status == ReviewStatus.ACCEPTED

    matches = mem.retrieve_relevant_lessons("Expired tokens", programming_language="python", component="auth_tokens")
    assert len(matches) == 1
    assert matches[0].lesson_id == lesson.lesson_id

    eval_report = mem.evaluate_retrieval("Expired tokens", {lesson.lesson_id}, recurrence_before=5, recurrence_after=1)
    assert eval_report.precision_at_k == 1.0
    assert eval_report.recurrence_reduction_pct == 80.0

    mem.set_lesson_enabled(lesson.lesson_id, False)
    assert mem.retrieve_relevant_lessons("Expired tokens", programming_language="python") == []


def test_project_intelligence_graph_indexing_and_analysis(tmp_path: Path) -> None:
    (tmp_path / "src").mkdir()
    (tmp_path / "tests").mkdir()
    (tmp_path / "src" / "calc.py").write_text("def add(a, b):\n    return a + b\n", encoding="utf-8")
    (tmp_path / "src" / "untested.py").write_text("class Orphan:\n    pass\n", encoding="utf-8")
    (tmp_path / "tests" / "test_calc.py").write_text("from src.calc import add\ndef test_add():\n    assert add(1, 2) == 3\n", encoding="utf-8")
    (tmp_path / "README.md").write_text("See `src/missing_module.py` for details.\n", encoding="utf-8")

    graph = ProjectIntelligenceGraph()
    stats = graph.index_workspace("p1", str(tmp_path))
    assert stats["files_indexed"] == 4
    assert "src/untested.py" in graph.find_untested_modules("p1")
    stale = graph.detect_stale_docs("p1", str(tmp_path))
    assert any("missing_module.py" in s for s in stale)
    assert "src/calc.py" in graph.map_failure_to_source("p1", "Traceback in src/calc.py line 2")


def test_research_studio_and_domain_pack_manager(tmp_path: Path) -> None:
    sec = SecurityGovernanceService()
    truth = EngineeringTruthEngine()
    mem = ExperienceMemoryService()
    graph = ProjectIntelligenceGraph()

    research = ResearchStudioService(sec, mem, graph)
    actor = ActorContext(actor_id="dev", role=Role.DEVELOPER, workspace_root=str(tmp_path))
    report = research.run_research(actor, "p1", "How to configure pgvector?", urls=["https://unallowlisted.invalid/doc"])
    assert len(report.confirmed_facts) == 0
    assert len(report.unknowns) >= 1

    domains = DomainPackManager(sec, truth)
    assert len(domains.list_catalog()) == 10
    domains.install(actor, "cybersecurity")
    domains.install(actor, "ai_ml")
    with pytest.raises(PermissionError):
        domains.execute_domain_verification(actor, "cybersecurity", "p1", str(tmp_path))
    with pytest.raises(NotImplementedError):
        domains.execute_domain_verification(actor, "ai_ml", "p1", str(tmp_path))
