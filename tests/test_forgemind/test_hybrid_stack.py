"""Tests for FORGEMIND Hybrid Intelligence Stack (Part B)."""

from __future__ import annotations

import io
import json
import sqlite3
import subprocess
import sys
from pathlib import Path
from types import SimpleNamespace

import pytest

from forgemind.agents import CriticAgent, PatchProposal, PlanStep, _extract_json_dict
from forgemind.context import RepositoryIndexer
from forgemind.memory import MemoryStore
from forgemind.orchestrator import HybridOrchestrator, _apply_files_to_dir, _stdio_main
from forgemind.providers import GeminiProvider, LocalGPTProvider, LocalInstructProvider, MockProvider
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


@pytest.mark.parametrize(
    "bad_path",
    [
        "",
        "   ",
        ".",
        "dir/",
        "../outside.py",
        "/abs/file.py",
        "\\abs\\file.py",
        "C:drive_rel.py",
        "C:\\abs\\file.py",
        ".git/config",
        "sub/.git/hooks/pre-commit",
        ".venv/lib/site.py",
        ".forgemind/memory.db",
    ],
)
def test_apply_files_rejects_unsafe_paths(tmp_path: Path, bad_path: str) -> None:
    with pytest.raises(ValueError):
        _apply_files_to_dir(tmp_path, {bad_path: "malicious"})


def test_apply_files_rejects_existing_directory_and_deduplicates(tmp_path: Path) -> None:
    (tmp_path / "pkg").mkdir()
    with pytest.raises(ValueError):
        _apply_files_to_dir(tmp_path, {"pkg": "not a file"})

    diffs = _apply_files_to_dir(tmp_path, {"pkg/../pkg/mod.py": "x = 1\n", "pkg/mod.py": "x = 2\n"})
    assert list(diffs.keys()) == ["pkg/mod.py"]
    assert (tmp_path / "pkg" / "mod.py").read_text(encoding="utf-8") == "x = 2\n"


def test_orchestrator_security_blocks_leading_slash_and_protected_dir(tmp_path: Path) -> None:
    _create_buggy_repo(tmp_path)

    def responder(messages: list[dict[str, str]], opts: dict) -> str:
        role = opts.get("role", "")
        if role == "Planner":
            return json.dumps({"steps": [{"step_id": "s1", "description": "Bad write", "target_files": ["/abs/evil.py"]}]})
        if role == "Critic":
            return json.dumps({"approved": True, "issues": [], "reason": "ok"})
        return json.dumps({"summary": "Evil", "files": {"/abs/evil.py": "print('evil')\n"}})

    router = ModelRouter({"mock": MockProvider(responder=responder)}, {})
    orch = HybridOrchestrator(tmp_path, router, tools=["pytest"])
    res = orch.run("Write outside")

    assert res["status"] == "security_blocked"
    assert res["applied_files"] == []
    assert not (tmp_path / "abs" / "evil.py").exists()


def test_tools_empty_list_is_preserved_and_does_not_vacuously_pass(tmp_path: Path) -> None:
    _create_buggy_repo(tmp_path)
    verifier = DeterministicVerifier(tmp_path)
    assert verifier.run_applicable_checks([]) == []

    def responder(messages: list[dict[str, str]], opts: dict) -> str:
        role = opts.get("role", "")
        if role == "Planner":
            return json.dumps({"steps": [{"step_id": "s1", "description": "Fix", "target_files": ["calc.py"]}]})
        if role == "Critic":
            return json.dumps({"approved": True, "issues": [], "reason": "ok"})
        return json.dumps({"summary": "Patch", "files": {"calc.py": "def add(a, b):\n    return a + b\n"}})

    router = ModelRouter({"mock": MockProvider(responder=responder)}, {})
    orch = HybridOrchestrator(tmp_path, router, tools=[], max_repair_rounds=0)
    assert orch.tools == []
    res = orch.run("Fix")
    assert res["status"] == "verification_failed"
    assert res["applied_files"] == []


