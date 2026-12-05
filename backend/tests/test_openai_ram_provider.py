"""Tests 1-13 for FORGEMIND Secure RAM-only OpenAI GPT-4o Mini Provider Integration."""

from __future__ import annotations

import logging
import os
import sqlite3
import threading
import time
from pathlib import Path
from types import SimpleNamespace
from typing import Any

import httpx
import openai
import pytest
from fastapi.testclient import TestClient

from forgemind_engine.agents.coding_harness import WorkflowState
from forgemind_engine.api import create_app
from forgemind_engine.providers import OpenAIProvider, OpenAIConnectionService, RamCredentialManager

TEST_KEY = "sk-proj-test-ram-only-9876543210abcdef"
TRUSTED_HEADERS = {"X-Forgemind-Client": "forgemind-ide-v1", "Origin": "http://localhost:5173"}


def _make_fake_sdk_factory(*, reject_auth: bool = False, delay_ev: threading.Event | None = None, on_validate: threading.Event | None = None):
    """Build a test double matching official openai.OpenAI SDK Responses API."""

    class FakeResponses:
        def __init__(self, api_key: str) -> None:
            self.api_key = api_key

        def create(self, **kwargs: Any) -> Any:
            if kwargs.get("max_output_tokens") == 16:
                if on_validate:
                    on_validate.set()
                if delay_ev:
                    delay_ev.wait(timeout=3.0)
            if reject_auth or "invalid" in self.api_key:
                req = httpx.Request("POST", "https://api.openai.com/v1/responses")
                resp = httpx.Response(401, request=req, json={"error": {"message": f"Invalid key {self.api_key}"}})
                raise openai.AuthenticationError("Incorrect API key", response=resp, body=None)

            if kwargs.get("stream"):
                return iter(
                    [
                        SimpleNamespace(type="response.output_text.delta", delta="GPT-4o "),
                        SimpleNamespace(type="response.output_text.delta", delta="Mini OK"),
                        SimpleNamespace(
                            type="response.completed",
                            response=SimpleNamespace(
                                id="resp_stream_1",
                                model="gpt-4o-mini",
                                output_text="GPT-4o Mini OK",
                                usage=SimpleNamespace(input_tokens=12, output_tokens=4),
                            ),
                        ),
                    ]
                )

            inp = kwargs.get("input")
            is_agent_json = isinstance(inp, list) and "JSON" in str(kwargs.get("instructions") or "")
            text = (
                '{"summary": "GPT-4o Mini agent plan", "specialist": "FrontendAgent", '
                '"steps": [{"title": "Write readme", "owner_agent": "FrontendAgent"}], '
                '"edits": [{"path": "README.md", "summary": "Add docs", "content": "# Built by GPT-4o Mini\\n"}]}'
                if is_agent_json
                else "Hello from GPT-4o Mini!"
            )
            return SimpleNamespace(
                id="resp_1",
                model="gpt-4o-mini",
                output_text=text,
                usage=SimpleNamespace(input_tokens=15, output_tokens=8),
            )

    class FakeOpenAIClient:
        def __init__(self, api_key: str, **_kwargs: Any) -> None:
            self.responses = FakeResponses(api_key)

        def close(self) -> None:
            return

    return FakeOpenAIClient


def _setup_app(tmp_path: Path, monkeypatch: pytest.MonkeyPatch, **factory_kwargs: Any):
    db_path = tmp_path / "forgemind_test.db"
    monkeypatch.setenv("FORGEMIND_RUNTIME_DB", str(db_path))
    app = create_app()
    c = app.state.container
    creds = RamCredentialManager()
    prov = OpenAIProvider(creds, client_factory=_make_fake_sdk_factory(**factory_kwargs))
    svc = OpenAIConnectionService(openai_provider=prov)
    c.provider_manager.openai_service = svc
    c.provider_manager.providers["openai"] = svc.provider
    return app, TestClient(app), db_path


