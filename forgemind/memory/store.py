"""SQLite experience & preference memory store (.forgemind/memory.db)."""

from __future__ import annotations

import json
import re
import sqlite3
from contextlib import closing
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from ..verification import Evidence


class MemoryStore:
    """Stores strictly verified task outcomes and user preferences in SQLite."""

    def __init__(self, workspace_root: str | Path) -> None:
        self.root = Path(workspace_root).resolve()
        self.db_path = self.root / ".forgemind" / "memory.db"
        self.db_path.parent.mkdir(parents=True, exist_ok=True)
        self._init_schema()

    def _connect(self) -> sqlite3.Connection:
        conn = sqlite3.connect(str(self.db_path))
        conn.row_factory = sqlite3.Row
        return conn

    def _init_schema(self) -> None:
        with closing(self._connect()) as conn, conn:
            conn.execute(
                """
                CREATE TABLE IF NOT EXISTS verified_outcomes (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    task TEXT NOT NULL,
                    patch TEXT NOT NULL,
                    evidence_json TEXT NOT NULL,
                    verdict TEXT NOT NULL,
                    source TEXT NOT NULL,
                    created_at TEXT NOT NULL
                )
                """
            )
            conn.execute(
                """
                CREATE TABLE IF NOT EXISTS preferences (
                    key TEXT PRIMARY KEY,
                    value TEXT NOT NULL,
                    source TEXT NOT NULL,
                    updated_at TEXT NOT NULL
                )
                """
            )

    def record_verified_outcome(
        self,
        *,
        task: str,
        patch: str,
        evidence: list[Evidence],
        verdict: str,
        source: str = "orchestrator",
    ) -> int:
        if verdict != "verified" or not evidence or not all(e.passed for e in evidence):
            raise ValueError("MemoryStore refuses unverified outcomes; all verifier checks must pass.")
        now = datetime.now(timezone.utc).isoformat()
        ev_json = json.dumps([e.model_dump() for e in evidence])
        with closing(self._connect()) as conn, conn:
            cur = conn.execute(
                "INSERT INTO verified_outcomes (task, patch, evidence_json, verdict, source, created_at) VALUES (?, ?, ?, ?, ?, ?)",
                (task, patch, ev_json, verdict, source, now),
            )
            return int(cur.lastrowid or 0)

    def recall(self, query: str, k: int = 5) -> list[dict[str, Any]]:
        q_terms = set(re.findall(r"[A-Za-z0-9_]+", query.lower()))
        if not q_terms:
            return []
        with closing(self._connect()) as conn:
            rows = conn.execute("SELECT * FROM verified_outcomes ORDER BY id DESC").fetchall()

        scored: list[tuple[int, dict[str, Any]]] = []
        for r in rows:
            item = dict(r)
            item["evidence"] = json.loads(item.pop("evidence_json"))
            text_terms = set(re.findall(r"[A-Za-z0-9_]+", f"{item['task']} {item['patch']}".lower()))
            overlap = len(q_terms & text_terms)
            if overlap > 0:
                scored.append((overlap, item))

        scored.sort(key=lambda pair: (-pair[0], -pair[1]["id"]))
        return [item for _, item in scored[:k]]

    def set_preference(self, key: str, value: str, source: str = "user") -> None:
        now = datetime.now(timezone.utc).isoformat()
        with closing(self._connect()) as conn, conn:
            conn.execute(
                "INSERT INTO preferences (key, value, source, updated_at) VALUES (?, ?, ?, ?) "
                "ON CONFLICT(key) DO UPDATE SET value=excluded.value, source=excluded.source, updated_at=excluded.updated_at",
                (key, value, source, now),
            )

    def list_preferences(self) -> list[dict[str, Any]]:
        with closing(self._connect()) as conn:
            return [dict(r) for r in conn.execute("SELECT * FROM preferences ORDER BY key").fetchall()]
