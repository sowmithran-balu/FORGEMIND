import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
// eslint-disable-next-line @typescript-eslint/no-require-imports
const ws = require('../electron/workspaceService.cjs');
// eslint-disable-next-line @typescript-eslint/no-require-imports
const lsp = require('../electron/lspManager.cjs');

describe('FORGEMIND IDE Core services', () => {
  let tmpRoot = '';

  beforeAll(() => {
    tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'forgemind-test-'));
    fs.mkdirSync(path.join(tmpRoot, 'src'), { recursive: true });
    fs.writeFileSync(path.join(tmpRoot, 'src', 'index.ts'), 'export const hello = "forgemind";\n', 'utf8');
    fs.writeFileSync(path.join(tmpRoot, '.env'), 'TEST_PORT=3000\n', 'utf8');
    fs.writeFileSync(
      path.join(tmpRoot, 'package.json'),
      JSON.stringify({ name: 'sample', version: '1.0.0', dependencies: { react: '^19.0.0' } }),
      'utf8'
    );
    fs.writeFileSync(path.join(tmpRoot, 'broken.json'), '{ invalid json', 'utf8');
  });

  afterAll(() => {
    if (tmpRoot && fs.existsSync(tmpRoot)) {
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    }
  });

  it('prevents path traversal outside workspace root', () => {
    expect(() => ws.resolveSafePath(tmpRoot, '../outside.txt')).toThrow(/escapes workspace boundary/i);
    const valid = ws.resolveSafePath(tmpRoot, 'src/index.ts');
    expect(valid).toBe(path.join(tmpRoot, 'src', 'index.ts'));
  });

  it('creates new projects on disk safely', async () => {
    const parent = fs.mkdtempSync(path.join(os.tmpdir(), 'forgemind-proj-'));
    try {
      const created = await ws.createProjectOnDisk(parent, 'demo-app', 'node-ts');
      expect(fs.existsSync(path.join(created.rootPath, 'package.json'))).toBe(true);
      expect(fs.existsSync(path.join(created.rootPath, 'tsconfig.json'))).toBe(true);
      expect(fs.existsSync(path.join(created.rootPath, 'src', 'index.ts'))).toBe(true);
    } finally {
      fs.rmSync(parent, { recursive: true, force: true });
    }
  });

  it('builds a sorted file tree', async () => {
    const tree = await ws.buildFileTree(tmpRoot);
    expect(tree[0].name).toBe('src');
    expect(tree[0].type).toBe('directory');
    expect(tree[0].children[0].name).toBe('index.ts');
  });

  it('reads, writes, renames, and deletes workspace files safely', async () => {
    await ws.writeWorkspaceFile(tmpRoot, 'src/notes.md', '# Forge\n');
    const res = await ws.readWorkspaceFile(tmpRoot, 'src/notes.md');
    expect(res.content).toBe('# Forge\n');
    expect(res.binary).toBe(false);

    const renamed = await ws.renameWorkspaceEntry(tmpRoot, 'src/notes.md', 'notes2.md');
    expect(renamed.relativePath).toBe('src/notes2.md');

    await ws.deleteWorkspaceEntry(tmpRoot, 'src/notes2.md');
    expect(fs.existsSync(path.join(tmpRoot, 'src', 'notes2.md'))).toBe(false);
  });

  it('searches workspace file names and contents', async () => {
    const matches = await ws.searchWorkspaceFiles(tmpRoot, 'forgemind');
    expect(matches.some((m: { relativePath: string }) => m.relativePath === 'src/index.ts')).toBe(true);
  });

  it('detects project configuration files and frameworks', async () => {
    const cfg = await ws.detectProjectConfig(tmpRoot);
    expect(cfg.projectTypes).toContain('Node.js');
    expect(cfg.frameworks).toContain('React');
    expect(cfg.configFiles).toContain('package.json');
  });

  it('parses tsc diagnostics and flags malformed JSON files', async () => {
    const parsed = ws.parseTscDiagnostics(
      tmpRoot,
      `src/index.ts(4,12): error TS2322: Type 'number' is not assignable to type 'string'.\n`
    );
    expect(parsed).toHaveLength(1);
    expect(parsed[0].code).toBe('TS2322');

    const diags = await ws.collectWorkspaceDiagnostics(tmpRoot);
    expect(diags.some((d: { relativePath: string; code: string }) => d.relativePath === 'broken.json' && d.code === 'JSON_PARSE')).toBe(true);
  });

  it('parses git porcelain v1 branch and file changes', () => {
    const parsed = ws.parseGitStatusOutput('## main...origin/main [ahead 2]\n M src/App.tsx\n?? new.ts\n');
    expect(parsed.branch).toBe('main');
    expect(parsed.ahead).toBe(2);
    expect(parsed.files).toHaveLength(2);
    expect(parsed.files[1].untracked).toBe(true);
  });

  it('computes workspace intelligence metrics and flags unprotected .env', async () => {
    const intel = await ws.getWorkspaceIntelligence(tmpRoot);
    expect(intel.totalFiles).toBeGreaterThanOrEqual(3);
    const audit = await ws.runSecurityAudit(tmpRoot);
    expect(audit.envFiles).toContain('.env');
    expect(audit.findings.some((f: { file: string }) => f.file === '.env')).toBe(true);
  });

  it('encodes and parses JSON-RPC 2.0 LSP Content-Length frames', () => {
    const received: unknown[] = [];
    const parser = new lsp.LspStreamParser((msg: unknown) => received.push(msg));
    const frame1 = lsp.encodeLspMessage({ jsonrpc: '2.0', id: 1, method: 'initialize' });
    const frame2 = lsp.encodeLspMessage({ jsonrpc: '2.0', method: 'initialized', params: {} });
    const combined = Buffer.from(frame1 + frame2, 'utf8');
    // Push in split chunks to test framing resilience
    parser.push(combined.subarray(0, 18));
    parser.push(combined.subarray(18));
    expect(received).toHaveLength(2);
  });
});