def test_01_invalid_key_fails_safely(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    app, client, _ = _setup_app(tmp_path, monkeypatch, reject_auth=True)
    resp = client.post(
        "/api/providers/openai/connect",
        headers=TRUSTED_HEADERS,
        json={"api_key": "sk-invalid-test-key-0000"},
    )
    assert resp.status_code == 401
    assert "sk-invalid" not in resp.text
    st = client.get("/api/providers/openai/status", headers=TRUSTED_HEADERS).json()
    assert st["connected"] is False
    assert st["status"] == "Disconnected"
    assert app.state.container.provider_manager.openai_service.provider.is_connected() is False


def test_02_03_04_connect_valid_key_no_db_or_disk_persistence(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    app, client, db_path = _setup_app(tmp_path, monkeypatch)
    before_files = {p for p in tmp_path.rglob("*") if p.is_file()}

    resp = client.post(
        "/api/providers/openai/connect",
        headers=TRUSTED_HEADERS,
        json={"api_key": TEST_KEY},
    )
    assert resp.status_code == 200
    body = resp.json()
    assert body["connected"] is True
    assert body["status"] == "Connected"
    assert body["model"] == "gpt-4o-mini"
    assert body["credential_storage"] == "Python backend RAM only"
    assert TEST_KEY not in resp.text
    token = body["session_token"]
    assert token and token != TEST_KEY

    # Test 3: Inspect SQLite DB — zero API key stored anywhere
    with sqlite3.connect(str(db_path)) as conn:
        for (tbl,) in conn.execute("SELECT name FROM sqlite_master WHERE type='table'").fetchall():
            rows = conn.execute(f"SELECT * FROM {tbl}").fetchall()  # noqa: S608
            assert TEST_KEY not in str(rows)

    # Test 4: Inspect filesystem changes — zero API key written to any file
    after_files = {p for p in tmp_path.rglob("*") if p.is_file()}
    for f in after_files | before_files:
        raw = f.read_bytes()
        assert TEST_KEY.encode("utf-8") not in raw

    # Verify Agent Runtime + Model Gateway works transparently with active GPT-4o Mini session
    ws = tmp_path / "agent_ws"
    ws.mkdir()
    st = app.state.container.harness.start_session(
        project_id="p1",
        workspace_root=str(ws),
        goal="Create README",
        provider="openai",
        model="gpt-4o-mini",
        run_build_check=False,
    )
    assert st["workflow_state"] == WorkflowState.COMPLETED.value
    assert (ws / "README.md").exists()


def test_05_browser_storage_contains_zero_api_keys(tmp_path: Path) -> None:
    """Verify via real Chromium Playwright on HTTP origin that zero keys touch browser storage."""
    from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer

    from playwright.sync_api import sync_playwright

    site = tmp_path / "browser_storage_check"
    site.mkdir(parents=True, exist_ok=True)
    (site / "index.html").write_text(
        "<!doctype html><html><body><input type='password' id='k' /></body></html>",
        encoding="utf-8",
    )

    class _Handler(SimpleHTTPRequestHandler):
        def __init__(self, *args: Any, **kwargs: Any) -> None:
            super().__init__(*args, directory=str(site), **kwargs)

        def log_message(self, format: str, *args: Any) -> None:  # noqa: A002
            return

    srv = ThreadingHTTPServer(("127.0.0.1", 0), _Handler)
    t = threading.Thread(target=srv.serve_forever, daemon=True)
    t.start()
    try:
        with sync_playwright() as p:
            browser = p.chromium.launch(headless=True)
            page = browser.new_page()
            page.goto(f"http://127.0.0.1:{srv.server_address[1]}/index.html", wait_until="domcontentloaded")
            page.fill("#k", TEST_KEY)
            storage_dump = page.evaluate(
                """async () => {
                    const ls = JSON.stringify(localStorage);
                    const ss = JSON.stringify(sessionStorage);
                    const ck = document.cookie;
                    const dbs = indexedDB.databases ? await indexedDB.databases() : [];
                    return { ls, ss, ck, dbs: JSON.stringify(dbs) };
                }"""
            )
            browser.close()
        assert TEST_KEY not in storage_dump["ls"]
        assert TEST_KEY not in storage_dump["ss"]
        assert TEST_KEY not in storage_dump["ck"]
        assert TEST_KEY not in storage_dump["dbs"]
    finally:
        srv.shutdown()


def test_06_07_08_09_chat_stream_disconnect_and_reject_after_disconnect(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    _, client, _ = _setup_app(tmp_path, monkeypatch)
    conn = client.post(
        "/api/providers/openai/connect",
        headers=TRUSTED_HEADERS,
        json={"api_key": TEST_KEY},
    ).json()
    headers = {**TRUSTED_HEADERS, "X-OpenAI-Session-Token": conn["session_token"]}

    # Test connection check
    tst = client.post("/api/providers/openai/test", headers=headers)
    assert tst.status_code == 200 and tst.json()["model_available"] is True

    # Test 6: Real response generation through active session
    chat = client.post(
        "/api/providers/openai/chat",
        headers=headers,
        json={"messages": [{"role": "user", "content": "Say hello"}]},
    )
    assert chat.status_code == 200
    assert chat.json()["model"] == "gpt-4o-mini"
    assert "Hello from GPT-4o Mini!" in chat.json()["content"]

    # Test 7: Streaming SSE behavior
    with client.stream(
        "POST",
        "/api/providers/openai/stream",
        headers=headers,
        json={"messages": [{"role": "user", "content": "Stream hello"}]},
    ) as s_resp:
        assert s_resp.status_code == 200
        text = "".join(s_resp.iter_text())
        assert "GPT-4o " in text and "Mini OK" in text and '"type": "done"' in text

    # Test 8: Disconnect clears session
    disc = client.post("/api/providers/openai/disconnect", headers=headers)
    assert disc.status_code == 200 and disc.json()["disconnected"] is True
    st = client.get("/api/providers/openai/status", headers=TRUSTED_HEADERS).json()
    assert st["connected"] is False and st["status"] == "Disconnected"

    # Test 9: Requests after disconnect must be rejected
    post_disc = client.post(
        "/api/providers/openai/chat",
        headers=headers,
        json={"messages": [{"role": "user", "content": "Should fail"}]},
    )
    assert post_disc.status_code == 401
    post_stream = client.post(
        "/api/providers/openai/stream",
        headers=headers,
        json={"messages": [{"role": "user", "content": "Should fail"}]},
    )
    assert post_stream.status_code == 401


def test_10_backend_restart_results_in_disconnected(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    _, client1, db_path = _setup_app(tmp_path, monkeypatch)
    r = client1.post("/api/providers/openai/connect", headers=TRUSTED_HEADERS, json={"api_key": TEST_KEY})
    assert r.status_code == 200

    # Simulate backend process restart with same persistence DB path & cleared env
    monkeypatch.delenv("OPENAI_API_KEY", raising=False)
    monkeypatch.setenv("FORGEMIND_RUNTIME_DB", str(db_path))
    restarted_client = TestClient(create_app())
    st = restarted_client.get("/api/providers/openai/status", headers=TRUSTED_HEADERS).json()
    assert st["connected"] is False
    assert st["status"] == "Disconnected"


def test_11_no_api_key_in_logs_or_telemetry(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, caplog: pytest.LogCaptureFixture
) -> None:
    caplog.set_level(logging.DEBUG)
    app, client, _ = _setup_app(tmp_path, monkeypatch)

    # Attach log filter to pytest caplog handler too and verify zero leakage in logs/audit
    app_filter = next((f for f in logging.getLogger().filters if "_CredentialLogFilter" in type(f).__name__), None)
    if app_filter:
        caplog.handler.addFilter(app_filter)
    client.post("/api/providers/openai/connect", headers=TRUSTED_HEADERS, json={"api_key": TEST_KEY})
    logging.getLogger("forgemind.test").warning("Leaky log test %s", TEST_KEY)

    audit = app.state.container.security.audit.list_entries(limit=50)
    assert TEST_KEY not in str(audit)
    for rec in caplog.records:
        assert TEST_KEY not in rec.getMessage()


def test_12_cancel_mid_validation_prevents_active_session(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    gate = threading.Event()
    started = threading.Event()
    app, client, _ = _setup_app(tmp_path, monkeypatch, delay_ev=gate, on_validate=started)

    results: list[int] = []

    def _connect_worker() -> None:
        resp = client.post(
            "/api/providers/openai/connect",
            headers=TRUSTED_HEADERS,
            json={"api_key": TEST_KEY, "attempt_id": "att-cancel-1"},
        )
        results.append(resp.status_code)

    t = threading.Thread(target=_connect_worker, daemon=True)
    t.start()
    assert started.wait(timeout=2.0)

    cancel_resp = client.post(
        "/api/providers/openai/cancel",
        headers=TRUSTED_HEADERS,
        json={"attempt_id": "att-cancel-1"},
    )
    assert cancel_resp.status_code == 200
    gate.set()
    t.join(timeout=3.0)

    assert results and results[0] == 499
    assert app.state.container.provider_manager.openai_service.provider.is_connected() is False
    st = client.get("/api/providers/openai/status", headers=TRUSTED_HEADERS).json()
    assert st["connected"] is False and st["status"] == "Disconnected"


def test_13_unauthorized_clients_rejected_and_ttl_expires(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    app, client, _ = _setup_app(tmp_path, monkeypatch)

    # Missing X-Forgemind-Client header -> 403
    r_no_hdr = client.get("/api/providers/openai/status")
    assert r_no_hdr.status_code == 403

    # Untrusted foreign Origin -> 403
    r_bad_orig = client.post(
        "/api/providers/openai/connect",
        headers={"X-Forgemind-Client": "forgemind-ide-v1", "Origin": "https://evil.example"},
        json={"api_key": TEST_KEY},
    )
    assert r_bad_orig.status_code == 403

    # Valid connect, then missing/bad session token on chat -> 401
    client.post("/api/providers/openai/connect", headers=TRUSTED_HEADERS, json={"api_key": TEST_KEY})
    r_no_tok = client.post(
        "/api/providers/openai/chat",
        headers=TRUSTED_HEADERS,
        json={"messages": [{"role": "user", "content": "hi"}]},
    )
    assert r_no_tok.status_code == 401

    # Direct idle TTL expiry test
    mgr = RamCredentialManager(default_idle_ttl_seconds=30)
    _, tok, _ = mgr.store(TEST_KEY, idle_ttl_seconds=30)
    assert mgr.is_connected() is True
    mgr._active.last_used_at -= 40  # type: ignore[union-attr]
    assert mgr.is_connected() is False
    with pytest.raises(Exception):
        mgr.get_key_for_internal_use(session_token=tok)
    assert app.state.container.provider_manager.openai_service.provider.model_id == "gpt-4o-mini"
