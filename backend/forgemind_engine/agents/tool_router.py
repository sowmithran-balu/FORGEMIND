"""Unified, schema-validated Workspace Tool Registry & Execution Router."""

from __future__ import annotations

import time
from enum import Enum
from pathlib import Path
from typing import Any, Callable

from pydantic import BaseModel, Field

from ..browser_verifier import inspect_browser_url
from ..persistence import RuntimePersistenceStore
from ..security import ActorContext, Permission, Role, SecretRedactor, SecurityGovernanceService
from ..workspace_api import (
    ManagedDevServerManager,
    create_project_workspace,
    delete_workspace_entry,
    detect_project_framework,
    get_workspace_diagnostics,
    get_workspace_git_diff,
    install_workspace_package,
    list_workspace_tree,
    read_workspace_file,
    run_workspace_code,
    search_workspace_files,
    write_workspace_file,
)


class ToolPermissionLevel(str, Enum):
    READ = "READ"
    MODIFY = "MODIFY"
    EXECUTE = "EXECUTE"
    SENSITIVE = "SENSITIVE"


class ToolDefinition(BaseModel):
    name: str
    description: str
    permission_level: ToolPermissionLevel
    requires_approval_by_default: bool = False
    input_schema: dict[str, Any] = Field(default_factory=dict)


class ListFilesInput(BaseModel):
    max_depth: int = Field(default=4, ge=1, le=8)


class ReadFileInput(BaseModel):
    path: str


class SearchFilesInput(BaseModel):
    query: str


class CreateOrEditFileInput(BaseModel):
    path: str
    content: str
    summary: str = ""


class DeleteFileInput(BaseModel):
    path: str
    approved: bool = False


class ExecuteTerminalInput(BaseModel):
    command: str
    args: list[str] = Field(default_factory=list)


class InstallDependenciesInput(BaseModel):
    manager: str = "npm"
    package_name: str
    dev: bool = False


class StartDevServerInput(BaseModel):
    command: str = "npm"
    args: list[str] | None = None
    port: int | None = None


class StopDevServerInput(BaseModel):
    server_id: str


class GetTerminalOutputInput(BaseModel):
    server_id: str


class GetGitDiffInput(BaseModel):
    path: str


class RunBuildOrTestsInput(BaseModel):
    command: str = "npm"
    args: list[str] = Field(default_factory=lambda: ["run", "build"])


class InspectBrowserInput(BaseModel):
    url: str
    screenshot_rel_path: str | None = None
    click_selector: str | None = None


class CreateProjectInput(BaseModel):
    parent_dir: str
    name: str
    template: str = "react-ts-tailwind"
    port: int = 5180


