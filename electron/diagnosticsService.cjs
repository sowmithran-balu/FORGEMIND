const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const zlib = require('node:zlib');

const SENSITIVE_KEY_PATTERN = /(api[_-]?key|secret|token|password|passwd|credential|auth|gemini|openai|bearer|private[_-]?key)/i;

function sanitizeStringSecrets(str) {
  if (typeof str !== 'string') return str;
  return str
    .replace(/\b(sk-[A-Za-z0-9_-]{12,})\b/g, '[REDACTED]')
    .replace(/\b(AIza[A-Za-z0-9_-]{16,})\b/g, '[REDACTED]')
    .replace(/\b(gh[pousr]_[A-Za-z0-9]{16,})\b/g, '[REDACTED]')
    .replace(/(Bearer\s+)[A-Za-z0-9._-]+/gi, '$1[REDACTED]');
}

function redactDiagnosticsObject(value, seen = new WeakSet()) {
  if (value === null || value === undefined) return value;
  if (typeof value === 'string') return sanitizeStringSecrets(value);
  if (typeof value !== 'object') return value;
  if (seen.has(value)) return '[Circular]';
  seen.add(value);

  if (Array.isArray(value)) {
    return value.map((item) => redactDiagnosticsObject(item, seen));
  }

  const out = {};
  for (const [key, val] of Object.entries(value)) {
    if (SENSITIVE_KEY_PATTERN.test(key)) {
      out[key] = '[REDACTED]';
    } else {
      out[key] = redactDiagnosticsObject(val, seen);
    }
  }
  return out;
}

function crc32(buf) {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) {
    crc ^= buf[i];
    for (let j = 0; j < 8; j += 1) {
      crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

/**
 * Builds a standard ZIP archive buffer in pure Node.js without native deps.
 */
function buildZipBuffer(entries) {
  const localChunks = [];
  const centralChunks = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBuf = Buffer.from(String(entry.name), 'utf8');
    const rawBuf = Buffer.isBuffer(entry.content)
      ? entry.content
      : Buffer.from(String(entry.content), 'utf8');
    const compressed = zlib.deflateRawSync(rawBuf);
    const crc = crc32(rawBuf);

    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(0x04034b50, 0);
    localHeader.writeUInt16LE(20, 4); // version needed
    localHeader.writeUInt16LE(0, 6); // flags
    localHeader.writeUInt16LE(8, 8); // deflate
    localHeader.writeUInt16LE(0, 10); // mod time
    localHeader.writeUInt16LE(0x5421, 12); // mod date
    localHeader.writeUInt32LE(crc, 14);
    localHeader.writeUInt32LE(compressed.length, 18);
    localHeader.writeUInt32LE(rawBuf.length, 22);
    localHeader.writeUInt16LE(nameBuf.length, 26);
    localHeader.writeUInt16LE(0, 28);

    localChunks.push(localHeader, nameBuf, compressed);

    const centralHeader = Buffer.alloc(46);
    centralHeader.writeUInt32LE(0x02014b50, 0);
    centralHeader.writeUInt16LE(20, 4);
    centralHeader.writeUInt16LE(20, 6);
    centralHeader.writeUInt16LE(0, 8);
    centralHeader.writeUInt16LE(8, 10);
    centralHeader.writeUInt16LE(0, 12);
    centralHeader.writeUInt16LE(0x5421, 14);
    centralHeader.writeUInt32LE(crc, 16);
    centralHeader.writeUInt32LE(compressed.length, 20);
    centralHeader.writeUInt32LE(rawBuf.length, 24);
    centralHeader.writeUInt16LE(nameBuf.length, 28);
    centralHeader.writeUInt16LE(0, 30);
    centralHeader.writeUInt16LE(0, 32);
    centralHeader.writeUInt16LE(0, 34);
    centralHeader.writeUInt16LE(0, 36);
    centralHeader.writeUInt32LE(0, 38);
    centralHeader.writeUInt32LE(offset, 42);

    centralChunks.push(centralHeader, nameBuf);
    offset += localHeader.length + nameBuf.length + compressed.length;
  }

  const centralDir = Buffer.concat(centralChunks);
  const endRecord = Buffer.alloc(22);
  endRecord.writeUInt32LE(0x06054b50, 0);
  endRecord.writeUInt16LE(0, 4);
  endRecord.writeUInt16LE(0, 6);
  endRecord.writeUInt16LE(entries.length, 8);
  endRecord.writeUInt16LE(entries.length, 10);
  endRecord.writeUInt32LE(centralDir.length, 12);
  endRecord.writeUInt32LE(offset, 16);
  endRecord.writeUInt16LE(0, 20);

  return Buffer.concat([...localChunks, centralDir, endRecord]);
}

function collectSystemDiagnostics({
  appVersion = '0.1.0',
  isPackaged = false,
  gpuStatus = null,
  settings = {},
  extensions = [],
  logs = [],
  extra = {},
} = {}) {
  const cpus = os.cpus() || [];
  const raw = {
    collectedAt: new Date().toISOString(),
    app: {
      name: 'FORGEMIND IDE',
      version: appVersion,
      packaged: Boolean(isPackaged),
    },
    runtime: {
      electron: process.versions.electron || null,
      chrome: process.versions.chrome || null,
      node: process.versions.node || null,
      v8: process.versions.v8 || null,
    },
    os: {
      platform: process.platform,
      arch: process.arch,
      release: os.release(),
      totalMemMB: Math.round(os.totalmem() / (1024 * 1024)),
      freeMemMB: Math.round(os.freemem() / (1024 * 1024)),
      cpuModel: cpus[0]?.model || 'unknown',
      cpuCount: cpus.length,
    },
    gpu: gpuStatus || 'unavailable',
    extensions,
    settings,
    logs: Array.isArray(logs) ? logs.slice(-200) : [],
    extra,
  };
  return redactDiagnosticsObject(raw);
}

async function saveDiagnosticsBundle({ dialog, shell, win, repoRoot, diagnosticsPayload }) {
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const defaultPath = path.join(repoRoot || process.cwd(), `forgemind-diagnostics-${stamp}.zip`);
  const res = await dialog.showSaveDialog(win || undefined, {
    title: 'Download FORGEMIND Diagnostics',
    defaultPath,
    filters: [
      { name: 'Diagnostics ZIP Archive', extensions: ['zip'] },
      { name: 'Diagnostics JSON', extensions: ['json'] },
    ],
  });
  if (res.canceled || !res.filePath) {
    return { canceled: true };
  }

  const redacted = redactDiagnosticsObject(diagnosticsPayload);
  const jsonText = `${JSON.stringify(redacted, null, 2)}\n`;
  if (res.filePath.toLowerCase().endsWith('.json')) {
    fs.writeFileSync(res.filePath, jsonText, 'utf8');
  } else {
    const zipBuf = buildZipBuffer([
      { name: 'diagnostics.json', content: jsonText },
      {
        name: 'recent-logs.txt',
        content: Array.isArray(redacted.logs) ? redacted.logs.join('\n') : '',
      },
    ]);
    fs.writeFileSync(res.filePath, zipBuf);
  }
  try {
    shell.showItemInFolder(res.filePath);
  } catch {
    // ignore shell reveal errors
  }
  return { canceled: false, filePath: res.filePath };
}

module.exports = {
  SENSITIVE_KEY_PATTERN,
  sanitizeStringSecrets,
  redactDiagnosticsObject,
  buildZipBuffer,
  collectSystemDiagnostics,
  saveDiagnosticsBundle,
};
