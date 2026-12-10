"""Deterministic verification runners (pytest, tsc, eslint, ruff, mypy, javac, cargo, security)."""

from __future__ import annotations

import re
import shutil
import subprocess
import sys
import tempfile
import time
from pathlib import Path
from typing import Literal

from pydantic import BaseModel, Field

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
FAILURE_LINE_RE = re.compile(
    r"(FAILED|ERROR|Error:|error:|error\[|error TS|AssertionError|SyntaxError|:\d+:(?:\d+:)?\s*[EFW]\d{3,4}\b|\s+error\s+)"
)


class Evidence(BaseModel):
    command: str
    exit_code: int
    duration_ms: int
    status: Literal["passed", "failed", "unavailable", "timeout"]
    parsed_failures: list[str] = Field(default_factory=list)
    log_excerpt: str = ""
    passed: bool = False


class DeterministicVerifier:
    """Executes deterministic verification commands strictly restricted to workspace_root."""

    TOOL_SPECS: dict[str, tuple[str, list[str]]] = {
        "pytest": ("pytest", ["-q"]),
        "tsc": ("npx", ["tsc", "--noEmit"]),
        "eslint": ("npx", ["eslint", "."]),
        "ruff": ("ruff", ["check", "."]),
        "mypy": ("mypy", ["."]),
        "javac": ("javac", []),
        "cargo": ("cargo", ["check"]),
        "bandit": ("bandit", ["-r", "."]),
        "semgrep": ("semgrep", ["--config", "auto", "."]),
    }

    def __init__(self, workspace_root: str | Path, timeout_sec: int = 30) -> None:
        self.root = Path(workspace_root).resolve()
        self.timeout_sec = timeout_sec

    def resolve_safe_path(self, target: str | Path) -> Path:
        candidate = (self.root / target).resolve() if not Path(target).is_absolute() else Path(target).resolve()
        try:
            candidate.relative_to(self.root)
        except ValueError as exc:
            raise PermissionError(f"Verifier boundary violation: {target} escapes {self.root}") from exc
        return candidate

    def _find_executable(self, bin_name: str) -> str | None:
        if bin_name == "pytest":
            venv_pytest = Path(sys.executable).with_name("pytest.exe" if sys.platform == "win32" else "pytest")
            if venv_pytest.exists():
                return str(venv_pytest)
        return shutil.which(bin_name)

    def _execute_command(self, cmd_str: str, cmd_list: list[str], cwd: Path) -> Evidence:
        t0 = time.perf_counter()
        try:
            proc = subprocess.run(
                cmd_list,
                cwd=str(cwd),
                capture_output=True,
                text=True,
                encoding="utf-8",
                errors="replace",
                timeout=self.timeout_sec,
            )
            dur = int((time.perf_counter() - t0) * 1000)
            combined = "\n".join(x for x in (proc.stdout, proc.stderr) if x).strip()
            failures = [
                ln.strip()
                for ln in combined.splitlines()
                if FAILURE_LINE_RE.search(ln)
            ][:10]
            passed = proc.returncode == 0
            return Evidence(
                command=cmd_str,
                exit_code=proc.returncode,
                duration_ms=dur,
                status="passed" if passed else "failed",
                parsed_failures=failures,
                log_excerpt=combined[:3000],
                passed=passed,
            )
        except subprocess.TimeoutExpired:
            dur = int((time.perf_counter() - t0) * 1000)
            return Evidence(
                command=cmd_str,
                exit_code=124,
                duration_ms=dur,
                status="timeout",
                parsed_failures=[f"Timed out after {self.timeout_sec}s"],
                log_excerpt=f"Command timed out after {self.timeout_sec}s",
                passed=False,
            )

    def run_tool(
        self,
        tool_name: str,
        *,
        extra_args: list[str] | None = None,
        subdir: str = ".",
    ) -> Evidence:
        if tool_name not in self.TOOL_SPECS:
            return Evidence(
                command=tool_name,
                exit_code=127,
                duration_ms=0,
                status="unavailable",
                log_excerpt=f"Unknown verifier tool: {tool_name}",
                passed=False,
            )

        safe_cwd = self.resolve_safe_path(subdir)
        bin_name, default_args = self.TOOL_SPECS[tool_name]
        exe = self._find_executable(bin_name)
        args = extra_args if extra_args is not None else default_args
        cmd_str = f"{tool_name} {' '.join(args)}".strip()

        if not exe:
            return Evidence(
                command=cmd_str,
                exit_code=127,
                duration_ms=0,
                status="unavailable",
                log_excerpt=f"Tool '{bin_name}' is not installed on PATH.",
                passed=False,
            )

        if tool_name == "javac" and extra_args is None:
            java_files = sorted(
                str(p.relative_to(safe_cwd))
                for p in safe_cwd.rglob("*.java")
                if not any(part in IGNORED_DIRS for part in p.parts)
            )
            if not java_files:
                return Evidence(
                    command="javac",
                    exit_code=0,
                    duration_ms=0,
                    status="passed",
                    log_excerpt="No .java source files found.",
                    passed=True,
                )
            with tempfile.TemporaryDirectory(prefix="fg-javac-") as class_out:
                return self._execute_command(
                    f"javac {' '.join(java_files)}",
                    [exe, "-d", class_out, *java_files],
                    safe_cwd,
                )

        cmd_list = [sys.executable, "-m", "pytest", *args] if tool_name == "pytest" else [exe, *args]
        return self._execute_command(cmd_str, cmd_list, safe_cwd)

    def run_applicable_checks(self, tools: list[str] | None = None) -> list[Evidence]:
        targets = list(tools) if tools is not None else ["pytest"]
        return [self.run_tool(t) for t in targets]
