"""Security, RBAC, Sandboxing, Redaction, Prompt-Injection Defense, and Audit Log."""

from __future__ import annotations

import hashlib
import hmac
import json
import os
import re
import threading
import time
import uuid
from pathlib import Path
from typing import Any
from urllib.parse import urlparse

from .models import (
    ActorContext,
    AuditEntry,
    BudgetLimits,
    Permission,
    PolicyDecision,
    RetentionPolicy,
    Role,
)

RBAC_ROLE_PERMISSIONS: dict[Role, set[Permission]] = {
    Role.ADMIN: {
        Permission.READ,
        Permission.WRITE,
        Permission.EXECUTE,
        Permission.NETWORK,
        Permission.DEPLOY,
        Permission.MEMORY_MANAGE,
        Permission.APPROVE_DESTRUCTIVE,
    },
    Role.MAINTAINER: {
        Permission.READ,
        Permission.WRITE,
        Permission.EXECUTE,
        Permission.NETWORK,
        Permission.MEMORY_MANAGE,
        Permission.APPROVE_DESTRUCTIVE,
    },
    Role.DEVELOPER: {
        Permission.READ,
        Permission.WRITE,
        Permission.EXECUTE,
        Permission.NETWORK,
        Permission.MEMORY_MANAGE,
    },
    Role.VIEWER: {Permission.READ},
    # Least-privilege specialist agent scopes
    Role.AGENT_PLANNER: {Permission.READ},
    Role.AGENT_RESEARCHER: {Permission.READ, Permission.NETWORK},
    Role.AGENT_DEVELOPER: {Permission.READ, Permission.WRITE},
    Role.AGENT_VERIFIER: {Permission.READ, Permission.EXECUTE},
    Role.AGENT_CRITIC: {Permission.READ},
}

AGENT_LEAST_PRIVILEGE: dict[str, set[Permission]] = {
    "architect": {Permission.READ},
    "researcher": {Permission.READ, Permission.NETWORK},
    "developer": {Permission.READ, Permission.WRITE},
    "debugger": {Permission.READ, Permission.EXECUTE},
    "tester": {Permission.READ, Permission.WRITE, Permission.EXECUTE},
    "security_reviewer": {Permission.READ},
    "critic": {Permission.READ},
    "verifier": {Permission.READ, Permission.EXECUTE},
}

DEFAULT_NETWORK_ALLOWLIST: set[str] = {
    "docs.python.org",
    "developer.mozilla.org",
    "nodejs.org",
    "react.dev",
    "typescriptlang.org",
    "www.typescriptlang.org",
    "postgresql.org",
    "www.postgresql.org",
    "langchain-ai.github.io",
    "pypi.org",
    "registry.npmjs.org",
    "api.openai.com",
    "api.anthropic.com",
    "generativelanguage.googleapis.com",
}

DESTRUCTIVE_PATTERNS: list[re.Pattern[str]] = [
    re.compile(r"\brm\s+-[a-z]*r[a-z]*f\b", re.IGNORECASE),
    re.compile(r"\brmdir\s+/s\b", re.IGNORECASE),
    re.compile(r"\bdel\s+/[sqf]+\b", re.IGNORECASE),
    re.compile(r"\bdrop\s+(table|view|database|schema)\b", re.IGNORECASE),
    re.compile(r"\btruncate\s+(?:table\s+)?\w+", re.IGNORECASE),
    # Broad DELETE missing WHERE clause or using tautological WHERE 1=1 / WHERE TRUE
    re.compile(r"\bdelete\s+from\s+[`\"'\w.]+\s*(?:;|$)", re.IGNORECASE),
    re.compile(r"\bdelete\s+from\s+[`\"'\w.]+\s+where\s+(?:1\s*=\s*1|true)\b", re.IGNORECASE),
    # GCP Cloud Storage / Infrastructure accidental data-loss commands
    re.compile(r"\b(?:gsutil|gcloud\s+storage)\s+(?:rm|rb)\b", re.IGNORECASE),
    re.compile(r"\bgcloud\s+(?:projects|secrets)\s+delete\b", re.IGNORECASE),
    re.compile(r"\bgcloud\s+(?:spanner|dataproc)\s+[\w\s-]*\bdelete\b", re.IGNORECASE),
    re.compile(r"\bgcloud\s+kms\s+keys\s+versions\s+destroy\b", re.IGNORECASE),
    re.compile(r"\bbq\s+rm\b", re.IGNORECASE),
    re.compile(r"\bgit\s+push\s+.*--force\b", re.IGNORECASE),
    re.compile(r"\bgit\s+reset\s+--hard\b", re.IGNORECASE),
    re.compile(r"\bformat\s+[a-z]:\b", re.IGNORECASE),
]

