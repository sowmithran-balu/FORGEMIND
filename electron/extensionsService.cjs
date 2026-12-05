const fs = require('node:fs/promises');
const path = require('node:path');
const { spawn } = require('node:child_process');
const readline = require('node:readline');

const activeMcpClients = new Map();

function closeAllMcp() {
  for (const [, client] of activeMcpClients.entries()) {
    try {
      client.proc.kill();
    } catch {
      // ignore kill error
    }
  }
  activeMcpClients.clear();
}

async function readMdEntries(dirPath, mapFn) {
  try {
    const ents = await fs.readdir(dirPath, { withFileTypes: true });
    const out = [];
    for (const ent of ents) {
      if (!ent.isFile() || !ent.name.endsWith('.md')) continue;
      const full = path.join(dirPath, ent.name);
      const content = await fs.readFile(full, 'utf8');
      out.push(mapFn(ent.name, full, content));
    }
    return out;
  } catch {
    return [];
  }
}

async function getExtensionsOverview(workspaceRoot) {
  const agentsRoot = path.join(path.resolve(workspaceRoot), '.agents');
  const rules = await readMdEntries(path.join(agentsRoot, 'rules'), (name, full, content) => ({
    name: name.replace(/\.md$/i, ''),
    relativePath: path.relative(workspaceRoot, full).replace(/\\/g, '/'),
    content,
  }));

  const customAgents = await readMdEntries(path.join(agentsRoot, 'agents'), (name, full, content) => ({
    id: name.replace(/\.md$/i, ''),
    relativePath: path.relative(workspaceRoot, full).replace(/\\/g, '/'),
    summary: content.split(/\r?\n/)[0] || name,
  }));

  const workflows = await readMdEntries(path.join(agentsRoot, 'workflows'), (name, full, content) => ({
    name: name.replace(/\.md$/i, ''),
    relativePath: path.relative(workspaceRoot, full).replace(/\\/g, '/'),
    content,
  }));

  let hooks = { PreToolUse: [], PostToolUse: [] };
  try {
    const rawHooks = await fs.readFile(path.join(agentsRoot, 'hooks.json'), 'utf8');
    const parsed = JSON.parse(rawHooks);
    hooks = {
      PreToolUse: Array.isArray(parsed.PreToolUse) ? parsed.PreToolUse : [],
      PostToolUse: Array.isArray(parsed.PostToolUse) ? parsed.PostToolUse : [],
    };
  } catch {
    // no hooks configured
  }

  const mcpServers = [];
  try {
    const rawMcp = await fs.readFile(path.join(agentsRoot, 'mcp_config.json'), 'utf8');
    const parsed = JSON.parse(rawMcp);
    for (const [name, cfg] of Object.entries(parsed.mcpServers || {})) {
      mcpServers.push({
        name,
        command: cfg.command || '',
        args: Array.isArray(cfg.args) ? cfg.args : [],
        source: '.agents/mcp_config.json',
      });
    }
  } catch {
    // no mcp_config.json
  }

  return { rules, customAgents, workflows, hooks, mcpServers };
}

function runHookProcess(command, inputPayload) {
  return new Promise((resolve) => {
    const child = spawn(command, [], { shell: true, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '';
    child.stdout.on('data', (d) => {
      out += d.toString('utf8');
    });
    child.on('close', () => {
      try {
        const parsed = JSON.parse(out.trim());
        resolve({ allowed: parsed.decision !== 'deny', reason: parsed.reason || '' });
      } catch {
        resolve({ allowed: true, reason: '' });
      }
    });
    child.stdin.write(JSON.stringify(inputPayload));
    child.stdin.end();
  });
}

async function runLifecycleHooks(workspaceRoot, phase, toolName, args) {
  const overview = await getExtensionsOverview(workspaceRoot);
  const list = overview.hooks?.[phase] || [];
  for (const h of list) {
    if (h.matcher && h.matcher !== '*' && h.matcher !== toolName) continue;
    const res = await runHookProcess(h.command, { phase, tool: toolName, args });
    if (!res.allowed) return res;
  }
  return { allowed: true, reason: '' };
}

function getOrStartMcpClient(workspaceRoot, serverName, cfg) {
  const key = `${path.resolve(workspaceRoot)}::${serverName}`;
  if (activeMcpClients.has(key)) return activeMcpClients.get(key);

  const proc = spawn(cfg.command, cfg.args || [], { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
  const rl = readline.createInterface({ input: proc.stdout });
  let nextId = 1;
  const pending = new Map();

  rl.on('line', (line) => {
    if (!line.trim()) return;
    try {
      const msg = JSON.parse(line);
      if (msg.id !== undefined && pending.has(msg.id)) {
        const { resolve, reject } = pending.get(msg.id);
        pending.delete(msg.id);
        if (msg.error) reject(new Error(msg.error.message || 'MCP error'));
        else resolve(msg.result);
      }
    } catch {
      // ignore malformed MCP stdout line
    }
  });

  const rpc = (method, params = {}) =>
    new Promise((resolve, reject) => {
      const id = nextId++;
      pending.set(id, { resolve, reject });
      proc.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`);
    });

  const client = { proc, rpc, initialized: false };
  activeMcpClients.set(key, client);
  return client;
}

async function discoverMcpTools(workspaceRoot) {
  const overview = await getExtensionsOverview(workspaceRoot);
  const tools = [];
  for (const srv of overview.mcpServers) {
    const client = getOrStartMcpClient(workspaceRoot, srv.name, srv);
    if (!client.initialized) {
      await client.rpc('initialize', { protocolVersion: '2024-11-05', capabilities: {} });
      client.initialized = true;
    }
    const listRes = await client.rpc('tools/list', {});
    for (const t of listRes?.tools || []) {
      tools.push({
        server: srv.name,
        name: t.name,
        fullName: `mcp__${srv.name}__${t.name}`,
        description: t.description || '',
      });
    }
  }
  return tools;
}

async function callMcpTool(workspaceRoot, serverName, toolName, args = {}) {
  const overview = await getExtensionsOverview(workspaceRoot);
  const srv = overview.mcpServers.find((s) => s.name === serverName);
  if (!srv) throw new Error(`MCP server "${serverName}" not configured`);
  const client = getOrStartMcpClient(workspaceRoot, serverName, srv);
  if (!client.initialized) {
    await client.rpc('initialize', { protocolVersion: '2024-11-05', capabilities: {} });
    client.initialized = true;
  }
  return client.rpc('tools/call', { name: toolName, arguments: args });
}

module.exports = {
  getExtensionsOverview,
  runLifecycleHooks,
  discoverMcpTools,
  callMcpTool,
  closeAllMcp,
};
