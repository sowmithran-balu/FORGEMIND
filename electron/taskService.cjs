const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');

function stripJsonCommentsAndTrailingCommas(raw) {
  let out = '';
  let inString = false;
  let escaped = false;
  for (let i = 0; i < raw.length; i += 1) {
    const ch = raw[i];
    const next = raw[i + 1];
    if (inString) {
      out += ch;
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }
    if (ch === '"') {
      inString = true;
      out += ch;
      continue;
    }
    if (ch === '/' && next === '/') {
      while (i < raw.length && raw[i] !== '\n') i += 1;
      out += '\n';
      continue;
    }
    if (ch === '/' && next === '*') {
      i += 2;
      while (i < raw.length && !(raw[i] === '*' && raw[i + 1] === '/')) i += 1;
      i += 1;
      continue;
    }
    out += ch;
  }
  return out.replace(/,\s*([}\]])/g, '$1');
}

function readJsonSafe(filePath) {
  try {
    if (!fs.existsSync(filePath)) return null;
    const raw = fs.readFileSync(filePath, 'utf8');
    return JSON.parse(stripJsonCommentsAndTrailingCommas(raw));
  } catch {
    return null;
  }
}

function normalizeTaskGroup(group) {
  if (!group) return { kind: null, isDefault: false };
  if (typeof group === 'string') {
    return { kind: group, isDefault: false };
  }
  if (typeof group === 'object') {
    return {
      kind: typeof group.kind === 'string' ? group.kind : null,
      isDefault: Boolean(group.isDefault),
    };
  }
  return { kind: null, isDefault: false };
}

function parseTasksFromWorkspace(rootPath) {
  const cleanRoot = path.resolve(rootPath || process.cwd());
  const tasks = [];
  const seenLabels = new Set();

  const candidateTaskFiles = [
    path.join(cleanRoot, '.forgemind', 'tasks.json'),
    path.join(cleanRoot, '.vscode', 'tasks.json'),
  ];

  for (const tf of candidateTaskFiles) {
    const parsed = readJsonSafe(tf);
    if (parsed && Array.isArray(parsed.tasks)) {
      for (const t of parsed.tasks) {
        if (!t || typeof t !== 'object') continue;
        const label = String(t.label || t.taskName || t.command || '').trim();
        if (!label || seenLabels.has(label)) continue;
        seenLabels.add(label);
        const grp = normalizeTaskGroup(t.group);
        tasks.push({
          id: `cfg:${label}`,
          label,
          type: String(t.type || 'shell'),
          command: String(t.command || ''),
          args: Array.isArray(t.args) ? t.args.map(String) : [],
          cwd: t.options?.cwd ? path.resolve(cleanRoot, String(t.options.cwd)) : cleanRoot,
          groupKind: grp.kind,
          isDefaultBuild: grp.kind === 'build' && (grp.isDefault || parsed.tasks.length === 1),
          problemMatcher: typeof t.problemMatcher === 'string'
            ? t.problemMatcher
            : Array.isArray(t.problemMatcher) && t.problemMatcher[0]
              ? String(t.problemMatcher[0])
              : '$tsc',
          detail: t.detail ? String(t.detail) : `${path.relative(cleanRoot, tf).replace(/\\/g, '/')}`,
          source: 'tasks.json',
        });
      }
    }
  }

  const pkgPath = path.join(cleanRoot, 'package.json');
  const pkg = readJsonSafe(pkgPath);
  if (pkg && pkg.scripts && typeof pkg.scripts === 'object') {
    for (const [scriptName, scriptCmd] of Object.entries(pkg.scripts)) {
      const label = `npm: ${scriptName}`;
      if (seenLabels.has(label)) continue;
      seenLabels.add(label);
      const isBuildHint = scriptName === 'build';
      tasks.push({
        id: `npm:${scriptName}`,
        label,
        type: 'npm',
        command: process.platform === 'win32' ? 'npm.cmd' : 'npm',
        args: ['run', scriptName],
        cwd: cleanRoot,
        groupKind: isBuildHint ? 'build' : scriptName === 'test' ? 'test' : null,
        isDefaultBuild: false,
        problemMatcher: scriptName.includes('lint') ? '$eslint-compact' : '$tsc',
        detail: String(scriptCmd),
        source: 'package.json',
      });
    }
  }

  const makefileCandidates = ['Makefile', 'makefile'];
  for (const mf of makefileCandidates) {
    const mfPath = path.join(cleanRoot, mf);
    if (!fs.existsSync(mfPath)) continue;
    try {
      const content = fs.readFileSync(mfPath, 'utf8');
      const lines = content.split(/\r?\n/);
      for (const line of lines) {
        const m = line.match(/^([A-Za-z0-9_.-]+)\s*:(?!=)/);
        if (!m) continue;
        const target = m[1];
        if (target.startsWith('.')) continue;
        const label = `make: ${target}`;
        if (seenLabels.has(label)) continue;
        seenLabels.add(label);
        tasks.push({
          id: `make:${target}`,
          label,
          type: 'shell',
          command: 'make',
          args: [target],
          cwd: cleanRoot,
          groupKind: target === 'build' || target === 'all' ? 'build' : target === 'test' ? 'test' : null,
          isDefaultBuild: false,
          problemMatcher: '$tsc',
          detail: `Makefile target: ${target}`,
          source: 'Makefile',
        });
      }
    } catch {
      // ignore Makefile read errors
    }
    break;
  }

  return tasks;
}