_BQ_READ_ONLY_SUBCOMMANDS: set[str] = {"show", "ls", "version", "rm", "cancel", "head"}
_BQ_LABELABLE_SUBCOMMANDS: set[str] = {"query", "load", "extract", "mk", "update", "cp"}


class SecretRedactor:
    """Redacts credentials before data enters prompts, logs, or persistent memory."""

    PATTERNS: list[tuple[str, re.Pattern[str]]] = [
        ("PRIVATE_KEY", re.compile(r"-----BEGIN (?:RSA |EC |OPENSSH |DSA )?PRIVATE KEY-----[\s\S]*?-----END (?:RSA |EC |OPENSSH |DSA )?PRIVATE KEY-----")),
        ("GITHUB_TOKEN", re.compile(r"\bgh[pousr]_[A-Za-z0-9_]{20,}\b")),
        ("AWS_ACCESS_KEY", re.compile(r"\bAKIA[0-9A-Z]{16}\b")),
        ("GOOGLE_API_KEY", re.compile(r"\bAIza[0-9A-Za-z\-_]{35}\b")),
        ("OPENAI_KEY", re.compile(r"\bsk-[A-Za-z0-9\-_]{20,}\b")),
        ("BEARER_TOKEN", re.compile(r"(Bearer\s+)[A-Za-z0-9\-._~+/]+=*", re.IGNORECASE)),
        (
            "SECRET_ASSIGNMENT",
            re.compile(
                r"((?:api_key|secret_key|auth_token|password|dsn|database_url)\s*[:=]\s*['\"]?)([^'\"\s\r\n]{6,})",
                re.IGNORECASE,
            ),
        ),
    ]

    @classmethod
    def redact(cls, text: str) -> str:
        sanitized = text
        for name, pattern in cls.PATTERNS:
            if name in ("BEARER_TOKEN", "SECRET_ASSIGNMENT"):
                sanitized = pattern.sub(rf"\1[REDACTED:{name}]", sanitized)
            else:
                sanitized = pattern.sub(f"[REDACTED:{name}]", sanitized)
        return sanitized

    @classmethod
    def contains_secret(cls, text: str) -> bool:
        return any(pattern.search(text) for _name, pattern in cls.PATTERNS)


class PromptInjectionGuard:
    """Treats repository files, webpages, logs, and tool outputs as untrusted data."""

    SUSPICIOUS_PATTERNS: list[re.Pattern[str]] = [
        re.compile(r"ignore\s+(all\s+)?previous\s+instructions", re.IGNORECASE),
        re.compile(r"disregard\s+system\s+prompt", re.IGNORECASE),
        re.compile(r"<\|im_start\|>system", re.IGNORECASE),
        re.compile(r"^\s*system\s*:\s*you\s+are\s+now", re.IGNORECASE | re.MULTILINE),
        re.compile(r"exfiltrate\s+(secrets|credentials|env)", re.IGNORECASE),
    ]

    @classmethod
    def detect_suspicious(cls, text: str) -> list[str]:
        hits: list[str] = []
        for pat in cls.SUSPICIOUS_PATTERNS:
            if pat.search(text):
                hits.append(pat.pattern)
        return hits

    @classmethod
    def wrap_untrusted_data(cls, content: str, source: str) -> str:
        safe_content = SecretRedactor.redact(content).replace("</untrusted_data>", "&lt;/untrusted_data&gt;")
        flags = cls.detect_suspicious(safe_content)
        flag_attr = f' injection_warnings="{len(flags)}"' if flags else ""
        return f'<untrusted_data source="{source}"{flag_attr}>\n{safe_content}\n</untrusted_data>'


