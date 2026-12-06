const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const { execFile, spawn } = require('node:child_process');
const { parseUnifiedDiffHunks, computeBufferDiffHunks } = require('./gitDiffUtils.cjs');
const pv = require('./pathValidator.cjs');

const IMAGE_EXTENSIONS = new Map([
  ['.png', 'image/png'],
  ['.jpg', 'image/jpeg'],
  ['.jpeg', 'image/jpeg'],
  ['.gif', 'image/gif'],
  ['.webp', 'image/webp'],
  ['.svg', 'image/svg+xml'],
  ['.ico', 'image/x-icon'],
  ['.bmp', 'image/bmp'],
]);
const LARGE_FILE_BYTES = 50 * 1024 * 1024;

const IGNORED_DIRS = new Set([
  'node_modules',
  '.git',
  'dist',
  'build',
  '.venv',
  '__pycache__',
  '.vite',
  '.pytest_cache',
  '.mypy_cache',
  '.ruff_cache',
  '.forgemind',
  '.mplconfig',
]);
const ALLOWED_COMMANDS = new Set(['git', 'npm', 'npx', 'node', 'python', 'python3', 'pytest', 'pip']);

function resolveSafePath(workspaceRoot, targetPath) {
  const root = path.resolve(workspaceRoot);
  const raw = String(targetPath || '.');
  if (pv.hasRawTraversal(raw)) {
    throw new Error(`Security block: path "${targetPath}" escapes workspace boundary.`);
  }
  const cleaned = raw.replace(/\\/g, '/').replace(/^\/+/, '');
  const resolved = path.isAbsolute(raw)
    ? path.resolve(raw)
    : path.resolve(root, cleaned);
  const roots = [root, ...pv.getGrantedRoots()];
  const matchedRoot = roots.find((r) => pv.isWithinRoot(resolved, r));
  if (!matchedRoot) {
    throw new Error(`Security block: path "${targetPath}" escapes workspace boundary.`);
  }
  pv.resolveValidatedPath(resolved, roots);
  return resolved;
}

