const fs = require('node:fs/promises');
const os = require('node:os');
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

async function readJsonSafe(filePath) {
  try {
    return JSON.parse(await fs.readFile(filePath, 'utf8'));
  } catch {
    return null;
  }
}

async function discoverSkillsInDir(skillsDir, baseRoot, scope = 'workspace') {
  try {
    const ents = await fs.readdir(skillsDir, { withFileTypes: true });
    const out = [];
    for (const ent of ents) {
      if (!ent.isDirectory()) continue;
      const skillFile = path.join(skillsDir, ent.name, 'SKILL.md');
      try {
        const content = await fs.readFile(skillFile, 'utf8');
        const descMatch = content.match(/^description:\s*(.+)$/m);
        out.push({
          name: ent.name,
          scope,
          relativePath: path.relative(baseRoot, skillFile).replace(/\\/g, '/'),
          description: descMatch ? descMatch[1].trim() : ent.name,
          content,
        });
      } catch {
        // skip directories without SKILL.md
      }
    }
    return out;
  } catch {
    return [];
  }
}

async function collectMcpFromFile(mcpFile, sourceLabel, mcpServers) {
  const parsed = await readJsonSafe(mcpFile);
  if (!parsed || typeof parsed !== 'object') return;
  for (const [name, cfg] of Object.entries(parsed.mcpServers || {})) {
    if (mcpServers.some((m) => m.name === name)) continue;
    mcpServers.push({
      name,
      command: cfg.command || '',
      args: Array.isArray(cfg.args) ? cfg.args : [],
      source: sourceLabel,
    });
  }
}

async function discoverPluginsInDir(pluginsDir, baseRoot, scope = 'workspace') {
  try {
    const ents = await fs.readdir(pluginsDir, { withFileTypes: true });
    const out = [];
    for (const ent of ents) {
      if (!ent.isDirectory()) continue;
      const pluginDir = path.join(pluginsDir, ent.name);
      const manifest = await readJsonSafe(path.join(pluginDir, 'plugin.json'));
      if (!manifest) continue;
      const bundledSkills = await discoverSkillsInDir(path.join(pluginDir, 'skills'), baseRoot, scope);
      const bundledMcp = [];
      await collectMcpFromFile(path.join(pluginDir, 'mcp_config.json'), `${scope}-plugin:${ent.name}`, bundledMcp);
      out.push({
        name: manifest.name || ent.name,
        dir: ent.name,
        version: manifest.version || '0.0.0',
        description: manifest.description || '',
        scope,
        relativePath: path.relative(baseRoot, pluginDir).replace(/\\/g, '/'),
        skills: bundledSkills,
        mcpServers: bundledMcp,
      });
    }
    return out;
  } catch {
    return [];
  }
}

async function getExtensionsOverview(workspaceRoot, options = {}) {
  const includeGlobal = options.includeGlobal !== false;
  const resolvedRoot = path.resolve(workspaceRoot);
  const agentsRoot = path.join(resolvedRoot, '.agents');
  const rules = await readMdEntries(path.join(agentsRoot, 'rules'), (name, full, content) => ({
    name: name.replace(/\.md$/i, ''),
    relativePath: path.relative(resolvedRoot, full).replace(/\\/g, '/'),
    content,
  }));

  const customAgents = await readMdEntries(path.join(agentsRoot, 'agents'), (name, full, content) => ({
    id: name.replace(/\.md$/i, ''),
    relativePath: path.relative(resolvedRoot, full).replace(/\\/g, '/'),
    summary: content.split(/\r?\n/)[0] || name,
  }));

  const workflows = await readMdEntries(path.join(agentsRoot, 'workflows'), (name, full, content) => ({
    name: name.replace(/\.md$/i, ''),
    relativePath: path.relative(resolvedRoot, full).replace(/\\/g, '/'),
    content,
  }));

  const skills = await discoverSkillsInDir(path.join(agentsRoot, 'skills'), resolvedRoot, 'workspace');
  const plugins = await discoverPluginsInDir(path.join(agentsRoot, 'plugins'), resolvedRoot, 'workspace');

  if (includeGlobal) {
    const geminiConfig = path.join(os.homedir(), '.gemini', 'config');
    const geminiAgy = path.join(os.homedir(), '.gemini', 'antigravity');
    for (const globalSkillsRoot of [path.join(geminiConfig, 'skills'), path.join(geminiAgy, 'skills')]) {
      const found = await discoverSkillsInDir(globalSkillsRoot, path.dirname(globalSkillsRoot), 'global');
      for (const sk of found) {
        if (!skills.some((existing) => existing.name === sk.name)) skills.push(sk);
      }
    }
    const globalPlugins = await discoverPluginsInDir(path.join(geminiConfig, 'plugins'), geminiConfig, 'global');
    for (const gp of globalPlugins) {
      if (!plugins.some((existing) => existing.dir === gp.dir)) plugins.push(gp);
    }
  }

  let hooks = { PreToolUse: [], PostToolUse: [] };
  const parsedHooks = await readJsonSafe(path.join(agentsRoot, 'hooks.json'));
  if (parsedHooks) {
    hooks = {
      PreToolUse: Array.isArray(parsedHooks.PreToolUse) ? parsedHooks.PreToolUse : [],
      PostToolUse: Array.isArray(parsedHooks.PostToolUse) ? parsedHooks.PostToolUse : [],
    };
  }

  const mcpServers = [];
  await collectMcpFromFile(path.join(agentsRoot, 'mcp_config.json'), '.agents/mcp_config.json', mcpServers);
  for (const pl of plugins) {
    for (const sk of pl.skills || []) {
      if (!skills.some((existing) => existing.name === sk.name)) skills.push(sk);
    }
    for (const srv of pl.mcpServers || []) {
      if (!mcpServers.some((existing) => existing.name === srv.name)) mcpServers.push(srv);
    }
  }

  return { rules, customAgents, workflows, skills, plugins, hooks, mcpServers };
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
    if (!srv.command) continue;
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
  discoverSkillsInDir,
  discoverPluginsInDir,
  getExtensionsOverview,
  runLifecycleHooks,
  discoverMcpTools,
  callMcpTool,
  closeAllMcp,
};
