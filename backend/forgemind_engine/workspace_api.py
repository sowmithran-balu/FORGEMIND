"""Sandboxed workspace filesystem, git, code runner, and package manager operations."""

from __future__ import annotations

import json
import os
import re
import shutil
import socket
import subprocess
import sys
import threading
import time
import uuid
from collections import deque
from pathlib import Path
from typing import Any

from .graph import ProjectIntelligenceGraph
from .security import ActorContext, Permission, Role, SecretRedactor, SecurityGovernanceService

IGNORED_DIRS = {
    "node_modules",
    ".git",
    "dist",
    "build",
    ".venv",
    "__pycache__",
    ".vite",
    ".pytest_cache",
    ".mypy_cache",
    ".ruff_cache",
    ".forgemind",
    ".mplconfig",
}
ALLOWED_COMMANDS = {"git", "npm", "npx", "node", "python", "python3", "pytest", "pip"}
PACKAGE_NAME_RE = re.compile(r"^[A-Za-z0-9@._/\-=<>~^]+$")


def _resolve_relative(root: Path, target_path: str) -> str:
    clean = target_path.replace("\\", "/")
    if clean == "/preview":
        return "."
    if clean.startswith("/preview/"):
        return clean[len("/preview/") :].lstrip("/")
    p = Path(target_path)
    if p.is_absolute():
        try:
            return p.resolve().relative_to(root.resolve()).as_posix()
        except ValueError:
            return target_path
    return clean.lstrip("/")


def _resolve_binary(cmd: str) -> str:
    if cmd in ("python", "python3"):
        return sys.executable
    if cmd == "pytest":
        venv_pytest = Path(sys.executable).with_name("pytest.exe" if sys.platform == "win32" else "pytest")
        if venv_pytest.exists():
            return str(venv_pytest)
    found = shutil.which(cmd)
    if found:
        return found
    return cmd


def list_workspace_tree(workspace_root: str, max_depth: int = 5) -> list[dict[str, Any]]:
    root = Path(workspace_root).resolve()
    if not root.exists():
        return []

    def walk(current: Path, depth: int) -> list[dict[str, Any]]:
        if depth > max_depth:
            return []
        entries: list[dict[str, Any]] = []
        try:
            children = sorted(
                current.iterdir(),
                key=lambda p: (0 if p.is_dir() else 1, p.name.lower()),
            )
        except OSError:
            return []

        for child in children:
            rel = child.relative_to(root).as_posix()
            if child.is_dir():
                ignored = child.name in IGNORED_DIRS
                entries.append(
                    {
                        "name": child.name,
                        "path": f"/preview/{rel}",
                        "relativePath": rel,
                        "type": "directory",
                        "ignored": ignored,
                        "children": [] if ignored else walk(child, depth + 1),
                    }
                )
            else:
                entries.append(
                    {
                        "name": child.name,
                        "path": f"/preview/{rel}",
                        "relativePath": rel,
                        "type": "file",
                        "ext": child.suffix.lower(),
                    }
                )
        return entries

    return walk(root, 0)


def read_workspace_file(
    security: SecurityGovernanceService, workspace_root: str, target_path: str
) -> dict[str, Any]:
    root = Path(workspace_root).resolve()
    rel = _resolve_relative(root, target_path)
    actor = ActorContext(actor_id="operator", role=Role.DEVELOPER, workspace_root=str(root))
    dec = security.authorize(actor, Permission.READ, "workspace:read_file", rel)
    if not dec.allowed:
        raise PermissionError(dec.reason)
    safe = security.sandbox.resolve_safe_path(str(root), rel)
    if not safe.exists() or not safe.is_file():
        raise FileNotFoundError(f"File not found: {rel}")
    size = safe.stat().st_size
    if size > 2 * 1024 * 1024:
        return {
            "path": f"/preview/{rel}",
            "relativePath": rel,
            "name": safe.name,
            "content": "",
            "tooLarge": True,
            "binary": False,
        }
    raw_bytes = safe.read_bytes()
    binary = b"\x00" in raw_bytes[:1024]
    content = "" if binary else raw_bytes.decode("utf-8", errors="replace")
    return {
        "path": f"/preview/{rel}",
        "relativePath": rel,
        "name": safe.name,
        "content": content,
        "tooLarge": False,
        "binary": binary,
    }