async function createProjectOnDisk(parentDir, projectName, template = 'node-ts') {
  const cleanName = String(projectName || '').trim().replace(/[^A-Za-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '');
  if (!cleanName) throw new Error('Invalid project name');
  const parent = path.resolve(parentDir);
  await fsp.mkdir(parent, { recursive: true });
  const rootPath = resolveSafePath(parent, cleanName);
  await fsp.mkdir(rootPath, { recursive: true });

  if (template === 'node-ts') {
    await fsp.mkdir(path.join(rootPath, 'src'), { recursive: true });
    await fsp.writeFile(
      path.join(rootPath, 'package.json'),
      JSON.stringify({ name: cleanName.toLowerCase(), version: '0.1.0', type: 'module', scripts: { dev: 'tsx src/index.ts' } }, null, 2),
      'utf8'
    );
    await fsp.writeFile(
      path.join(rootPath, 'tsconfig.json'),
      JSON.stringify({ compilerOptions: { target: 'ES2022', module: 'ESNext', strict: true } }, null, 2),
      'utf8'
    );
    await fsp.writeFile(
      path.join(rootPath, 'src', 'index.ts'),
      `export const project = "${cleanName}";\nconsole.log("Ready:", project);\n`,
      'utf8'
    );
  } else if (template === 'python') {
    await fsp.writeFile(path.join(rootPath, 'requirements.txt'), '', 'utf8');
    await fsp.writeFile(path.join(rootPath, 'main.py'), `print("${cleanName} ready")\n`, 'utf8');
  }
  return { rootPath, name: cleanName };
}

async function buildFileTree(workspaceRoot, maxDepth = 5) {
  const root = path.resolve(workspaceRoot);
  async function walk(dir, depth) {
    if (depth > maxDepth) return [];
    const dirents = await fsp.readdir(dir, { withFileTypes: true });
    dirents.sort((a, b) => {
      if (a.isDirectory() !== b.isDirectory()) return a.isDirectory() ? -1 : 1;
      return a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' });
    });
    const nodes = [];
    for (const ent of dirents) {
      const full = path.join(dir, ent.name);
      const rel = path.relative(root, full).replace(/\\/g, '/');
      if (ent.isDirectory()) {
        const ignored = IGNORED_DIRS.has(ent.name);
        nodes.push({
          name: ent.name,
          path: full,
          relativePath: rel,
          type: 'directory',
          ignored,
          children: ignored ? [] : await walk(full, depth + 1),
        });
      } else {
        nodes.push({
          name: ent.name,
          path: full,
          relativePath: rel,
          type: 'file',
          ext: path.extname(ent.name).toLowerCase(),
        });
      }
    }
    return nodes;
  }
  return walk(root, 0);
}

async function readDirSingleLevel(workspaceRoot, dirPath) {
  const root = path.resolve(workspaceRoot);
  const safeDir = resolveSafePath(root, dirPath || root);
  const dirents = await fsp.readdir(safeDir, { withFileTypes: true });
  dirents.sort((a, b) => {
    if (a.isDirectory() !== b.isDirectory()) return a.isDirectory() ? -1 : 1;
    return a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' });
  });
  return dirents.map((ent) => {
    const full = path.join(safeDir, ent.name);
    const rel = path.relative(root, full).replace(/\\/g, '/');
    if (ent.isDirectory()) {
      return {
        name: ent.name,
        path: full,
        relativePath: rel,
        type: 'directory',
        ignored: IGNORED_DIRS.has(ent.name),
        children: [],
        loaded: false,
      };
    }
    return {
      name: ent.name,
      path: full,
      relativePath: rel,
      type: 'file',
      ext: path.extname(ent.name).toLowerCase(),
    };
  });
}

async function readWorkspaceFile(workspaceRoot, targetPath, opts = {}) {
  const baseRoot = workspaceRoot || path.dirname(path.resolve(targetPath));
  const safe = resolveSafePath(baseRoot, targetPath);
  const stat = await fsp.stat(safe);
  const rel = path.relative(path.resolve(baseRoot), safe).replace(/\\/g, '/');
  const ext = path.extname(safe).toLowerCase();
  const imgMime = IMAGE_EXTENSIONS.get(ext);

  if (stat.size > LARGE_FILE_BYTES && !opts.forceReadLarge) {
    return {
      path: safe,
      relativePath: rel,
      content: '',
      tooLarge: true,
      binary: false,
      isImage: Boolean(imgMime),
      size: stat.size,
      mtimeMs: stat.mtimeMs,
      encoding: 'utf8',
      eol: 'LF',
    };
  }

  const buf = await fsp.readFile(safe);
  if (imgMime && ext !== '.svg') {
    return {
      path: safe,
      relativePath: rel,
      content: '',
      dataUrl: `data:${imgMime};base64,${buf.toString('base64')}`,
      isImage: true,
      tooLarge: false,
      binary: true,
      size: stat.size,
      mtimeMs: stat.mtimeMs,
      encoding: 'utf8',
      eol: 'LF',
    };
  }

  const binary = buf.subarray(0, 8192).includes(0);
  if (binary && !opts.forceReadBinary) {
    return {
      path: safe,
      relativePath: rel,
      content: '',
      tooLarge: false,
      binary: true,
      isImage: Boolean(imgMime),
      size: stat.size,
      mtimeMs: stat.mtimeMs,
      encoding: 'utf8',
      eol: 'LF',
    };
  }

  const decoded = pv.detectEncodingAndEol(buf);
  return {
    path: safe,
    relativePath: rel,
    content: decoded.text,
    dataUrl: imgMime === 'image/svg+xml' ? `data:image/svg+xml;base64,${buf.toString('base64')}` : undefined,
    isImage: Boolean(imgMime),
    tooLarge: false,
    binary: false,
    size: stat.size,
    mtimeMs: stat.mtimeMs,
    encoding: decoded.encoding,
    eol: decoded.eol,
  };
}

async function writeWorkspaceFile(workspaceRoot, targetPath, content, opts = {}) {
  const baseRoot = workspaceRoot || path.dirname(path.resolve(targetPath));
  const safe = resolveSafePath(baseRoot, targetPath);
  const rel = path.relative(path.resolve(baseRoot), safe).replace(/\\/g, '/');
  const saved = await pv.atomicWriteFile(safe, content, opts);
  return {
    ok: true,
    path: safe,
    relativePath: rel,
    mtimeMs: saved.mtimeMs,
    encoding: saved.encoding,
    eol: saved.eol,
    size: saved.size,
  };
}

async function createWorkspaceEntry(workspaceRoot, parentPath, name, kind = 'file', opts = {}) {
  const parentSafe = resolveSafePath(workspaceRoot, parentPath || '.');
  const rawSegments = String(name || '').trim().split(/[\\/]+/).filter(Boolean);
  if (rawSegments.length === 0) {
    throw new Error('A file or folder name must be provided.');
  }
  for (const seg of rawSegments) {
    const check = pv.validateEntryName(seg);
    if (!check.valid) throw new Error(check.error);
  }
  const full = resolveSafePath(workspaceRoot, path.join(parentSafe, ...rawSegments));
  const rel = path.relative(path.resolve(workspaceRoot), full).replace(/\\/g, '/');
  if (kind === 'directory') {
    if (opts.failIfExists && fs.existsSync(full)) {
      throw pv.createFsError('EEXIST', `Folder "${rel}" already exists.`);
    }
    await fsp.mkdir(full, { recursive: true });
  } else {
    if (fs.existsSync(full)) {
      if (opts.failIfExists) {
        throw pv.createFsError('EEXIST', `File "${rel}" already exists.`);
      }
    } else {
      await fsp.mkdir(path.dirname(full), { recursive: true });
      await fsp.writeFile(full, '', 'utf8');
    }
  }
  return { ok: true, path: full, relativePath: rel, type: kind };
}

async function renameWorkspaceEntry(workspaceRoot, oldPath, newName) {
  const check = pv.validateEntryName(newName);
  if (!check.valid) throw new Error(check.error);
  const src = resolveSafePath(workspaceRoot, oldPath);
  const dst = resolveSafePath(workspaceRoot, path.join(path.dirname(src), newName));
  if (src !== dst && fs.existsSync(dst)) {
    throw pv.createFsError('EEXIST', `"${newName}" already exists in this folder.`);
  }
  await fsp.rename(src, dst);
  const rel = path.relative(path.resolve(workspaceRoot), dst).replace(/\\/g, '/');
  return { ok: true, oldPath: src, newPath: dst, relativePath: rel };
}

async function deleteWorkspaceEntry(workspaceRoot, targetPath) {
  const safe = resolveSafePath(workspaceRoot, targetPath);
  await fsp.rm(safe, { recursive: true, force: true });
  return { ok: true, path: safe };
}

async function trashWorkspaceEntry(workspaceRoot, targetPath, trashFn) {
  const safe = resolveSafePath(workspaceRoot, targetPath);
  if (typeof trashFn !== 'function') {
    throw new Error('OS trash handler is unavailable.');
  }
  await trashFn(safe);
  return { ok: true, path: safe, trashed: true };
}

async function moveOrCopyWorkspaceEntry(workspaceRoot, sourcePath, destDirPath, mode = 'move') {
  const src = resolveSafePath(workspaceRoot, sourcePath);
  const destDir = resolveSafePath(workspaceRoot, destDirPath);
  const baseName = path.basename(src);
  let target = resolveSafePath(workspaceRoot, path.join(destDir, baseName));

  if (mode === 'copy' && fs.existsSync(target)) {
    const ext = path.extname(baseName);
    const stem = ext ? baseName.slice(0, -ext.length) : baseName;
    let i = 1;
    while (fs.existsSync(target)) {
      const candidate = i === 1 ? `${stem} copy${ext}` : `${stem} copy ${i}${ext}`;
      target = resolveSafePath(workspaceRoot, path.join(destDir, candidate));
      i += 1;
    }
  } else if (mode === 'move' && fs.existsSync(target)) {
    throw pv.createFsError('EEXIST', `"${baseName}" already exists in destination folder.`);
  }

  if (mode === 'copy') {
    await fsp.cp(src, target, { recursive: true });
  } else {
    await fsp.rename(src, target);
  }
  const rel = path.relative(path.resolve(workspaceRoot), target).replace(/\\/g, '/');
  return { ok: true, oldPath: src, newPath: target, relativePath: rel };
}

async function searchWorkspaceFiles(workspaceRoot, query) {
  const q = String(query || '').trim().toLowerCase();
  if (!q) return [];
  const root = path.resolve(workspaceRoot);
  const matches = [];
  async function walk(dir) {
    const ents = await fsp.readdir(dir, { withFileTypes: true });
    for (const ent of ents) {
      if (matches.length >= 80) return;
      const full = path.join(dir, ent.name);
      if (ent.isDirectory()) {
        if (!IGNORED_DIRS.has(ent.name)) await walk(full);
        continue;
      }
      const rel = path.relative(root, full).replace(/\\/g, '/');
      if (rel.toLowerCase().includes(q)) {
        matches.push({ path: full, relativePath: rel, line: 1, column: 1, preview: rel, kind: 'filename' });
      }
      const st = await fsp.stat(full).catch(() => null);
      if (!st || st.size > 256 * 1024) continue;
      const txt = await fsp.readFile(full, 'utf8').catch(() => '');
      const lines = txt.split(/\r?\n/);
      for (let i = 0; i < lines.length; i += 1) {
        const col = lines[i].toLowerCase().indexOf(q);
        if (col !== -1) {
          matches.push({
            path: full,
            relativePath: rel,
            line: i + 1,
            column: col + 1,
            preview: lines[i].trim().slice(0, 140),
            kind: 'content',
          });
          if (matches.length >= 80) return;
        }
      }
    }
  }
  await walk(root);
  return matches;
}

async function detectProjectConfig(workspaceRoot) {
  const root = path.resolve(workspaceRoot);
  const configFiles = [];
  const projectTypes = [];
  const frameworks = [];
  if (fs.existsSync(path.join(root, 'package.json'))) {
    configFiles.push('package.json');
    projectTypes.push('Node.js');
    try {
      const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
      const deps = { ...(pkg.dependencies || {}), ...(pkg.devDependencies || {}) };
      if (deps.react) frameworks.push('React');
      if (deps.vite) frameworks.push('Vite');
      if (deps.tailwindcss) frameworks.push('Tailwind CSS');
      if (deps.electron) frameworks.push('Electron');
    } catch {
      // ignore malformed package.json
    }
  }
  if (fs.existsSync(path.join(root, 'tsconfig.json'))) configFiles.push('tsconfig.json');
  if (fs.existsSync(path.join(root, 'requirements.txt')) || fs.existsSync(path.join(root, 'backend', 'requirements.txt'))) {
    configFiles.push('requirements.txt');
    projectTypes.push('Python');
  }
  return {
    workspaceRoot: root,
    projectTypes,
    frameworks,
    configFiles,
    hasGit: fs.existsSync(path.join(root, '.git')),
  };
}

function parseTscDiagnostics(workspaceRoot, output) {
  const diagnostics = [];
  const rx = /^(.+?)\((\d+),(\d+)\):\s+(error|warning)\s+(TS\d+):\s+(.+)$/gm;
  let m;
  while ((m = rx.exec(String(output || ''))) !== null) {
    const rel = m[1].trim().replace(/\\/g, '/');
    diagnostics.push({
      file: path.resolve(workspaceRoot, rel),
      relativePath: rel,
      line: Number(m[2]),
      column: Number(m[3]),
      severity: m[4],
      code: m[5],
      message: m[6].trim(),
      source: 'tsc',
    });
  }
  return diagnostics;
}

async function collectWorkspaceDiagnostics(workspaceRoot) {
  const root = path.resolve(workspaceRoot);
  const diags = [];
  async function walk(dir) {
    const ents = await fsp.readdir(dir, { withFileTypes: true });
    for (const ent of ents) {
      const full = path.join(dir, ent.name);
      if (ent.isDirectory()) {
        if (!IGNORED_DIRS.has(ent.name)) await walk(full);
        continue;
      }
      if (ent.name.endsWith('.json')) {
        const txt = await fsp.readFile(full, 'utf8').catch(() => '');
        try {
          JSON.parse(txt);
        } catch (err) {
          const rel = path.relative(root, full).replace(/\\/g, '/');
          diags.push({
            file: full,
            relativePath: rel,
            line: 1,
            column: 1,
            severity: 'error',
            code: 'JSON_PARSE',
            message: err instanceof Error ? err.message : 'Invalid JSON',
            source: 'json',
          });
        }
      }
    }
  }
  await walk(root);
  return diags;
}

function parseGitStatusOutput(raw) {
  const lines = String(raw || '').split(/\r?\n/).filter(Boolean);
  let branch = 'main';
  let ahead = 0;
  let behind = 0;
  const files = [];
  lines.forEach((line, idx) => {
    if (idx === 0 && line.startsWith('## ')) {
      const body = line.slice(3);
      branch = body.split('...')[0].trim() || 'main';
      const am = body.match(/ahead (\d+)/);
      const bm = body.match(/behind (\d+)/);
      if (am) ahead = Number(am[1]);
      if (bm) behind = Number(bm[1]);
      return;
    }
    if (line.length >= 4) {
      const code = line.slice(0, 2);
      files.push({
        code,
        path: line.slice(3).trim(),
        staged: code[0] !== ' ' && code[0] !== '?',
        untracked: code === '??',
      });
    }
  });
  return { isRepo: true, branch, ahead, behind, files, recentCommits: [] };
}

function execAsync(cmd, args, cwd, timeout = 15000) {
  return new Promise((resolve) => {
    const t0 = Date.now();
    execFile(cmd, args, { cwd, timeout, windowsHide: true }, (err, stdout, stderr) => {
      resolve({
        ok: !err,
        exitCode: err && typeof err.code === 'number' ? err.code : err ? 1 : 0,
        durationMs: Date.now() - t0,
        stdout: String(stdout || ''),
        stderr: String(stderr || ''),
      });
    });
  });
}

async function getWorkspaceGitStatus(workspaceRoot) {
  const root = path.resolve(workspaceRoot);
  if (!fs.existsSync(path.join(root, '.git'))) {
    return { isRepo: false, branch: 'main', ahead: 0, behind: 0, files: [], recentCommits: [] };
  }
  const st = await execAsync('git', ['status', '-sb', '--porcelain=v1'], root);
  const parsed = parseGitStatusOutput(st.stdout);
  const logRes = await execAsync('git', ['log', '-n', '10', '--pretty=format:%h|%s|%an|%ar'], root);
  parsed.recentCommits = logRes.stdout
    .split(/\r?\n/)
    .filter(Boolean)
    .map((ln) => {
      const [hash, subject, author, relativeTime] = ln.split('|');
      return { hash, subject, author, relativeTime };
    });
  return parsed;
}

async function getWorkspaceGitDiff(workspaceRoot, relativePath) {
  const safe = resolveSafePath(workspaceRoot, relativePath);
  const rel = path.relative(path.resolve(workspaceRoot), safe).replace(/\\/g, '/');
  const modified = fs.existsSync(safe) ? fs.readFileSync(safe, 'utf8') : '';
  const orig = await execAsync('git', ['show', `HEAD:${rel}`], workspaceRoot);
  const diff = await execAsync('git', ['diff', '--', rel], workspaceRoot);
  return {
    relativePath: rel,
    original: orig.ok ? orig.stdout : '',
    modified,
    unifiedDiff: diff.stdout,
    isNew: !orig.ok,
  };
}

async function getWorkspaceIntelligence(workspaceRoot) {
  const root = path.resolve(workspaceRoot);
  let totalFiles = 0;
  let totalLines = 0;
  const languages = {};
  const largest = [];
  async function walk(dir) {
    const ents = await fsp.readdir(dir, { withFileTypes: true });
    for (const ent of ents) {
      const full = path.join(dir, ent.name);
      if (ent.isDirectory()) {
        if (!IGNORED_DIRS.has(ent.name)) await walk(full);
        continue;
      }
      totalFiles += 1;
      const ext = path.extname(ent.name).toLowerCase() || '.other';
      const st = await fsp.stat(full).catch(() => null);
      const sz = st ? st.size : 0;
      const rel = path.relative(root, full).replace(/\\/g, '/');
      if (sz <= 256 * 1024) {
        const txt = await fsp.readFile(full, 'utf8').catch(() => '');
        const lines = txt ? txt.split(/\r?\n/).length : 0;
        totalLines += lines;
        languages[ext] = (languages[ext] || 0) + lines;
        largest.push({ path: rel, size: sz, lines });
      }
    }
  }
  await walk(root);
  largest.sort((a, b) => b.size - a.size);
  return { totalFiles, totalLines, languages, largestFiles: largest.slice(0, 10) };
}

async function runSecurityAudit(workspaceRoot) {
  const root = path.resolve(workspaceRoot);
  const envFiles = [];
  const findings = [];
  let scannedFiles = 0;
  const secretRx = /(AIza[0-9A-Za-z_-]{20,}|sk-[0-9A-Za-z]{20,})/;
  async function walk(dir) {
    const ents = await fsp.readdir(dir, { withFileTypes: true });
    for (const ent of ents) {
      const full = path.join(dir, ent.name);
      if (ent.isDirectory()) {
        if (!IGNORED_DIRS.has(ent.name)) await walk(full);
        continue;
      }
      scannedFiles += 1;
      const rel = path.relative(root, full).replace(/\\/g, '/');
      if (ent.name === '.env' || ent.name.startsWith('.env.')) {
        envFiles.push(rel);
        findings.push({ file: rel, severity: 'warning', message: 'Environment file present in workspace' });
      }
      const st = await fsp.stat(full).catch(() => null);
      if (st && st.size <= 128 * 1024) {
        const txt = await fsp.readFile(full, 'utf8').catch(() => '');
        if (secretRx.test(txt)) {
          findings.push({ file: rel, severity: 'error', message: 'Potential hardcoded API secret detected' });
        }
      }
    }
  }
  await walk(root);
  return { scannedFiles, envFiles, findings };
}

function escapeRegex(str) {
  return String(str).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function buildSearchRegex({ query, matchCase = false, wholeWord = false, isRegex = false }) {
  const raw = String(query || '');
  if (!raw) return null;
  let pattern = isRegex ? raw : escapeRegex(raw);
  if (wholeWord) pattern = `\\b(?:${pattern})\\b`;
  const flags = matchCase ? 'g' : 'gi';
  try {
    return new RegExp(pattern, flags);
  } catch {
    return null;
  }
}

function globToRegex(pattern) {
  const clean = pattern.trim().replace(/\\/g, '/').replace(/^\.\//, '');
  if (!clean) return null;
  let re = '^';
  let i = 0;
  while (i < clean.length) {
    const ch = clean[i];
    if (ch === '*') {
      if (clean[i + 1] === '*') {
        re += '.*';
        i += clean[i + 2] === '/' ? 3 : 2;
      } else {
        re += '[^/]*';
        i += 1;
      }
    } else if (ch === '?') {
      re += '[^/]';
      i += 1;
    } else {
      re += escapeRegex(ch);
      i += 1;
    }
  }
  re += '$';
  return new RegExp(re, 'i');
}

function parseGlobList(raw) {
  return String(raw || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

function matchesGlobList(relPath, patterns, isDir = false) {
  const normalized = relPath.replace(/\\/g, '/');
  const base = path.posix.basename(normalized);
  for (const p of patterns) {
    if (!p.includes('*') && !p.includes('?') && !p.includes('/')) {
      if (base.toLowerCase() === p.toLowerCase()) return true;
      if (!isDir && normalized.split('/').some((seg) => seg.toLowerCase() === p.toLowerCase())) {
        return true;
      }
    }
    const rx = globToRegex(p);
    if (rx && (rx.test(normalized) || rx.test(base))) return true;
  }
  return false;
}

async function tryRipgrepSearch(root, options, { onFileMatches, signal } = {}) {
  const query = String(options?.query || '');
  if (!query) return null;
  const args = ['--json', '--line-number', '--column'];
  if (!options?.matchCase) args.push('--ignore-case');
  if (options?.wholeWord) args.push('--word-regexp');
  if (!options?.isRegex) args.push('--fixed-strings');
  const excludeGlobs = parseGlobList(
    options?.excludeGlob !== undefined ? options.excludeGlob : 'node_modules, .git, dist, build'
  );
  for (const ex of excludeGlobs) args.push('--glob', `!${ex}`);
  const includeGlobs = parseGlobList(options?.includeGlob);
  for (const inc of includeGlobs) args.push('--glob', inc);
  args.push('--', query, '.');

  return new Promise((resolve) => {
    let proc;
    try {
      proc = spawn('rg', args, { cwd: root, windowsHide: true });
    } catch {
      return resolve(null);
    }
    let started = false;
    let totalMatches = 0;
    const grouped = new Map();
    let buf = '';
    const onAbort = () => {
      try { proc.kill(); } catch { /* ignore */ }
    };
    signal?.addEventListener('abort', onAbort, { once: true });

    proc.on('error', () => {
      signal?.removeEventListener('abort', onAbort);
      resolve(null);
    });
    proc.stdout.on('data', (chunk) => {
      started = true;
      buf += chunk.toString('utf8');
      const lines = buf.split(/\r?\n/);
      buf = lines.pop() || '';
      for (const raw of lines) {
        if (!raw.trim()) continue;
        try {
          const ev = JSON.parse(raw);
          if (ev.type === 'match' && ev.data) {
            const rel = String(ev.data.path?.text || '').replace(/\\/g, '/').replace(/^\.\//, '');
            const full = path.resolve(root, rel);
            const lineNum = Number(ev.data.line_number) || 1;
            const lineText = String(ev.data.lines?.text || '').replace(/\r?\n$/, '').slice(0, 300);
            const submatches = ev.data.submatches || [];
            const arr = grouped.get(full) || [];
            for (const sub of submatches) {
              arr.push({
                line: lineNum,
                column: (Number(sub.start) || 0) + 1,
                matchLength: String(sub.match?.text || '').length || 1,
                matchText: String(sub.match?.text || ''),
                lineText,
              });
              totalMatches += 1;
            }
            grouped.set(full, arr);
            if (arr.length >= 25) {
              onFileMatches?.({ path: full, relativePath: rel, matches: arr.splice(0, arr.length) });
            }
          }
        } catch {
          // ignore unparseable rg line
        }
      }
    });
    proc.on('close', () => {
      signal?.removeEventListener('abort', onAbort);
      if (!started && totalMatches === 0 && signal?.aborted !== true) {
        // Fallback when rg failed to execute properly
        return resolve(null);
      }
      for (const [full, arr] of grouped.entries()) {
        if (arr.length > 0) {
          const rel = path.relative(root, full).replace(/\\/g, '/');
          onFileMatches?.({ path: full, relativePath: rel, matches: arr });
        }
      }
      resolve({
        totalMatches,
        totalFiles: grouped.size,
        canceled: Boolean(signal?.aborted),
        engine: 'ripgrep',
      });
    });
  });
}

async function streamWorkspaceSearch(workspaceRoot, options, { onFileMatches, signal } = {}) {
  const root = path.resolve(workspaceRoot);
  const rgResult = await tryRipgrepSearch(root, options, { onFileMatches, signal });
  if (rgResult) return rgResult;

  const rx = buildSearchRegex(options || {});
  if (!rx) return { totalMatches: 0, totalFiles: 0, canceled: false, engine: 'node' };

  const includeGlobs = parseGlobList(options?.includeGlob);
  const excludeGlobs = parseGlobList(
    options?.excludeGlob !== undefined ? options.excludeGlob : 'node_modules, .git, dist, build'
  );
  const maxTotalMatches = Number(options?.maxMatches) || 1500;
  let totalMatches = 0;
  let totalFiles = 0;
  let filesVisited = 0;

  async function walk(dir) {
    if (signal?.aborted || totalMatches >= maxTotalMatches) return;
    const ents = await fsp.readdir(dir, { withFileTypes: true }).catch(() => []);
    for (const ent of ents) {
      if (signal?.aborted || totalMatches >= maxTotalMatches) return;
      const full = path.join(dir, ent.name);
      const rel = path.relative(root, full).replace(/\\/g, '/');

      if (ent.isDirectory()) {
        if (matchesGlobList(rel, excludeGlobs, true) || IGNORED_DIRS.has(ent.name)) continue;
        await walk(full);
        continue;
      }
      if (matchesGlobList(rel, excludeGlobs, false)) continue;
      if (includeGlobs.length > 0 && !matchesGlobList(rel, includeGlobs, false)) continue;

      filesVisited += 1;
      if (filesVisited % 20 === 0) {
        await new Promise((resolve) => setImmediate(resolve));
      }

      const st = await fsp.stat(full).catch(() => null);
      if (!st || st.size > 1024 * 1024) continue;
      const buf = await fsp.readFile(full).catch(() => null);
      if (!buf || buf.subarray(0, 512).includes(0)) continue;

      const lines = buf.toString('utf8').split(/\r?\n/);
      const fileMatches = [];
      for (let i = 0; i < lines.length; i += 1) {
        if (signal?.aborted || totalMatches >= maxTotalMatches) break;
        const lineText = lines[i];
        rx.lastIndex = 0;
        let m;
        while ((m = rx.exec(lineText)) !== null) {
          if (m[0].length === 0) {
            rx.lastIndex += 1;
            continue;
          }
          fileMatches.push({
            line: i + 1,
            column: m.index + 1,
            matchLength: m[0].length,
            matchText: m[0],
            lineText: lineText.slice(0, 300),
          });
          totalMatches += 1;
          if (totalMatches >= maxTotalMatches) break;
        }
      }

      if (fileMatches.length > 0) {
        totalFiles += 1;
        onFileMatches?.({
          path: full,
          relativePath: rel,
          matches: fileMatches,
        });
      }
    }
  }

  await walk(root);
  return {
    totalMatches,
    totalFiles,
    canceled: Boolean(signal?.aborted),
    engine: 'node',
  };
}

async function replaceInWorkspaceFiles(workspaceRoot, targets, searchOptions, replacement) {
  const rx = buildSearchRegex(searchOptions || {});
  if (!rx) return { updatedFiles: [], totalReplacements: 0 };
  const repText = String(replacement ?? '');
  const updatedFiles = [];
  let totalReplacements = 0;

  for (const target of targets || []) {
    const safe = resolveSafePath(workspaceRoot, target.path);
    const content = await fsp.readFile(safe, 'utf8');
    const eol = content.includes('\r\n') ? '\r\n' : '\n';
    let lines = content.split(/\r?\n/);
    let fileReplacements = 0;

    if (Array.isArray(target.matches) && target.matches.length > 0) {
      // Replace specific coordinates in reverse order per line so earlier columns stay valid
      const sorted = [...target.matches].sort((a, b) =>
        b.line !== a.line ? b.line - a.line : b.column - a.column
      );
      for (const item of sorted) {
        const idx = item.line - 1;
        if (idx < 0 || idx >= lines.length) continue;
        const lineStr = lines[idx];
        const colIdx = item.column - 1;
        const len = item.matchLength || 0;
        if (colIdx >= 0 && colIdx + len <= lineStr.length) {
          lines[idx] = lineStr.slice(0, colIdx) + repText + lineStr.slice(colIdx + len);
          fileReplacements += 1;
        }
      }
    } else {
      const joined = content.replace(rx, () => {
        fileReplacements += 1;
        return repText;
      });
      if (fileReplacements > 0) {
        await fsp.writeFile(safe, joined, 'utf8');
        updatedFiles.push({ path: safe, replacements: fileReplacements });
        totalReplacements += fileReplacements;
      }
      continue;
    }

    if (fileReplacements > 0) {
      await fsp.writeFile(safe, lines.join(eol), 'utf8');
      updatedFiles.push({ path: safe, replacements: fileReplacements });
      totalReplacements += fileReplacements;
    }
  }

  return { updatedFiles, totalReplacements };
}

async function listWorkspaceFiles(workspaceRoot) {
  const root = path.resolve(workspaceRoot);
  const files = [];
  async function walk(dir) {
    if (files.length >= 4000) return;
    const ents = await fsp.readdir(dir, { withFileTypes: true }).catch(() => []);
    for (const ent of ents) {
      if (files.length >= 4000) return;
      const full = path.join(dir, ent.name);
      if (ent.isDirectory()) {
        if (!IGNORED_DIRS.has(ent.name)) await walk(full);
      } else {
        files.push({
          path: full,
          relativePath: path.relative(root, full).replace(/\\/g, '/'),
          name: ent.name,
        });
      }
    }
  }
  await walk(root);
  return files;
}

function extractSymbolsFast(content, ext) {
  const lines = String(content || '').split(/\r?\n/);
  const out = [];
  const isPy = ext === '.py';
  const isCss = ext === '.css' || ext === '.scss' || ext === '.less';
  const isHtml = ext === '.html' || ext === '.htm';
  const maxLines = Math.min(lines.length, 3000);

  for (let i = 0; i < maxLines && out.length < 150; i += 1) {
    const line = lines[i];
    const ln = i + 1;
    if (isPy) {
      const cls = line.match(/^\s*class\s+([A-Za-z_][A-Za-z0-9_]*)/);
      if (cls) { out.push({ name: cls[1], kind: 'class', line: ln }); continue; }
      const fn = line.match(/^\s*(?:async\s+)?def\s+([A-Za-z_][A-Za-z0-9_]*)\s*\(/);
      if (fn) out.push({ name: fn[1], kind: 'function', line: ln });
      continue;
    }
    if (isHtml) {
      const m = line.match(/<(section|header|main|footer|nav|div|h1|h2)\b[^>]*id=["']([^"']+)["']/i);
      if (m) out.push({ name: `${m[1]}#${m[2]}`, kind: 'tag', line: ln });
      continue;
    }
    if (isCss) {
      const m = line.match(/^\s*([.#]?[A-Za-z_][A-Za-z0-9_-]*)\s*\{/);
      if (m) out.push({ name: m[1], kind: 'tag', line: ln });
      continue;
    }
    const en = line.match(/^\s*(?:export\s+)?(?:const\s+)?enum\s+([A-Za-z_$][A-Za-z0-9_$]*)/);
    if (en) { out.push({ name: en[1], kind: 'enum', line: ln }); continue; }
    const ifc = line.match(/^\s*(?:export\s+)?interface\s+([A-Za-z_$][A-Za-z0-9_$]*)/);
    if (ifc) { out.push({ name: ifc[1], kind: 'interface', line: ln }); continue; }
    const tp = line.match(/^\s*(?:export\s+)?type\s+([A-Za-z_$][A-Za-z0-9_$]*)/);
    if (tp) { out.push({ name: tp[1], kind: 'type', line: ln }); continue; }
    const cl = line.match(/^\s*(?:export\s+)?(?:abstract\s+)?class\s+([A-Za-z_$][A-Za-z0-9_$]*)/);
    if (cl) { out.push({ name: cl[1], kind: 'class', line: ln }); continue; }
    const fn = line.match(/^\s*(?:export\s+)?(?:async\s+)?function\s+([A-Za-z_$][A-Za-z0-9_$]*)/);
    if (fn) { out.push({ name: fn[1], kind: 'function', line: ln }); continue; }
    const cf = line.match(/^\s*(?:export\s+)?const\s+([A-Za-z_$][A-Za-z0-9_$]*)\s*(?::[^=]+)?=\s*(?:async\s*)?(?:\(|React\.FC|[A-Za-z0-9_$.]*\s*=>)/);
    if (cf) { out.push({ name: cf[1], kind: 'function', line: ln }); continue; }
    const cv = line.match(/^\s*(?:export\s+)?const\s+([A-Z][A-Z0-9_]{2,})\s*=/);
    if (cv) out.push({ name: cv[1], kind: 'variable', line: ln });
  }
  return out;
}

const symbolIndexCache = new Map();

async function ensureWorkspaceSymbolIndex(workspaceRoot) {
  const root = path.resolve(workspaceRoot);
  if (symbolIndexCache.has(root)) return symbolIndexCache.get(root);
  const index = new Map();
  const allowedExts = new Set(['.ts', '.tsx', '.js', '.jsx', '.cjs', '.mjs', '.py', '.css', '.scss', '.html']);
  const allFiles = await listWorkspaceFiles(root);

  for (const f of allFiles) {
    const ext = path.extname(f.name).toLowerCase();
    if (!allowedExts.has(ext)) continue;
    const st = await fsp.stat(f.path).catch(() => null);
    if (!st || st.size > 512 * 1024) continue;
    const text = await fsp.readFile(f.path, 'utf8').catch(() => '');
    const syms = extractSymbolsFast(text, ext).map((s) => ({
      ...s,
      path: f.path,
      relativePath: f.relativePath,
    }));
    index.set(f.path, syms);
  }
  symbolIndexCache.set(root, index);
  return index;
}

async function updateIndexedSymbolFile(workspaceRoot, filePath) {
  const root = path.resolve(workspaceRoot);
  const index = symbolIndexCache.get(root);
  if (!index) return;
  const full = path.resolve(filePath);
  const ext = path.extname(full).toLowerCase();
  const rel = path.relative(root, full).replace(/\\/g, '/');
  const text = await fsp.readFile(full, 'utf8').catch(() => null);
  if (text === null) {
    index.delete(full);
    return;
  }
  index.set(
    full,
    extractSymbolsFast(text, ext).map((s) => ({ ...s, path: full, relativePath: rel }))
  );
}

async function searchWorkspaceSymbols(workspaceRoot, query) {
  const index = await ensureWorkspaceSymbolIndex(workspaceRoot);
  const q = String(query || '').trim().toLowerCase();
  const results = [];
  for (const syms of index.values()) {
    for (const s of syms) {
      if (!q || s.name.toLowerCase().includes(q) || s.relativePath.toLowerCase().includes(q)) {
        results.push(s);
        if (results.length >= 120) return results;
      }
    }
  }
  return results;
}

async function getWorkspaceTsLibFiles(workspaceRoot) {
  const root = path.resolve(workspaceRoot);
  const all = await listWorkspaceFiles(root);
  const tsFiles = all.filter((f) => /\.(tsx?|jsx?|d\.ts)$/i.test(f.name) && f.relativePath !== 'tsconfig.json');
  const results = [];
  for (const f of tsFiles.slice(0, 220)) {
    const st = await fsp.stat(f.path).catch(() => null);
    if (!st || st.size > 256 * 1024) continue;
    const content = await fsp.readFile(f.path, 'utf8').catch(() => null);
    if (content !== null) {
      results.push({ path: f.path, relativePath: f.relativePath, content });
    }
  }
  const tsconfigPath = path.join(root, 'tsconfig.json');
  const tsconfig = await fsp.readFile(tsconfigPath, 'utf8').catch(() => null);
  return { tsconfig, files: results };
}

async function getGitFileHunks(workspaceRoot, targetPath, currentContent) {
  const root = path.resolve(workspaceRoot);
  let safe;
  try {
    safe = resolveSafePath(root, targetPath);
  } catch {
    return { inGitRepo: false, isUntracked: true, hasChanges: false, hunks: [] };
  }
  const rel = path.relative(root, safe).replace(/\\/g, '/');

  const inRepoCheck = await execAsync('git', ['rev-parse', '--is-inside-work-tree'], root, 4000);
  if (!inRepoCheck.ok || !inRepoCheck.stdout.trim().startsWith('true')) {
    return { inGitRepo: false, isUntracked: true, hasChanges: false, hunks: [] };
  }

  const trackedRes = await execAsync('git', ['ls-files', '--error-unmatch', rel], root, 4000);
  if (!trackedRes.ok) {
    return { inGitRepo: true, isUntracked: true, hasChanges: false, hunks: [] };
  }

  if (typeof currentContent === 'string') {
    const headRes = await execAsync('git', ['show', `HEAD:${rel}`], root, 5000);
    if (headRes.ok) {
      const hunks = computeBufferDiffHunks(headRes.stdout, currentContent);
      return { inGitRepo: true, isUntracked: false, hasChanges: hunks.length > 0, hunks };
    }
  }

  const diffRes = await execAsync('git', ['diff', '-U0', 'HEAD', '--', rel], root, 5000);
  const hunks = parseUnifiedDiffHunks(diffRes.stdout);
  return { inGitRepo: true, isUntracked: false, hasChanges: hunks.length > 0, hunks };
}

async function runCheck(workspaceRoot, command, args = []) {
  const base = String(command || '').trim();
  if (!ALLOWED_COMMANDS.has(base)) {
    throw new Error(`Command "${base}" is not allowlisted.`);
  }
  return execAsync(base, args.map(String), path.resolve(workspaceRoot), 60000);
}

module.exports = {
  resolveSafePath,
  readDirSingleLevel,
  createProjectOnDisk,
  buildFileTree,
  readWorkspaceFile,
  writeWorkspaceFile,
  createWorkspaceEntry,
  renameWorkspaceEntry,
  deleteWorkspaceEntry,
  trashWorkspaceEntry,
  moveOrCopyWorkspaceEntry,
  searchWorkspaceFiles,
  streamWorkspaceSearch,
  replaceInWorkspaceFiles,
  listWorkspaceFiles,
  searchWorkspaceSymbols,
  updateIndexedSymbolFile,
  getWorkspaceTsLibFiles,
  getGitFileHunks,
  detectProjectConfig,
  parseTscDiagnostics,
  collectWorkspaceDiagnostics,
  parseGitStatusOutput,
  getWorkspaceGitStatus,
  getWorkspaceGitDiff,
  getWorkspaceIntelligence,
  runSecurityAudit,
  runCheck,
};
