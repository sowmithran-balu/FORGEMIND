"""Antigravity Customizations (Skills, Rules, Workflows, Hooks, MCP) & IDE Inline AI helpers."""

from __future__ import annotations

import json
import re
import subprocess
from pathlib import Path
from typing import Any

from .agents.gateway import ModelProviderNotConfiguredError, ModelRequest, ProviderNeutralModelGateway
from .security import ActorContext, Permission, Role, SecurityGovernanceService


def _read_markdown_folder(folder: Path, root: Path) -> list[dict[str, Any]]:
    if not folder.exists() or not folder.is_dir():
        return []
    items: list[dict[str, Any]] = []
    for p in sorted(folder.glob("*.md")):
        txt = p.read_text(encoding="utf-8", errors="replace")
        try:
            rel = p.relative_to(root).as_posix()
        except ValueError:
            rel = str(p)
        items.append(
            {
                "name": p.stem,
                "relativePath": rel,
                "content": txt,
                "preview": txt.splitlines()[0][:120] if txt.splitlines() else p.stem,
            }
        )
    return items


def _discover_skills(agents_root: Path, root: Path) -> list[dict[str, Any]]:
    skills_dir = agents_root / "skills"
    if not skills_dir.exists() or not skills_dir.is_dir():
        return []
    out: list[dict[str, Any]] = []
    for d in sorted(skills_dir.iterdir()):
        if not d.is_dir():
            continue
        skill_md = d / "SKILL.md"
        if not skill_md.exists():
            continue
        txt = skill_md.read_text(encoding="utf-8", errors="replace")
        desc_match = re.search(r"^description:\s*(.+)$", txt, flags=re.MULTILINE)
        try:
            rel = skill_md.relative_to(root).as_posix()
        except ValueError:
            rel = str(skill_md)
        out.append(
            {
                "name": d.name,
                "relativePath": rel,
                "description": desc_match.group(1).strip() if desc_match else d.name,
                "content": txt,
            }
        )
    return out


def _discover_plugins(plugins_dir: Path, root: Path, scope: str) -> list[dict[str, Any]]:
    if not plugins_dir.exists() or not plugins_dir.is_dir():
        return []
    found: list[dict[str, Any]] = []
    for d in sorted(plugins_dir.iterdir()):
        if not d.is_dir():
            continue
        manifest = d / "plugin.json"
        if not manifest.exists():
            continue
        try:
            meta = json.loads(manifest.read_text(encoding="utf-8", errors="replace"))
        except Exception:
            continue
        plugin_skills = [s["name"] for s in _discover_skills(d, root)]
        try:
            rel = manifest.relative_to(root).as_posix()
        except ValueError:
            rel = str(manifest)
        found.append(
            {
                "name": str(meta.get("name") or d.name),
                "dir": d.name,
                "version": str(meta.get("version") or "0.0.0"),
                "description": str(meta.get("description") or ""),
                "scope": scope,
                "relativePath": rel,
                "skills": plugin_skills,
            }
        )
    return found


def list_antigravity_extensions(workspace_root: str) -> dict[str, Any]:
    """Inspect .agents/{rules,skills,workflows,agents,plugins,hooks.json,mcp_config.json} and global Antigravity customizations."""
    root = Path(workspace_root).resolve()
    agents_dir = root / ".agents"

    rules = _read_markdown_folder(agents_dir / "rules", root)
    workflows = _read_markdown_folder(agents_dir / "workflows", root)
    custom_agents = _read_markdown_folder(agents_dir / "agents", root)
    skills = _discover_skills(agents_dir, root)
    for sk in skills:
        sk["scope"] = "workspace"

    # Discover global skills from both ~/.gemini/config/skills and ~/.gemini/antigravity/skills
    for global_base in (Path.home() / ".gemini" / "config", Path.home() / ".gemini" / "antigravity"):
        if (global_base / "skills").exists():
            for gskill in _discover_skills(global_base, global_base):
                gskill["scope"] = "global"
                if not any(s["name"] == gskill["name"] for s in skills):
                    skills.append(gskill)

    plugins = _discover_plugins(agents_dir / "plugins", root, "workspace")
    global_plugins_dir = Path.home() / ".gemini" / "config" / "plugins"
    for gplug in _discover_plugins(global_plugins_dir, Path.home() / ".gemini" / "config", "global"):
        if not any(p["dir"] == gplug["dir"] for p in plugins):
            plugins.append(gplug)

    hooks: dict[str, Any] = {"PreToolUse": [], "PostToolUse": []}
    hooks_file = agents_dir / "hooks.json"
    if hooks_file.exists():
        try:
            hooks = json.loads(hooks_file.read_text(encoding="utf-8"))
        except Exception:
            pass

    mcp_servers: list[dict[str, Any]] = []
    mcp_file = agents_dir / "mcp_config.json"
    if mcp_file.exists():
        try:
            parsed = json.loads(mcp_file.read_text(encoding="utf-8"))
            for name, cfg in (parsed.get("mcpServers") or {}).items():
                mcp_servers.append(
                    {
                        "name": name,
                        "command": cfg.get("command", ""),
                        "args": cfg.get("args", []),
                        "source": ".agents/mcp_config.json",
                    }
                )
        except Exception:
            pass

    return {
        "workspace_root": str(root),
        "rules": rules,
        "skills": skills,
        "plugins": plugins,
        "workflows": workflows,
        "custom_agents": custom_agents,
        "hooks": hooks,
        "mcp_servers": mcp_servers,
    }


