"""Project Intelligence Graph — PostgreSQL structured storage & modular Neo4j-ready backend."""

from __future__ import annotations

import ast
import hashlib
import json
import re
from pathlib import Path
from typing import Any, Protocol

from ..db import check_postgres_health, get_database_url
from .models import (
    GraphEdge,
    GraphEdgeType,
    GraphNode,
    GraphNodeType,
    GraphSnapshotDiff,
    ImpactAnalysisReport,
)

IGNORED_DIRS = {"node_modules", ".git", "dist", "build", ".venv", "__pycache__", ".vite"}
TS_IMPORT_RE = re.compile(r"""(?:import|require)\s*(?:[^'"]*from\s*)?['"]([^'"]+)['"]""")
TS_SYMBOL_RE = re.compile(r"""(?:export\s+)?(?:async\s+)?(?:function|class|interface)\s+([A-Za-z0-9_]+)""")
SQL_TABLE_RE = re.compile(r"""CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?([A-Za-z0-9_]+)""", re.IGNORECASE)
API_ROUTE_RE = re.compile(r"""@(?:app|router)\.(get|post|put|patch|delete)\(\s*['"]([^'"]+)['"]""")


class GraphBackend(Protocol):
    def upsert_node(self, node: GraphNode) -> None: ...
    def upsert_edge(self, edge: GraphEdge) -> None: ...
    def delete_nodes_for_file(self, project_id: str, file_path: str) -> None: ...
    def get_nodes(self, project_id: str) -> list[GraphNode]: ...
    def get_edges(self, project_id: str) -> list[GraphEdge]: ...


class InMemoryGraphBackend:
    """In-memory structured graph store (mirrors PostgreSQL tables cleanly)."""

    def __init__(self) -> None:
        self.nodes: dict[str, GraphNode] = {}
        self.edges: dict[str, GraphEdge] = {}

    def upsert_node(self, node: GraphNode) -> None:
        self.nodes[node.node_id] = node

    def upsert_edge(self, edge: GraphEdge) -> None:
        self.edges[edge.edge_id] = edge

    def delete_nodes_for_file(self, project_id: str, file_path: str) -> None:
        to_remove = {
            nid
            for nid, n in self.nodes.items()
            if n.project_id == project_id and n.file_path == file_path
        }
        for nid in to_remove:
            self.nodes.pop(nid, None)
        for eid in [
            k
            for k, e in self.edges.items()
            if e.project_id == project_id
            and (e.source_node_id in to_remove or e.target_node_id in to_remove)
        ]:
            self.edges.pop(eid, None)

    def get_nodes(self, project_id: str) -> list[GraphNode]:
        return [n for n in self.nodes.values() if n.project_id == project_id]

    def get_edges(self, project_id: str) -> list[GraphEdge]:
        return [e for e in self.edges.values() if e.project_id == project_id]


class PostgresGraphBackend(InMemoryGraphBackend):
    """PostgreSQL-backed structured graph storage with local mirror."""

    def __init__(self, dsn: str | None = None) -> None:
        super().__init__()
        self.dsn = dsn or get_database_url()

    def sync_to_postgres(self, project_id: str) -> bool:
        health = check_postgres_health(self.dsn)
        if not health.get("connected"):
            return False
        import psycopg  # type: ignore

        with psycopg.connect(self.dsn, autocommit=True) as conn:
            with conn.cursor() as cur:
                for n in self.get_nodes(project_id):
                    cur.execute(
                        """
                        INSERT INTO graph_nodes (node_id, project_id, node_type, name, file_path, metadata, content_hash)
                        VALUES (%s, %s, %s, %s, %s, %s::jsonb, %s)
                        ON CONFLICT (node_id) DO UPDATE SET
                          name = EXCLUDED.name,
                          metadata = EXCLUDED.metadata,
                          content_hash = EXCLUDED.content_hash,
                          updated_at = NOW()
                        """,
                        (n.node_id, n.project_id, n.node_type.value, n.name, n.file_path, json.dumps(n.metadata), n.content_hash),
                    )
                for e in self.get_edges(project_id):
                    cur.execute(
                        """
                        INSERT INTO graph_edges (edge_id, project_id, source_node_id, target_node_id, edge_type, metadata)
                        VALUES (%s, %s, %s, %s, %s, %s::jsonb)
                        ON CONFLICT (edge_id) DO NOTHING
                        """,
                        (e.edge_id, e.project_id, e.source_node_id, e.target_node_id, e.edge_type.value, json.dumps(e.metadata)),
                    )
        return True


