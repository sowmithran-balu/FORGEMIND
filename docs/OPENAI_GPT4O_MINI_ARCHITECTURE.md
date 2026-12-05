# FORGEMIND — Secure OpenAI GPT-4o Mini (RAM-Only) Architecture & Setup

## Architecture Overview

```text
React Frontend (OpenAIConnectionCard / AssistantPanel)
   │  X-Forgemind-Client: forgemind-ide-v1
   │  X-OpenAI-Session-Token (in JS memory only after connect)
   ▼  POST /api/providers/openai/{connect,test,chat,stream,cancel,disconnect}
FastAPI Protected Endpoints (backend/forgemind_engine/api.py)
   │  Host + Origin CSRF checks, per-minute rate limit, log redaction filter
   ▼
OpenAIConnectionService (backend/forgemind_engine/providers/connection_service.py)
   ├── RamCredentialManager (credential_manager.py) — bytearray RAM buffer, idle TTL, zeroed on clear
   └── OpenAIProvider (openai_provider.py) — official openai.OpenAI SDK Responses API (gpt-4o-mini)
   ▼
ProviderManager + ProviderNeutralModelGateway (agents/gateway.py)
   └── All FORGEMIND Agents (Orchestrator, Planner, Architect, Builders, Debugger, Verifier, Critic)
```

## Security Controls & Memory Qualification

- **Zero persistence**: Never stored in SQLite, PostgreSQL, Redis, `.env`, `config.json`, `settings.json`, temp files, `localStorage`, `sessionStorage`, `IndexedDB`, or URL parameters.
- **Process RAM lifecycle**: API keys are held in a mutable `bytearray` inside `RamCredentialManager` indexed behind an opaque cryptographic `session_id` + `session_token`.
- **Important memory-security qualification**: Python immutable `str` objects managed by CPython or passed transiently into HTTP/OpenAI SDK libraries cannot be guaranteed physically erased from RAM. FORGEMIND zeros mutable credential buffers, removes all references on disconnect/cancel/expiry, installs root/uvicorn logging redaction filters, and restarts always initialize in `Disconnected` state.
- **Local client isolation**: All `/api/providers/openai/*` routes validate `Host`, `Origin`, `X-Forgemind-Client: forgemind-ide-v1`, rate limits, and `X-OpenAI-Session-Token` (on test/chat/stream).

## Setup & Usage

1. Install backend dependencies inside the project virtual environment:
   `backend\.venv\Scripts\python.exe -m pip install -r backend\requirements.txt`
2. Start backend & frontend:
   `npm run engine` and `npm run dev:renderer`
3. Open **FORGEMIND** (`http://localhost:5173`), click **Configure Key** in the Assistant (with `OpenAI · GPT-4o Mini (RAM)` selected) or open **Settings**, paste your `sk-...` API key, and click **Connect**.
4. Use **Cancel** mid-validation or **Disconnect** anytime to clear RAM credentials immediately.
