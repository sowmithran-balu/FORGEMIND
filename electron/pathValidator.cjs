const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');

const grantedRoots = new Set();

function normalizeForCompare(p) {
  const resolved = path.resolve(String(p || ''));
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
}

function isWithinRoot(candidate, root) {
  const c = normalizeForCompare(candidate);
  const r = normalizeForCompare(root);
  if (c === r) return true;
  const rel = path.relative(r, c);
  return rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel);
}

function addGrantedRoot(rootPath) {
  if (!rootPath) return null;
  const resolved = path.resolve(String(rootPath));
  grantedRoots.add(resolved);
  return resolved;
}

function removeGrantedRoot(rootPath) {
  if (!rootPath) return;
  const targetNorm = normalizeForCompare(rootPath);
  for (const r of grantedRoots) {
    if (normalizeForCompare(r) === targetNorm) {
      grantedRoots.delete(r);
    }
  }
}

function getGrantedRoots() {
  return Array.from(grantedRoots);
}

function resetGrantedRoots() {
  grantedRoots.clear();
}

function hasRawTraversal(targetPath) {
  const parts = String(targetPath || '').split(/[\\/]+/);
  return parts.some((seg) => seg === '..');
}

function findDeepestExistingAncestor(resolvedTarget) {
  let cursor = resolvedTarget;
  while (true) {
    if (fs.existsSync(cursor)) return cursor;
    const parent = path.dirname(cursor);
    if (!parent || parent === cursor) return null;
    cursor = parent;
  }
}

/**
 * Validates that `targetPath` is absolute, contains no `..` traversal,
 * lies within one of the session's granted roots, and does not escape
 * via symlinks/junctions checked with `fs.realpathSync`.
 */
function resolveValidatedPath(targetPath, rootsOverride = null) {
  const raw = String(targetPath || '').trim();
  if (!raw) {
    throw createFsError('EINVAL', 'Path must be a non-empty string.');
  }
  if (/^[A-Za-z]:(?![\\/])/.test(raw)) {
    throw createFsError('EACCES', `Drive-relative path is not permitted: "${raw}".`);
  }
  if (!path.isAbsolute(raw)) {
    throw createFsError('EACCES', `Security block: path must be absolute ("${raw}").`);
  }
  if (hasRawTraversal(raw)) {
    throw createFsError('EACCES', `Security block: ".." traversal is not permitted ("${raw}").`);
  }

  const resolved = path.resolve(raw);
  const roots = Array.isArray(rootsOverride) ? rootsOverride : getGrantedRoots();
  const matchedRoot = roots.find((r) => isWithinRoot(resolved, r));
  if (!matchedRoot) {
    throw createFsError(
      'EACCES',
      `Security block: path "${resolved}" is outside granted workspace roots.`
    );
  }

  let realRoot;
  try {
    realRoot = fs.realpathSync(matchedRoot);
  } catch {
    realRoot = path.resolve(matchedRoot);
  }

  const ancestor = findDeepestExistingAncestor(resolved);
  if (ancestor) {
    let realAncestor;
    try {
      realAncestor = fs.realpathSync(ancestor);
    } catch {
      realAncestor = ancestor;
    }
    if (!isWithinRoot(realAncestor, realRoot)) {
      throw createFsError(
        'EACCES',
        `Security block: symlink escape detected for path "${resolved}".`
      );
    }
  }

  return resolved;
}

