"""Backend workspace operations layer re-exporting real filesystem, runner & dependency APIs."""

from forgemind_engine.workspace_api import (
    detect_project_framework,
    detect_python_package_manager,
    get_workspace_git_diff,
    get_workspace_git_status,
    inspect_workspace_packages,
    install_workspace_package,
    list_workspace_tree,
    read_workspace_file,
    run_workspace_code,
    write_workspace_file,
)

__all__ = [
    "detect_project_framework",
    "detect_python_package_manager",
    "get_workspace_git_diff",
    "get_workspace_git_status",
    "inspect_workspace_packages",
    "install_workspace_package",
    "list_workspace_tree",
    "read_workspace_file",
    "run_workspace_code",
    "write_workspace_file",
]
