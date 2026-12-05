"""Stateful LangGraph Agent Harness orchestrating planning, tool execution, approval, repair, and Playwright verification."""

from __future__ import annotations

import json
import re
import threading
import uuid
from enum import Enum
from pathlib import Path
from typing import Any, Iterator, TypedDict

from langgraph.graph import END, START, StateGraph

from ..browser_verifier import inspect_browser_url
from ..persistence import RuntimePersistenceStore
from ..security import SecretRedactor, SecurityGovernanceService
from ..workspace_api import (
    detect_project_framework,
    get_workspace_git_diff,
    list_workspace_tree,
)
from .gateway import ModelProviderNotConfiguredError, ModelRequest, ProviderNeutralModelGateway
from .tool_router import ToolRouter


class WorkflowState(str, Enum):
    CREATED = "CREATED"
    CONTEXT_GATHERING = "CONTEXT_GATHERING"
    PLANNING = "PLANNING"
    WAITING_FOR_APPROVAL = "WAITING_FOR_APPROVAL"
    EXECUTING = "EXECUTING"
    OBSERVING = "OBSERVING"
    REVIEWING = "REVIEWING"
    REPAIRING = "REPAIRING"
    VERIFYING = "VERIFYING"
    COMPLETED = "COMPLETED"
    FAILED = "FAILED"
    CANCELLED = "CANCELLED"


class HarnessGraphState(TypedDict, total=False):
    session_id: str
    task_id: str
    project_id: str
    conversation_id: str | None
    workspace_root: str
    goal: str
    provider: str
    model: str
    require_approval: bool
    approved: bool
    verify_in_browser: bool
    run_build_check: bool
    max_repairs: int
    repair_count: int
    workflow_state: str
    framework_info: dict[str, Any]
    workspace_files: list[str]
    plan_summary: str
    plan_steps: list[dict[str, Any]]
    planned_edits: list[dict[str, Any]]
    applied_files: list[str]
    pending_approval_id: str | None
    verification_passed: bool
    verification_report: dict[str, Any]
    last_errors: list[str]
    server_id: str | None
    preview_url: str | None
    error: str | None


def _strip_json_fences(raw: str) -> str:
    txt = raw.strip()
    m = re.search(r"```(?:json)?\s*([\s\S]*?)```", txt, flags=re.IGNORECASE)
    if m:
        return m.group(1).strip()
    start = txt.find("{")
    end = txt.rfind("}")
    if start != -1 and end > start:
        return txt[start : end + 1]
    return txt


