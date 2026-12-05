"""Project Intelligence Graph models."""

from __future__ import annotations

from datetime import datetime, timezone
from enum import Enum
from typing import Any
from pydantic import BaseModel, Field


class GraphNodeType(str, Enum):
    PROJECT = "project"
    REPOSITORY = "repository"
    FILE = "file"
    FOLDER = "folder"
    CLASS_SYMBOL = "class_symbol"
    FUNCTION_SYMBOL = "function_symbol"
    API_INTERFACE = "api_interface"
    DEPENDENCY = "dependency"
    DATABASE_SCHEMA = "database_schema"
    TEST_CASE = "test_case"
    REQUIREMENT = "requirement"
    BUILD_RESULT = "build_result"
    RUNTIME_LOG = "runtime_log"
    INCIDENT = "incident"
    ACCEPTED_LESSON = "accepted_lesson"


class GraphEdgeType(str, Enum):
    CONTAINS = "contains"
    IMPORTS = "imports"
    DEFINES = "defines"
    TESTS = "tests"
    VERIFIES = "verifies"
    DEPENDS_ON = "depends_on"
    FAILED_IN = "failed_in"
    LEARNED_FROM = "learned_from"
    DOCUMENTS = "documents"


class GraphNode(BaseModel):
    node_id: str
    project_id: str
    node_type: GraphNodeType
    name: str
    file_path: str | None = None
    content_hash: str | None = None
    metadata: dict[str, Any] = Field(default_factory=dict)
    updated_at: str = Field(default_factory=lambda: datetime.now(timezone.utc).isoformat())


class GraphEdge(BaseModel):
    edge_id: str
    project_id: str
    source_node_id: str
    target_node_id: str
    edge_type: GraphEdgeType
    metadata: dict[str, Any] = Field(default_factory=dict)


class ImpactAnalysisReport(BaseModel):
    target_node_id: str
    direct_dependents: list[str]
    transitive_dependents: list[str]
    related_tests: list[str]
    risk_score: float


class GraphSnapshotDiff(BaseModel):
    added_nodes: list[str]
    removed_nodes: list[str]
    modified_nodes: list[str]