def write_workspace_file(
    security: SecurityGovernanceService,
    graph: ProjectIntelligenceGraph,
    project_id: str,
    workspace_root: str,
    target_path: str,
    content: str,
) -> dict[str, Any]:
    root = Path(workspace_root).resolve()
    rel = _resolve_relative(root, target_path)
    actor = ActorContext(actor_id="operator", role=Role.DEVELOPER, workspace_root=str(root))
    dec = security.authorize(actor, Permission.WRITE, "workspace:write_file", rel)
    if not dec.allowed:
        raise PermissionError(dec.reason)
    if SecretRedactor.contains_secret(content):
        raise PermissionError("Blocked write: secret pattern detected in file content.")
    safe = security.sandbox.resolve_safe_path(str(root), rel)
    safe.parent.mkdir(parents=True, exist_ok=True)
    safe.write_text(content, encoding="utf-8")
    graph.update_file_incremental(project_id, str(root), rel)
    return {"ok": True, "path": f"/preview/{rel}", "relativePath": rel}


def create_workspace_entry(
    security: SecurityGovernanceService,
    workspace_root: str,
    parent_path: str,
    name: str,
    kind: str,
) -> dict[str, Any]:
    root = Path(workspace_root).resolve()
    parent_rel = _resolve_relative(root, parent_path)
    rel = name.strip().lstrip("/") if parent_rel in ("", ".") else f"{parent_rel}/{name.strip().lstrip('/')}"
    actor = ActorContext(actor_id="operator", role=Role.DEVELOPER, workspace_root=str(root))
    dec = security.authorize(actor, Permission.WRITE, "workspace:create_entry", rel)
    if not dec.allowed:
        raise PermissionError(dec.reason)
    safe = security.sandbox.resolve_safe_path(str(root), rel)
    if kind == "directory":
        safe.mkdir(parents=True, exist_ok=True)
    else:
        safe.parent.mkdir(parents=True, exist_ok=True)
        if not safe.exists():
            safe.write_text("", encoding="utf-8")
    return {"ok": True, "path": f"/preview/{rel}", "relativePath": rel, "type": kind}


def rename_workspace_entry(
    security: SecurityGovernanceService,
    workspace_root: str,
    old_path: str,
    new_name: str,
) -> dict[str, Any]:
    root = Path(workspace_root).resolve()
    old_rel = _resolve_relative(root, old_path)
    parent = Path(old_rel).parent.as_posix()
    new_rel = new_name.strip() if parent in ("", ".") else f"{parent}/{new_name.strip()}"
    actor = ActorContext(actor_id="operator", role=Role.DEVELOPER, workspace_root=str(root))
    dec = security.authorize(actor, Permission.WRITE, "workspace:rename_entry", new_rel)
    if not dec.allowed:
        raise PermissionError(dec.reason)
    src = security.sandbox.resolve_safe_path(str(root), old_rel)
    dst = security.sandbox.resolve_safe_path(str(root), new_rel)
    src.rename(dst)
    return {
        "ok": True,
        "oldPath": f"/preview/{old_rel}",
        "newPath": f"/preview/{new_rel}",
        "relativePath": new_rel,
    }


def delete_workspace_entry(
    security: SecurityGovernanceService, workspace_root: str, target_path: str
) -> dict[str, Any]:
    root = Path(workspace_root).resolve()
    rel = _resolve_relative(root, target_path)
    actor = ActorContext(actor_id="operator", role=Role.DEVELOPER, workspace_root=str(root))
    dec = security.authorize(actor, Permission.WRITE, "workspace:delete_entry", rel)
    if not dec.allowed:
        raise PermissionError(dec.reason)
    safe = security.sandbox.resolve_safe_path(str(root), rel)
    if safe.is_dir():
        shutil.rmtree(safe)
    elif safe.exists():
        safe.unlink()
    return {"ok": True, "path": f"/preview/{rel}"}