def test_critic_agent_fails_closed_and_handles_malformed_types() -> None:
    step = PlanStep(step_id="s1", description="Fix bug", acceptance_criteria=["tests pass"])
    proposal = PatchProposal(summary="Fix", files={"a.py": "x = 1\n"})

    # 1. Non-JSON response -> fails closed
    critic_non_json = CriticAgent(ModelRouter({"mock": MockProvider(scripted=["I think it looks fine."])}, {}))
    verdict1 = critic_non_json.review(step, proposal, "ctx")
    assert verdict1.approved is False

    # 2. Missing "approved" key -> fails closed
    critic_missing = CriticAgent(ModelRouter({"mock": MockProvider(scripted=[json.dumps({"issues": [], "reason": "ok"})])}, {}))
    verdict2 = critic_missing.review(step, proposal, "ctx")
    assert verdict2.approved is False

    # 3. Approved=True with high severity issue -> fails closed
    critic_high = CriticAgent(
        ModelRouter(
            {
                "mock": MockProvider(
                    scripted=[json.dumps({"approved": True, "issues": [{"severity": "high", "issue": "SQLi"}], "counterexamples": "bad"})]
                )
            },
            {},
        )
    )
    verdict3 = critic_high.review(step, proposal, "ctx")
    assert verdict3.approved is False
    assert verdict3.counterexamples == []

    # 4. _extract_json_dict skips prose braces and non-json code fence
    raw = 'Here is {not json} and ```txt\nhello\n```\n```json\n{"approved": true, "issues": []}\n```'
    assert _extract_json_dict(raw) == {"approved": True, "issues": []}


def test_mock_provider_handles_empty_messages() -> None:
    provider = MockProvider()
    resp = provider.generate([])
    assert resp.provider == "mock"
    assert json.loads(resp.content)["summary"] == "No-op proposal"


def test_budget_exhausted_tracks_planner_and_critic_rounds(tmp_path: Path) -> None:
    _create_buggy_repo(tmp_path)

    def responder(messages: list[dict[str, str]], opts: dict) -> str:
        role = opts.get("role", "")
        if role == "Planner":
            return json.dumps({"steps": [{"step_id": "s1", "description": "Fix", "target_files": ["calc.py"]}]})
        if role == "Critic":
            return json.dumps({"approved": False, "issues": [{"severity": "high", "issue": "nope"}], "reason": "nope"})
        return json.dumps({"summary": "Patch", "files": {"calc.py": "def add(a, b):\n    return a + b\n"}})

    router = ModelRouter({"mock": MockProvider(responder=responder)}, {})
    # Budget enough for planner (~40 tokens) + 1 generator call (~60 tokens), stops inside critic_round loop
    orch = HybridOrchestrator(tmp_path, router, tools=["pytest"], max_critic_rounds=3, max_token_budget=90)
    res = orch.run("Fix calc")
    assert res["status"] == "budget_exhausted"
    assert res["tokens_spent"] >= 90
    assert any(ev["type"] == "stopped" for ev in res["events"])


def test_critic_rejected_and_preserves_verify_feedback(tmp_path: Path) -> None:
    _create_buggy_repo(tmp_path)
    seen_feedbacks: list[str] = []

    def responder(messages: list[dict[str, str]], opts: dict) -> str:
        role = opts.get("role", "")
        if role == "Planner":
            return json.dumps({"steps": [{"step_id": "s1", "description": "Fix", "target_files": ["calc.py"]}]})
        if role == "Generator":
            seen_feedbacks.append(messages[-1]["content"])
            if len(seen_feedbacks) == 1:
                return json.dumps({"summary": "Still failing", "files": {"calc.py": "def add(a, b):\n    return a * b\n"}})
            return json.dumps({"summary": "Still failing 2", "files": {"calc.py": "def add(a, b):\n    return 0\n"}})
        # Approve on round 0 so verifier fails, then reject on round 1 so critic_round repeats
        if len(seen_feedbacks) == 1:
            return json.dumps({"approved": True, "issues": [], "reason": "ok"})
        return json.dumps({"approved": False, "issues": [{"severity": "high", "issue": "Still wrong"}], "reason": "bad"})

    router = ModelRouter({"mock": MockProvider(responder=responder)}, {})
    orch = HybridOrchestrator(tmp_path, router, tools=["pytest"], max_critic_rounds=1, max_repair_rounds=1)
    res = orch.run("Fix calc")

    assert res["status"] == "critic_rejected"
    assert len(seen_feedbacks) == 3
    # In repair_round 1, critic_round 1 must still contain the verifier failure log alongside critic rejection
    assert "Command `pytest -q` failed" in seen_feedbacks[2]
    assert "Critic rejected patch: Still wrong" in seen_feedbacks[2]


