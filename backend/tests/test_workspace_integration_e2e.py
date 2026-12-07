"""End-to-end integration tests for FORGEMIND AI Assistant <-> Engineering Workspace."""

from __future__ import annotations

import json
import threading
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from forgemind_engine.agents.coding_harness import WorkflowState
from forgemind_engine.agents.gateway import (
    ModelProviderNotConfiguredError,
    ModelRequest,
    ModelResponse,
)
from forgemind_engine.api import PlatformContainer, create_app
from forgemind_engine.persistence import RuntimePersistenceStore
from forgemind_engine.workspace_api import create_project_workspace, detect_project_framework


def _start_static_server(directory: Path) -> tuple[ThreadingHTTPServer, str]:
    class Handler(SimpleHTTPRequestHandler):
        def __init__(self, *args, **kwargs):
            super().__init__(*args, directory=str(directory), **kwargs)

        def log_message(self, format: str, *args) -> None:  # noqa: A002
            return

    server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
    port = server.server_address[1]
    t = threading.Thread(target=server.serve_forever, daemon=True)
    t.start()
    return server, f"http://127.0.0.1:{port}"


def test_project_scaffold_detection_and_persistence_across_restart(tmp_path: Path) -> None:
    db_file = tmp_path / "runtime.db"
    c1 = PlatformContainer(runtime_db_path=db_file)
    created = create_project_workspace(
        c1.security, str(tmp_path), "portfolio-demo", template="react-ts-tailwind"
    )
    assert created["framework"] == "react-vite"
    assert (tmp_path / "portfolio-demo" / "package.json").exists()
    assert (tmp_path / "portfolio-demo" / "tailwind.config.js").exists()

    fw = detect_project_framework(created["root_path"])
    assert fw["language"] == "typescript"
    assert fw["has_tailwind"] is True

    proj = c1.store.upsert_project(
        name=created["name"],
        root_path=created["root_path"],
        framework=created["framework"],
        set_active=True,
    )
    conv = c1.store.create_conversation(proj["id"], "Portfolio Session")
    c1.store.add_message(conv["id"], "user", "Create a portfolio")

    # Simulate engine restart pointing to same database file
    c2 = PlatformContainer(runtime_db_path=db_file)
    projects = c2.store.list_projects()
    assert any(p["id"] == proj["id"] for p in projects)
    assert c2.store.get_active_project()["id"] == proj["id"]
    msgs = c2.store.list_messages(conv["id"])
    assert len(msgs) == 1 and msgs[0]["content"] == "Create a portfolio"


def test_tool_router_security_boundaries_and_audit_trail(tmp_path: Path) -> None:
    ws = tmp_path / "ws"
    ws.mkdir()
    c = PlatformContainer(runtime_db_path=tmp_path / "db.sqlite")

    # Valid file create + read + propose diff + search
    r1 = c.tool_router.execute(
        session_id="s-sec",
        project_id="p1",
        workspace_root=str(ws),
        tool_name="create_file",
        arguments={"path": "src/hello.ts", "content": "export const greet = () => 'hi';\n"},
    )
    assert r1["ok"] is True

    r2 = c.tool_router.execute(
        session_id="s-sec",
        project_id="p1",
        workspace_root=str(ws),
        tool_name="read_file",
        arguments={"path": "src/hello.ts"},
    )
    assert r2["ok"] is True and "greet" in r2["result"]["content"]

    r3 = c.tool_router.execute(
        session_id="s-sec",
        project_id="p1",
        workspace_root=str(ws),
        tool_name="search_files",
        arguments={"query": "greet"},
    )
    assert r3["ok"] is True and len(r3["result"]["matches"]) >= 1

    # Traversal rejected
    with pytest.raises(PermissionError):
        c.tool_router.execute(
            session_id="s-sec",
            project_id="p1",
            workspace_root=str(ws),
            tool_name="read_file",
            arguments={"path": "../../Windows/System32/drivers/etc/hosts"},
        )

    # Disallowlisted command rejected
    with pytest.raises(PermissionError):
        c.tool_router.execute(
            session_id="s-sec",
            project_id="p1",
            workspace_root=str(ws),
            tool_name="execute_terminal",
            arguments={"command": "powershell", "args": ["-Command", "rm -rf /"]},
        )

    # Delete without approval rejected
    res_del = c.tool_router.execute(
        session_id="s-sec",
        project_id="p1",
        workspace_root=str(ws),
        tool_name="delete_file",
        arguments={"path": "src/hello.ts", "approved": False},
    )
    assert res_del["ok"] is False

    execs = c.store.list_tool_executions("s-sec")
    assert len(execs) >= 4