def search_workspace_files(workspace_root: str, query: str) -> list[dict[str, Any]]:
    q = query.strip().lower()
    if not q:
        return []
    root = Path(workspace_root).resolve()
    matches: list[dict[str, Any]] = []
    for p in root.rglob("*"):
        if any(part in IGNORED_DIRS for part in p.parts) or not p.is_file():
            continue
        rel = p.relative_to(root).as_posix()
        if q in rel.lower():
            matches.append(
                {
                    "path": f"/preview/{rel}",
                    "relativePath": rel,
                    "line": 1,
                    "column": 1,
                    "preview": rel,
                    "kind": "filename",
                }
            )
        try:
            if p.stat().st_size > 256 * 1024:
                continue
            for idx, line_txt in enumerate(p.read_text(encoding="utf-8", errors="ignore").splitlines(), start=1):
                col = line_txt.lower().find(q)
                if col != -1:
                    matches.append(
                        {
                            "path": f"/preview/{rel}",
                            "relativePath": rel,
                            "line": idx,
                            "column": col + 1,
                            "preview": line_txt.strip()[:140],
                            "kind": "content",
                        }
                    )
                    if len(matches) >= 80:
                        return matches
        except OSError:
            continue
    return matches


def get_workspace_git_status(workspace_root: str) -> dict[str, Any]:
    root = Path(workspace_root).resolve()
    if not (root / ".git").exists():
        return {
            "isRepo": False,
            "branch": "main",
            "ahead": 0,
            "behind": 0,
            "files": [],
            "recentCommits": [],
            "error": "Not a git repository",
        }
    st = subprocess.run(
        ["git", "status", "-sb", "--porcelain=v1"],
        cwd=str(root),
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="replace",
    )
    lines = st.stdout.splitlines()
    branch = "main"
    files: list[dict[str, Any]] = []
    for i, line in enumerate(lines):
        if i == 0 and line.startswith("## "):
            branch = line[3:].split("...")[0].strip() or "main"
            continue
        if len(line) >= 4:
            code = line[:2]
            fpath = line[3:].strip()
            files.append(
                {
                    "code": code,
                    "path": fpath,
                    "staged": code[0] not in (" ", "?"),
                    "untracked": code == "??",
                }
            )
    log_proc = subprocess.run(
        ["git", "log", "-n", "10", "--pretty=format:%h|%s|%an|%ar"],
        cwd=str(root),
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="replace",
    )
    commits: list[dict[str, str]] = []
    for ln in log_proc.stdout.splitlines():
        parts = ln.split("|", 3)
        if len(parts) == 4:
            commits.append(
                {"hash": parts[0], "subject": parts[1], "author": parts[2], "relativeTime": parts[3]}
            )
    return {
        "isRepo": True,
        "branch": branch,
        "ahead": 0,
        "behind": 0,
        "files": files,
        "recentCommits": commits,
    }


def get_workspace_git_diff(workspace_root: str, relative_path: str) -> dict[str, Any]:
    root = Path(workspace_root).resolve()
    rel = _resolve_relative(root, relative_path)
    mod_file = root / rel
    modified = mod_file.read_text(encoding="utf-8", errors="replace") if mod_file.exists() else ""
    orig_proc = subprocess.run(
        ["git", "show", f"HEAD:{rel}"],
        cwd=str(root),
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="replace",
    )
    diff_proc = subprocess.run(
        ["git", "diff", "--", rel],
        cwd=str(root),
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="replace",
    )
    return {
        "relativePath": rel,
        "original": orig_proc.stdout if orig_proc.returncode == 0 else "",
        "modified": modified,
        "unifiedDiff": diff_proc.stdout,
        "isNew": orig_proc.returncode != 0,
    }