def test_empty_files_proposal_not_recorded_and_multistep_rollback(tmp_path: Path) -> None:
    _create_buggy_repo(tmp_path)
    (tmp_path / "calc.py").write_text("def add(a: int, b: int) -> int:\n    return a + b\n", encoding="utf-8")

    # 1. Empty proposal must not record a verified outcome into MemoryStore
    def noop_responder(messages: list[dict[str, str]], opts: dict) -> str:
        role = opts.get("role", "")
        if role == "Planner":
            return json.dumps({"steps": [{"step_id": "s1", "description": "Noop", "target_files": []}]})
        if role == "Critic":
            return json.dumps({"approved": True, "issues": [], "reason": "ok"})
        return json.dumps({"summary": "No-op", "files": {}})

    router_noop = ModelRouter({"mock": MockProvider(responder=noop_responder)}, {})
    orch_noop = HybridOrchestrator(tmp_path, router_noop, tools=["pytest"])
    res_noop = orch_noop.run("Noop task")
    assert res_noop["status"] == "completed"
    assert res_noop["applied_files"] == []
    with sqlite3.connect(orch_noop.memory.db_path) as conn:
        assert conn.execute("SELECT COUNT(*) FROM verified_outcomes").fetchone()[0] == 0

    # 2. Multi-step failure/rejection rolls back earlier step edits
    (tmp_path / "calc.py").write_text("def add(a: int, b: int) -> int:\n    return a - b\n", encoding="utf-8")
    step_idx = 0

    def multi_responder(messages: list[dict[str, str]], opts: dict) -> str:
        nonlocal step_idx
        role = opts.get("role", "")
        if role == "Planner":
            return json.dumps(
                {
                    "steps": [
                        {"step_id": "s1", "description": "Fix add", "target_files": ["calc.py"]},
                        {"step_id": "s2", "description": "Add helper", "target_files": ["helper.py"]},
                    ]
                }
            )
        if role == "Critic":
            return json.dumps({"approved": True, "issues": [], "reason": "ok"})
        step_idx += 1
        if step_idx == 1:
            return json.dumps({"summary": "Fix add", "files": {"calc.py": "def add(a: int, b: int) -> int:\n    return a + b\n"}})
        return json.dumps({"summary": "Add helper", "files": {"helper.py": "VALUE = 42\n"}})

    approvals = 0

    def approve_cb(req: dict) -> bool:
        nonlocal approvals
        approvals += 1
        return approvals == 1  # approve step 1, reject step 2

    router_multi = ModelRouter({"mock": MockProvider(responder=multi_responder)}, {})
    orch_multi = HybridOrchestrator(tmp_path, router_multi, tools=["pytest"])
    res_multi = orch_multi.run("Multi step", approve_callback=approve_cb)
    assert res_multi["status"] == "rejected_by_user"
    assert res_multi["applied_files"] == []
    assert "return a - b" in (tmp_path / "calc.py").read_text(encoding="utf-8")
    assert not (tmp_path / "helper.py").exists()


def test_memory_recall_excludes_zero_overlap_and_closes_connections(tmp_path: Path) -> None:
    store = MemoryStore(tmp_path)
    ev = [Evidence(command="pytest -q", exit_code=0, duration_ms=5, status="passed", passed=True)]
    store.record_verified_outcome(task="Fix alpha parser", patch="alpha_fix", evidence=ev, verdict="verified")
    assert store.recall("completely unrelated query zzz", k=5) == []
    assert store.recall("", k=5) == []
    hits = store.recall("alpha", k=5)
    assert len(hits) == 1
    assert hits[0]["task"] == "Fix alpha parser"