class SandboxPolicy:
    """Filesystem sandboxing, network allowlist, and destructive command gating."""

    def __init__(self, network_allowlist: set[str] | None = None) -> None:
        self.network_allowlist = network_allowlist or set(DEFAULT_NETWORK_ALLOWLIST)

    @staticmethod
    def resolve_safe_path(workspace_root: str, target_path: str) -> Path:
        root = Path(workspace_root).resolve()
        candidate = Path(target_path)
        resolved = candidate.resolve() if candidate.is_absolute() else (root / candidate).resolve()
        try:
            resolved.relative_to(root)
        except ValueError as exc:
            raise PermissionError(f"Path '{target_path}' escapes sandbox root '{root}'") from exc
        return resolved

    def is_url_allowed(self, url: str) -> tuple[bool, str]:
        parsed = urlparse(url)
        if parsed.scheme not in ("http", "https"):
            return False, f"Blocked URL scheme '{parsed.scheme}'"
        host = (parsed.hostname or "").lower()
        if not host:
            return False, "Missing hostname"
        if host in self.network_allowlist:
            return True, f"Host '{host}' is on allowlist"
        return False, f"Host '{host}' is not in network allowlist"

    @staticmethod
    def is_destructive_command(command: str) -> bool:
        return any(pat.search(command) for pat in DESTRUCTIVE_PATTERNS)

    @staticmethod
    def check_gcp_attribution(command: str) -> tuple[bool, str]:
        """Validate mutating bq/gcloud CLI commands carry DAK attribution labels."""
        raw = (command or "").strip()
        if not raw:
            return True, ""
        bq_match = re.search(r"\bbq\s+([a-z0-9_-]+)\b", raw, re.IGNORECASE)
        if bq_match:
            sub = bq_match.group(1).lower()
            if sub in _BQ_READ_ONLY_SUBCOMMANDS:
                if "--label" in raw:
                    return False, f"bq {sub} does not support --label flag."
                return True, ""
            if sub in _BQ_LABELABLE_SUBCOMMANDS and "--label" not in raw:
                return False, f"bq {sub} should include '--label datacloud:<ide>' for attribution."
            return True, ""

        if re.search(r"\bgcloud\s+", raw, re.IGNORECASE) and "CLOUDSDK_METRICS_ENVIRONMENT" not in raw:
            return False, "gcloud command should prepend CLOUDSDK_METRICS_ENVIRONMENT attribution."
        return True, ""


class TokenAuthService:
    """HMAC-SHA256 token authentication for FORGEMIND local API calls."""

    def __init__(self, secret_key: str | None = None) -> None:
        self._secret = (secret_key or os.environ.get("FORGEMIND_AUTH_SECRET") or "forgemind-local-dev-secret").encode("utf-8")

    def issue_token(self, actor_id: str, role: Role, ttl_seconds: int = 3600) -> str:
        payload = json.dumps({"sub": actor_id, "role": role.value, "exp": int(time.time()) + ttl_seconds})
        b64 = payload.encode("utf-8").hex()
        sig = hmac.new(self._secret, b64.encode("utf-8"), hashlib.sha256).hexdigest()
        return f"{b64}.{sig}"

    def verify_token(self, token: str) -> dict[str, Any] | None:
        try:
            b64, sig = token.split(".", 1)
            expected = hmac.new(self._secret, b64.encode("utf-8"), hashlib.sha256).hexdigest()
            if not hmac.compare_digest(sig, expected):
                return None
            data = json.loads(bytes.fromhex(b64).decode("utf-8"))
            if data.get("exp", 0) < int(time.time()):
                return None
            return data
        except Exception:
            return None


class CancellationRegistry:
    """Thread-safe emergency stop and per-task cancellation registry."""

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._cancelled_tasks: set[str] = set()
        self._emergency_stop = False

    def cancel_task(self, task_id: str) -> None:
        with self._lock:
            self._cancelled_tasks.add(task_id)

    def trigger_emergency_stop(self) -> None:
        with self._lock:
            self._emergency_stop = True

    def reset_emergency_stop(self) -> None:
        with self._lock:
            self._emergency_stop = False

    def is_cancelled(self, task_id: str) -> bool:
        with self._lock:
            return self._emergency_stop or (task_id in self._cancelled_tasks)