def run_workspace_code(
    security: SecurityGovernanceService,
    workspace_root: str,
    *,
    file_path: str | None = None,
    command: str | None = None,
    args: list[str] | None = None,
) -> dict[str, Any]:
    root = Path(workspace_root).resolve()
    actor = ActorContext(actor_id="operator", role=Role.DEVELOPER, workspace_root=str(root))

    cmd_list: list[str] = []
    label = ""

    if file_path:
        rel = _resolve_relative(root, file_path)
        safe = security.sandbox.resolve_safe_path(str(root), rel)
        if not safe.exists():
            raise FileNotFoundError(f"Cannot run missing file: {rel}")
        ext = safe.suffix.lower()
        if ext == ".py":
            cmd_list = [sys.executable, str(safe)]
            label = f"python {rel}"
        elif ext in (".js", ".cjs", ".mjs"):
            cmd_list = [_resolve_binary("node"), str(safe)]
            label = f"node {rel}"
        elif ext in (".ts", ".tsx"):
            cmd_list = [_resolve_binary("npx"), "tsx", str(safe)]
            label = f"npx tsx {rel}"
        elif ext == ".ps1":
            cmd_list = [_resolve_binary("powershell"), "-ExecutionPolicy", "Bypass", "-File", str(safe)]
            label = f"powershell {rel}"
        else:
            raise ValueError(f"Unsupported runnable file extension: {ext or 'none'}")
    elif command:
        base_cmd = command.strip()
        if base_cmd not in ALLOWED_COMMANDS:
            raise PermissionError(f"Command '{base_cmd}' is not in allowlisted runner commands.")
        resolved = _resolve_binary(base_cmd)
        clean_args = [str(a) for a in (args or [])]
        cmd_list = [resolved, *clean_args]
        label = f"{base_cmd} {' '.join(clean_args)}".strip()
    else:
        raise ValueError("Either file_path or command must be provided.")

    dec = security.authorize(actor, Permission.EXECUTE, "workspace:run", label, command=label)
    if not dec.allowed:
        raise PermissionError(dec.reason)

    started = time.perf_counter()
    try:
        proc = subprocess.run(
            cmd_list,
            cwd=str(root),
            capture_output=True,
            text=True,
            encoding="utf-8",
            errors="replace",
            timeout=30,
        )
        duration = int((time.perf_counter() - started) * 1000)
        return {
            "ok": proc.returncode == 0,
            "exitCode": proc.returncode,
            "durationMs": duration,
            "stdout": SecretRedactor.redact(proc.stdout or ""),
            "stderr": SecretRedactor.redact(proc.stderr or ""),
            "command": label,
        }
    except subprocess.TimeoutExpired:
        duration = int((time.perf_counter() - started) * 1000)
        return {
            "ok": False,
            "exitCode": 124,
            "durationMs": duration,
            "stdout": "",
            "stderr": f"Command timed out after 30s: {label}",
            "command": label,
        }


def detect_python_package_manager(root: Path) -> dict[str, Any]:
    """Detect the project's Python dependency manager in strict priority order."""
    pyproject_text = ""
    for candidate in (root / "pyproject.toml", root / "backend" / "pyproject.toml"):
        if candidate.exists():
            try:
                pyproject_text = candidate.read_text(encoding="utf-8", errors="ignore")
                break
            except OSError:
                pass

    if (root / "uv.lock").exists() or "[tool.uv]" in pyproject_text:
        return {"tool": "uv", "command_prefix": ["uv", "add"], "venv_pip": None}
    if "[tool.poetry]" in pyproject_text:
        return {"tool": "poetry", "command_prefix": ["poetry", "add"], "venv_pip": None}
    if (root / "Pipfile").exists():
        return {"tool": "pipenv", "command_prefix": ["pipenv", "install"], "venv_pip": None}
    if (root / "environment.yml").exists():
        return {"tool": "conda", "command_prefix": ["conda", "install", "-y"], "venv_pip": None}

    for venv_dir in (root / ".venv", root / "backend" / ".venv", root / "lm-from-scratch" / ".venv"):
        for rel in (("Scripts", "pip.exe"), ("bin", "pip")):
            pip_bin = venv_dir.joinpath(*rel)
            if pip_bin.exists():
                return {
                    "tool": "venv-pip",
                    "command_prefix": [str(pip_bin), "install"],
                    "venv_pip": str(pip_bin),
                }

    return {"tool": "venv-pip", "command_prefix": [sys.executable, "-m", "pip", "install"], "venv_pip": None}


