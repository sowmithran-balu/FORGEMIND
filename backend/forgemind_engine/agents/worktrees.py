"""Isolated Git worktree management for parallel/safe agent code edits."""

from __future__ import annotations

import subprocess
from pathlib import Path


class WorktreeManager:
    """Creates and cleans up isolated git worktrees inside a workspace."""

    @staticmethod
    def create_isolated_worktree(repo_root: str, run_id: str) -> Path:
        root = Path(repo_root).resolve()
        wt_dir = root / ".forgemind_worktrees" / run_id
        wt_dir.parent.mkdir(parents=True, exist_ok=True)
        branch_name = f"forgemind/{run_id}"
        proc = subprocess.run(
            ["git", "worktree", "add", "-b", branch_name, str(wt_dir)],
            cwd=str(root),
            capture_output=True,
            text=True,
            timeout=15,
        )
        if proc.returncode != 0:
            raise RuntimeError(f"Failed to create git worktree: {proc.stderr.strip()}")
        return wt_dir

    @staticmethod
    def cleanup_worktree(repo_root: str, run_id: str) -> None:
        root = Path(repo_root).resolve()
        wt_dir = root / ".forgemind_worktrees" / run_id
        branch_name = f"forgemind/{run_id}"
        if wt_dir.exists():
            subprocess.run(
                ["git", "worktree", "remove", "--force", str(wt_dir)],
                cwd=str(root),
                capture_output=True,
                text=True,
                timeout=15,
            )
        subprocess.run(
            ["git", "branch", "-D", branch_name],
            cwd=str(root),
            capture_output=True,
            text=True,
            timeout=10,
        )