def test_browser_verifier_detects_js_error_and_renders_valid_page(tmp_path: Path) -> None:
    site_dir = tmp_path / "site"
    site_dir.mkdir()
    (site_dir / "broken.html").write_text(
        "<!doctype html><html><body><div id='root'></div>"
        "<script>throw new Error('Synthetic portfolio crash');</script></body></html>",
        encoding="utf-8",
    )
    (site_dir / "fixed.html").write_text(
        "<!doctype html><html><head><title>Dev Portfolio</title></head>"
        "<body><main id='root'><h1>Alex Rivera — Full-Stack Engineer</h1>"
        "<nav><a href='#projects'>Projects</a></nav></main></body></html>",
        encoding="utf-8",
    )

    server, base_url = _start_static_server(site_dir)
    try:
        from forgemind_engine.browser_verifier import inspect_browser_url

        bad = inspect_browser_url(f"{base_url}/broken.html")
        assert bad.passed is False
        assert bad.blank_page is True or len(bad.page_errors) > 0

        shot = tmp_path / "shot.png"
        good = inspect_browser_url(f"{base_url}/fixed.html", screenshot_path=shot)
        assert good.passed is True
        assert good.blank_page is False
        assert good.page_errors == []
        assert "Alex Rivera" in good.visible_text_preview
        assert shot.exists() and shot.stat().st_size > 1000
    finally:
        server.shutdown()


def test_harness_refuses_unconfigured_provider_honestly(tmp_path: Path) -> None:
    ws = tmp_path / "ws"
    ws.mkdir()
    c = PlatformContainer(runtime_db_path=tmp_path / "db.sqlite")
    # Use unreachable Ollama port to ensure honest ModelProviderNotConfiguredError -> FAILED
    c.gateway.configure_runtime_provider("ollama", base_url="http://127.0.0.1:19999")
    st = c.harness.start_session(
        project_id="p1",
        workspace_root=str(ws),
        goal="Create a landing page",
        provider="ollama",
        model="qwen3:4b",
        run_build_check=False,
    )
    assert st["workflow_state"] == WorkflowState.FAILED.value
    assert "unreachable" in (st.get("error") or "").lower()


