"""PostgreSQL + pgvector database manager with explicit health reporting."""

from __future__ import annotations

import os
from pathlib import Path
from typing import Any

DEFAULT_DATABASE_URL = "postgresql://forgemind:forgemind_dev_password@127.0.0.1:5432/forgemind"
SCHEMA_PATH = Path(__file__).resolve().parent.parent / "sql" / "001_schema.sql"
_HEALTH_CACHE: dict[str, tuple[float, dict[str, Any]]] = {}


def get_database_url() -> str:
    return os.environ.get("FORGEMIND_DATABASE_URL", DEFAULT_DATABASE_URL)


def check_postgres_health(dsn: str | None = None, *, use_cache: bool = True) -> dict[str, Any]:
    """Probe PostgreSQL + pgvector availability honestly without faking connectivity."""
    import time

    target_dsn = dsn or get_database_url()
    now = time.monotonic()
    if use_cache and target_dsn in _HEALTH_CACHE:
        ts, cached = _HEALTH_CACHE[target_dsn]
        if (now - ts) < 15.0:
            return cached
    try:
        import psycopg  # type: ignore

        with psycopg.connect(target_dsn, connect_timeout=1) as conn:
            with conn.cursor() as cur:
                cur.execute("SELECT version()")
                version_row = cur.fetchone()
                cur.execute("SELECT extname FROM pg_extension WHERE extname = 'vector'")
                vec_row = cur.fetchone()
                res = {
                    "connected": True,
                    "backend": "postgresql+pgvector" if vec_row else "postgresql",
                    "pgvector_installed": bool(vec_row),
                    "server_version": version_row[0] if version_row else None,
                    "error": None,
                }
                _HEALTH_CACHE[target_dsn] = (now, res)
                return res
    except Exception as exc:
        res = {
            "connected": False,
            "backend": "sqlite-local-fallback",
            "pgvector_installed": False,
            "server_version": None,
            "error": str(exc),
        }
        _HEALTH_CACHE[target_dsn] = (now, res)
        return res


def apply_postgres_schema(dsn: str | None = None) -> bool:
    """Apply DDL schema to PostgreSQL when available."""
    import psycopg  # type: ignore

    sql_text = SCHEMA_PATH.read_text(encoding="utf-8")
    with psycopg.connect(dsn or get_database_url(), autocommit=True) as conn:
        with conn.cursor() as cur:
            cur.execute(sql_text)
    return True