class Neo4jGraphBackendStub:
    """Modular adapter placeholder so Neo4j can be integrated later if justified."""

    def __init__(self, uri: str = "bolt://localhost:7687") -> None:
        self.uri = uri
        self.enabled = False


class ProjectIntelligenceGraph:
    """Living model of an engineering project supporting incremental updates and queries."""

    def __init__(self, backend: GraphBackend | None = None) -> None:
        self.backend = backend or PostgresGraphBackend()

    @staticmethod
    def _file_node_id(project_id: str, rel_path: str) -> str:
        return f"{project_id}:file:{rel_path}"

    def index_workspace(self, project_id: str, workspace_root: str) -> dict[str, int]:
        root = Path(workspace_root).resolve()
        self.backend.upsert_node(
            GraphNode(
                node_id=f"{project_id}:project",
                project_id=project_id,
                node_type=GraphNodeType.PROJECT,
                name=root.name,
            )
        )
        indexed_files = 0
        for path in root.rglob("*"):
            if any(part in IGNORED_DIRS for part in path.parts):
                continue
            if path.is_dir():
                rel = path.relative_to(root).as_posix()
                self.backend.upsert_node(
                    GraphNode(
                        node_id=f"{project_id}:folder:{rel}",
                        project_id=project_id,
                        node_type=GraphNodeType.FOLDER,
                        name=path.name,
                        file_path=rel,
                    )
                )
            elif path.is_file():
                rel = path.relative_to(root).as_posix()
                self.update_file_incremental(project_id, str(root), rel)
                indexed_files += 1
        return {
            "files_indexed": indexed_files,
            "nodes_total": len(self.backend.get_nodes(project_id)),
            "edges_total": len(self.backend.get_edges(project_id)),
        }

    def update_file_incremental(self, project_id: str, workspace_root: str, rel_path: str) -> None:
        root = Path(workspace_root).resolve()
        full_path = (root / rel_path).resolve()
        if not full_path.exists():
            self.backend.delete_nodes_for_file(project_id, rel_path)
            return

        try:
            raw = full_path.read_bytes()
        except OSError:
            return
        content_hash = hashlib.sha256(raw).hexdigest()[:16]
        file_nid = self._file_node_id(project_id, rel_path)

        existing = {n.node_id: n for n in self.backend.get_nodes(project_id)}.get(file_nid)
        if existing and existing.content_hash == content_hash:
            return

        self.backend.delete_nodes_for_file(project_id, rel_path)
        self.backend.upsert_node(
            GraphNode(
                node_id=file_nid,
                project_id=project_id,
                node_type=GraphNodeType.FILE,
                name=full_path.name,
                file_path=rel_path,
                content_hash=content_hash,
                metadata={"size": len(raw), "ext": full_path.suffix.lower()},
            )
        )

        if b"\x00" in raw[:4096] or len(raw) > 512 * 1024:
            return
        text = raw.decode("utf-8", errors="ignore")
        ext = full_path.suffix.lower()

        if ext == ".py":
            self._index_python(project_id, rel_path, file_nid, text)
        elif ext in (".ts", ".tsx", ".js", ".jsx", ".cjs", ".mjs"):
            self._index_ts_js(project_id, rel_path, file_nid, text)
        elif ext == ".sql":
            for match in SQL_TABLE_RE.finditer(text):
                tbl = match.group(1)
                tid = f"{project_id}:schema:{tbl}"
                self.backend.upsert_node(
                    GraphNode(
                        node_id=tid,
                        project_id=project_id,
                        node_type=GraphNodeType.DATABASE_SCHEMA,
                        name=tbl,
                        file_path=rel_path,
                    )
                )
                self.backend.upsert_edge(
                    GraphEdge(
                        edge_id=f"{file_nid}->{tid}",
                        project_id=project_id,
                        source_node_id=file_nid,
                        target_node_id=tid,
                        edge_type=GraphEdgeType.DEFINES,
                    )
                )
        elif full_path.name == "package.json":
            try:
                pkg = json.loads(text)
                for dep in list((pkg.get("dependencies") or {}).keys()) + list((pkg.get("devDependencies") or {}).keys()):
                    did = f"{project_id}:dep:{dep}"
                    self.backend.upsert_node(
                        GraphNode(
                            node_id=did,
                            project_id=project_id,
                            node_type=GraphNodeType.DEPENDENCY,
                            name=dep,
                            file_path=rel_path,
                        )
                    )
                    self.backend.upsert_edge(
                        GraphEdge(
                            edge_id=f"{file_nid}->{did}",
                            project_id=project_id,
                            source_node_id=file_nid,
                            target_node_id=did,
                            edge_type=GraphEdgeType.DEPENDS_ON,
                        )
                    )
            except Exception:
                pass

    def _index_python(self, project_id: str, rel_path: str, file_nid: str, text: str) -> None:
        is_test = "test_" in rel_path or rel_path.startswith("tests/")
        try:
            tree = ast.parse(text)
        except SyntaxError:
            return
        for node in ast.walk(tree):
            if isinstance(node, ast.ClassDef):
                sid = f"{project_id}:class:{rel_path}:{node.name}"
                self.backend.upsert_node(
                    GraphNode(
                        node_id=sid,
                        project_id=project_id,
                        node_type=GraphNodeType.CLASS_SYMBOL,
                        name=node.name,
                        file_path=rel_path,
                    )
                )
                self.backend.upsert_edge(
                    GraphEdge(
                        edge_id=f"{file_nid}->{sid}",
                        project_id=project_id,
                        source_node_id=file_nid,
                        target_node_id=sid,
                        edge_type=GraphEdgeType.DEFINES,
                    )
                )
            elif isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef)):
                ntype = GraphNodeType.TEST_CASE if (is_test and node.name.startswith("test_")) else GraphNodeType.FUNCTION_SYMBOL
                sid = f"{project_id}:fn:{rel_path}:{node.name}"
                self.backend.upsert_node(
                    GraphNode(
                        node_id=sid,
                        project_id=project_id,
                        node_type=ntype,
                        name=node.name,
                        file_path=rel_path,
                    )
                )
                self.backend.upsert_edge(
                    GraphEdge(
                        edge_id=f"{file_nid}->{sid}",
                        project_id=project_id,
                        source_node_id=file_nid,
                        target_node_id=sid,
                        edge_type=GraphEdgeType.DEFINES,
                    )
                )
            elif isinstance(node, (ast.Import, ast.ImportFrom)):
                mod = getattr(node, "module", None) or (node.names[0].name if node.names else "")
                if mod:
                    did = f"{project_id}:dep:{mod.split('.')[0]}"
                    self.backend.upsert_node(
                        GraphNode(
                            node_id=did,
                            project_id=project_id,
                            node_type=GraphNodeType.DEPENDENCY,
                            name=mod,
                            file_path=rel_path,
                        )
                    )
                    self.backend.upsert_edge(
                        GraphEdge(
                            edge_id=f"{file_nid}->imp:{mod}",
                            project_id=project_id,
                            source_node_id=file_nid,
                            target_node_id=did,
                            edge_type=GraphEdgeType.IMPORTS,
                        )
                    )
        for m in API_ROUTE_RE.finditer(text):
            aid = f"{project_id}:api:{m.group(1).upper()}:{m.group(2)}"
            self.backend.upsert_node(
                GraphNode(
                    node_id=aid,
                    project_id=project_id,
                    node_type=GraphNodeType.API_INTERFACE,
                    name=f"{m.group(1).upper()} {m.group(2)}",
                    file_path=rel_path,
                )
            )

    def _index_ts_js(self, project_id: str, rel_path: str, file_nid: str, text: str) -> None:
        is_test = ".test." in rel_path or ".spec." in rel_path
        for m in TS_SYMBOL_RE.finditer(text):
            sym = m.group(1)
            ntype = GraphNodeType.TEST_CASE if is_test else GraphNodeType.FUNCTION_SYMBOL
            sid = f"{project_id}:sym:{rel_path}:{sym}"
            self.backend.upsert_node(
                GraphNode(
                    node_id=sid,
                    project_id=project_id,
                    node_type=ntype,
                    name=sym,
                    file_path=rel_path,
                )
            )
            self.backend.upsert_edge(
                GraphEdge(
                    edge_id=f"{file_nid}->{sid}",
                    project_id=project_id,
                    source_node_id=file_nid,
                    target_node_id=sid,
                    edge_type=GraphEdgeType.DEFINES,
                )
            )
        for m in TS_IMPORT_RE.finditer(text):
            target = m.group(1)
            did = f"{project_id}:import:{target}"
            self.backend.upsert_node(
                GraphNode(
                    node_id=did,
                    project_id=project_id,
                    node_type=GraphNodeType.DEPENDENCY,
                    name=target,
                    file_path=rel_path,
                )
            )
            self.backend.upsert_edge(
                GraphEdge(
                    edge_id=f"{file_nid}->imp:{target}",
                    project_id=project_id,
                    source_node_id=file_nid,
                    target_node_id=did,
                    edge_type=GraphEdgeType.IMPORTS,
                )
            )

    def record_requirement_and_test_link(
        self, project_id: str, req_id: str, req_title: str, test_node_id: str
    ) -> None:
        rid = f"{project_id}:req:{req_id}"
        self.backend.upsert_node(
            GraphNode(
                node_id=rid,
                project_id=project_id,
                node_type=GraphNodeType.REQUIREMENT,
                name=req_title,
            )
        )
        self.backend.upsert_edge(
            GraphEdge(
                edge_id=f"{test_node_id}->verifies:{rid}",
                project_id=project_id,
                source_node_id=test_node_id,
                target_node_id=rid,
                edge_type=GraphEdgeType.VERIFIES,
            )
        )

    def record_incident_and_lesson(
        self, project_id: str, incident_id: str, summary: str, file_rel_path: str, lesson_id: str | None = None
    ) -> None:
        iid = f"{project_id}:inc:{incident_id}"
        self.backend.upsert_node(
            GraphNode(
                node_id=iid,
                project_id=project_id,
                node_type=GraphNodeType.INCIDENT,
                name=summary,
                file_path=file_rel_path,
            )
        )
        fid = self._file_node_id(project_id, file_rel_path)
        self.backend.upsert_edge(
            GraphEdge(
                edge_id=f"{iid}->failed:{fid}",
                project_id=project_id,
                source_node_id=iid,
                target_node_id=fid,
                edge_type=GraphEdgeType.FAILED_IN,
            )
        )
        if lesson_id:
            lid = f"{project_id}:lesson:{lesson_id}"
            self.backend.upsert_node(
                GraphNode(
                    node_id=lid,
                    project_id=project_id,
                    node_type=GraphNodeType.ACCEPTED_LESSON,
                    name=lesson_id,
                    file_path=file_rel_path,
                )
            )
            self.backend.upsert_edge(
                GraphEdge(
                    edge_id=f"{lid}->learned:{iid}",
                    project_id=project_id,
                    source_node_id=lid,
                    target_node_id=iid,
                    edge_type=GraphEdgeType.LEARNED_FROM,
                )
            )

    def analyze_impact(self, project_id: str, target_rel_path: str) -> ImpactAnalysisReport:
        target_nid = self._file_node_id(project_id, target_rel_path)
        edges = self.backend.get_edges(project_id)
        nodes = {n.node_id: n for n in self.backend.get_nodes(project_id)}

        direct = [
            e.source_node_id
            for e in edges
            if target_rel_path in e.target_node_id or e.target_node_id == target_nid
        ]
        visited = set(direct)
        frontier = list(direct)
        while frontier:
            cur = frontier.pop(0)
            for e in edges:
                if e.target_node_id == cur and e.source_node_id not in visited:
                    visited.add(e.source_node_id)
                    frontier.append(e.source_node_id)

        related_tests = [
            nid
            for nid in visited
            if nid in nodes and (nodes[nid].node_type == GraphNodeType.TEST_CASE or "test" in (nodes[nid].file_path or "").lower())
        ]
        risk = min(1.0, round((len(visited) * 0.15) + (0.2 if not related_tests else 0.0), 2))
        return ImpactAnalysisReport(
            target_node_id=target_nid,
            direct_dependents=direct,
            transitive_dependents=sorted(visited),
            related_tests=related_tests,
            risk_score=risk,
        )

    @staticmethod
    def _is_test_path(rel_path: str) -> bool:
        lower = rel_path.lower()
        name = Path(lower).name
        return (
            lower.startswith("tests/")
            or "/tests/" in lower
            or name.startswith("test_")
            or name.endswith("_test.py")
            or ".test." in name
            or ".spec." in name
        )

    def find_untested_modules(self, project_id: str) -> list[str]:
        nodes = self.backend.get_nodes(project_id)
        test_names = {
            (n.file_path or "").lower()
            for n in nodes
            if n.node_type == GraphNodeType.TEST_CASE or self._is_test_path(n.file_path or "")
        }
        untested: list[str] = []
        for n in nodes:
            if n.node_type != GraphNodeType.FILE or not n.file_path:
                continue
            ext = Path(n.file_path).suffix.lower()
            if ext not in (".py", ".ts", ".tsx", ".js", ".jsx"):
                continue
            if self._is_test_path(n.file_path):
                continue
            stem = Path(n.file_path).stem.lower()
            if not any(stem in t for t in test_names):
                untested.append(n.file_path)
        return sorted(untested)

    def map_failure_to_source(self, project_id: str, stack_or_error: str) -> list[str]:
        nodes = self.backend.get_nodes(project_id)
        hits: list[str] = []
        for n in nodes:
            if n.node_type == GraphNodeType.FILE and n.file_path and n.file_path in stack_or_error:
                hits.append(n.file_path)
        return sorted(set(hits))

    def detect_stale_docs(self, project_id: str, workspace_root: str) -> list[str]:
        root = Path(workspace_root).resolve()
        nodes = self.backend.get_nodes(project_id)
        existing_paths = {
            n.file_path for n in nodes if n.node_type == GraphNodeType.FILE and n.file_path
        }
        stale: list[str] = []
        for n in nodes:
            if n.node_type == GraphNodeType.FILE and n.file_path and n.file_path.endswith(".md"):
                full = root / n.file_path
                if not full.exists():
                    continue
                text = full.read_text(encoding="utf-8", errors="ignore")
                for ref in re.findall(r"`([A-Za-z0-9_./-]+\.(?:ts|tsx|js|cjs|py))`", text):
                    if "/" in ref and ref not in existing_paths and not (root / ref).exists():
                        stale.append(f"{n.file_path} references missing '{ref}'")
        return stale

    @staticmethod
    def compare_snapshots(prev_hashes: dict[str, str], curr_hashes: dict[str, str]) -> GraphSnapshotDiff:
        added = sorted(k for k in curr_hashes if k not in prev_hashes)
        removed = sorted(k for k in prev_hashes if k not in curr_hashes)
        modified = sorted(k for k in curr_hashes if k in prev_hashes and curr_hashes[k] != prev_hashes[k])
        return GraphSnapshotDiff(added_nodes=added, removed_nodes=removed, modified_nodes=modified)

    def export_architecture_graph(self, project_id: str) -> dict[str, Any]:
        nodes = [n.model_dump() for n in self.backend.get_nodes(project_id)]
        edges = [e.model_dump() for e in self.backend.get_edges(project_id)]
        return {"project_id": project_id, "nodes": nodes, "edges": edges}
