import { getBridge } from './desktopBridge';
import type {
  WorkspaceReplaceResult,
  WorkspaceReplaceTarget,
  WorkspaceSearchFileGroup,
  WorkspaceSearchQuery,
} from '../types/forgemind';

function escapeRx(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function buildClientSearchRegex(opts: {
  query: string;
  matchCase?: boolean;
  wholeWord?: boolean;
  isRegex?: boolean;
}): RegExp | null {
  if (!opts.query) return null;
  let pattern = opts.isRegex ? opts.query : escapeRx(opts.query);
  if (opts.wholeWord) pattern = `\\b(?:${pattern})\\b`;
  try {
    return new RegExp(pattern, opts.matchCase ? 'g' : 'gi');
  } catch {
    return null;
  }
}

export async function runStreamingWorkspaceSearch(
  params: WorkspaceSearchQuery,
  handlers: {
    onGroup: (group: WorkspaceSearchFileGroup) => void;
    onDone: (summary: { totalMatches: number; totalFiles: number; canceled: boolean }) => void;
  },
  signal?: AbortSignal
): Promise<void> {
  if (!params.query) {
    handlers.onDone({ totalMatches: 0, totalFiles: 0, canceled: false });
    return;
  }

  // Native Electron streaming ripgrep / async fs walk path
  if (typeof window !== 'undefined' && window.api?.searchInFiles) {
    const unsubMatch = window.api.onSearchMatch(({ searchId, group }) => {
      if (searchId === params.searchId && !signal?.aborted) {
        handlers.onGroup(group);
      }
    });
    const onAbort = () => {
      void window.api?.cancelSearch(params.searchId);
    };
    signal?.addEventListener('abort', onAbort, { once: true });
    try {
      const summary = await window.api.searchInFiles(params);
      handlers.onDone(summary);
    } finally {
      signal?.removeEventListener('abort', onAbort);
      unsubMatch();
    }
    return;
  }

  // Browser / HTTP fallback search grouping results cleanly
  const bridge = getBridge();
  const rx = buildClientSearchRegex(params);
  if (!rx) {
    handlers.onDone({ totalMatches: 0, totalFiles: 0, canceled: false });
    return;
  }

  const rawMatches = await bridge.workspace.searchFiles(params.workspaceRoot, params.query);
  if (signal?.aborted) {
    handlers.onDone({ totalMatches: 0, totalFiles: 0, canceled: true });
    return;
  }

  const excludeTokens = (params.excludeGlob ?? 'node_modules, .git, dist, build')
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);

  const uniqueFiles = new Map<string, string>();
  for (const m of rawMatches) {
    const relLow = m.relativePath.toLowerCase();
    if (excludeTokens.some((ex) => relLow.includes(ex))) continue;
    uniqueFiles.set(m.path, m.relativePath);
  }

  let totalMatches = 0;
  let totalFiles = 0;

  for (const [filePath, relPath] of uniqueFiles.entries()) {
    if (signal?.aborted) break;
    const read = await bridge.workspace.readFile(params.workspaceRoot, filePath).catch(() => null);
    if (!read || read.binary || read.tooLarge) continue;
    const lines = read.content.split(/\r?\n/);
    const fileMatches: WorkspaceSearchFileGroup['matches'] = [];
    for (let i = 0; i < lines.length; i += 1) {
      rx.lastIndex = 0;
      let match: RegExpExecArray | null;
      while ((match = rx.exec(lines[i])) !== null) {
        if (match[0].length === 0) {
          rx.lastIndex += 1;
          continue;
        }
        fileMatches.push({
          line: i + 1,
          column: match.index + 1,
          matchLength: match[0].length,
          matchText: match[0],
          lineText: lines[i].slice(0, 300),
        });
        totalMatches += 1;
      }
    }
    if (fileMatches.length > 0) {
      totalFiles += 1;
      handlers.onGroup({ path: filePath, relativePath: relPath, matches: fileMatches });
    }
  }

  handlers.onDone({ totalMatches, totalFiles, canceled: Boolean(signal?.aborted) });
}

export async function replaceInClosedFiles(opts: {
  workspaceRoot: string;
  targets: WorkspaceReplaceTarget[];
  searchOptions: Omit<WorkspaceSearchQuery, 'searchId' | 'workspaceRoot'>;
  replacement: string;
}): Promise<WorkspaceReplaceResult> {
  if (typeof window !== 'undefined' && window.api?.replaceInFiles) {
    return window.api.replaceInFiles(opts);
  }

  const bridge = getBridge();
  const rx = buildClientSearchRegex(opts.searchOptions);
  if (!rx) return { updatedFiles: [], totalReplacements: 0 };

  const updatedFiles: Array<{ path: string; replacements: number }> = [];
  let totalReplacements = 0;

  for (const target of opts.targets) {
    const file = await bridge.workspace.readFile(opts.workspaceRoot, target.path).catch(() => null);
    if (!file || file.binary || file.tooLarge) continue;
    const eol = file.content.includes('\r\n') ? '\r\n' : '\n';
    const lines = file.content.split(/\r?\n/);
    let count = 0;
    if (target.matches && target.matches.length > 0) {
      const sorted = [...target.matches].sort((a, b) =>
        b.line !== a.line ? b.line - a.line : b.column - a.column
      );
      for (const item of sorted) {
        const idx = item.line - 1;
        if (idx < 0 || idx >= lines.length) continue;
        const colIdx = item.column - 1;
        if (colIdx >= 0 && colIdx + item.matchLength <= lines[idx].length) {
          lines[idx] =
            lines[idx].slice(0, colIdx) + opts.replacement + lines[idx].slice(colIdx + item.matchLength);
          count += 1;
        }
      }
      if (count > 0) {
        await bridge.workspace.writeFile(opts.workspaceRoot, target.path, lines.join(eol));
      }
    } else {
      const replaced = file.content.replace(rx, () => {
        count += 1;
        return opts.replacement;
      });
      if (count > 0) {
        await bridge.workspace.writeFile(opts.workspaceRoot, target.path, replaced);
      }
    }
    if (count > 0) {
      updatedFiles.push({ path: target.path, replacements: count });
      totalReplacements += count;
    }
  }

  return { updatedFiles, totalReplacements };
}