class ToolRouter:
    """Validates schemas, enforces security/permissions, executes tools, and records audit trails."""

    def __init__(
        self,
        *,
        security: SecurityGovernanceService,
        graph: Any,
        dev_servers: ManagedDevServerManager,
        store: RuntimePersistenceStore | None = None,
    ) -> None:
        self.security = security
        self.graph = graph
        self.dev_servers = dev_servers
        self.store = store
        self._schemas: dict[str, tuple[ToolDefinition, type[BaseModel], Callable[..., Any]]] = {}
        self._register_defaults()

    def _register_defaults(self) -> None:
        def reg(
            name: str,
            desc: str,
            level: ToolPermissionLevel,
            model_cls: type[BaseModel],
            fn: Callable[..., Any],
            requires_approval: bool = False,
        ) -> None:
            defn = ToolDefinition(
                name=name,
                description=desc,
                permission_level=level,
                requires_approval_by_default=requires_approval,
                input_schema=model_cls.model_json_schema(),
            )
            self._schemas[name] = (defn, model_cls, fn)

        reg(
            "list_files",
            "List project directory tree safely inside workspace root.",
            ToolPermissionLevel.READ,
            ListFilesInput,
            lambda ctx, a: {"files": list_workspace_tree(ctx["workspace_root"], max_depth=a.max_depth)},
        )
        reg(
            "read_file",
            "Read a workspace file safely inside sandbox root.",
            ToolPermissionLevel.READ,
            ReadFileInput,
            lambda ctx, a: read_workspace_file(self.security, ctx["workspace_root"], a.path),
        )
        reg(
            "search_files",
            "Search filenames and file contents across workspace.",
            ToolPermissionLevel.READ,
            SearchFilesInput,
            lambda ctx, a: {"matches": search_workspace_files(ctx["workspace_root"], a.query)},
        )
        reg(
            "detect_framework",
            "Detect project language, framework, Tailwind, and scripts.",
            ToolPermissionLevel.READ,
            ListFilesInput,
            lambda ctx, _a: detect_project_framework(ctx["workspace_root"]),
        )
        reg(
            "get_git_diff",
            "Inspect git diff and original/modified contents for a file.",
            ToolPermissionLevel.READ,
            GetGitDiffInput,
            lambda ctx, a: get_workspace_git_diff(ctx["workspace_root"], a.path),
        )
        reg(
            "create_file",
            "Create a new file inside the active project workspace.",
            ToolPermissionLevel.MODIFY,
            CreateOrEditFileInput,
            lambda ctx, a: write_workspace_file(
                self.security, self.graph, ctx["project_id"], ctx["workspace_root"], a.path, a.content
            ),
        )
        reg(
            "propose_file_edit",
            "Stage a proposed file edit diff for user/critic inspection without writing immediately.",
            ToolPermissionLevel.READ,
            CreateOrEditFileInput,
            lambda ctx, a: self._propose_diff(ctx["workspace_root"], a.path, a.content, a.summary),
        )
        reg(
            "apply_file_edit",
            "Apply file write or modification inside the sandboxed project workspace.",
            ToolPermissionLevel.MODIFY,
            CreateOrEditFileInput,
            lambda ctx, a: write_workspace_file(
                self.security, self.graph, ctx["project_id"], ctx["workspace_root"], a.path, a.content
            ),
        )
        reg(
            "delete_file",
            "Delete a file or folder inside workspace (requires explicit human approval).",
            ToolPermissionLevel.SENSITIVE,
            DeleteFileInput,
            lambda ctx, a: self._delete_with_approval(ctx["workspace_root"], a.path, a.approved),
            requires_approval=True,
        )
        reg(
            "create_project",
            "Scaffold a real project workspace on disk.",
            ToolPermissionLevel.MODIFY,
            CreateProjectInput,
            lambda _ctx, a: create_project_workspace(
                self.security, a.parent_dir, a.name, template=a.template, port=a.port
            ),
        )
        reg(
            "execute_terminal",
            "Run an allowlisted command inside project directory.",
            ToolPermissionLevel.EXECUTE,
            ExecuteTerminalInput,
            lambda ctx, a: run_workspace_code(
                self.security, ctx["workspace_root"], command=a.command, args=a.args
            ),
            requires_approval=True,
        )
        reg(
            "install_dependencies",
            "Install a validated npm or pip dependency in the active project.",
            ToolPermissionLevel.EXECUTE,
            InstallDependenciesInput,
            lambda ctx, a: install_workspace_package(
                self.security, ctx["workspace_root"], a.manager, a.package_name, dev=a.dev
            ),
            requires_approval=True,
        )
        reg(
            "run_build",
            "Run project build or TypeScript check.",
            ToolPermissionLevel.EXECUTE,
            RunBuildOrTestsInput,
            lambda ctx, a: run_workspace_code(
                self.security, ctx["workspace_root"], command=a.command, args=a.args
            ),
        )
        reg(
            "run_tests",
            "Run automated project test command.",
            ToolPermissionLevel.EXECUTE,
            RunBuildOrTestsInput,
            lambda ctx, a: run_workspace_code(
                self.security, ctx["workspace_root"], command=a.command, args=a.args
            ),
        )
        reg(
            "get_diagnostics",
            "Collect TypeScript/Python syntax & type diagnostics.",
            ToolPermissionLevel.READ,
            ListFilesInput,
            lambda ctx, _a: get_workspace_diagnostics(self.security, ctx["workspace_root"]),
        )
        reg(
            "start_dev_server",
            "Start managed dev server and detect its active local URL.",
            ToolPermissionLevel.EXECUTE,
            StartDevServerInput,
            lambda ctx, a: self.dev_servers.start_server(
                self.security, ctx["workspace_root"], command=a.command, args=a.args, port=a.port
            ),
        )
        reg(
            "stop_dev_server",
            "Terminate a managed dev server process tree.",
            ToolPermissionLevel.EXECUTE,
            StopDevServerInput,
            lambda _ctx, a: self.dev_servers.stop_server(a.server_id),
        )
        reg(
            "get_terminal_output",
            "Read buffered stdout/stderr from a managed dev server.",
            ToolPermissionLevel.READ,
            GetTerminalOutputInput,
            lambda _ctx, a: self.dev_servers.get_output(a.server_id),
        )
        reg(
            "inspect_browser",
            "Open a URL in real headless Chromium, capture console/network errors and DOM state.",
            ToolPermissionLevel.READ,
            InspectBrowserInput,
            lambda ctx, a: self._inspect_browser(ctx, a),
        )
        reg(
            "capture_screenshot",
            "Capture a real PNG screenshot of a rendered web page via Playwright Chromium.",
            ToolPermissionLevel.READ,
            InspectBrowserInput,
            lambda ctx, a: self._inspect_browser(ctx, a, require_screenshot=True),
        )

    def _propose_diff(self, workspace_root: str, rel_path: str, new_content: str, summary: str) -> dict[str, Any]:
        safe = self.security.sandbox.resolve_safe_path(workspace_root, rel_path)
        old_content = safe.read_text(encoding="utf-8", errors="ignore") if safe.exists() else ""
        return {
            "relativePath": rel_path,
            "summary": summary or f"Edit {rel_path}",
            "original": old_content,
            "modified": new_content,
            "isNew": not safe.exists(),
        }

    def _delete_with_approval(self, workspace_root: str, path: str, approved: bool) -> dict[str, Any]:
        if not approved:
            raise PermissionError("Deleting files requires explicit human approval (`approved=True`).")
        return delete_workspace_entry(self.security, workspace_root, path)

    def _inspect_browser(
        self, ctx: dict[str, Any], args: InspectBrowserInput, *, require_screenshot: bool = False
    ) -> dict[str, Any]:
        shot_dest: Path | None = None
        rel_shot = args.screenshot_rel_path or (".forgemind/screenshots/latest.png" if require_screenshot else None)
        if rel_shot:
            shot_dest = self.security.sandbox.resolve_safe_path(ctx["workspace_root"], rel_shot)
        res = inspect_browser_url(
            args.url,
            screenshot_path=shot_dest,
            click_selector=args.click_selector,
        )
        return res.to_dict()

    def list_tools(self) -> list[dict[str, Any]]:
        return [defn.model_dump() for defn, _, _ in self._schemas.values()]

    def execute(
        self,
        *,
        session_id: str,
        project_id: str,
        workspace_root: str,
        tool_name: str,
        arguments: dict[str, Any],
        task_id: str | None = None,
        enforce_approval: bool = False,
        approved_tools: set[str] | None = None,
    ) -> dict[str, Any]:
        if task_id and self.security.cancellation.is_cancelled(task_id):
            raise InterruptedError("Execution cancelled by user.")
        if tool_name not in self._schemas:
            raise KeyError(f"Unknown tool '{tool_name}'")

        defn, model_cls, fn = self._schemas[tool_name]
        validated = model_cls(**arguments)

        if (
            enforce_approval
            and defn.requires_approval_by_default
            and tool_name not in (approved_tools or set())
            and not getattr(validated, "approved", False)
        ):
            approval_rec = None
            if self.store:
                approval_rec = self.store.create_approval(
                    session_id=session_id,
                    action_type=f"tool:{tool_name}",
                    target_path=str(arguments.get("path") or arguments.get("command") or tool_name),
                    summary=f"Tool '{tool_name}' requires human approval before execution.",
                )
            return {
                "ok": False,
                "status": "awaiting_approval",
                "tool_name": tool_name,
                "approval": approval_rec,
            }

        perm_map = {
            ToolPermissionLevel.READ: Permission.READ,
            ToolPermissionLevel.MODIFY: Permission.WRITE,
            ToolPermissionLevel.EXECUTE: Permission.EXECUTE,
            ToolPermissionLevel.SENSITIVE: Permission.WRITE,
        }
        actor = ActorContext(actor_id="agent-runtime", role=Role.AGENT_DEVELOPER, workspace_root=workspace_root)
        dec = self.security.authorize(
            actor,
            perm_map[defn.permission_level],
            f"tool:{tool_name}",
            str(arguments.get("path") or arguments.get("command") or tool_name),
            command=str(arguments.get("command") or ""),
        )
        if not dec.allowed:
            if self.store:
                self.store.record_tool_execution(
                    session_id=session_id,
                    tool_name=tool_name,
                    permission_level=defn.permission_level.value,
                    arguments=arguments,
                    status="blocked",
                    error=dec.reason,
                )
            raise PermissionError(dec.reason)

        t0 = time.perf_counter()
        try:
            res = fn({"project_id": project_id, "workspace_root": workspace_root, "session_id": session_id}, validated)
            dur = int((time.perf_counter() - t0) * 1000)
            if self.store:
                self.store.record_tool_execution(
                    session_id=session_id,
                    tool_name=tool_name,
                    permission_level=defn.permission_level.value,
                    arguments=arguments,
                    status="succeeded",
                    result=res if isinstance(res, dict) else {"value": res},
                    duration_ms=dur,
                )
            return {"ok": True, "status": "succeeded", "duration_ms": dur, "result": res}
        except Exception as exc:
            dur = int((time.perf_counter() - t0) * 1000)
            msg = SecretRedactor.redact(str(exc))
            if self.store:
                self.store.record_tool_execution(
                    session_id=session_id,
                    tool_name=tool_name,
                    permission_level=defn.permission_level.value,
                    arguments=arguments,
                    status="failed",
                    error=msg,
                    duration_ms=dur,
                )
            return {"ok": False, "status": "failed", "duration_ms": dur, "error": msg}