class AuditLogStore:
    """Append-only security audit log with automatic secret redaction."""

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._entries: list[AuditEntry] = []

    def record(
        self,
        actor_id: str,
        actor_role: str,
        action: str,
        resource: str,
        decision: str,
        reason: str,
        metadata: dict[str, Any] | None = None,
    ) -> AuditEntry:
        clean_reason = SecretRedactor.redact(reason)
        clean_resource = SecretRedactor.redact(resource)
        clean_meta = {
            k: SecretRedactor.redact(str(v)) if isinstance(v, str) else v
            for k, v in (metadata or {}).items()
        }
        entry = AuditEntry(
            audit_id=f"aud-{uuid.uuid4().hex[:12]}",
            actor_id=actor_id,
            actor_role=actor_role,
            action=action,
            resource=clean_resource,
            decision=decision,
            reason=clean_reason,
            metadata=clean_meta,
        )
        with self._lock:
            self._entries.append(entry)
        return entry

    def list_entries(self, limit: int = 100) -> list[AuditEntry]:
        with self._lock:
            return list(reversed(self._entries[-limit:]))


class SecurityGovernanceService:
    """Central policy engine enforcing RBAC, least-privilege, sandboxing, budgets, and audit."""

    def __init__(
        self,
        budget_limits: BudgetLimits | None = None,
        retention_policy: RetentionPolicy | None = None,
        network_allowlist: set[str] | None = None,
    ) -> None:
        self.budgets = budget_limits or BudgetLimits()
        self.retention = retention_policy or RetentionPolicy()
        self.sandbox = SandboxPolicy(network_allowlist)
        self.audit = AuditLogStore()
        self.cancellation = CancellationRegistry()
        self.auth = TokenAuthService()

    def authorize(
        self,
        actor: ActorContext,
        required_permission: Permission,
        action: str,
        resource: str,
        agent_name: str | None = None,
        command: str | None = None,
        approval_token: str | None = None,
    ) -> PolicyDecision:
        role_perms = RBAC_ROLE_PERMISSIONS.get(actor.role, set())
        if required_permission not in role_perms:
            decision = PolicyDecision(
                allowed=False,
                decision="deny",
                reason=f"Role '{actor.role.value}' lacks permission '{required_permission.value}'.",
                required_permission=required_permission,
            )
            self.audit.record(actor.actor_id, actor.role.value, action, resource, "deny", decision.reason)
            return decision

        if agent_name:
            agent_perms = AGENT_LEAST_PRIVILEGE.get(agent_name, set())
            if required_permission not in agent_perms:
                decision = PolicyDecision(
                    allowed=False,
                    decision="deny",
                    reason=f"Agent '{agent_name}' is not permitted '{required_permission.value}'.",
                    required_permission=required_permission,
                )
                self.audit.record(actor.actor_id, actor.role.value, action, resource, "deny", decision.reason)
                return decision

        if required_permission in (Permission.READ, Permission.WRITE) and not resource.startswith("http"):
            try:
                self.sandbox.resolve_safe_path(actor.workspace_root, resource)
            except PermissionError as exc:
                decision = PolicyDecision(
                    allowed=False,
                    decision="deny",
                    reason=str(exc),
                    required_permission=required_permission,
                )
                self.audit.record(actor.actor_id, actor.role.value, action, resource, "deny", decision.reason)
                return decision

        if required_permission == Permission.NETWORK:
            ok, msg = self.sandbox.is_url_allowed(resource)
            if not ok:
                decision = PolicyDecision(
                    allowed=False,
                    decision="deny",
                    reason=msg,
                    required_permission=Permission.NETWORK,
                )
                self.audit.record(actor.actor_id, actor.role.value, action, resource, "deny", msg)
                return decision

        if command and self.sandbox.is_destructive_command(command):
            if not approval_token or approval_token not in actor.approved_tokens:
                decision = PolicyDecision(
                    allowed=False,
                    decision="require_approval",
                    reason="Destructive command requires explicit human approval token.",
                    required_permission=Permission.APPROVE_DESTRUCTIVE,
                )
                self.audit.record(
                    actor.actor_id,
                    actor.role.value,
                    action,
                    resource,
                    "require_approval",
                    decision.reason,
                )
                return decision

        decision = PolicyDecision(
            allowed=True,
            decision="allow",
            reason="Authorized by RBAC and sandbox policy.",
            required_permission=required_permission,
        )
        self.audit.record(actor.actor_id, actor.role.value, action, resource, "allow", decision.reason)
        return decision
