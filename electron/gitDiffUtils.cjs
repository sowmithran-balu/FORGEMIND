/**
 * Pure parser for `git diff -U0` unified hunks and in-memory buffer hunk fallback.
 * Produces structured hunks usable in Electron main, renderer gutter decorations, and Vitest.
 */

function parseUnifiedDiffHunks(diffText) {
  const lines = String(diffText || '').split(/\r?\n/);
  const hunks = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];
    const headerMatch = line.match(/^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/);
    if (!headerMatch) {
      i += 1;
      continue;
    }

    const oldStart = Number(headerMatch[1]);
    const oldCount = headerMatch[2] === undefined ? 1 : Number(headerMatch[2]);
    const newStart = Number(headerMatch[3]);
    const newCount = headerMatch[4] === undefined ? 1 : Number(headerMatch[4]);

    const removedLines = [];
    const addedLines = [];
    i += 1;
    while (i < lines.length && !lines[i].startsWith('@@') && !lines[i].startsWith('diff --git')) {
      const bodyLine = lines[i];
      if (bodyLine.startsWith('-') && !bodyLine.startsWith('---')) {
        removedLines.push(bodyLine.slice(1));
      } else if (bodyLine.startsWith('+') && !bodyLine.startsWith('+++')) {
        addedLines.push(bodyLine.slice(1));
      }
      i += 1;
    }

    let kind = 'modified';
    if (oldCount === 0 && newCount > 0) kind = 'added';
    else if (newCount === 0 && oldCount > 0) kind = 'deleted';

    const startLine = kind === 'deleted' ? Math.max(1, newStart) : Math.max(1, newStart);
    const endLine =
      kind === 'deleted' ? startLine : Math.max(startLine, startLine + Math.max(1, newCount) - 1);

    hunks.push({
      kind,
      startLine,
      endLine,
      oldStart,
      oldCount,
      newStart,
      newCount,
      originalText: removedLines.join('\n'),
      modifiedText: addedLines.join('\n'),
    });
  }

  return hunks;
}

/**
 * Computes line hunks comparing `headContent` vs `currentContent` (used when an open
 * buffer has unsaved edits between saves) without requiring disk write first.
 */
function computeBufferDiffHunks(headContent, currentContent) {
  if (headContent == null || currentContent == null) return [];
  const oldLines = String(headContent).split(/\r?\n/);
  const newLines = String(currentContent).split(/\r?\n/);

  // Trim matching prefix & suffix first for O(1) steady-state perf on normal files
  let prefix = 0;
  while (
    prefix < oldLines.length &&
    prefix < newLines.length &&
    oldLines[prefix] === newLines[prefix]
  ) {
    prefix += 1;
  }
  if (prefix === oldLines.length && prefix === newLines.length) return [];

  let oldEnd = oldLines.length - 1;
  let newEnd = newLines.length - 1;
  while (oldEnd >= prefix && newEnd >= prefix && oldLines[oldEnd] === newLines[newEnd]) {
    oldEnd -= 1;
    newEnd -= 1;
  }

  // LCS within differing window (capped safely for huge files)
  const aLen = oldEnd - prefix + 1;
  const bLen = newEnd - prefix + 1;
  if (aLen * bLen > 400000) {
    const startLine = prefix + 1;
    const endLine = Math.max(startLine, newEnd + 1);
    return [
      {
        kind: aLen === 0 ? 'added' : bLen === 0 ? 'deleted' : 'modified',
        startLine,
        endLine,
        oldStart: prefix + 1,
        oldCount: aLen,
        newStart: startLine,
        newCount: bLen,
        originalText: oldLines.slice(prefix, oldEnd + 1).join('\n'),
        modifiedText: newLines.slice(prefix, newEnd + 1).join('\n'),
      },
    ];
  }

  const dp = Array.from({ length: aLen + 1 }, () => new Int32Array(bLen + 1));
  for (let i = aLen - 1; i >= 0; i -= 1) {
    for (let j = bLen - 1; j >= 0; j -= 1) {
      dp[i][j] =
        oldLines[prefix + i] === newLines[prefix + j]
          ? 1 + dp[i + 1][j + 1]
          : Math.max(dp[i + 1][j], dp[i][j + 1]);
    }
  }

  const rawOps = [];
  let i = 0;
  let j = 0;
  while (i < aLen && j < bLen) {
    if (oldLines[prefix + i] === newLines[prefix + j]) {
      rawOps.push({ type: 'eq', oi: prefix + i, ni: prefix + j });
      i += 1;
      j += 1;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      rawOps.push({ type: 'del', oi: prefix + i, line: oldLines[prefix + i] });
      i += 1;
    } else {
      rawOps.push({ type: 'add', ni: prefix + j, line: newLines[prefix + j] });
      j += 1;
    }
  }
  while (i < aLen) {
    rawOps.push({ type: 'del', oi: prefix + i, line: oldLines[prefix + i] });
    i += 1;
  }
  while (j < bLen) {
    rawOps.push({ type: 'add', ni: prefix + j, line: newLines[prefix + j] });
    j += 1;
  }

  const hunks = [];
  let k = 0;
  while (k < rawOps.length) {
    if (rawOps[k].type === 'eq') {
      k += 1;
      continue;
    }
    const dels = [];
    const adds = [];
    const firstOpIdx = k;
    let prevNewLine = prefix;
    if (firstOpIdx > 0 && rawOps[firstOpIdx - 1].ni !== undefined) {
      prevNewLine = rawOps[firstOpIdx - 1].ni + 1;
    }
    while (k < rawOps.length && rawOps[k].type !== 'eq') {
      if (rawOps[k].type === 'del') dels.push(rawOps[k]);
      else adds.push(rawOps[k]);
      k += 1;
    }
    const kind =
      adds.length > 0 && dels.length === 0
        ? 'added'
        : dels.length > 0 && adds.length === 0
        ? 'deleted'
        : 'modified';
    const startLine =
      adds.length > 0 ? adds[0].ni + 1 : Math.max(1, prevNewLine);
    const endLine =
      adds.length > 0 ? adds[adds.length - 1].ni + 1 : startLine;

    hunks.push({
      kind,
      startLine,
      endLine,
      oldStart: dels[0] ? dels[0].oi + 1 : startLine,
      oldCount: dels.length,
      newStart: startLine,
      newCount: adds.length,
      originalText: dels.map((d) => d.line).join('\n'),
      modifiedText: adds.map((a) => a.line).join('\n'),
    });
  }

  return hunks;
}

module.exports = {
  parseUnifiedDiffHunks,
  computeBufferDiffHunks,
};