def inspect_workspace_packages(workspace_root: str) -> dict[str, Any]:
    root = Path(workspace_root).resolve()
    npm_deps: dict[str, str] = {}
    npm_dev_deps: dict[str, str] = {}
    npm_scripts: dict[str, str] = {}
    pkg_json = root / "package.json"
    if pkg_json.exists():
        try:
            data = json.loads(pkg_json.read_text(encoding="utf-8"))
            npm_deps = dict(data.get("dependencies") or {})
            npm_dev_deps = dict(data.get("devDependencies") or {})
            npm_scripts = dict(data.get("scripts") or {})
        except Exception:
            pass

    python_packages: list[str] = []
    for req_file in (root / "backend" / "requirements.txt", root / "requirements.txt"):
        if req_file.exists():
            raw = req_file.read_bytes()
            if raw.startswith((b"\xff\xfe", b"\xfe\xff")) or b"\x00" in raw[:64]:
                decoded = raw.decode("utf-16", errors="ignore")
            else:
                decoded = raw.decode("utf-8", errors="ignore")
            python_packages = [
                ln.strip().lstrip("\ufeff")
                for ln in decoded.splitlines()
                if ln.strip() and not ln.strip().startswith("#")
            ]
            break

    py_mgr = detect_python_package_manager(root)
    return {
        "npm_dependencies": npm_deps,
        "npm_dev_dependencies": npm_dev_deps,
        "npm_scripts": npm_scripts,
        "python_packages": python_packages,
        "python_manager": py_mgr["tool"],
    }


def install_workspace_package(
    security: SecurityGovernanceService,
    workspace_root: str,
    manager: str,
    package_name: str,
    dev: bool = False,
) -> dict[str, Any]:
    pkg = package_name.strip()
    if not pkg or not PACKAGE_NAME_RE.fullmatch(pkg):
        raise ValueError("Invalid package specification.")
    root = Path(workspace_root).resolve()
    actor = ActorContext(actor_id="operator", role=Role.DEVELOPER, workspace_root=str(root))
    if manager == "npm":
        args = ["install", *(["--save-dev"] if dev else []), pkg]
        cmd_list = [_resolve_binary("npm"), *args]
        label = f"npm {' '.join(args)}"
    elif manager == "pip":
        py_mgr = detect_python_package_manager(root)
        tool_name = str(py_mgr["tool"])
        prefix = list(py_mgr["command_prefix"])
        if tool_name in {"uv", "poetry"} and dev:
            cmd_list = [_resolve_binary(prefix[0]), *prefix[1:], "--dev", pkg]
        elif py_mgr["venv_pip"]:
            cmd_list = [*prefix, pkg]
        else:
            cmd_list = [_resolve_binary(prefix[0]), *prefix[1:], pkg] if prefix[0] != sys.executable else [*prefix, pkg]
        label = f"{tool_name} {' '.join(cmd_list[1:])}"
    else:
        raise ValueError("Unsupported package manager; use 'npm' or 'pip'.")

    dec = security.authorize(actor, Permission.EXECUTE, "extensions:install_package", label, command=label)
    if not dec.allowed:
        raise PermissionError(dec.reason)

    started = time.perf_counter()
    proc = subprocess.run(
        cmd_list,
        cwd=str(root),
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="replace",
        timeout=90,
    )
    duration = int((time.perf_counter() - started) * 1000)
    return {
        "ok": proc.returncode == 0,
        "exitCode": proc.returncode,
        "durationMs": duration,
        "stdout": SecretRedactor.redact(proc.stdout or ""),
        "stderr": SecretRedactor.redact(proc.stderr or ""),
        "manager": manager,
        "package_name": pkg,
    }


def detect_project_framework(workspace_root: str) -> dict[str, Any]:
    """Inspect real project files to detect framework, tooling, and scripts."""
    root = Path(workspace_root).resolve()
    if not root.exists():
        return {"framework": "missing", "language": "unknown", "scripts": {}, "has_git": False}

    pkg_path = root / "package.json"
    framework = "generic"
    language = "unknown"
    scripts: dict[str, str] = {}
    packages: dict[str, str] = {}

    if pkg_path.exists():
        language = "javascript"
        try:
            data = json.loads(pkg_path.read_text(encoding="utf-8"))
            scripts = dict(data.get("scripts") or {})
            packages = {**(data.get("dependencies") or {}), **(data.get("devDependencies") or {})}
        except Exception:
            pass
        if (root / "tsconfig.json").exists() or "typescript" in packages:
            language = "typescript"
        if "next" in packages:
            framework = "nextjs"
        elif "react" in packages and "vite" in packages:
            framework = "react-vite"
        elif "react" in packages:
            framework = "react"
        elif "vue" in packages:
            framework = "vue"
        elif "express" in packages:
            framework = "express"
        elif "vite" in packages:
            framework = "vite"
    elif (root / "pyproject.toml").exists() or (root / "requirements.txt").exists() or (root / "backend" / "requirements.txt").exists():
        language = "python"
        framework = "python"
        if (root / "backend" / "forgemind_engine").exists():
            framework = "forgemind-hybrid"
    elif (root / "index.html").exists():
        language = "html"
        framework = "static-web"

    has_tailwind = any(
        (root / fname).exists()
        for fname in ("tailwind.config.js", "tailwind.config.ts", "tailwind.config.cjs", "tailwind.config.mjs")
    ) or "tailwindcss" in packages

    return {
        "framework": framework,
        "language": language,
        "has_tailwind": has_tailwind,
        "has_git": (root / ".git").exists(),
        "scripts": scripts,
    }


