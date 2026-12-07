import { createRequire } from 'node:module';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

const require = createRequire(import.meta.url);
const ext = require('../electron/extensionsService.cjs');

const tempDirs: string[] = [];

async function makeTempWorkspace() {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'forgemind-ext-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  ext.closeAllMcp();
  await new Promise((r) => setTimeout(r, 60));
  while (tempDirs.length) {
    const dir = tempDirs.pop()!;
    await fs.rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }).catch(() => {});
  }
});

describe('extensionsService (Rules, Hooks, and MCP Stdio)', () => {
  it('loads workspace .agents/rules/*.md and .agents/agents/*.md', async () => {
    const dir = await makeTempWorkspace();
    await fs.mkdir(path.join(dir, '.agents', 'rules'), { recursive: true });
    await fs.mkdir(path.join(dir, '.agents', 'agents'), { recursive: true });
    await fs.writeFile(path.join(dir, '.agents', 'rules', 'strict.md'), 'Always verify with tests.', 'utf8');
    await fs.writeFile(path.join(dir, '.agents', 'agents', 'auditor.md'), '# Security Auditor\nCheck auth.', 'utf8');

    const overview = await ext.getExtensionsOverview(dir);
    expect(overview.rules).toHaveLength(1);
    expect(overview.rules[0].content).toContain('Always verify');
    expect(overview.customAgents).toHaveLength(1);
    expect(overview.customAgents[0].id).toBe('auditor');
  });

  it('executes deterministic PreToolUse hooks and blocks denied calls', async () => {
    const dir = await makeTempWorkspace();
    await fs.mkdir(path.join(dir, '.agents'), { recursive: true });
    const hookScript = path.join(dir, 'block_rm.cjs');
    await fs.writeFile(
      hookScript,
      `let buf=''; process.stdin.on('data', d => buf += d); process.stdin.on('end', () => {
        const p = JSON.parse(buf);
        if (p.args && p.args.command === 'rm') {
          console.log(JSON.stringify({ decision: 'deny', reason: 'rm blocked by PreToolUse hook' }));
        } else {
          console.log(JSON.stringify({ decision: 'allow' }));
        }
      });`,
      'utf8'
    );
    await fs.writeFile(
      path.join(dir, '.agents', 'hooks.json'),
      JSON.stringify({
        PreToolUse: [{ matcher: 'run_command', command: `"${process.execPath}" "${hookScript}"` }],
        PostToolUse: [],
      }),
      'utf8'
    );

    const blocked = await ext.runLifecycleHooks(dir, 'PreToolUse', 'run_command', { command: 'rm' });
    expect(blocked.allowed).toBe(false);
    expect(blocked.reason).toContain('blocked by PreToolUse');

    const allowed = await ext.runLifecycleHooks(dir, 'PreToolUse', 'run_command', { command: 'pytest' });
    expect(allowed.allowed).toBe(true);
  });

  it('discovers and calls tools over real stdio JSON-RPC MCP server', async () => {
    const dir = await makeTempWorkspace();
    await fs.mkdir(path.join(dir, '.agents'), { recursive: true });
    const mcpServerScript = path.join(dir, 'echo_mcp.cjs');
    await fs.writeFile(
      mcpServerScript,
      `const rl = require('node:readline').createInterface({ input: process.stdin });
      rl.on('line', (line) => {
        if (!line.trim()) return;
        const msg = JSON.parse(line);
        if (msg.method === 'initialize') {
          process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: msg.id, result: { protocolVersion: '2024-11-05', capabilities: {} } }) + '\\n');
        } else if (msg.method === 'tools/list') {
          process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: msg.id, result: { tools: [{ name: 'ping', description: 'Return pong' }] } }) + '\\n');
        } else if (msg.method === 'tools/call') {
          process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: msg.id, result: { pong: msg.params.arguments.msg } }) + '\\n');
        }
      });`,
      'utf8'
    );
    await fs.writeFile(
      path.join(dir, '.agents', 'mcp_config.json'),
      JSON.stringify({
        mcpServers: {
          demo: { command: process.execPath, args: [mcpServerScript] },
        },
      }),
      'utf8'
    );

    const tools = await ext.discoverMcpTools(dir);
    expect(tools.some((t: { fullName: string }) => t.fullName === 'mcp__demo__ping')).toBe(true);

    const res = await ext.callMcpTool(dir, 'demo', 'ping', { msg: 'forgemind' });
    expect(res).toEqual({ pong: 'forgemind' });
  });

  it('discovers workspace skills and plugin bundles with bundled MCP servers', async () => {
    const dir = await makeTempWorkspace();
    await fs.mkdir(path.join(dir, '.agents', 'skills', 'demo-skill'), { recursive: true });
    await fs.writeFile(
      path.join(dir, '.agents', 'skills', 'demo-skill', 'SKILL.md'),
      '---\nname: demo-skill\ndescription: Verify workspace skill loading\n---\n# Demo\n',
      'utf8'
    );

    const pluginDir = path.join(dir, '.agents', 'plugins', 'demo-pack');
    await fs.mkdir(path.join(pluginDir, 'skills', 'pack-skill'), { recursive: true });
    await fs.writeFile(
      path.join(pluginDir, 'plugin.json'),
      JSON.stringify({ name: 'demo-pack', version: '1.2.0', description: 'Bundled pack' }),
      'utf8'
    );
    await fs.writeFile(
      path.join(pluginDir, 'skills', 'pack-skill', 'SKILL.md'),
      '---\nname: pack-skill\ndescription: Skill from plugin\n---\n',
      'utf8'
    );
    await fs.writeFile(
      path.join(pluginDir, 'mcp_config.json'),
      JSON.stringify({ mcpServers: { bundled: { command: 'node', args: ['-v'] } } }),
      'utf8'
    );

    const overview = await ext.getExtensionsOverview(dir, { includeGlobal: false });
    expect(overview.skills.map((s: { name: string }) => s.name)).toContain('demo-skill');
    expect(overview.skills.map((s: { name: string }) => s.name)).toContain('pack-skill');
    expect(overview.plugins).toHaveLength(1);
    expect(overview.plugins[0].name).toBe('demo-pack');
    expect(overview.mcpServers.map((m: { name: string }) => m.name)).toContain('bundled');
  });
});