const RESERVED_WINDOWS_NAMES = /^(CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])(\..*)?$/i;
const ILLEGAL_NAME_CHARS = /[<>:"/\\|?*\x00-\x1f]/;

/**
 * Validates a single file or folder segment (not a multi-segment path).
 */
function validateEntryName(rawName) {
  const name = String(rawName ?? '');
  if (!name.trim()) {
    return { valid: false, error: 'A file or folder name must be provided.' };
  }
  if (name === '.' || name === '..') {
    return { valid: false, error: `"${name}" is not a valid name.` };
  }
  if (ILLEGAL_NAME_CHARS.test(name)) {
    return { valid: false, error: 'Name contains illegal characters (< > : " / \\ | ? *).' };
  }
  if (/[. ]$/.test(name)) {
    return { valid: false, error: 'Name cannot end with a dot or space on Windows.' };
  }
  if (RESERVED_WINDOWS_NAMES.test(name.trim())) {
    return { valid: false, error: `"${name.trim()}" is a reserved Windows device name.` };
  }
  if (name.length > 255) {
    return { valid: false, error: 'Name exceeds the 255-character limit.' };
  }
  return { valid: true };
}

function createFsError(code, message, extra = {}) {
  const err = new Error(message);
  err.code = code;
  Object.assign(err, extra);
  return err;
}

function formatReadableFsError(err, targetPath = '') {
  const code = err?.code || '';
  const where = targetPath ? ` ("${targetPath}")` : '';
  switch (code) {
    case 'ENOENT':
      return `File or directory not found${where}.`;
    case 'EACCES':
    case 'EPERM':
      return err?.message?.startsWith('Security block')
        ? err.message
        : `Permission denied accessing${where}.`;
    case 'EBUSY':
      return `File is currently locked or in use by another process${where}.`;
    case 'EEXIST':
      return `An item with that name already exists${where}.`;
    case 'ENOSPC':
      return `Disk is full — unable to complete write${where}.`;
    case 'ECONFLICT':
      return err.message || `File changed on disk since it was opened${where}.`;
    default:
      return err instanceof Error ? err.message : String(err);
  }
}

function detectEncodingAndEol(buffer) {
  if (!Buffer.isBuffer(buffer)) {
    const s = String(buffer || '');
    return { encoding: 'utf8', eol: s.includes('\r\n') ? 'CRLF' : 'LF', text: s };
  }
  let encoding = 'utf8';
  let contentSlice = buffer;
  if (buffer.length >= 3 && buffer[0] === 0xef && buffer[1] === 0xbb && buffer[2] === 0xbf) {
    encoding = 'utf8bom';
    contentSlice = buffer.subarray(3);
  } else if (buffer.length >= 2 && buffer[0] === 0xff && buffer[1] === 0xfe) {
    encoding = 'utf16le';
    contentSlice = buffer.subarray(2);
  }
  const text = encoding === 'utf16le' ? contentSlice.toString('utf16le') : contentSlice.toString('utf8');
  const crlfIdx = text.indexOf('\r\n');
  const lfIdx = text.indexOf('\n');
  const eol = crlfIdx !== -1 && (lfIdx === -1 || crlfIdx <= lfIdx) ? 'CRLF' : 'LF';
  return { encoding, eol, text };
}

function encodeContentForSave(text, encoding = 'utf8', eol = 'LF') {
  const normalizedLf = String(text ?? '').replace(/\r\n/g, '\n');
  const withEol = eol === 'CRLF' ? normalizedLf.replace(/\n/g, '\r\n') : normalizedLf;
  if (encoding === 'utf8bom') {
    return Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from(withEol, 'utf8')]);
  }
  if (encoding === 'utf16le') {
    return Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(withEol, 'utf16le')]);
  }
  return Buffer.from(withEol, 'utf8');
}

/**
 * Atomically writes file content via temp sibling + fsync + rename,
 * preserving encoding/EOL and guarding against external mtime conflicts.
 */
async function atomicWriteFile(resolvedPath, content, options = {}) {
  const {
    encoding = 'utf8',
    eol = 'LF',
    expectedMtimeMs = null,
  } = options;

  try {
    if (expectedMtimeMs !== null && expectedMtimeMs !== undefined && fs.existsSync(resolvedPath)) {
      const currentStat = await fsp.stat(resolvedPath);
      if (Math.abs(currentStat.mtimeMs - Number(expectedMtimeMs)) > 5) {
        throw createFsError(
          'ECONFLICT',
          'File was modified on disk since it was loaded.',
          { diskMtimeMs: currentStat.mtimeMs }
        );
      }
    }

    await fsp.mkdir(path.dirname(resolvedPath), { recursive: true });
    const payload = encodeContentForSave(content, encoding, eol);
    const tmpName = `.${path.basename(resolvedPath)}.forgemind-tmp-${process.pid}-${Math.random()
      .toString(36)
      .slice(2, 8)}`;
    const tmpPath = path.join(path.dirname(resolvedPath), tmpName);

    let handle = null;
    try {
      handle = await fsp.open(tmpPath, 'w');
      await handle.writeFile(payload);
      await handle.sync();
      await handle.close();
      handle = null;
      await fsp.rename(tmpPath, resolvedPath);
    } catch (innerErr) {
      if (handle) {
        try { await handle.close(); } catch { /* ignore */ }
      }
      try {
        if (fs.existsSync(tmpPath)) await fsp.unlink(tmpPath);
      } catch { /* ignore */ }
      throw innerErr;
    }

    const updatedStat = await fsp.stat(resolvedPath);
    return {
      ok: true,
      path: resolvedPath,
      mtimeMs: updatedStat.mtimeMs,
      size: updatedStat.size,
      encoding,
      eol,
    };
  } catch (err) {
    if (err?.code === 'ECONFLICT') throw err;
    throw createFsError(err?.code || 'EIO', formatReadableFsError(err, resolvedPath));
  }
}

module.exports = {
  addGrantedRoot,
  removeGrantedRoot,
  getGrantedRoots,
  resetGrantedRoots,
  hasRawTraversal,
  isWithinRoot,
  resolveValidatedPath,
  validateEntryName,
  createFsError,
  formatReadableFsError,
  detectEncodingAndEol,
  encodeContentForSave,
  atomicWriteFile,
};