_PROJECT_TEMPLATES: dict[str, dict[str, str]] = {
    "react-ts-tailwind": {
        "package.json": json.dumps(
            {
                "name": "{project_slug}",
                "private": True,
                "version": "0.1.0",
                "type": "module",
                "scripts": {
                    "dev": "vite --port {port} --strictPort",
                    "build": "tsc && vite build",
                    "preview": "vite preview",
                },
                "dependencies": {
                    "react": "^19.0.0",
                    "react-dom": "^19.0.0",
                    "lucide-react": "^0.475.0",
                },
                "devDependencies": {
                    "@types/react": "^19.0.0",
                    "@types/react-dom": "^19.0.0",
                    "@vitejs/plugin-react": "^4.3.4",
                    "autoprefixer": "^10.4.20",
                    "postcss": "^8.4.49",
                    "tailwindcss": "^3.4.17",
                    "typescript": "^5.7.2",
                    "vite": "^6.1.0",
                },
            },
            indent=2,
        ),
        "tsconfig.json": json.dumps(
            {
                "compilerOptions": {
                    "target": "ES2022",
                    "lib": ["ES2022", "DOM", "DOM.Iterable"],
                    "module": "ESNext",
                    "moduleResolution": "bundler",
                    "jsx": "react-jsx",
                    "strict": True,
                    "noEmit": True,
                    "skipLibCheck": True,
                },
                "include": ["src"],
            },
            indent=2,
        ),
        "vite.config.ts": (
            "import { defineConfig } from 'vite';\n"
            "import react from '@vitejs/plugin-react';\n\n"
            "export default defineConfig({\n"
            "  plugins: [react()],\n"
            "  server: { host: '0.0.0.0' },\n"
            "});\n"
        ),
        "postcss.config.js": (
            "export default {\n"
            "  plugins: {\n"
            "    tailwindcss: {},\n"
            "    autoprefixer: {},\n"
            "  },\n"
            "};\n"
        ),
        "tailwind.config.js": (
            "export default {\n"
            "  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],\n"
            "  theme: { extend: {} },\n"
            "  plugins: [],\n"
            "};\n"
        ),
        "index.html": (
            "<!doctype html>\n"
            '<html lang="en">\n'
            "  <head>\n"
            '    <meta charset="UTF-8" />\n'
            '    <meta name="viewport" content="width=device-width, initial-scale=1.0" />\n'
            "    <title>{project_name}</title>\n"
            "  </head>\n"
            '  <body class="bg-slate-950 text-slate-100 antialiased">\n'
            '    <div id="root"></div>\n'
            '    <script type="module" src="/src/main.tsx"></script>\n'
            "  </body>\n"
            "</html>\n"
        ),
        "src/index.css": "@tailwind base;\n@tailwind components;\n@tailwind utilities;\n",
        "src/main.tsx": (
            "import React from 'react';\n"
            "import ReactDOM from 'react-dom/client';\n"
            "import App from './App';\n"
            "import './index.css';\n\n"
            "ReactDOM.createRoot(document.getElementById('root')!).render(\n"
            "  <React.StrictMode>\n"
            "    <App />\n"
            "  </React.StrictMode>\n"
            ");\n"
        ),
        "src/App.tsx": (
            "export default function App() {\n"
            "  return (\n"
            '    <main className="min-h-screen flex items-center justify-center bg-slate-950 text-slate-100 p-8">\n'
            '      <div className="max-w-xl text-center space-y-3">\n'
            '        <h1 className="text-3xl font-bold">{project_name}</h1>\n'
            '        <p className="text-slate-400">Initialized by FORGEMIND Workspace Manager.</p>\n'
            "      </div>\n"
            "    </main>\n"
            "  );\n"
            "}\n"
        ),
    }
}