function ensureTasksJsonTemplate(rootPath) {
  const cleanRoot = path.resolve(rootPath || process.cwd());
  const dir = path.join(cleanRoot, '.forgemind');
  const filePath = path.join(dir, 'tasks.json');
  if (!fs.existsSync(filePath)) {
    fs.mkdirSync(dir, { recursive: true });
    const template = {
      version: '2.0.0',
      tasks: [
        {
          label: 'build',
          type: 'shell',
          command: 'npm run build',
          group: { kind: 'build', isDefault: true },
          problemMatcher: '$tsc',
        },
        {
          label: 'test',
          type: 'shell',
          command: 'npm test',
          group: 'test',
          problemMatcher: [],
        },
      ],
    };
    fs.writeFileSync(filePath, `${JSON.stringify(template, null, 2)}\n`, 'utf8');
  }
  return filePath;
}

function setDefaultBuildTask(rootPath, task) {
  const cleanRoot = path.resolve(rootPath || process.cwd());
  const dir = path.join(cleanRoot, '.forgemind');
  const filePath = path.join(dir, 'tasks.json');
  fs.mkdirSync(dir, { recursive: true });
  const existing = readJsonSafe(filePath);
  const doc = existing && typeof existing === 'object' ? existing : { version: '2.0.0', tasks: [] };
  if (!Array.isArray(doc.tasks)) doc.tasks = [];

  for (const item of doc.tasks) {
    if (item && typeof item === 'object') {
      const grp = normalizeTaskGroup(item.group);
      if (grp.kind === 'build' && grp.isDefault) {
        item.group = 'build';
      }
    }
  }

  const targetLabel = String(task.label || 'build');
  const found = doc.tasks.find((t) => t && t.label === targetLabel);
  if (found) {
    found.group = { kind: 'build', isDefault: true };
  } else {
    doc.tasks.unshift({
      label: targetLabel,
      type: task.type || 'shell',
      command: task.args?.length ? `${task.command} ${task.args.join(' ')}` : task.command,
      group: { kind: 'build', isDefault: true },
      problemMatcher: task.problemMatcher || '$tsc',
    });
  }

  fs.writeFileSync(filePath, `${JSON.stringify(doc, null, 2)}\n`, 'utf8');
  return filePath;
}

function parseProblemMatcherOutput(text, rootPath) {
  const cleanRoot = path.resolve(rootPath || process.cwd());
  const problems = [];
  const lines = String(text || '').split(/\r?\n/);

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;

    // $tsc Windows/standard format: src/file.ts(12,5): error TS2304: Cannot find name 'foo'.
    let m = line.match(/^(.+?)\((\d+),(\d+)\):\s+(error|warning|info)\s+([A-Z]+\d+):\s+(.+)$/);
    if (m) {
      const filePart = path.isAbsolute(m[1]) ? m[1] : path.resolve(cleanRoot, m[1]);
      problems.push({
        filePath: filePart,
        relativePath: path.relative(cleanRoot, filePart).replace(/\\/g, '/'),
        line: Number(m[2]),
        column: Number(m[3]),
        severity: m[4],
        code: m[5],
        message: m[6],
        source: 'tsc',
      });
      continue;
    }

    // $tsc POSIX format: src/file.ts:12:5 - error TS2304: Cannot find name 'foo'.
    m = line.match(/^(.+?):(\d+):(\d+)\s+-\s+(error|warning)\s+([A-Z]+\d+):\s+(.+)$/);
    if (m) {
      const filePart = path.isAbsolute(m[1]) ? m[1] : path.resolve(cleanRoot, m[1]);
      problems.push({
        filePath: filePart,
        relativePath: path.relative(cleanRoot, filePart).replace(/\\/g, '/'),
        line: Number(m[2]),
        column: Number(m[3]),
        severity: m[4],
        code: m[5],
        message: m[6],
        source: 'tsc',
      });
      continue;
    }

    // $eslint-compact: src/file.ts: line 12, col 5, Error - Unused var (no-unused-vars)
    m = line.match(/^(.+?):\s+line\s+(\d+),\s+col\s+(\d+),\s+(Error|Warning)\s+-\s+(.+)$/i);
    if (m) {
      const filePart = path.isAbsolute(m[1]) ? m[1] : path.resolve(cleanRoot, m[1]);
      problems.push({
        filePath: filePart,
        relativePath: path.relative(cleanRoot, filePart).replace(/\\/g, '/'),
        line: Number(m[2]),
        column: Number(m[3]),
        severity: m[4].toLowerCase() === 'error' ? 'error' : 'warning',
        code: 'eslint',
        message: m[5],
        source: 'eslint',
      });
    }
  }

  return problems;
}

function killProcessTree(pid) {
  return new Promise((resolve) => {
    const numPid = Number(pid);
    if (!numPid || Number.isNaN(numPid)) {
      resolve(false);
      return;
    }
    if (process.platform === 'win32') {
      const killer = spawn('taskkill', ['/pid', String(numPid), '/T', '/F'], {
        windowsHide: true,
        stdio: 'ignore',
      });
      killer.on('close', (code) => resolve(code === 0));
      killer.on('error', () => resolve(false));
      return;
    }
    try {
      process.kill(-numPid, 'SIGTERM');
      setTimeout(() => {
        try {
          process.kill(-numPid, 'SIGKILL');
        } catch {
          // already terminated
        }
        resolve(true);
      }, 250);
    } catch {
      try {
        process.kill(numPid, 'SIGKILL');
        resolve(true);
      } catch {
        resolve(false);
      }
    }
  });
}

module.exports = {
  parseTasksFromWorkspace,
  ensureTasksJsonTemplate,
  setDefaultBuildTask,
  parseProblemMatcherOutput,
  killProcessTree,
  stripJsonCommentsAndTrailingCommas,
};