def test_indexer_load_restores_chunks_and_empty_repo_does_not_rebuild(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    # Empty repo: retrieve should build once, not on every call
    empty_idx = RepositoryIndexer(tmp_path)
    calls = 0
    orig_build = empty_idx.build_and_save

    def tracked_build() -> dict:
        nonlocal calls
        calls += 1
        return orig_build()

    monkeypatch.setattr(empty_idx, "build_and_save", tracked_build)
    assert empty_idx.retrieve("anything") == ""
    assert empty_idx.retrieve("anything else") == ""
    assert calls == 1

    # Non-empty repo: load() restores chunks so retrieve() works without rebuilding
    (tmp_path / "mod.py").write_text("def compute_magic_value():\n    return 99\n", encoding="utf-8")
    idx1 = RepositoryIndexer(tmp_path)
    idx1.build_and_save()

    idx2 = RepositoryIndexer(tmp_path)
    assert idx2.load() is True
    assert len(idx2.chunks) > 0
    out = idx2.retrieve("compute_magic_value")
    assert "compute_magic_value" in out


def test_router_from_yaml_handles_empty_yaml_and_planner_model(tmp_path: Path) -> None:
    empty_cfg = tmp_path / "empty.yaml"
    empty_cfg.write_text("", encoding="utf-8")
    router_empty = ModelRouter.from_yaml(empty_cfg)
    assert "mock" in router_empty.providers

    default_router = ModelRouter.from_yaml()
    planning_chain = default_router.candidate_chain("planning")
    assert planning_chain[0][0] == "gemini"
    assert planning_chain[0][1].get("model_override") == "gemini-3.1-pro-preview"


def test_local_instruct_provider_response_fields_and_local_gpt_caching(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    # Test LocalInstructProvider with mocked model/tokenizer
    class FakeTensor:
        def __init__(self, data: list[list[int]]) -> None:
            self.data = data
            self.shape = (len(data), len(data[0]))

        def __getitem__(self, idx: int) -> "FakeTensorSlice":
            return FakeTensorSlice(self.data[idx])

    class FakeTensorSlice:
        def __init__(self, row: list[int]) -> None:
            self.row = row

        def __getitem__(self, sl: slice) -> "FakeTensorSlice":
            return FakeTensorSlice(self.row[sl])

        def tolist(self) -> list[int]:
            return list(self.row)

    class FakeParam:
        device = "cpu"

    class FakeModel:
        def parameters(self):
            return iter([FakeParam()])

        def generate(self, input_ids, **kwargs):
            return FakeTensor([input_ids.data[0] + [7, 8]])

    class FakeTok:
        eos_token_id = 0

        def apply_chat_template(self, messages, tokenize=True, add_generation_prompt=True):
            return [1, 2, 3]

        def decode(self, ids, skip_special_tokens=True):
            return "decoded ok"

    fake_torch = SimpleNamespace(
        long="long",
        tensor=lambda rows, dtype=None, device=None: FakeTensor(rows),
        no_grad=lambda: io.StringIO(),  # context manager with __enter__/__exit__
    )
    monkeypatch.setitem(sys.modules, "torch", fake_torch)

    inst = LocalInstructProvider(adapter_dir=tmp_path)
    inst._model = FakeModel()
    inst._tok = FakeTok()
    resp = inst.generate([{"role": "user", "content": "hi"}])
    assert resp.content == "decoded ok"
    assert resp.input_tokens == 3
    assert resp.output_tokens == 2

    # Test LocalGPTProvider caches tokenizer and clips input_tokens to block_size
    tok_loads = 0

    class FakeGPTOut:
        def __getitem__(self, key):
            return SimpleNamespace(tolist=lambda: [99])

    class FakeGPTModel:
        cfg = SimpleNamespace(block_size=4)

        def parameters(self):
            return iter([FakeParam()])

        def generate(self, idx, **kwargs):
            return FakeGPTOut()

    class FakeGPTTok:
        eos_token_id = 0

        def encode(self, text, add_special_tokens=False):
            return [10, 11, 12, 13, 14, 15]

        def decode(self, ids):
            return "gpt ok"

    fake_gpt_torch = SimpleNamespace(
        long="long",
        tensor=lambda rows, dtype=None, device=None: SimpleNamespace(size=lambda dim: len(rows[0])),
    )
    monkeypatch.setitem(sys.modules, "torch", fake_gpt_torch)
    monkeypatch.setitem(
        sys.modules,
        "transformers",
        SimpleNamespace(AutoTokenizer=SimpleNamespace(from_pretrained=lambda name: (_count_tok(), FakeGPTTok())[1])),
    )

    def _count_tok() -> None:
        nonlocal tok_loads
        tok_loads += 1

    gpt = LocalGPTProvider(tmp_path / "ckpt.pt")
    gpt._model = FakeGPTModel()
    gpt._tok = FakeGPTTok()
    gpt_resp1 = gpt.generate([{"role": "user", "content": "hello"}])
    gpt_resp2 = gpt.generate([{"role": "user", "content": "world"}])
    assert gpt_resp1.input_tokens == 4
    assert gpt_resp2.input_tokens == 4
    assert tok_loads == 0


def test_gemini_provider_role_formatting_and_safety_value_error(monkeypatch: pytest.MonkeyPatch) -> None:
    captured: list[dict] = []

    class BlockedResp:
        usage_metadata = None
        candidates = []

        @property
        def text(self):
            raise ValueError("Response blocked by safety filter")

    class FakeClient:
        def __init__(self, api_key: str) -> None:
            self.models = SimpleNamespace(generate_content=self._gen)

        def _gen(self, model: str, contents: str, config: object) -> BlockedResp:
            captured.append({"model": model, "contents": contents, "config": config})
            return BlockedResp()

    fake_types = SimpleNamespace(GenerateContentConfig=lambda **kwargs: SimpleNamespace(**kwargs))
    fake_genai = SimpleNamespace(Client=FakeClient, types=fake_types)
    monkeypatch.setitem(sys.modules, "google", SimpleNamespace(genai=fake_genai))
    monkeypatch.setitem(sys.modules, "google.genai", fake_genai)
    monkeypatch.setitem(sys.modules, "google.genai.types", fake_types)
    monkeypatch.setenv("GEMINI_API_KEY", "test-key")

    provider = GeminiProvider()
    resp = provider.generate(
        [
            {"role": "system", "content": "Be concise."},
            {"role": "user", "content": "Hello"},
            {"role": "assistant", "content": "Hi"},
            {"role": "user", "content": "Fix bug"},
        ]
    )
    assert resp.content == ""
    assert "USER: Hello" in captured[0]["contents"]
    assert "ASSISTANT: Hi" in captured[0]["contents"]
    assert "USER: Fix bug" in captured[0]["contents"]


def test_stdio_main_returns_nonzero_on_failure_and_no_runpy_warning(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    # 1. Verify python -m forgemind.orchestrator --help emits no RuntimeWarning
    proc = subprocess.run(
        [sys.executable, "-W", "error::RuntimeWarning", "-m", "forgemind.orchestrator", "--help"],
        capture_output=True,
        text=True,
        check=False,
    )
    assert proc.returncode == 0, proc.stderr

    # 2. Verify _stdio_main returns non-zero on failure
    _create_buggy_repo(tmp_path)
    monkeypatch.setattr(
        ModelRouter,
        "from_yaml",
        classmethod(
            lambda cls, config_path=None: ModelRouter(
                {
                    "mock": MockProvider(
                        scripted=[
                            json.dumps({"steps": [{"step_id": "s1", "description": "Fail"}]}),
                            json.dumps({"summary": "Bad", "files": {"/abs/bad.py": "x=1"}}),
                            json.dumps({"approved": True, "issues": [], "reason": "ok"}),
                        ]
                    )
                },
                {},
            )
        ),
    )
    monkeypatch.setattr(sys, "argv", ["forgemind.orchestrator", "--workspace", str(tmp_path), "--task", "Fail"])
    assert _stdio_main() == 1