def create_project_workspace(
    security: SecurityGovernanceService,
    parent_dir: str,
    name: str,
    template: str = "react-ts-tailwind",
    port: int = 5180,
) -> dict[str, Any]:
    """Create a real project directory on disk with initial scaffold files."""
    clean_name = re.sub(r"[^A-Za-z0-9._-]+", "-", name.strip()).strip("-")
    if not clean_name:
        raise ValueError("Project name must contain alphanumeric characters.")
    parent = Path(parent_dir).resolve()
    parent.mkdir(parents=True, exist_ok=True)
    actor = ActorContext(actor_id="operator", role=Role.DEVELOPER, workspace_root=str(parent))
    dec = security.authorize(actor, Permission.WRITE, "workspace:create_project", clean_name)
    if not dec.allowed:
        raise PermissionError(dec.reason)
    target_root = security.sandbox.resolve_safe_path(str(parent), clean_name)
    target_root.mkdir(parents=True, exist_ok=True)

    tmpl = _PROJECT_TEMPLATES.get(template)
    created_files: list[str] = []
    if tmpl:
        slug = clean_name.lower()
        for rel, body in tmpl.items():
            rendered = body.replace("{project_name}", clean_name).replace("{project_slug}", slug).replace("{port}", str(port))
            fpath = target_root / rel
            fpath.parent.mkdir(parents=True, exist_ok=True)
            fpath.write_text(rendered, encoding="utf-8")
            created_files.append(rel)

    detected = detect_project_framework(str(target_root))
    return {
        "ok": True,
        "name": clean_name,
        "root_path": str(target_root),
        "template": template,
        "framework": detected["framework"],
        "created_files": created_files,
    }


def get_workspace_diagnostics(
    security: SecurityGovernanceService, workspace_root: str
) -> dict[str, Any]:
    """Run real language diagnostics (tsc/python compile) without faking output."""
    root = Path(workspace_root).resolve()
    info = detect_project_framework(str(root))
    if info["language"] == "typescript" and (root / "tsconfig.json").exists():
        res = run_workspace_code(
            security, str(root), command="npx", args=["tsc", "--noEmit"]
        )
        lines = [ln for ln in (res["stdout"] + "\n" + res["stderr"]).splitlines() if ln.strip()]
        return {"ok": res["ok"], "tool": "tsc --noEmit", "diagnostics": lines[:80], **res}
    if info["language"] == "python":
        res = run_workspace_code(
            security, str(root), command="python", args=["-m", "compileall", "-q", "."]
        )
        lines = [ln for ln in (res["stdout"] + "\n" + res["stderr"]).splitlines() if ln.strip()]
        return {"ok": res["ok"], "tool": "python -m compileall", "diagnostics": lines[:80], **res}
    return {"ok": True, "tool": "none", "diagnostics": [], "exitCode": 0, "stdout": "", "stderr": ""}