def save_antigravity_customization(
    security: SecurityGovernanceService,
    workspace_root: str,
    *,
    kind: str,  # "rule" | "skill" | "workflow" | "agent"
    name: str,
    content: str,
) -> dict[str, Any]:
    root = Path(workspace_root).resolve()
    clean = re.sub(r"[^A-Za-z0-9._-]+", "-", name.strip()).strip("-")
    if not clean:
        raise ValueError("Customization name cannot be empty.")

    if kind == "skill":
        rel = f".agents/skills/{clean}/SKILL.md"
    elif kind == "rule":
        rel = f".agents/rules/{clean}.md"
    elif kind == "workflow":
        rel = f".agents/workflows/{clean}.md"
    elif kind == "agent":
        rel = f".agents/agents/{clean}.md"
    else:
        raise ValueError(f"Unsupported customization kind: {kind}")

    actor = ActorContext(actor_id="operator", role=Role.DEVELOPER, workspace_root=str(root))
    dec = security.authorize(actor, Permission.WRITE, f"extensions:save_{kind}", rel)
    if not dec.allowed:
        raise PermissionError(dec.reason)
    target = security.sandbox.resolve_safe_path(str(root), rel)
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_text(content, encoding="utf-8")
    return {"ok": True, "kind": kind, "name": clean, "relativePath": rel}


def discover_mcp_tools_python(workspace_root: str) -> list[dict[str, Any]]:
    """Query configured stdio MCP servers using JSON-RPC 2.0 initialize + tools/list."""
    overview = list_antigravity_extensions(workspace_root)
    all_tools: list[dict[str, Any]] = []
    for srv in overview["mcp_servers"]:
        cmd = srv.get("command")
        if not cmd:
            continue
        reqs = (
            json.dumps({"jsonrpc": "2.0", "id": 1, "method": "initialize", "params": {"protocolVersion": "2024-11-05", "capabilities": {}}})
            + "\n"
            + json.dumps({"jsonrpc": "2.0", "id": 2, "method": "tools/list", "params": {}})
            + "\n"
        )
        try:
            proc = subprocess.run(
                [cmd, *(srv.get("args") or [])],
                cwd=str(Path(workspace_root).resolve()),
                input=reqs,
                capture_output=True,
                text=True,
                timeout=6,
            )
            for line in proc.stdout.splitlines():
                line = line.strip()
                if not line:
                    continue
                msg = json.loads(line)
                if msg.get("id") == 2:
                    for t in (msg.get("result") or {}).get("tools") or []:
                        all_tools.append(
                            {
                                "server": srv["name"],
                                "name": t["name"],
                                "fullName": f"mcp__{srv['name']}__{t['name']}",
                                "description": t.get("description", ""),
                            }
                        )
        except Exception as exc:
            all_tools.append(
                {
                    "server": srv["name"],
                    "name": "_error",
                    "fullName": f"mcp__{srv['name']}___error",
                    "description": str(exc),
                }
            )
    return all_tools