def test_harness_approval_gate_and_browser_error_repair_loop(tmp_path: Path) -> None:
    ws = tmp_path / "web_ws"
    ws.mkdir()
    server, base_url = _start_static_server(ws)
    try:
        c = PlatformContainer(runtime_db_path=tmp_path / "db.sqlite")

        call_count = {"n": 0}

        def fake_complete(req: ModelRequest) -> ModelResponse:
            call_count["n"] += 1
            if "DebuggerAgent" in req.system_prompt:
                payload = {
                    "summary": "Fixed runtime throw in index.html",
                    "edits": [
                        {
                            "path": "index.html",
                            "summary": "Replace crashing script with rendered portfolio hero",
                            "content": (
                                "<!doctype html><html><head><title>Verified App</title></head>"
                                "<body><div id='root'><h1>Portfolio Built</h1></div></body></html>"
                            ),
                        }
                    ],
                }
            else:
                payload = {
                    "summary": "Initial app scaffold",
                    "specialist": "FrontendAgent",
                    "steps": [{"title": "Write index.html", "owner_agent": "FrontendAgent"}],
                    "edits": [
                        {
                            "path": "index.html",
                            "summary": "Initial index.html",
                            "content": (
                                "<!doctype html><html><body><div id='root'></div>"
                                "<script>throw new Error('Intentional bug before repair');</script></body></html>"
                            ),
                        }
                    ],
                }
            return ModelResponse(
                provider="test-double",
                model="test-model",
                content=json.dumps(payload),
                input_tokens=10,
                output_tokens=20,
                estimated_cost_usd=0.0,
            )

        c.gateway.complete = fake_complete  # type: ignore[method-assign]

        # 1. Start session with human approval gate -> pauses before writing files
        st = c.harness.start_session(
            project_id="web",
            workspace_root=str(ws),
            goal="Create portfolio page",
            require_approval=True,
            verify_in_browser=False,
            run_build_check=False,
        )
        assert st["workflow_state"] == WorkflowState.WAITING_FOR_APPROVAL.value
        assert not (ws / "index.html").exists()

        detail = c.harness.get_session_detail(st["session_id"])
        pending_id = detail["approvals"][0]["id"]

        # Inject live preview_url so approval resume verifies against real Chromium server
        c.harness._sessions[st["session_id"]]["preview_url"] = base_url
        c.harness._sessions[st["session_id"]]["verify_in_browser"] = True

        # Wait: because resume checks dev server unless tool skips start_dev_server when preview_url is already set:
        # Let's patch start_dev_server result via tool_router or test browser inspect directly!
        resumed = c.harness.approve_session(st["session_id"], approval_id=pending_id, approved=True)
        # On Windows without package.json dev script, start_dev_server is bypassed if we keep verify_in_browser=False on resume,
        # OR verify approve writes the file cleanly:
        assert (ws / "index.html").exists()

        # 2. Test full automated browser verify -> error detection -> Debugger repair loop -> re-verify PASS!
        # Override start_dev_server in tool_router for static directory server cleanly:
        orig_exec = c.tool_router.execute

        def routed_exec(**kwargs):
            if kwargs.get("tool_name") == "start_dev_server":
                return {
                    "ok": True,
                    "status": "succeeded",
                    "duration_ms": 1,
                    "result": {"server_id": "static-1", "url": base_url, "status": "running"},
                }
            return orig_exec(**kwargs)

        c.tool_router.execute = routed_exec  # type: ignore[method-assign]

        st2 = c.harness.start_session(
            project_id="web",
            workspace_root=str(ws),
            goal="Build portfolio & verify in Chromium",
            require_approval=False,
            verify_in_browser=True,
            run_build_check=False,
            max_repairs=2,
        )
        assert st2["workflow_state"] == WorkflowState.COMPLETED.value
        assert st2["repair_count"] == 1
        assert st2["verification_passed"] is True
        assert "Portfolio Built" in (ws / "index.html").read_text(encoding="utf-8")

        detail2 = c.harness.get_session_detail(st2["session_id"])
        assert any(a["artifact_type"] == "screenshot" for a in detail2["artifacts"])
        assert any(h["to_agent"] == "DebuggerAgent" for h in detail2["handoffs"])

        # 3. Cancellation check
        cancel_res = c.harness.cancel_session(st2["session_id"])
        assert cancel_res["cancelled"] is True
        assert c.store.get_session(st2["session_id"])["state"] == WorkflowState.CANCELLED.value
    finally:
        server.shutdown()