class ManagedDevServerManager:
    """Lifecycle manager for real child dev servers spawned by agents/users."""

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._servers: dict[str, dict[str, Any]] = {}

    @staticmethod
    def _find_free_port(preferred: int = 5180) -> int:
        for port in range(preferred, preferred + 30):
            with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
                if s.connect_ex(("127.0.0.1", port)) != 0:
                    return port
        return preferred

    def start_server(
        self,
        security: SecurityGovernanceService,
        workspace_root: str,
        *,
        command: str = "npm",
        args: list[str] | None = None,
        port: int | None = None,
        startup_timeout_sec: float = 12.0,
    ) -> dict[str, Any]:
        root = Path(workspace_root).resolve()
        base_cmd = command.strip()
        if base_cmd not in ALLOWED_COMMANDS:
            raise PermissionError(f"Command '{base_cmd}' is not allowlisted for dev server startup.")
        actor = ActorContext(actor_id="operator", role=Role.DEVELOPER, workspace_root=str(root))
        chosen_port = port or self._find_free_port(5180)
        cmd_args = list(args or (["run", "dev", "--", "--port", str(chosen_port), "--host", "127.0.0.1"] if base_cmd == "npm" else []))
        label = f"{base_cmd} {' '.join(cmd_args)}".strip()
        dec = security.authorize(actor, Permission.EXECUTE, "workspace:start_dev_server", label, command=label)
        if not dec.allowed:
            raise PermissionError(dec.reason)

        resolved = _resolve_binary(base_cmd)
        env = dict(os.environ)
        env["PORT"] = str(chosen_port)

        proc = subprocess.Popen(
            [resolved, *cmd_args],
            cwd=str(root),
            stdout=subprocess.PIPE,
            stderr=subprocess.STDOUT,
            text=True,
            encoding="utf-8",
            errors="replace",
            env=env,
        )
        server_id = f"srv-{uuid.uuid4().hex[:8]}"
        buf: deque[str] = deque(maxlen=400)
        entry: dict[str, Any] = {
            "server_id": server_id,
            "workspace_root": str(root),
            "command": label,
            "port": chosen_port,
            "url": f"http://127.0.0.1:{chosen_port}",
            "pid": proc.pid,
            "proc": proc,
            "logs": buf,
            "status": "starting",
        }

        def _pump() -> None:
            if not proc.stdout:
                return
            for line in proc.stdout:
                clean = SecretRedactor.redact(line.rstrip("\r\n"))
                buf.append(clean)
                m = re.search(r"https?://(?:localhost|127\.0\.0\.1|0\.0\.0\.0):(\d+)", clean)
                if m:
                    pnum = int(m.group(1))
                    entry["port"] = pnum
                    entry["url"] = f"http://127.0.0.1:{pnum}"

        t = threading.Thread(target=_pump, daemon=True)
        t.start()
        with self._lock:
            self._servers[server_id] = entry

        # Poll port or process exit briefly
        deadline = time.time() + startup_timeout_sec
        while time.time() < deadline:
            if proc.poll() is not None:
                entry["status"] = "exited"
                break
            with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
                if s.connect_ex(("127.0.0.1", int(entry["port"]))) == 0:
                    entry["status"] = "running"
                    break
            time.sleep(0.25)

        if entry["status"] == "starting" and proc.poll() is None:
            entry["status"] = "running_unverified_port"

        return {
            "server_id": server_id,
            "status": entry["status"],
            "url": entry["url"],
            "port": entry["port"],
            "pid": proc.pid,
            "logs": list(buf),
        }

    def stop_server(self, server_id: str) -> dict[str, Any]:
        with self._lock:
            entry = self._servers.get(server_id)
        if not entry:
            return {"stopped": False, "reason": "Server not found"}
        proc: subprocess.Popen[str] = entry["proc"]
        if proc.poll() is None:
            if sys.platform == "win32":
                subprocess.run(
                    ["taskkill", "/PID", str(proc.pid), "/T", "/F"],
                    capture_output=True,
                )
            else:
                proc.terminate()
        entry["status"] = "stopped"
        return {"stopped": True, "server_id": server_id, "status": "stopped"}

    def get_output(self, server_id: str) -> dict[str, Any]:
        with self._lock:
            entry = self._servers.get(server_id)
        if not entry:
            raise KeyError(f"Unknown dev server '{server_id}'")
        proc: subprocess.Popen[str] = entry["proc"]
        if proc.poll() is not None and entry["status"] not in ("stopped", "exited"):
            entry["status"] = "exited"
        return {
            "server_id": server_id,
            "status": entry["status"],
            "url": entry["url"],
            "port": entry["port"],
            "exit_code": proc.poll(),
            "logs": list(entry["logs"]),
        }

    def list_servers(self) -> list[dict[str, Any]]:
        with self._lock:
            items = list(self._servers.values())
        return [
            {
                "server_id": e["server_id"],
                "workspace_root": e["workspace_root"],
                "command": e["command"],
                "url": e["url"],
                "port": e["port"],
                "pid": e["pid"],
                "status": "exited" if (e["proc"].poll() is not None and e["status"] != "stopped") else e["status"],
            }
            for e in items
        ]

    def stop_all(self) -> None:
        for srv in self.list_servers():
            self.stop_server(srv["server_id"])

