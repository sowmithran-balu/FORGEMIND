-- FORGEMIND PostgreSQL + pgvector Schema
-- Covers: Experience Memory (5 classes + Verified Lessons), Engineering Truth Engine,
-- Project Intelligence Graph (nodes + typed edges), Security Audit Log, Research & Domain Packs.

CREATE EXTENSION IF NOT EXISTS vector;

-- 1. Engineering Truth Engine: Tasks & Evidence
CREATE TABLE IF NOT EXISTS truth_tasks (
  task_id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL,
  title TEXT NOT NULL,
  state TEXT NOT NULL,
  acceptance_criteria JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_by TEXT NOT NULL,
  reviewed_by TEXT,
  review_notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS truth_evidence (
  evidence_id TEXT PRIMARY KEY,
  task_id TEXT NOT NULL REFERENCES truth_tasks(task_id) ON DELETE CASCADE,
  check_kind TEXT NOT NULL,
  command TEXT NOT NULL,
  tool_version TEXT NOT NULL,
  environment_info JSONB NOT NULL DEFAULT '{}'::jsonb,
  exit_code INTEGER NOT NULL,
  passed BOOLEAN NOT NULL,
  duration_ms INTEGER NOT NULL,
  stdout_excerpt TEXT NOT NULL DEFAULT '',
  stderr_excerpt TEXT NOT NULL DEFAULT '',
  artifact_sha256 TEXT NOT NULL,
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. Experience Memory System (PostgreSQL + pgvector)
CREATE TABLE IF NOT EXISTS experience_memories (
  memory_id TEXT PRIMARY KEY,
  memory_class TEXT NOT NULL CHECK (
    memory_class IN (
      'episodic_task_memory',
      'verified_lesson',
      'prevention_rule',
      'user_preference',
      'domain_knowledge'
    )
  ),
  project_id TEXT NOT NULL,
  title TEXT NOT NULL,
  content JSONB NOT NULL,
  embedding vector(384),
  enabled BOOLEAN NOT NULL DEFAULT TRUE,
  review_status TEXT NOT NULL DEFAULT 'pending_review' CHECK (
    review_status IN ('pending_review', 'accepted', 'rejected', 'disabled', 'stale')
  ),
  confidence DOUBLE PRECISION NOT NULL DEFAULT 0.5,
  applicability_scope JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  reviewed_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS verified_lessons (
  lesson_id TEXT PRIMARY KEY,
  task_id TEXT NOT NULL,
  project_id TEXT NOT NULL,
  repository_revision TEXT NOT NULL,
  programming_language TEXT NOT NULL,
  component TEXT NOT NULL,
  failure_symptom TEXT NOT NULL,
  root_cause TEXT NOT NULL,
  accepted_correction TEXT NOT NULL,
  prevention_rule TEXT NOT NULL,
  enforcement_mechanism TEXT NOT NULL,
  supporting_evidence JSONB NOT NULL DEFAULT '[]'::jsonb,
  confidence DOUBLE PRECISION NOT NULL,
  applicability_scope JSONB NOT NULL DEFAULT '{}'::jsonb,
  review_status TEXT NOT NULL CHECK (
    review_status IN ('pending_review', 'accepted', 'rejected', 'disabled', 'stale')
  ),
  enabled BOOLEAN NOT NULL DEFAULT TRUE,
  embedding vector(384),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  reviewed_at TIMESTAMPTZ
);

-- 3. Project Intelligence Graph (PostgreSQL Structured Relationships, Neo4j-ready abstraction)
CREATE TABLE IF NOT EXISTS graph_nodes (
  node_id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL,
  node_type TEXT NOT NULL,
  name TEXT NOT NULL,
  file_path TEXT,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  content_hash TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_graph_nodes_project ON graph_nodes(project_id, node_type);

CREATE TABLE IF NOT EXISTS graph_edges (
  edge_id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL,
  source_node_id TEXT NOT NULL REFERENCES graph_nodes(node_id) ON DELETE CASCADE,
  target_node_id TEXT NOT NULL REFERENCES graph_nodes(node_id) ON DELETE CASCADE,
  edge_type TEXT NOT NULL,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_graph_edges_project ON graph_edges(project_id, edge_type);

-- 4. Security & Governance Append-Only Audit Log
CREATE TABLE IF NOT EXISTS security_audit_log (
  audit_id TEXT PRIMARY KEY,
  actor_id TEXT NOT NULL,
  actor_role TEXT NOT NULL,
  action TEXT NOT NULL,
  resource TEXT NOT NULL,
  decision TEXT NOT NULL CHECK (decision IN ('allow', 'deny', 'require_approval')),
  reason TEXT NOT NULL,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 5. Research Studio Reports & Domain Packs
CREATE TABLE IF NOT EXISTS research_reports (
  report_id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL,
  objective TEXT NOT NULL,
  report_payload JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS domain_pack_installations (
  pack_id TEXT PRIMARY KEY,
  version TEXT NOT NULL,
  enabled BOOLEAN NOT NULL DEFAULT TRUE,
  config JSONB NOT NULL DEFAULT '{}'::jsonb,
  installed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