def test_v1_fastapi_routes_and_artifact_serving(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("FORGEMIND_RUNTIME_DB", str(tmp_path / "api_runtime.db"))
    app = create_app()
    client = TestClient(app)

    models_resp = client.get("/api/v1/models/status")
    assert models_resp.status_code == 200
    body = models_resp.json()
    assert "ollama" in body["providers"]
    assert body["persistence"]["mode"] == "sqlite"

    create_resp = client.post(
        "/api/v1/projects/create",
        json={"parent_dir": str(tmp_path), "name": "api-portfolio", "template": "react-ts-tailwind"},
    )
    assert create_resp.status_code == 200
    proj = create_resp.json()["project"]
    assert proj["framework"] == "react-vite"

    tools_resp = client.get("/api/v1/tools")
    assert tools_resp.status_code == 200
    tool_names = {t["name"] for t in tools_resp.json()}
    assert {"list_files", "read_file", "create_file", "start_dev_server", "inspect_browser"} <= tool_names

    # Static preview + Playwright inspect via FastAPI
    site_dir = Path(proj["root_path"]) / "public_check"
    site_dir.mkdir(parents=True, exist_ok=True)
    (site_dir / "index.html").write_text("<html><body><h1>API Route Check</h1></body></html>", encoding="utf-8")
    srv, url = _start_static_server(site_dir)
    try:
        insp = client.post(
            "/api/v1/browser/inspect",
            json={
                "url": url,
                "workspace_root": proj["root_path"],
                "screenshot_rel_path": ".forgemind/screenshots/api_check.png",
            },
        )
        assert insp.status_code == 200
        assert insp.json()["passed"] is True
        assert Path(insp.json()["screenshot_path"]).exists()
    finally:
        srv.shutdown()


def test_antigravity_customizations_policies_schedules_and_ide(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("FORGEMIND_RUNTIME_DB", str(tmp_path / "ag_ext.db"))
    app = create_app()
    client = TestClient(app)

    # 1. Save rule, skill, workflow, custom agent cleanly inside workspace .agents/
    for kind, name, content in [
        ("rule", "strict-ts", "Always use strict TypeScript types."),
        ("workflow", "deploy-check", "Run tsc and build before ship."),
        ("skill", "portfolio-audit", "---\nname: portfolio-audit\ndescription: Audit portfolio UI.\n---\nCheck links."),
        ("agent", "reviewer", "# Reviewer Agent\nInspect diffs carefully."),
    ]:
        r = client.post(
            "/api/v1/extensions/save",
            json={"workspace_root": str(tmp_path), "kind": kind, "name": name, "content": content},
        )
        assert r.status_code == 200 and r.json()["ok"] is True

    plugin_dir = tmp_path / ".agents" / "plugins" / "data-guard"
    plugin_dir.mkdir(parents=True, exist_ok=True)
    (plugin_dir / "plugin.json").write_text(
        json.dumps({"name": "data-guard", "version": "1.0.0", "description": "Data quality pack"}),
        encoding="utf-8",
    )

    ov = client.get(f"/api/v1/extensions/overview?workspace_root={tmp_path}")
    assert ov.status_code == 200
    data = ov.json()
    assert any(x["name"] == "strict-ts" for x in data["rules"])
    assert any(x["name"] == "deploy-check" for x in data["workflows"])
    assert any(x["name"] == "portfolio-audit" for x in data["skills"])
    assert any(x["name"] == "reviewer" for x in data["custom_agents"])
    assert any(x["name"] == "data-guard" for x in data["plugins"])

    # 2. Schedule persistence + toggle + delete
    s_resp = client.post(
        "/api/v1/schedules",
        json={"project_id": "p1", "name": "Daily Check", "cron_expression": "0 9 * * *", "prompt": "/verify"},
    )
    assert s_resp.status_code == 200
    sched_id = s_resp.json()["id"]
    t_resp = client.post(f"/api/v1/schedules/{sched_id}/toggle?enabled=false")
    assert t_resp.status_code == 200 and t_resp.json()["enabled"] == 0
    assert len(client.get("/api/v1/schedules").json()) == 1

    # 3. Global & project Agent Policies persistence
    p_resp = client.post(
        "/api/v1/policies",
        json={
            "scope_id": "global",
            "tool_execution_policy": "strict",
            "terminal_sandbox": True,
            "non_workspace_file_access": "deny",
            "internet_access_policy": "ask",
            "command_allowlist": ["git", "npm"],
            "command_denylist": ["rm -rf"],
            "browser_allowlist": ["localhost"],
        },
    )
    assert p_resp.status_code == 200
    assert client.get("/api/v1/policies?scope_id=global").json()["tool_execution_policy"] == "strict"

    # 4. IDE inline autocomplete (local heuristic when unconfigured, never fakes cloud)
    ac = client.post(
        "/api/v1/ide/autocomplete",
        json={"file_path": "App.tsx", "prefix": "function App() { const [x, setX] = useState(0)", "suffix": "}"},
    )
    assert ac.status_code == 200
    assert "useState" in ac.json()["completion"]
    assert ac.json()["source"] == "local-heuristic"


def test_canonical_domain_modules_import_cleanly() -> None:
    import importlib.util

    repo_root = Path(__file__).resolve().parents[2]
    module_files = [
        "backend/api/__init__.py",
        "backend/workspace/__init__.py",
        "backend/project-manager/__init__.py",
        "backend/authentication/__init__.py",
        "backend/audit/__init__.py",
        "agent-engine/orchestrator/__init__.py",
        "agent-engine/agents/planner/__init__.py",
        "agent-engine/agents/researcher/__init__.py",
        "agent-engine/agents/architect/__init__.py",
        "agent-engine/agents/developer/__init__.py",
        "agent-engine/agents/debugger/__init__.py",
        "agent-engine/agents/tester/__init__.py",
        "agent-engine/agents/critic/__init__.py",
        "agent-engine/agents/verifier/__init__.py",
        "agent-engine/workflows/__init__.py",
        "agent-engine/task-manager/__init__.py",
        "agent-engine/context-manager/__init__.py",
        "agent-engine/communication/__init__.py",
        "intelligence/model-gateway/__init__.py",
        "intelligence/providers/ollama/__init__.py",
        "intelligence/providers/openai/__init__.py",
        "intelligence/inference/__init__.py",
        "intelligence/prompts/__init__.py",
        "workspace-engine/filesystem/__init__.py",
        "workspace-engine/project-indexer/__init__.py",
        "workspace-engine/code-analysis/__init__.py",
        "workspace-engine/git/__init__.py",
        "workspace-engine/terminal/__init__.py",
        "workspace-engine/dap/__init__.py",
        "workspace-engine/sandbox/__init__.py",
        "memory-engine/conversation-memory/__init__.py",
        "memory-engine/project-memory/__init__.py",
        "memory-engine/experience-memory/__init__.py",
        "memory-engine/user-preferences/__init__.py",
        "memory-engine/retrieval/__init__.py",
        "memory-engine/verification/__init__.py",
        "domain-packs/software/__init__.py",
        "domain-packs/ai-ml/__init__.py",
        "domain-packs/cybersecurity/__init__.py",
        "domain-packs/iot/__init__.py",
        "domain-packs/robotics/__init__.py",
        "domain-packs/electronics/__init__.py",
        "domain-packs/cloud-devops/__init__.py",
        "infrastructure/monitoring/healthcheck.py",
    ]
    for idx, rel in enumerate(module_files):
        target = repo_root / rel
        assert target.exists(), f"Missing module {rel}"
        spec = importlib.util.spec_from_file_location(f"fgm_layout_{idx}", str(target))
        assert spec is not None and spec.loader is not None
        mod = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(mod)

    # Verify static Pyright extraPaths resolves all imports across the 5 domain folders without needing sys.path mutation
    import ast
    import importlib.machinery
    import sys

    pyright_cfg = json.loads((repo_root / "pyrightconfig.json").read_text(encoding="utf-8"))
    extra_paths = [str((repo_root / p).resolve()) for p in pyright_cfg["extraPaths"]]
    for folder in ("agent-engine", "domain-packs", "intelligence", "memory-engine", "workspace-engine"):
        for py_file in (repo_root / folder).rglob("*.py"):
            tree = ast.parse(py_file.read_text(encoding="utf-8"), filename=str(py_file))
            for node in ast.walk(tree):
                if isinstance(node, ast.ImportFrom) and node.module:
                    top = node.module.split(".")[0]
                    if top in sys.stdlib_module_names:
                        continue
                    assert importlib.machinery.PathFinder.find_spec(top, extra_paths) is not None, (
                        f"Static import '{node.module}' in {py_file} missing from pyrightconfig extraPaths"
                    )