class AgentHarnessRuntime:
    """Unified coordinator binding Planner, Architect, Builders, Security, Critic, Verifier & Debugger."""

    def __init__(
        self,
        *,
        security: SecurityGovernanceService,
        gateway: ProviderNeutralModelGateway,
        tool_router: ToolRouter,
        store: RuntimePersistenceStore,
    ) -> None:
        self.security = security
        self.gateway = gateway
        self.tool_router = tool_router
        self.store = store
        self._lock = threading.RLock()
        self._sessions: dict[str, HarnessGraphState] = {}
        self._events: dict[str, list[dict[str, Any]]] = {}

    def _emit(
        self,
        session_id: str,
        event_type: str,
        agent: str,
        message: str,
        workflow_state: str,
        payload: dict[str, Any] | None = None,
    ) -> None:
        ev = {
            "session_id": session_id,
            "type": event_type,
            "agent": agent,
            "workflow_state": workflow_state,
            "message": SecretRedactor.redact(message),
            "payload": payload or {},
        }
        with self._lock:
            self._events.setdefault(session_id, []).append(ev)

    def _persist_state(self, st: HarnessGraphState, summary: str | None = None) -> None:
        self.store.upsert_session(
            session_id=st["session_id"],
            project_id=st["project_id"],
            conversation_id=st.get("conversation_id"),
            state=st["workflow_state"],
            provider=st["provider"],
            model=st["model"],
            goal=st["goal"],
            require_approval=bool(st.get("require_approval", False)),
            error=st.get("error"),
            result_summary=summary,
        )

    def _handoff(
        self, session_id: str, from_agent: str, to_agent: str, reason: str, payload: dict[str, Any] | None = None
    ) -> None:
        self.store.record_handoff(
            session_id=session_id,
            from_agent=from_agent,
            to_agent=to_agent,
            reason=reason,
            payload=payload,
        )

    def _check_cancelled(self, st: HarnessGraphState) -> None:
        if self.security.cancellation.is_cancelled(st["task_id"]):
            raise InterruptedError("Agent session cancelled by user.")

    def _build_graph(self) -> Any:
        builder = StateGraph(HarnessGraphState)

        def context_node(st: HarnessGraphState) -> HarnessGraphState:
            self._check_cancelled(st)
            sid = st["session_id"]
            st["workflow_state"] = WorkflowState.CONTEXT_GATHERING.value
            self._persist_state(st)
            self._emit(sid, "state", "Orchestrator", "Inspecting workspace structure & framework.", st["workflow_state"])

            fw = detect_project_framework(st["workspace_root"])
            tree = list_workspace_tree(st["workspace_root"], max_depth=4)
            files: list[str] = []

            def _walk(nodes: list[dict[str, Any]]) -> None:
                for n in nodes:
                    if n.get("type") == "file" and n.get("relativePath"):
                        files.append(n["relativePath"])
                    elif n.get("children"):
                        _walk(n["children"])

            _walk(tree)
            files = files[:80]

            step_id = f"{sid}-step-0"
            self.store.upsert_step(
                step_id=step_id,
                session_id=sid,
                step_index=0,
                title="Inspect project files and framework",
                owner_agent="ArchitectAgent",
                status="done",
                summary=f"Detected framework={fw['framework']} ({fw['language']}), {len(files)} file(s).",
                output={"framework": fw, "file_count": len(files)},
            )
            self._handoff(sid, "Orchestrator", "PlannerAgent", "Workspace context collected.", {"file_count": len(files)})
            return {"workflow_state": WorkflowState.PLANNING.value, "framework_info": fw, "workspace_files": files}

        def planning_node(st: HarnessGraphState) -> HarnessGraphState:
            self._check_cancelled(st)
            sid = st["session_id"]
            st["workflow_state"] = WorkflowState.PLANNING.value
            self._persist_state(st)
            self._emit(sid, "agent_start", "PlannerAgent", "Generating architectural plan & proposed file edits.", st["workflow_state"])

            existing_samples: list[str] = []
            for rel in st.get("workspace_files", [])[:6]:
                res = self.tool_router.execute(
                    session_id=sid,
                    project_id=st["project_id"],
                    workspace_root=st["workspace_root"],
                    tool_name="read_file",
                    arguments={"path": rel},
                    task_id=st["task_id"],
                )
                if res.get("ok"):
                    txt = (res["result"].get("content") or "")[:1500]
                    existing_samples.append(f"--- {rel} ---\n{txt}")

            sys_prompt = (
                "You are FORGEMIND Planner & Specialist Architect.\n"
                "Respond with STRICT valid JSON (no prose outside JSON):\n"
                "{\n"
                '  "summary": "concise plan",\n'
                '  "specialist": "FrontendAgent" | "BackendAgent",\n'
                '  "steps": [{"title": "step description", "owner_agent": "FrontendAgent"}],\n'
                '  "edits": [{"path": "relative/path.tsx", "summary": "purpose", "content": "FULL FILE TEXT"}]\n'
                "}\n"
                "Generate clean, complete, production-quality code matching the project's framework."
            )
            usr_prompt = (
                f"Goal: {st['goal']}\n"
                f"Framework: {json.dumps(st.get('framework_info', {}))}\n"
                f"Workspace files: {json.dumps(st.get('workspace_files', [])[:50])}\n\n"
                + ("\n".join(existing_samples) if existing_samples else "")
            )
            resp = self.gateway.complete(
                ModelRequest(
                    provider=st["provider"],
                    model=st["model"],
                    system_prompt=sys_prompt,
                    user_prompt=usr_prompt,
                    temperature=0.1,
                    max_tokens=3600,
                )
            )
            parsed = json.loads(_strip_json_fences(resp.content))
            plan_summary = str(parsed.get("summary") or f"Execute task: {st['goal']}")
            steps = list(parsed.get("steps") or [{"title": "Implement requested changes", "owner_agent": "FrontendAgent"}])
            edits = list(parsed.get("edits") or [])

            self.store.save_artifact(
                session_id=sid,
                project_id=st["project_id"],
                artifact_type="plan",
                title="Implementation Plan",
                content=json.dumps({"summary": plan_summary, "steps": steps, "targets": [e.get("path") for e in edits]}, indent=2),
            )
            for idx, item in enumerate(steps[:8], start=1):
                self.store.upsert_step(
                    step_id=f"{sid}-step-{idx}",
                    session_id=sid,
                    step_index=idx,
                    title=str(item.get("title") or f"Step {idx}"),
                    owner_agent=str(item.get("owner_agent") or parsed.get("specialist") or "FrontendAgent"),
                    status="pending",
                )

            if st.get("require_approval") and not st.get("approved") and edits:
                diff_previews: list[str] = []
                for e in edits[:10]:
                    preview = self.tool_router.execute(
                        session_id=sid,
                        project_id=st["project_id"],
                        workspace_root=st["workspace_root"],
                        tool_name="propose_file_edit",
                        arguments={"path": e["path"], "content": e.get("content", ""), "summary": e.get("summary", "")},
                        task_id=st["task_id"],
                    )
                    if preview.get("ok"):
                        diff_previews.append(f"{e['path']}: {preview['result'].get('summary')}")
                appr = self.store.create_approval(
                    session_id=sid,
                    action_type="apply_file_edits",
                    target_path=", ".join(str(e.get("path")) for e in edits[:6]),
                    summary=f"Apply {len(edits)} planned file change(s): {plan_summary[:140]}",
                    diff_preview="\n".join(diff_previews),
                )
                self._emit(
                    sid,
                    "approval_required",
                    "PlannerAgent",
                    f"Awaiting human approval for {len(edits)} file edit(s).",
                    WorkflowState.WAITING_FOR_APPROVAL.value,
                    {"approval_id": appr.get("id"), "edits": [e.get("path") for e in edits]},
                )
                self._handoff(sid, "PlannerAgent", "HumanOperator", "Approval requested before modifying files.")
                return {
                    "workflow_state": WorkflowState.WAITING_FOR_APPROVAL.value,
                    "plan_summary": plan_summary,
                    "plan_steps": steps,
                    "planned_edits": edits,
                    "pending_approval_id": appr.get("id"),
                }

            self._handoff(sid, "PlannerAgent", "FrontendAgent", "Plan ready for execution.", {"edit_count": len(edits)})
            return {
                "workflow_state": WorkflowState.EXECUTING.value,
                "plan_summary": plan_summary,
                "plan_steps": steps,
                "planned_edits": edits,
            }

        def execute_node(st: HarnessGraphState) -> HarnessGraphState:
            self._check_cancelled(st)
            sid = st["session_id"]
            st["workflow_state"] = WorkflowState.EXECUTING.value
            self._persist_state(st)
            edits = st.get("planned_edits") or []
            self._emit(sid, "agent_start", "SpecialistBuilder", f"Writing {len(edits)} file(s) to workspace.", st["workflow_state"])

            applied: list[str] = list(st.get("applied_files") or [])
            diffs_out: list[str] = []
            for e in edits:
                path = str(e.get("path") or "").strip()
                content = str(e.get("content") or "")
                if not path:
                    continue
                res = self.tool_router.execute(
                    session_id=sid,
                    project_id=st["project_id"],
                    workspace_root=st["workspace_root"],
                    tool_name="apply_file_edit",
                    arguments={"path": path, "content": content, "summary": e.get("summary", "")},
                    task_id=st["task_id"],
                )
                if not res.get("ok"):
                    raise RuntimeError(res.get("error") or f"Failed writing {path}")
                if path not in applied:
                    applied.append(path)
                diff_info = get_workspace_git_diff(st["workspace_root"], path)
                if diff_info.get("unifiedDiff"):
                    diffs_out.append(diff_info["unifiedDiff"])
                else:
                    diffs_out.append(f"+++ {path} ({len(content)} chars)")

            if diffs_out:
                self.store.save_artifact(
                    session_id=sid,
                    project_id=st["project_id"],
                    artifact_type="diff",
                    title=f"Workspace File Changes ({len(applied)} files)",
                    content="\n\n".join(diffs_out[:12]),
                )

            self._handoff(sid, "SpecialistBuilder", "SecurityCriticAgent", "Files written; forwarding to review.", {"applied_files": applied})
            return {"workflow_state": WorkflowState.REVIEWING.value, "applied_files": applied}

        def review_node(st: HarnessGraphState) -> HarnessGraphState:
            self._check_cancelled(st)
            sid = st["session_id"]
            st["workflow_state"] = WorkflowState.REVIEWING.value
            self._persist_state(st)
            self._emit(sid, "agent_start", "SecurityCriticAgent", "Auditing modified files & checking completeness.", st["workflow_state"])

            applied = st.get("applied_files") or []
            errors: list[str] = []
            if not applied:
                errors.append("No files were created or modified.")
            for rel in applied:
                r = self.tool_router.execute(
                    session_id=sid,
                    project_id=st["project_id"],
                    workspace_root=st["workspace_root"],
                    tool_name="read_file",
                    arguments={"path": rel},
                    task_id=st["task_id"],
                )
                if not r.get("ok"):
                    errors.append(f"Missing written file: {rel}")
                    continue
                txt = r["result"].get("content", "")
                if SecretRedactor.contains_secret(txt):
                    errors.append(f"Secret detected in {rel}")

            if errors:
                self._emit(sid, "agent_error", "SecurityCriticAgent", "; ".join(errors), WorkflowState.REPAIRING.value)
                return {"workflow_state": WorkflowState.REPAIRING.value, "last_errors": errors}

            self._handoff(sid, "SecurityCriticAgent", "VerifierAgent", "Security & critic review passed.", {"files": applied})
            return {"workflow_state": WorkflowState.VERIFYING.value, "last_errors": []}

        def verify_node(st: HarnessGraphState) -> HarnessGraphState:
            self._check_cancelled(st)
            sid = st["session_id"]
            st["workflow_state"] = WorkflowState.VERIFYING.value
            self._persist_state(st)
            self._emit(sid, "agent_start", "VerifierAgent", "Running build, diagnostics & browser verification.", st["workflow_state"])

            fw = detect_project_framework(st["workspace_root"])
            errors: list[str] = []
            report: dict[str, Any] = {"framework": fw, "checks": []}

            if st.get("run_build_check", True):
                if (Path(st["workspace_root"]) / "package.json").exists():
                    diag = self.tool_router.execute(
                        session_id=sid,
                        project_id=st["project_id"],
                        workspace_root=st["workspace_root"],
                        tool_name="get_diagnostics",
                        arguments={"max_depth": 2},
                        task_id=st["task_id"],
                    )
                    report["checks"].append({"name": "diagnostics", **diag})
                    if not diag.get("ok") or not (diag.get("result") or {}).get("ok", True):
                        diags = (diag.get("result") or {}).get("diagnostics") or [diag.get("error") or "Type diagnostics failed"]
                        errors.extend(diags[:10])

                    if "build" in (fw.get("scripts") or {}):
                        bld = self.tool_router.execute(
                            session_id=sid,
                            project_id=st["project_id"],
                            workspace_root=st["workspace_root"],
                            tool_name="run_build",
                            arguments={"command": "npm", "args": ["run", "build"]},
                            task_id=st["task_id"],
                        )
                        report["checks"].append({"name": "npm_build", **bld})
                        res = bld.get("result") or {}
                        if not bld.get("ok") or not res.get("ok", False):
                            errors.append(res.get("stderr") or res.get("stdout") or bld.get("error") or "Build failed")

            server_id = st.get("server_id")
            preview_url = st.get("preview_url")
            if st.get("verify_in_browser") and not errors:
                if not preview_url:
                    srv = self.tool_router.execute(
                        session_id=sid,
                        project_id=st["project_id"],
                        workspace_root=st["workspace_root"],
                        tool_name="start_dev_server",
                        arguments={"command": "npm"},
                        task_id=st["task_id"],
                    )
                    report["checks"].append({"name": "start_dev_server", **srv})
                    if srv.get("ok") and (srv.get("result") or {}).get("url"):
                        server_id = srv["result"]["server_id"]
                        preview_url = srv["result"]["url"]
                    else:
                        errors.append(f"Dev server startup failed: {srv.get('error')}")

                if preview_url and not errors:
                    shot_rel = f".forgemind/screenshots/{sid}.png"
                    shot_abs = self.security.sandbox.resolve_safe_path(st["workspace_root"], shot_rel)
                    b_res = inspect_browser_url(preview_url, screenshot_path=shot_abs)
                    b_dict = b_res.to_dict()
                    report["browser"] = b_dict
                    if not b_res.passed:
                        errors.extend(b_res.page_errors)
                        errors.extend(b_res.console_errors)
                        errors.extend(b_res.http_errors)
                        if b_res.blank_page:
                            errors.append(f"Blank page detected at {preview_url} (root_html_len={b_res.root_html_len})")
                        if b_res.error:
                            errors.append(b_res.error)
                    if b_res.screenshot_path:
                        self.store.save_artifact(
                            session_id=sid,
                            project_id=st["project_id"],
                            artifact_type="screenshot",
                            title=f"Browser Render Screenshot ({preview_url})",
                            file_path=shot_rel,
                            content=b_res.visible_text_preview,
                            metadata={"url": preview_url, "passed": b_res.passed},
                        )

            self.store.save_artifact(
                session_id=sid,
                project_id=st["project_id"],
                artifact_type="verification_report",
                title="Verification Report",
                content=json.dumps(report, indent=2),
                metadata={"passed": len(errors) == 0, "error_count": len(errors)},
            )

            if errors:
                self._emit(sid, "verification_failed", "VerifierAgent", errors[0], WorkflowState.REPAIRING.value, {"errors": errors})
                self._handoff(sid, "VerifierAgent", "DebuggerAgent", "Verification failures detected.", {"errors": errors[:5]})
                return {
                    "workflow_state": WorkflowState.REPAIRING.value,
                    "verification_passed": False,
                    "verification_report": report,
                    "last_errors": errors,
                    "server_id": server_id,
                    "preview_url": preview_url,
                }

            self._emit(sid, "verification_passed", "VerifierAgent", "All verification checks passed.", WorkflowState.COMPLETED.value, {"preview_url": preview_url})
            return {
                "workflow_state": WorkflowState.COMPLETED.value,
                "verification_passed": True,
                "verification_report": report,
                "last_errors": [],
                "server_id": server_id,
                "preview_url": preview_url,
            }

        def repair_node(st: HarnessGraphState) -> HarnessGraphState:
            self._check_cancelled(st)
            sid = st["session_id"]
            next_repair = int(st.get("repair_count", 0)) + 1
            if next_repair > int(st.get("max_repairs", 2)):
                err_msg = "; ".join(st.get("last_errors") or ["Max repair iterations reached."])
                self._emit(sid, "error", "DebuggerAgent", err_msg, WorkflowState.FAILED.value)
                return {"workflow_state": WorkflowState.FAILED.value, "repair_count": next_repair, "error": err_msg}

            st["workflow_state"] = WorkflowState.REPAIRING.value
            self._persist_state(st)
            self._emit(sid, "agent_start", "DebuggerAgent", f"Repair pass #{next_repair}: fixing detected errors.", st["workflow_state"])

            current_files: list[str] = []
            for rel in (st.get("applied_files") or st.get("workspace_files") or [])[:5]:
                r = self.tool_router.execute(
                    session_id=sid,
                    project_id=st["project_id"],
                    workspace_root=st["workspace_root"],
                    tool_name="read_file",
                    arguments={"path": rel},
                    task_id=st["task_id"],
                )
                if r.get("ok"):
                    current_files.append(f"--- {rel} ---\n{(r['result'].get('content') or '')[:2500]}")

            resp = self.gateway.complete(
                ModelRequest(
                    provider=st["provider"],
                    model=st["model"],
                    system_prompt=(
                        "You are FORGEMIND DebuggerAgent. Fix ONLY the reported build/runtime/browser errors.\n"
                        'Return STRICT JSON: {"summary": "root cause fix", "edits": [{"path": "...", "summary": "...", "content": "FULL FILE TEXT"}]}'
                    ),
                    user_prompt=(
                        f"Goal: {st['goal']}\n"
                        f"Errors to fix:\n" + "\n".join(st.get("last_errors") or []) + "\n\n"
                        + "\n".join(current_files)
                    ),
                    temperature=0.05,
                    max_tokens=3600,
                )
            )
            parsed = json.loads(_strip_json_fences(resp.content))
            edits = list(parsed.get("edits") or [])
            self._handoff(sid, "DebuggerAgent", "SpecialistBuilder", parsed.get("summary", "Applying repair patch."), {"edit_count": len(edits)})
            return {
                "workflow_state": WorkflowState.EXECUTING.value,
                "repair_count": next_repair,
                "planned_edits": edits,
            }

        def route_after_plan(st: HarnessGraphState) -> str:
            if st.get("workflow_state") == WorkflowState.WAITING_FOR_APPROVAL.value:
                return END
            return "execute"

        def route_after_review(st: HarnessGraphState) -> str:
            if st.get("workflow_state") == WorkflowState.VERIFYING.value:
                return "verify"
            return "repair"

        def route_after_verify(st: HarnessGraphState) -> str:
            if st.get("verification_passed"):
                return END
            return "repair"

        def route_after_repair(st: HarnessGraphState) -> str:
            if st.get("workflow_state") == WorkflowState.FAILED.value:
                return END
            return "execute"

        builder.add_node("context", context_node)
        builder.add_node("plan", planning_node)
        builder.add_node("execute", execute_node)
        builder.add_node("review", review_node)
        builder.add_node("verify", verify_node)
        builder.add_node("repair", repair_node)

        builder.add_edge(START, "context")
        builder.add_edge("context", "plan")
        builder.add_conditional_edges("plan", route_after_plan, {"execute": "execute", END: END})
        builder.add_edge("execute", "review")
        builder.add_conditional_edges("review", route_after_review, {"verify": "verify", "repair": "repair"})
        builder.add_conditional_edges("verify", route_after_verify, {"repair": "repair", END: END})
        builder.add_conditional_edges("repair", route_after_repair, {"execute": "execute", END: END})
        return builder.compile()

    def start_session(
        self,
        *,
        project_id: str,
        workspace_root: str,
        goal: str,
        provider: str = "gemini",
        model: str = "gemini-3-flash-preview",
        conversation_id: str | None = None,
        require_approval: bool = False,
        verify_in_browser: bool = False,
        run_build_check: bool = True,
        max_repairs: int = 2,
    ) -> HarnessGraphState:
        session_id = f"sess-{uuid.uuid4().hex[:8]}"
        task_id = f"task-{session_id}"

        conv_id = conversation_id
        if not conv_id:
            conv = self.store.create_conversation(project_id=project_id, title=goal[:60])
            conv_id = conv["id"]
        self.store.add_message(conv_id, "user", goal)

        initial: HarnessGraphState = {
            "session_id": session_id,
            "task_id": task_id,
            "project_id": project_id,
            "conversation_id": conv_id,
            "workspace_root": str(Path(workspace_root).resolve()),
            "goal": goal,
            "provider": provider,
            "model": model,
            "require_approval": require_approval,
            "approved": False,
            "verify_in_browser": verify_in_browser,
            "run_build_check": run_build_check,
            "max_repairs": max_repairs,
            "repair_count": 0,
            "workflow_state": WorkflowState.CREATED.value,
            "applied_files": [],
            "last_errors": [],
            "verification_passed": False,
            "error": None,
        }
        with self._lock:
            self._sessions[session_id] = initial
            self._events[session_id] = []
        self._persist_state(initial)
        return self._run_graph(session_id, initial)

    def _run_graph(self, session_id: str, start_state: HarnessGraphState, resume_at: str | None = None) -> HarnessGraphState:
        compiled = self._build_graph()
        try:
            if resume_at == "execute":
                # Execute post-approval sub-pipeline cleanly
                sub = StateGraph(HarnessGraphState)
                # Re-use nodes through direct sequential invocation of full compiled graph or direct resume
                final_state = self._resume_after_approval(start_state)
            else:
                final_state = compiled.invoke(start_state)
        except ModelProviderNotConfiguredError as exc:
            final_state = {**start_state, "workflow_state": WorkflowState.FAILED.value, "error": str(exc)}
            self._emit(session_id, "error", "Orchestrator", str(exc), WorkflowState.FAILED.value)
        except InterruptedError as exc:
            final_state = {**start_state, "workflow_state": WorkflowState.CANCELLED.value, "error": str(exc)}
            self._emit(session_id, "cancelled", "Orchestrator", str(exc), WorkflowState.CANCELLED.value)
        except Exception as exc:
            msg = SecretRedactor.redact(str(exc))
            final_state = {**start_state, "workflow_state": WorkflowState.FAILED.value, "error": msg}
            self._emit(session_id, "error", "Orchestrator", msg, WorkflowState.FAILED.value)

        with self._lock:
            self._sessions[session_id] = final_state
        summary = final_state.get("plan_summary") or final_state.get("error") or ""
        self._persist_state(final_state, summary=summary)
        if final_state.get("conversation_id"):
            msg = (
                f"Session finished ({final_state['workflow_state']}): {summary}"
                if final_state.get("workflow_state") != WorkflowState.FAILED.value
                else f"Session failed: {final_state.get('error')}"
            )
            self.store.add_message(
                final_state["conversation_id"],
                "assistant",
                msg,
                metadata={"session_id": session_id, "state": final_state["workflow_state"]},
            )
        return final_state

    def _resume_after_approval(self, st: HarnessGraphState) -> HarnessGraphState:
        sid = st["session_id"]
        compiled = self._build_graph()
        # Because planning_node exits immediately when approved=True? No, planning_node checks `not st.get("approved")`,
        # so re-entering a graph with `planned_edits` already populated only skips planning cleanly:
        b = StateGraph(HarnessGraphState)
        full_nodes = compiled.nodes  # reuse compiled workflow by running execute -> review -> verify/repair
        # Instead of reading LangGraph internals, construct the post-approval graph cleanly using helper state pass:
        cur = dict(st)
        cur["approved"] = True
        cur["workflow_state"] = WorkflowState.EXECUTING.value
        self._persist_state(cur)
        self._emit(sid, "state", "Orchestrator", "Approval granted; resuming execution.", WorkflowState.EXECUTING.value)

        # Apply edits, review, verify, and allow Debugger repair loops cleanly
        max_loops = int(cur.get("max_repairs", 2)) + 1
        for _ in range(max_loops):
            self._check_cancelled(cur)
            edits = cur.get("planned_edits") or []
            applied = list(cur.get("applied_files") or [])
            for e in edits:
                res = self.tool_router.execute(
                    session_id=sid,
                    project_id=cur["project_id"],
                    workspace_root=cur["workspace_root"],
                    tool_name="apply_file_edit",
                    arguments={"path": e["path"], "content": e.get("content", ""), "summary": e.get("summary", "")},
                    task_id=cur["task_id"],
                )
                if not res.get("ok"):
                    raise RuntimeError(res.get("error") or "Apply failed")
                if e["path"] not in applied:
                    applied.append(e["path"])
            cur["applied_files"] = applied

            # Verify via full single-pass verify_node logic
            cur["workflow_state"] = WorkflowState.VERIFYING.value
            self._persist_state(cur)
            diag_ok = True
            errs: list[str] = []
            if cur.get("run_build_check", True) and (Path(cur["workspace_root"]) / "package.json").exists():
                bld = self.tool_router.execute(
                    session_id=sid,
                    project_id=cur["project_id"],
                    workspace_root=cur["workspace_root"],
                    tool_name="run_build",
                    arguments={"command": "npm", "args": ["run", "build"]},
                    task_id=cur["task_id"],
                )
                if not bld.get("ok") or not (bld.get("result") or {}).get("ok", False):
                    diag_ok = False
                    errs.append((bld.get("result") or {}).get("stderr") or bld.get("error") or "Build failed")
            if diag_ok and cur.get("verify_in_browser"):
                if not cur.get("preview_url"):
                    srv = self.tool_router.execute(
                        session_id=sid,
                        project_id=cur["project_id"],
                        workspace_root=cur["workspace_root"],
                        tool_name="start_dev_server",
                        arguments={"command": "npm"},
                        task_id=cur["task_id"],
                    )
                    if srv.get("ok") and (srv.get("result") or {}).get("url"):
                        cur["server_id"] = srv["result"]["server_id"]
                        cur["preview_url"] = srv["result"]["url"]
                    else:
                        diag_ok = False
                        errs.append(srv.get("error") or "Dev server startup failed")
                if diag_ok and cur.get("preview_url"):
                    b_res = inspect_browser_url(
                        cur["preview_url"],
                        screenshot_path=self.security.sandbox.resolve_safe_path(
                            cur["workspace_root"], f".forgemind/screenshots/{sid}.png"
                        ),
                    )
                    cur["verification_report"] = {"browser": b_res.to_dict()}
                    if not b_res.passed:
                        diag_ok = False
                        errs.extend(b_res.page_errors or b_res.console_errors or [b_res.error or "Browser verify failed"])

            if diag_ok:
                cur["verification_passed"] = True
                cur["workflow_state"] = WorkflowState.COMPLETED.value
                return cur

            cur["repair_count"] = int(cur.get("repair_count", 0)) + 1
            if cur["repair_count"] > int(cur.get("max_repairs", 2)):
                cur["workflow_state"] = WorkflowState.FAILED.value
                cur["error"] = "; ".join(errs)
                return cur
            cur["last_errors"] = errs
            resp = self.gateway.complete(
                ModelRequest(
                    provider=cur["provider"],
                    model=cur["model"],
                    system_prompt='You are FORGEMIND DebuggerAgent. Return STRICT JSON: {"summary": "...", "edits": [{"path": "...", "content": "..."}]}',
                    user_prompt="Errors:\n" + "\n".join(errs),
                )
            )
            cur["planned_edits"] = json.loads(_strip_json_fences(resp.content)).get("edits") or []
        return cur

    def approve_session(
        self, session_id: str, *, approval_id: str, approved: bool, reviewer: str = "operator", notes: str = ""
    ) -> HarnessGraphState:
        self.store.decide_approval(approval_id, approved=approved, reviewer=reviewer, notes=notes)
        with self._lock:
            st = self._sessions.get(session_id)
        if not st:
            rec = self.store.get_session(session_id)
            if not rec:
                raise KeyError(f"Unknown session '{session_id}'")
            raise RuntimeError("Session state not active in memory after restart.")
        if not approved:
            st = {**st, "workflow_state": WorkflowState.CANCELLED.value, "error": "Rejected by operator."}
            with self._lock:
                self._sessions[session_id] = st
            self._persist_state(st, summary="Rejected by operator.")
            self._emit(session_id, "cancelled", "Orchestrator", "Operator rejected approval.", WorkflowState.CANCELLED.value)
            return st
        return self._run_graph(session_id, st, resume_at="execute")

    def cancel_session(self, session_id: str) -> dict[str, Any]:
        with self._lock:
            st = self._sessions.get(session_id)
        task_id = st["task_id"] if st else f"task-{session_id}"
        self.security.cancellation.cancel_task(task_id)
        if st and st.get("server_id"):
            self.tool_router.dev_servers.stop_server(str(st["server_id"]))
        if st:
            st["workflow_state"] = WorkflowState.CANCELLED.value
            st["error"] = "Cancelled by operator."
            self._persist_state(st, summary="Cancelled by operator.")
            self._emit(session_id, "cancelled", "Orchestrator", "Session cancelled.", WorkflowState.CANCELLED.value)
        return {"session_id": session_id, "cancelled": True, "state": WorkflowState.CANCELLED.value}

    def get_session_detail(self, session_id: str) -> dict[str, Any]:
        rec = self.store.get_session(session_id)
        if not rec:
            raise KeyError(f"Unknown session '{session_id}'")
        with self._lock:
            mem = self._sessions.get(session_id) or {}
            events = list(self._events.get(session_id, []))
        return {
            "session": rec,
            "preview_url": mem.get("preview_url"),
            "server_id": mem.get("server_id"),
            "verification_report": mem.get("verification_report"),
            "steps": self.store.list_steps(session_id),
            "tool_executions": self.store.list_tool_executions(session_id),
            "approvals": self.store.list_approvals(session_id),
            "handoffs": self.store.list_handoffs(session_id),
            "artifacts": self.store.list_artifacts(session_id=session_id),
            "events": events,
        }

    def stream_session_events(self, session_id: str) -> Iterator[dict[str, Any]]:
        with self._lock:
            evs = list(self._events.get(session_id, []))
        for ev in evs:
            yield ev
