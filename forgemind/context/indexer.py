"""Repository indexing, AST/multi-language symbol graph, and token-budgeted retrieval."""

from __future__ import annotations

import ast
import json
import math
import re
from collections import Counter
from pathlib import Path
from typing import Any

IGNORED_DIRS = {
    ".git",
    "node_modules",
    ".venv",
    "dist",
    "build",
    "__pycache__",
    ".forgemind",
    ".pytest_cache",
}
SUPPORTED_EXTS = {".py", ".ts", ".tsx", ".js", ".jsx", ".java", ".cpp", ".cc", ".hpp", ".h"}

TS_SYMBOL_RE = re.compile(r"^\s*(?:export\s+)?(?:class|interface|function|type)\s+([A-Za-z_][A-Za-z0-9_]*)")
IMPORT_RE = re.compile(r"""(?:import\s+.*?from\s+['"]([^'"]+)['"]|#include\s+["<]([^">]+)[">]|import\s+([A-Za-z0-9_.]+))""")


def _parse_python(content: str) -> tuple[list[str], list[str]]:
    symbols: list[str] = []
    imports: list[str] = []
    try:
        tree = ast.parse(content)
        for node in ast.walk(tree):
            if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef, ast.ClassDef)):
                symbols.append(node.name)
            elif isinstance(node, ast.Import):
                for alias in node.names:
                    imports.append(alias.name)
            elif isinstance(node, ast.ImportFrom) and node.module:
                imports.append(node.module)
    except SyntaxError:
        pass
    return sorted(set(symbols)), sorted(set(imports))


def _parse_generic(content: str) -> tuple[list[str], list[str]]:
    symbols: list[str] = []
    imports: list[str] = []
    for line in content.splitlines():
        sym_m = TS_SYMBOL_RE.match(line)
        if sym_m:
            symbols.append(sym_m.group(1))
        imp_m = IMPORT_RE.search(line)
        if imp_m:
            target = next((g for g in imp_m.groups() if g), "")
            if target:
                imports.append(target)
    return sorted(set(symbols)), sorted(set(imports))


def _tokenize_terms(text: str) -> list[str]:
    return re.findall(r"[A-Za-z_][A-Za-z0-9_]{1,}", text.lower())


class RepositoryIndexer:
    """Walks a workspace, extracts symbols/imports, persists to .forgemind/index/, and retrieves context."""

    def __init__(self, workspace_root: str | Path) -> None:
        self.root = Path(workspace_root).resolve()
        self.index_dir = self.root / ".forgemind" / "index"
        self.files: dict[str, dict[str, Any]] = {}
        self.edges: dict[str, list[str]] = {}
        self.chunks: list[dict[str, Any]] = []
        self._indexed: bool = False

    def build_and_save(self) -> dict[str, Any]:
        self.files = {}
        self.edges = {}
        self.chunks = []

        all_paths = [
            p
            for p in sorted(self.root.rglob("*"))
            if p.is_file() and not any(part in IGNORED_DIRS for part in p.parts) and p.suffix.lower() in SUPPORTED_EXTS
        ]

        for p in all_paths:
            if p.stat().st_size > 256 * 1024:
                continue
            rel = p.relative_to(self.root).as_posix()
            text = p.read_text(encoding="utf-8", errors="ignore")
            if p.suffix.lower() == ".py":
                symbols, imports = _parse_python(text)
            else:
                symbols, imports = _parse_generic(text)

            self.files[rel] = {"symbols": symbols, "imports": imports, "lines": len(text.splitlines())}
            self.edges[rel] = []
            lines = text.splitlines()
            for start in range(0, max(1, len(lines)), 60):
                body = "\n".join(lines[start : start + 60])
                if body.strip():
                    self.chunks.append(
                        {
                            "file": rel,
                            "start_line": start + 1,
                            "symbols": symbols,
                            "text": body,
                        }
                    )

        # Resolve lightweight import graph edges across indexed files
        known_rels = list(self.files.keys())
        for rel, meta in self.files.items():
            targets: list[str] = []
            for imp in meta["imports"]:
                imp_tail = imp.replace(".", "/").split("/")[-1].lower()
                for cand in known_rels:
                    if cand != rel and Path(cand).stem.lower() == imp_tail:
                        if cand not in targets:
                            targets.append(cand)
            self.edges[rel] = targets

        self.index_dir.mkdir(parents=True, exist_ok=True)
        payload = {
            "files": self.files,
            "edges": self.edges,
            "chunks": self.chunks,
            "chunk_count": len(self.chunks),
        }
        (self.index_dir / "index.json").write_text(json.dumps(payload, indent=2), encoding="utf-8")
        self._indexed = True
        return payload

    def load(self) -> bool:
        idx_file = self.index_dir / "index.json"
        if not idx_file.exists():
            return False
        data = json.loads(idx_file.read_text(encoding="utf-8"))
        if "chunks" not in data and data.get("chunk_count", 0) > 0:
            return False
        self.files = data.get("files", {})
        self.edges = data.get("edges", {})
        self.chunks = data.get("chunks", [])
        self._indexed = True
        return True

    def retrieve(self, query: str, token_budget: int = 2400) -> str:
        """BM25-style ranking over chunks plus 1-hop graph neighbor inclusion within token budget."""
        if not self._indexed:
            self.build_and_save()

        q_terms = _tokenize_terms(query)
        if not q_terms or not self.chunks:
            return ""

        doc_freq: Counter[str] = Counter()
        chunk_terms: list[Counter[str]] = []
        for ch in self.chunks:
            terms = Counter(_tokenize_terms(f"{ch['file']} {' '.join(ch['symbols'])} {ch['text']}"))
            chunk_terms.append(terms)
            for t in set(q_terms):
                if terms[t] > 0:
                    doc_freq[t] += 1

        n_docs = len(self.chunks)
        scored: list[tuple[float, dict[str, Any]]] = []
        for ch, tf in zip(self.chunks, chunk_terms):
            score = 0.0
            for t in q_terms:
                if tf[t] > 0:
                    idf = math.log(1.0 + (n_docs - doc_freq[t] + 0.5) / (doc_freq[t] + 0.5))
                    score += idf * (1.0 + math.log(tf[t]))
            if score > 0:
                scored.append((score, ch))

        scored.sort(key=lambda item: -item[0])
        selected: list[dict[str, Any]] = [c for _, c in scored[:6]]

        # Expand 1-hop graph neighbors of top matched files
        top_files = {c["file"] for c in selected[:2]}
        neighbor_files: set[str] = set()
        for f in top_files:
            neighbor_files.update(self.edges.get(f, [])[:2])
        for ch in self.chunks:
            if ch["file"] in neighbor_files and ch not in selected:
                selected.append(ch)

        char_budget = token_budget * 4
        used = 0
        parts: list[str] = []
        for ch in selected:
            snippet = f"--- {ch['file']}:{ch['start_line']} ---\n{ch['text']}"
            if used + len(snippet) > char_budget and parts:
                break
            parts.append(snippet)
            used += len(snippet)
        return "\n\n".join(parts)
