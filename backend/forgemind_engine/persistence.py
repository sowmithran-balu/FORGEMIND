"""Persistent storage for FORGEMIND Workspace <-> Agent Runtime integration.

Uses PostgreSQL when reachable via FORGEMIND_DATABASE_URL, and persists locally
to SQLite (with the identical relational schema from 002_workspace_runtime.sql)
so projects, conversations, sessions, approvals, handoffs, tool executions,
and artifacts survive engine restarts cleanly.
"""

from __future__ import annotations

import json
import sqlite3
import threading
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from .db import apply_postgres_schema, check_postgres_health

RUNTIME_SCHEMA_PATH = Path(__file__).resolve().parent.parent / "sql" / "002_workspace_runtime.sql"


def _utc_now() -> str:
    return datetime.now(timezone.utc).isoformat()


class RuntimePersistenceStore:
    """Thread-safe relational store backed by SQLite + optional PostgreSQL sync."""

    def __init__(self, sqlite_path: Path | str, postgres_dsn: str | None = None) -> None:
        self.sqlite_path = Path(sqlite_path)
        self.sqlite_path.parent.mkdir(parents=True, exist_ok=True)
        self.postgres_dsn = postgres_dsn
        self._lock = threading.RLock()
        self._pg_status: dict[str, Any] = {"connected": False, "backend": "sqlite-local", "error": None}
        self._init_db()

    def _connect(self) -> sqlite3.Connection:
        conn = sqlite3.connect(str(self.sqlite_path), check_same_thread=False)
        conn.row_factory = sqlite3.Row
        conn.execute("PRAGMA journal_mode=WAL;")
        conn.execute("PRAGMA synchronous=NORMAL;")
        return conn

    def _init_db(self) -> None:
        ddl = RUNTIME_SCHEMA_PATH.read_text(encoding="utf-8")
        with self._lock, self._connect() as conn:
            conn.executescript(ddl)
            conn.commit()
        if self.postgres_dsn:
            pg = check_postgres_health(self.postgres_dsn)
            self._pg_status = pg
            if pg.get("connected"):
                apply_postgres_schema(self.postgres_dsn)
                self._apply_pg_runtime_schema()

    def _apply_pg_runtime_schema(self) -> None:
        import psycopg  # type: ignore

        ddl = RUNTIME_SCHEMA_PATH.read_text(encoding="utf-8")
        with psycopg.connect(self.postgres_dsn, autocommit=True) as conn:
            with conn.cursor() as cur:
                cur.execute(ddl)

    def status(self) -> dict[str, Any]:
        return {
            "mode": "postgresql+sqlite-cache" if self._pg_status.get("connected") else "sqlite",
            "sqlite_path": str(self.sqlite_path),
            "postgres_connected": bool(self._pg_status.get("connected")),
            "postgres_error": self._pg_status.get("error"),
        }

    # --- Projects ---

    def upsert_project(
        self,
        *,
        name: str,
        root_path: str,
        framework: str = "unknown",
        project_id: str | None = None,
        set_active: bool = True,
    ) -> dict[str, Any]:
        now = _utc_now()
        resolved = str(Path(root_path).resolve())
        with self._lock, self._connect() as conn:
            existing = conn.execute(
                "SELECT * FROM projects WHERE root_path = ?", (resolved,)
            ).fetchone()
            pid = (existing["id"] if existing else None) or project_id or f"proj-{uuid.uuid4().hex[:8]}"
            created_at = existing["created_at"] if existing else now
            if set_active:
                conn.execute("UPDATE projects SET is_active = 0")
            active_val = 1 if set_active else (existing["is_active"] if existing else 0)
            conn.execute(
                """
                INSERT INTO projects (id, name, root_path, framework, is_active, created_at, updated_at)
                VALUES (?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(id) DO UPDATE SET
                    name = excluded.name,
                    root_path = excluded.root_path,
                    framework = excluded.framework,
                    is_active = excluded.is_active,
                    updated_at = excluded.updated_at
                """,
                (pid, name, resolved, framework, active_val, created_at, now),
            )
            conn.commit()
            row = conn.execute("SELECT * FROM projects WHERE id = ?", (pid,)).fetchone()
            return dict(row) if row else {}

    def list_projects(self) -> list[dict[str, Any]]:
        with self._lock, self._connect() as conn:
            rows = conn.execute(
                "SELECT * FROM projects ORDER BY is_active DESC, updated_at DESC"
            ).fetchall()
            return [dict(r) for r in rows]

    def get_project(self, project_id: str) -> dict[str, Any] | None:
        with self._lock, self._connect() as conn:
            row = conn.execute("SELECT * FROM projects WHERE id = ?", (project_id,)).fetchone()
            return dict(row) if row else None

    def get_active_project(self) -> dict[str, Any] | None:
        with self._lock, self._connect() as conn:
            row = conn.execute(
                "SELECT * FROM projects WHERE is_active = 1 ORDER BY updated_at DESC LIMIT 1"
            ).fetchone()
            return dict(row) if row else None

    def set_active_project(self, project_id: str) -> dict[str, Any] | None:
        now = _utc_now()
        with self._lock, self._connect() as conn:
            row = conn.execute("SELECT * FROM projects WHERE id = ?", (project_id,)).fetchone()
            if not row:
                return None
            conn.execute("UPDATE projects SET is_active = 0")
            conn.execute(
                "UPDATE projects SET is_active = 1, updated_at = ? WHERE id = ?", (now, project_id)
            )
            conn.commit()
            updated = conn.execute("SELECT * FROM projects WHERE id = ?", (project_id,)).fetchone()
            return dict(updated) if updated else None

    # --- Conversations & Messages ---

    def create_conversation(
        self, project_id: str, title: str = "New Session", conversation_id: str | None = None
    ) -> dict[str, Any]:
        cid = conversation_id or f"conv-{uuid.uuid4().hex[:8]}"
        now = _utc_now()
        with self._lock, self._connect() as conn:
            conn.execute(
                """
                INSERT INTO conversations (id, project_id, title, created_at, updated_at)
                VALUES (?, ?, ?, ?, ?)
                ON CONFLICT(id) DO UPDATE SET title = excluded.title, updated_at = excluded.updated_at
                """,
                (cid, project_id, title, now, now),
            )
            conn.commit()
            row = conn.execute("SELECT * FROM conversations WHERE id = ?", (cid,)).fetchone()
            return dict(row) if row else {}

    def list_conversations(self, project_id: str | None = None) -> list[dict[str, Any]]:
        with self._lock, self._connect() as conn:
            if project_id:
                rows = conn.execute(
                    "SELECT * FROM conversations WHERE project_id = ? ORDER BY updated_at DESC",
                    (project_id,),
                ).fetchall()
            else:
                rows = conn.execute(
                    "SELECT * FROM conversations ORDER BY updated_at DESC"
                ).fetchall()
            return [dict(r) for r in rows]

    def add_message(
        self,
        conversation_id: str,
        role: str,
        content: str,
        metadata: dict[str, Any] | None = None,
    ) -> dict[str, Any]:
        mid = f"msg-{uuid.uuid4().hex[:10]}"
        now = _utc_now()
        meta_json = json.dumps(metadata or {})
        with self._lock, self._connect() as conn:
            conn.execute(
                """
                INSERT INTO messages (id, conversation_id, role, content, metadata_json, created_at)
                VALUES (?, ?, ?, ?, ?, ?)
                """,
                (mid, conversation_id, role, content, meta_json, now),
            )
            conn.execute("UPDATE conversations SET updated_at = ? WHERE id = ?", (now, conversation_id))
            conn.commit()
            row = conn.execute("SELECT * FROM messages WHERE id = ?", (mid,)).fetchone()
            return dict(row) if row else {}

    def list_messages(self, conversation_id: str) -> list[dict[str, Any]]:
        with self._lock, self._connect() as conn:
            rows = conn.execute(
                "SELECT * FROM messages WHERE conversation_id = ? ORDER BY created_at ASC",
                (conversation_id,),
            ).fetchall()
            out = []
            for r in rows:
                item = dict(r)
                item["metadata"] = json.loads(item.pop("metadata_json", "{}") or "{}")
                out.append(item)
            return out

    # --- Agent Sessions & Steps ---

    def upsert_session(
        self,
        *,
        session_id: str,
        project_id: str,
        state: str,
        provider: str,
        model: str,
        goal: str,
        conversation_id: str | None = None,
        require_approval: bool = False,
        error: str | None = None,
        result_summary: str | None = None,
    ) -> dict[str, Any]:
        now = _utc_now()
        with self._lock, self._connect() as conn:
            existing = conn.execute(
                "SELECT created_at FROM agent_sessions WHERE id = ?", (session_id,)
            ).fetchone()
            created_at = existing["created_at"] if existing else now
            conn.execute(
                """
                INSERT INTO agent_sessions (
                    id, project_id, conversation_id, state, provider, model, goal,
                    require_approval, error, result_summary, created_at, updated_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(id) DO UPDATE SET
                    state = excluded.state,
                    provider = excluded.provider,
                    model = excluded.model,
                    goal = excluded.goal,
                    require_approval = excluded.require_approval,
                    error = excluded.error,
                    result_summary = excluded.result_summary,
                    updated_at = excluded.updated_at
                """,
                (
                    session_id,
                    project_id,
                    conversation_id,
                    state,
                    provider,
                    model,
                    goal,
                    1 if require_approval else 0,
                    error,
                    result_summary,
                    created_at,
                    now,
                ),
            )
            conn.commit()
            row = conn.execute("SELECT * FROM agent_sessions WHERE id = ?", (session_id,)).fetchone()
            return dict(row) if row else {}

    def get_session(self, session_id: str) -> dict[str, Any] | None:
        with self._lock, self._connect() as conn:
            row = conn.execute("SELECT * FROM agent_sessions WHERE id = ?", (session_id,)).fetchone()
            return dict(row) if row else None

    def list_sessions(self, project_id: str | None = None, limit: int = 50) -> list[dict[str, Any]]:
        with self._lock, self._connect() as conn:
            if project_id:
                rows = conn.execute(
                    "SELECT * FROM agent_sessions WHERE project_id = ? ORDER BY updated_at DESC LIMIT ?",
                    (project_id, limit),
                ).fetchall()
            else:
                rows = conn.execute(
                    "SELECT * FROM agent_sessions ORDER BY updated_at DESC LIMIT ?",
                    (limit,),
                ).fetchall()
            return [dict(r) for r in rows]

    def upsert_step(
        self,
        *,
        step_id: str,
        session_id: str,
        step_index: int,
        title: str,
        owner_agent: str,
        status: str,
        summary: str = "",
        output: dict[str, Any] | None = None,
        started_at: str | None = None,
        completed_at: str | None = None,
    ) -> dict[str, Any]:
        with self._lock, self._connect() as conn:
            conn.execute(
                """
                INSERT INTO task_steps (
                    id, session_id, step_index, title, owner_agent, status, summary, output_json, started_at, completed_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(id) DO UPDATE SET
                    status = excluded.status,
                    summary = excluded.summary,
                    output_json = excluded.output_json,
                    completed_at = COALESCE(excluded.completed_at, task_steps.completed_at)
                """,
                (
                    step_id,
                    session_id,
                    step_index,
                    title,
                    owner_agent,
                    status,
                    summary,
                    json.dumps(output or {}),
                    started_at or _utc_now(),
                    completed_at,
                ),
            )
            conn.commit()
            row = conn.execute("SELECT * FROM task_steps WHERE id = ?", (step_id,)).fetchone()
            return dict(row) if row else {}

    def list_steps(self, session_id: str) -> list[dict[str, Any]]:
        with self._lock, self._connect() as conn:
            rows = conn.execute(
                "SELECT * FROM task_steps WHERE session_id = ? ORDER BY step_index ASC",
                (session_id,),
            ).fetchall()
            out = []
            for r in rows:
                d = dict(r)
                d["output"] = json.loads(d.pop("output_json", "{}") or "{}")
                out.append(d)
            return out

    # --- Tool Executions ---

    def record_tool_execution(
        self,
        *,
        session_id: str,
        tool_name: str,
        permission_level: str,
        arguments: dict[str, Any],
        status: str,
        result: dict[str, Any] | None = None,
        error: str | None = None,
        duration_ms: int = 0,
    ) -> dict[str, Any]:
        tid = f"tool-{uuid.uuid4().hex[:10]}"
        now = _utc_now()
        with self._lock, self._connect() as conn:
            conn.execute(
                """
                INSERT INTO tool_executions (
                    id, session_id, tool_name, permission_level, arguments_json, status,
                    result_json, error, duration_ms, created_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    tid,
                    session_id,
                    tool_name,
                    permission_level,
                    json.dumps(arguments),
                    status,
                    json.dumps(result or {}),
                    error,
                    duration_ms,
                    now,
                ),
            )
            conn.commit()
            row = conn.execute("SELECT * FROM tool_executions WHERE id = ?", (tid,)).fetchone()
            return dict(row) if row else {}

    def list_tool_executions(self, session_id: str) -> list[dict[str, Any]]:
        with self._lock, self._connect() as conn:
            rows = conn.execute(
                "SELECT * FROM tool_executions WHERE session_id = ? ORDER BY created_at ASC",
                (session_id,),
            ).fetchall()
            out = []
            for r in rows:
                d = dict(r)
                d["arguments"] = json.loads(d.pop("arguments_json", "{}") or "{}")
                d["result"] = json.loads(d.pop("result_json", "{}") or "{}")
                out.append(d)
            return out

    # --- Approvals ---

    def create_approval(
        self,
        *,
        session_id: str,
        action_type: str,
        summary: str,
        target_path: str | None = None,
        diff_preview: str = "",
    ) -> dict[str, Any]:
        aid = f"appr-{uuid.uuid4().hex[:8]}"
        now = _utc_now()
        with self._lock, self._connect() as conn:
            conn.execute(
                """
                INSERT INTO approvals (
                    id, session_id, action_type, target_path, summary, diff_preview, status, created_at
                ) VALUES (?, ?, ?, ?, ?, ?, 'pending', ?)
                """,
                (aid, session_id, action_type, target_path, summary, diff_preview, now),
            )
            conn.commit()
            row = conn.execute("SELECT * FROM approvals WHERE id = ?", (aid,)).fetchone()
            return dict(row) if row else {}

    def decide_approval(
        self,
        approval_id: str,
        *,
        approved: bool,
        reviewer: str = "operator",
        notes: str = "",
    ) -> dict[str, Any] | None:
        now = _utc_now()
        status = "approved" if approved else "rejected"
        with self._lock, self._connect() as conn:
            row = conn.execute("SELECT * FROM approvals WHERE id = ?", (approval_id,)).fetchone()
            if not row:
                return None
            conn.execute(
                """
                UPDATE approvals
                SET status = ?, reviewer = ?, decision_notes = ?, decided_at = ?
                WHERE id = ?
                """,
                (status, reviewer, notes, now, approval_id),
            )
            conn.commit()
            updated = conn.execute("SELECT * FROM approvals WHERE id = ?", (approval_id,)).fetchone()
            return dict(updated) if updated else None

    def list_approvals(self, session_id: str | None = None) -> list[dict[str, Any]]:
        with self._lock, self._connect() as conn:
            if session_id:
                rows = conn.execute(
                    "SELECT * FROM approvals WHERE session_id = ? ORDER BY created_at DESC",
                    (session_id,),
                ).fetchall()
            else:
                rows = conn.execute("SELECT * FROM approvals ORDER BY created_at DESC").fetchall()
            return [dict(r) for r in rows]

    # --- Handoffs ---

    def record_handoff(
        self,
        *,
        session_id: str,
        from_agent: str,
        to_agent: str,
        reason: str,
        payload: dict[str, Any] | None = None,
    ) -> dict[str, Any]:
        hid = f"hoff-{uuid.uuid4().hex[:8]}"
        now = _utc_now()
        with self._lock, self._connect() as conn:
            conn.execute(
                """
                INSERT INTO agent_handoffs (id, session_id, from_agent, to_agent, reason, payload_json, created_at)
                VALUES (?, ?, ?, ?, ?, ?, ?)
                """,
                (hid, session_id, from_agent, to_agent, reason, json.dumps(payload or {}), now),
            )
            conn.commit()
            row = conn.execute("SELECT * FROM agent_handoffs WHERE id = ?", (hid,)).fetchone()
            return dict(row) if row else {}

    def list_handoffs(self, session_id: str) -> list[dict[str, Any]]:
        with self._lock, self._connect() as conn:
            rows = conn.execute(
                "SELECT * FROM agent_handoffs WHERE session_id = ? ORDER BY created_at ASC",
                (session_id,),
            ).fetchall()
            out = []
            for r in rows:
                d = dict(r)
                d["payload"] = json.loads(d.pop("payload_json", "{}") or "{}")
                out.append(d)
            return out

    # --- Artifacts ---

    def save_artifact(
        self,
        *,
        session_id: str,
        project_id: str,
        artifact_type: str,
        title: str,
        file_path: str | None = None,
        content: str = "",
        metadata: dict[str, Any] | None = None,
    ) -> dict[str, Any]:
        aid = f"art-{uuid.uuid4().hex[:8]}"
        now = _utc_now()
        with self._lock, self._connect() as conn:
            conn.execute(
                """
                INSERT INTO artifacts (
                    id, session_id, project_id, artifact_type, title, file_path, content, metadata_json, created_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    aid,
                    session_id,
                    project_id,
                    artifact_type,
                    title,
                    file_path,
                    content,
                    json.dumps(metadata or {}),
                    now,
                ),
            )
            conn.commit()
            row = conn.execute("SELECT * FROM artifacts WHERE id = ?", (aid,)).fetchone()
            if not row:
                return {}
            d = dict(row)
            d["metadata"] = json.loads(d.pop("metadata_json", "{}") or "{}")
            return d

    def list_artifacts(
        self, *, session_id: str | None = None, project_id: str | None = None
    ) -> list[dict[str, Any]]:
        with self._lock, self._connect() as conn:
            if session_id:
                rows = conn.execute(
                    "SELECT * FROM artifacts WHERE session_id = ? ORDER BY created_at DESC",
                    (session_id,),
                ).fetchall()
            elif project_id:
                rows = conn.execute(
                    "SELECT * FROM artifacts WHERE project_id = ? ORDER BY created_at DESC",
                    (project_id,),
                ).fetchall()
            else:
                rows = conn.execute(
                    "SELECT * FROM artifacts ORDER BY created_at DESC LIMIT 100"
                ).fetchall()
            out = []
            for r in rows:
                d = dict(r)
                d["metadata"] = json.loads(d.pop("metadata_json", "{}") or "{}")
                out.append(d)
            return out

    def get_artifact(self, artifact_id: str) -> dict[str, Any] | None:
        with self._lock, self._connect() as conn:
            row = conn.execute("SELECT * FROM artifacts WHERE id = ?", (artifact_id,)).fetchone()
            if not row:
                return None
            d = dict(row)
            d["metadata"] = json.loads(d.pop("metadata_json", "{}") or "{}")
            return d

    # --- Model Configurations ---

    def save_model_config(
        self, *, provider: str, model: str, base_url: str | None = None, is_default: bool = True
    ) -> dict[str, Any]:
        cid = f"mcfg-{provider}"
        now = _utc_now()
        with self._lock, self._connect() as conn:
            if is_default:
                conn.execute("UPDATE model_configurations SET is_default = 0")
            conn.execute(
                """
                INSERT INTO model_configurations (id, provider, model, base_url, is_default, updated_at)
                VALUES (?, ?, ?, ?, ?, ?)
                ON CONFLICT(id) DO UPDATE SET
                    model = excluded.model,
                    base_url = excluded.base_url,
                    is_default = excluded.is_default,
                    updated_at = excluded.updated_at
                """,
                (cid, provider, model, base_url, 1 if is_default else 0, now),
            )
            conn.commit()
            row = conn.execute("SELECT * FROM model_configurations WHERE id = ?", (cid,)).fetchone()
            return dict(row) if row else {}

    def list_model_configs(self) -> list[dict[str, Any]]:
        with self._lock, self._connect() as conn:
            rows = conn.execute(
                "SELECT * FROM model_configurations ORDER BY is_default DESC, updated_at DESC"
            ).fetchall()
            return [dict(r) for r in rows]

    # --- Scheduled Tasks / Cron Automations ---

    def save_schedule(
        self,
        *,
        project_id: str,
        name: str,
        cron_expression: str,
        prompt: str,
        schedule_id: str | None = None,
    ) -> dict[str, Any]:
        sid = schedule_id or f"sched-{uuid.uuid4().hex[:8]}"
        now = _utc_now()
        with self._lock, self._connect() as conn:
            conn.execute(
                """
                INSERT INTO cron_schedules (id, project_id, name, cron_expression, prompt, enabled, created_at)
                VALUES (?, ?, ?, ?, ?, 1, ?)
                ON CONFLICT(id) DO UPDATE SET
                    name = excluded.name,
                    cron_expression = excluded.cron_expression,
                    prompt = excluded.prompt
                """,
                (sid, project_id, name, cron_expression, prompt, now),
            )
            conn.commit()
            row = conn.execute("SELECT * FROM cron_schedules WHERE id = ?", (sid,)).fetchone()
            return dict(row) if row else {}

    def list_schedules(self, project_id: str | None = None) -> list[dict[str, Any]]:
        with self._lock, self._connect() as conn:
            if project_id:
                rows = conn.execute(
                    "SELECT * FROM cron_schedules WHERE project_id = ? ORDER BY created_at DESC",
                    (project_id,),
                ).fetchall()
            else:
                rows = conn.execute(
                    "SELECT * FROM cron_schedules ORDER BY created_at DESC"
                ).fetchall()
            return [dict(r) for r in rows]

    def toggle_schedule(self, schedule_id: str, enabled: bool) -> dict[str, Any] | None:
        with self._lock, self._connect() as conn:
            conn.execute(
                "UPDATE cron_schedules SET enabled = ? WHERE id = ?",
                (1 if enabled else 0, schedule_id),
            )
            conn.commit()
            row = conn.execute("SELECT * FROM cron_schedules WHERE id = ?", (schedule_id,)).fetchone()
            return dict(row) if row else None

    def mark_schedule_ran(self, schedule_id: str) -> None:
        with self._lock, self._connect() as conn:
            conn.execute(
                "UPDATE cron_schedules SET last_run_at = ? WHERE id = ?",
                (_utc_now(), schedule_id),
            )
            conn.commit()

    def delete_schedule(self, schedule_id: str) -> bool:
        with self._lock, self._connect() as conn:
            cur = conn.execute("DELETE FROM cron_schedules WHERE id = ?", (schedule_id,))
            conn.commit()
            return cur.rowcount > 0

    # --- Global & Project Agent Policies ---

    def get_policy(self, scope_id: str = "global") -> dict[str, Any]:
        with self._lock, self._connect() as conn:
            row = conn.execute(
                "SELECT * FROM agent_policies WHERE scope_id = ?", (scope_id,)
            ).fetchone()
            if not row:
                return {
                    "scope_id": scope_id,
                    "tool_execution_policy": "request-review",
                    "terminal_sandbox": True,
                    "non_workspace_file_access": "ask",
                    "internet_access_policy": "ask",
                    "command_allowlist": ["git", "npm", "npx", "node", "python", "pytest", "pip"],
                    "command_denylist": ["rm -rf", "del /s", "format"],
                    "browser_allowlist": ["localhost", "127.0.0.1"],
                    "updated_at": _utc_now(),
                }
            d = dict(row)
            return {
                "scope_id": d["scope_id"],
                "tool_execution_policy": d["tool_execution_policy"],
                "terminal_sandbox": bool(d["terminal_sandbox"]),
                "non_workspace_file_access": d["non_workspace_file_access"],
                "internet_access_policy": d["internet_access_policy"],
                "command_allowlist": json.loads(d.pop("command_allowlist_json", "[]") or "[]"),
                "command_denylist": json.loads(d.pop("command_denylist_json", "[]") or "[]"),
                "browser_allowlist": json.loads(d.pop("browser_allowlist_json", "[]") or "[]"),
                "updated_at": d["updated_at"],
            }

    def save_policy(self, policy: dict[str, Any]) -> dict[str, Any]:
        scope_id = str(policy.get("scope_id") or "global")
        now = _utc_now()
        with self._lock, self._connect() as conn:
            conn.execute(
                """
                INSERT INTO agent_policies (
                    scope_id, tool_execution_policy, terminal_sandbox,
                    non_workspace_file_access, internet_access_policy,
                    command_allowlist_json, command_denylist_json, browser_allowlist_json, updated_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(scope_id) DO UPDATE SET
                    tool_execution_policy = excluded.tool_execution_policy,
                    terminal_sandbox = excluded.terminal_sandbox,
                    non_workspace_file_access = excluded.non_workspace_file_access,
                    internet_access_policy = excluded.internet_access_policy,
                    command_allowlist_json = excluded.command_allowlist_json,
                    command_denylist_json = excluded.command_denylist_json,
                    browser_allowlist_json = excluded.browser_allowlist_json,
                    updated_at = excluded.updated_at
                """,
                (
                    scope_id,
                    str(policy.get("tool_execution_policy") or "request-review"),
                    1 if policy.get("terminal_sandbox", True) else 0,
                    str(policy.get("non_workspace_file_access") or "ask"),
                    str(policy.get("internet_access_policy") or "ask"),
                    json.dumps(policy.get("command_allowlist") or []),
                    json.dumps(policy.get("command_denylist") or []),
                    json.dumps(policy.get("browser_allowlist") or []),
                    now,
                ),
            )
            conn.commit()
        return self.get_policy(scope_id)