def call_mcp_tool_python(
    workspace_root: str, server_name: str, tool_name: str, arguments: dict[str, Any]
) -> dict[str, Any]:
    overview = list_antigravity_extensions(workspace_root)
    srv = next((s for s in overview["mcp_servers"] if s["name"] == server_name), None)
    if not srv:
        raise KeyError(f"MCP server '{server_name}' not configured.")
    reqs = (
        json.dumps({"jsonrpc": "2.0", "id": 1, "method": "initialize", "params": {"protocolVersion": "2024-11-05", "capabilities": {}}})
        + "\n"
        + json.dumps(
            {
                "jsonrpc": "2.0",
                "id": 2,
                "method": "tools/call",
                "params": {"name": tool_name, "arguments": arguments},
            }
        )
        + "\n"
    )
    proc = subprocess.run(
        [srv["command"], *(srv.get("args") or [])],
        cwd=str(Path(workspace_root).resolve()),
        input=reqs,
        capture_output=True,
        text=True,
        timeout=10,
    )
    for line in proc.stdout.splitlines():
        if not line.strip():
            continue
        msg = json.loads(line)
        if msg.get("id") == 2:
            if "error" in msg:
                raise RuntimeError(str(msg["error"]))
            return {"ok": True, "result": msg.get("result")}
    raise RuntimeError(proc.stderr or "MCP server returned no tools/call response.")


def ide_autocomplete(
    gateway: ProviderNeutralModelGateway,
    *,
    file_path: str,
    prefix: str,
    suffix: str,
    provider: str = "gemini",
    model: str = "gemini-3-flash-preview",
) -> dict[str, Any]:
    """Provide Antigravity Tab inline completion via configured model or smart local import/snippet fallback."""
    tail = prefix[-1200:]
    head = suffix[:400]
    avail = gateway.available_providers()
    if avail.get(provider.lower()):
        try:
            resp = gateway.complete(
                ModelRequest(
                    provider=provider,
                    model=model,
                    system_prompt=(
                        "You are Antigravity Tab inline code completion. Output ONLY the exact code text to insert "
                        "at <CURSOR> (no markdown fences, no commentary). Return empty string if nothing needed."
                    ),
                    user_prompt=f"File: {file_path}\n<PREFIX>\n{tail}\n</PREFIX>\n<CURSOR>\n<SUFFIX>\n{head}\n</SUFFIX>",
                    temperature=0.05,
                    max_tokens=128,
                )
            )
            txt = resp.content.strip("\r\n")
            if txt.startswith("```"):
                txt = re.sub(r"^```[a-zA-Z0-9_-]*\n|\n```$", "", txt)
            return {"completion": txt, "source": f"model:{provider}", "model": resp.model}
        except Exception:
            pass

    # Deterministic local syntax/import heuristic when model provider isn't configured
    last_line = tail.splitlines()[-1] if tail.splitlines() else ""
    suggestion = ""
    if re.search(r"\buseState\(", tail) and "useState" not in "\n".join(tail.splitlines()[:3]):
        if file_path.endswith((".ts", ".tsx")) and "import React" not in tail and "from 'react'" not in tail:
            suggestion = "import { useState } from 'react';\n"
    elif re.search(r"\buseState\(", tail) and file_path.endswith((".ts", ".tsx")) and "from 'react'" not in tail:
        suggestion = "import { useState } from 'react';\n"
    elif last_line.strip().startswith("def ") and not last_line.rstrip().endswith(":"):
        suggestion = ":\n    pass"
    elif last_line.strip().startswith("export function ") and "{" not in last_line:
        suggestion = " {\n  \n}"
    return {"completion": suggestion, "source": "local-heuristic", "model": "none"}


def ide_inline_command(
    gateway: ProviderNeutralModelGateway,
    *,
    file_path: str,
    selected_code: str,
    surrounding_context: str,
    instruction: str,
    provider: str = "gemini",
    model: str = "gemini-3-flash-preview",
) -> dict[str, Any]:
    """Execute Antigravity Ctrl+I inline command over highlighted selection or cursor context."""
    sys_prompt = (
        "You are Antigravity Inline Command (Ctrl+I). Apply the user's instruction strictly to the target selection "
        "and return ONLY the replacement code (no markdown fences or explanation)."
    )
    usr_prompt = (
        f"File: {file_path}\nInstruction: {instruction}\n"
        f"Selected code:\n{selected_code}\n\n"
        f"Surrounding context:\n{surrounding_context[:2500]}"
    )
    resp = gateway.complete(
        ModelRequest(
            provider=provider,
            model=model,
            system_prompt=sys_prompt,
            user_prompt=usr_prompt,
            temperature=0.1,
            max_tokens=1600,
        )
    )
    cleaned = resp.content.strip()
    fence = re.match(r"^```[a-zA-Z0-9_-]*\r?\n([\s\S]*?)\r?\n```$", cleaned)
    if fence:
        cleaned = fence.group(1)
    return {
        "replacement": cleaned,
        "provider": resp.provider,
        "model": resp.model,
    }
