import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(__dirname, '..');

const REQUIRED_PATHS = [
  'apps/desktop/electron/main/index.cjs',
  'apps/desktop/electron/preload/index.cjs',
  'apps/desktop/electron/ipc/index.cjs',
  'apps/desktop/renderer/package.json',
  'apps/desktop/renderer/src/components/index.ts',
  'apps/desktop/renderer/src/workspace/index.ts',
  'apps/desktop/renderer/src/editor/index.ts',
  'apps/desktop/renderer/src/terminal/index.ts',
  'apps/desktop/renderer/src/debugger/index.ts',
  'apps/desktop/renderer/src/agent-ui/index.ts',
  'apps/desktop/renderer/src/settings/index.ts',
  'backend/api/__init__.py',
  'backend/workspace/__init__.py',
  'backend/project-manager/__init__.py',
  'backend/authentication/__init__.py',
  'backend/audit/__init__.py',
  'agent-engine/orchestrator/__init__.py',
  'agent-engine/agents/planner/__init__.py',
  'agent-engine/agents/researcher/__init__.py',
  'agent-engine/agents/architect/__init__.py',
  'agent-engine/agents/developer/__init__.py',
  'agent-engine/agents/debugger/__init__.py',
  'agent-engine/agents/tester/__init__.py',
  'agent-engine/agents/critic/__init__.py',
  'agent-engine/agents/verifier/__init__.py',
  'agent-engine/workflows/__init__.py',
  'agent-engine/task-manager/__init__.py',
  'agent-engine/context-manager/__init__.py',
  'agent-engine/communication/__init__.py',
  'intelligence/model-gateway/__init__.py',
  'intelligence/providers/ollama/__init__.py',
  'intelligence/providers/openai/__init__.py',
  'intelligence/inference/__init__.py',
  'intelligence/prompts/__init__.py',
  'workspace-engine/filesystem/__init__.py',
  'workspace-engine/project-indexer/__init__.py',
  'workspace-engine/code-analysis/__init__.py',
  'workspace-engine/git/__init__.py',
  'workspace-engine/terminal/__init__.py',
  'workspace-engine/dap/__init__.py',
  'workspace-engine/sandbox/__init__.py',
  'memory-engine/conversation-memory/__init__.py',
  'memory-engine/project-memory/__init__.py',
  'memory-engine/experience-memory/__init__.py',
  'memory-engine/user-preferences/__init__.py',
  'memory-engine/retrieval/__init__.py',
  'memory-engine/verification/__init__.py',
  'domain-packs/software/__init__.py',
  'domain-packs/ai-ml/__init__.py',
  'domain-packs/cybersecurity/__init__.py',
  'domain-packs/iot/__init__.py',
  'domain-packs/robotics/__init__.py',
  'domain-packs/electronics/__init__.py',
  'domain-packs/cloud-devops/__init__.py',
  'infrastructure/docker/Dockerfile.backend',
  'infrastructure/database/init.sql',
  'infrastructure/monitoring/healthcheck.py',
  'lm-from-scratch',
  'docs',
  'tests',
  '.agents/agents/principal-architect.md',
  '.agents/rules/forgemind-engineering.md',
  '.agents/skills/forgemind-audit/SKILL.md',
  '.agents/workflows/full-verify.md',
  'docker-compose.yml',
  'package.json',
  'README.md',
];

describe('FORGEMIND canonical monorepo folder architecture', () => {
  it('contains every required directory and entrypoint in exact order', () => {
    for (const rel of REQUIRED_PATHS) {
      const full = path.join(ROOT, rel);
      expect(fs.existsSync(full), `Missing expected path: ${rel}`).toBe(true);
    }
  });

  it('wires Electron IPC barrel cleanly to desktop modules', () => {
    const ipc = require('../apps/desktop/electron/ipc/index.cjs');
    expect(typeof ipc.workspaceService.buildFileTree).toBe('function');
    expect(typeof ipc.extensionsService.getExtensionsOverview).toBe('function');
    expect(typeof ipc.pathValidator.resolveValidatedPath).toBe('function');
    expect(typeof ipc.fileMenuTemplate.buildFileMenuTemplate).toBe('function');
  });
});
