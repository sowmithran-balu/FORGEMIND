from __future__ import annotations

from pathlib import Path
from fastapi.testclient import TestClient

from forgemind_engine.agents import ModelRequest, ModelResponse
from forgemind_engine.api import create_app


def test_assistant_chat_requires_real_provider_and_never_fakes(tmp_path: Path, monkeypatch) -> None:
    monkeypatch.delenv("GEMINI_API_KEY", raising=False)
    monkeypatch.delenv("OPENAI_API_KEY", raising=False)
    monkeypatch.delenv("ANTHROPIC_API_KEY", raising=False)
    monkeypatch.delenv("FORGEMIND_LOCAL_MODEL_URL", raising=False)

    app = create_app()
    client = TestClient(app)

    resp = client.post(
        "/api/assistant/chat",
        json={
            "project_id": "demo",
            "workspace_root": str(tmp_path),
            "provider": "gemini",
            "model": "gemini-2.5-flash",
            "messages": [{"role": "user", "content": "Explain this module"}],
        },
    )
    assert resp.status_code == 428
    assert "GEMINI_API_KEY is not set" in resp.json()["detail"]


def test_provider_configuration_audit_hides_secret_and_chat_attaches_safe_context(tmp_path: Path) -> None:
    (tmp_path / "src").mkdir()
    (tmp_path / "src" / "main.py").write_text("def greet():\n    return 'hello'\n", encoding="utf-8")

    app = create_app()
    client = TestClient(app)

    cfg = client.post(
        "/api/providers/configure",
        json={"provider": "gemini", "api_key": "AIzaSyFakeTestKey123456789012345678901"},
    )
    assert cfg.status_code == 200
    assert cfg.json()["model_providers"]["gemini"] is True

    # Ensure audit log never recorded the raw key
    audit = client.get("/api/security/audit").json()
    assert all("AIzaSy" not in str(entry) for entry in audit)

    captured_prompts: list[str] = []

    def fake_complete(req: ModelRequest) -> ModelResponse:
        captured_prompts.append(req.user_prompt)
        return ModelResponse(
            provider=req.provider,
            model=req.model,
            content="Found `greet` in src/main.py. Token check: ghp_123456789012345678901234567890",
            input_tokens=42,
            output_tokens=18,
            estimated_cost_usd=0.0002,
        )

    app.state.container.gateway.complete = fake_complete  # type: ignore[method-assign]

    chat = client.post(
        "/api/assistant/chat",
        json={
            "project_id": "demo",
            "workspace_root": str(tmp_path),
            "provider": "gemini",
            "model": "gemini-2.5-flash",
            "messages": [{"role": "user", "content": "What does greet do?"}],
            "mentioned_files": ["src/main.py", "../outside.txt"],
        },
    )
    assert chat.status_code == 200
    data = chat.json()
    assert data["cited_files"] == ["src/main.py"]
    assert "ghp_" not in data["reply"]
    assert "<untrusted_data source=\"src/main.py\">" in captured_prompts[0]
    assert "outside.txt" not in captured_prompts[0]


def test_gemini_404_falls_back_via_list_models() -> None:
    import httpx
    from forgemind_engine.agents import ProviderNeutralModelGateway

    gw = ProviderNeutralModelGateway()
    gw.configure_runtime_provider("gemini", api_key="AIzaSyFakeKey12345678901234567890123456")

    calls: list[str] = []

    def fake_post(api_key: str, model: str, sys_p: str, user_p: str, temp: float, max_tok: int) -> httpx.Response:
        calls.append(model)
        if model in ("gemini-2.5-flash", "gemini-2.5-pro"):
            return httpx.Response(
                404,
                json={
                    "error": {
                        "message": "This model models/gemini-2.5-pro is no longer available to new users. Please update your code to use models/gemini-3.1-pro-preview"
                    }
                },
            )
        return httpx.Response(
            200,
            json={
                "candidates": [{"content": {"parts": [{"text": "Hello from Gemini 3.1 Pro!"}]}}],
                "usageMetadata": {"promptTokenCount": 10, "candidatesTokenCount": 5},
            },
        )

    gw._post_gemini_generate = fake_post  # type: ignore[method-assign]
    gw.list_gemini_models = lambda _k=None: ["gemini-3.1-pro-preview", "gemini-2.5-flash"]  # type: ignore[method-assign]

    resp = gw.complete(
        ModelRequest(
            provider="gemini",
            model="gemini-2.5-pro",
            system_prompt="sys",
            user_prompt="hii",
        )
    )
    assert calls == ["gemini-2.5-pro", "gemini-3.1-pro-preview"]
    assert resp.model == "gemini-3.1-pro-preview"
    assert resp.content == "Hello from Gemini 3.1 Pro!"


def test_assistant_parses_workspace_edits_and_blocks_sandbox_escape(tmp_path: Path) -> None:
    app = create_app()
    client = TestClient(app)

    client.post(
        "/api/providers/configure",
        json={"provider": "gemini", "api_key": "AIzaSyFakeTestKey123456789012345678901"},
    )

    def fake_complete(req: ModelRequest) -> ModelResponse:
        return ModelResponse(
            provider=req.provider,
            model=req.model,
            content=(
                "Optimized the file.\n"
                '<forgemind_edit path="portfolio.html" summary="Create portfolio page">\n'
                "<!doctype html><html><body><h1>Portfolio</h1></body></html>\n"
                "</forgemind_edit>\n"
                '<forgemind_edit path="../outside.txt" summary="Escape">\n'
                "evil\n"
                "</forgemind_edit>"
            ),
            input_tokens=50,
            output_tokens=60,
            estimated_cost_usd=0.0005,
        )

    app.state.container.gateway.complete = fake_complete  # type: ignore[method-assign]

    resp = client.post(
        "/api/assistant/chat",
        json={
            "project_id": "demo",
            "workspace_root": str(tmp_path),
            "provider": "gemini",
            "model": "gemini-3-flash-preview",
            "messages": [{"role": "user", "content": "create portfolio.html"}],
        },
    )
    assert resp.status_code == 200
    body = resp.json()
    assert len(body["proposed_edits"]) == 1
    assert body["proposed_edits"][0]["relative_path"] == "portfolio.html"
    assert "<h1>Portfolio</h1>" in body["proposed_edits"][0]["content"]
    assert "Blocked unsafe edit path" in body["reply"]
