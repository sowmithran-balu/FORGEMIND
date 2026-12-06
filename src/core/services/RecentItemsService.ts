export interface RecentEntry {
  kind: 'file' | 'folder' | 'workspace';
  path: string;
  label: string;
  openedAt: string;
}

export interface ClosedEditorEntry {
  path: string;
  name?: string;
  line: number;
  column: number;
  isUntitled?: boolean;
  content?: string;
}

const STORAGE_KEY = 'forgemind.recentItems.v1';
const MAX_PER_KIND = 10;

const closedEditorStack: ClosedEditorEntry[] = [];

export function loadRecentItems(): RecentEntry[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function enforcePerKindCap(entries: RecentEntry[]): RecentEntry[] {
  const counts: Record<RecentEntry['kind'], number> = { file: 0, folder: 0, workspace: 0 };
  const result: RecentEntry[] = [];
  for (const item of entries) {
    const k = item.kind || 'file';
    if (counts[k] < MAX_PER_KIND) {
      counts[k] += 1;
      result.push(item);
    }
  }
  return result;
}

export function recordRecentItem(entry: Omit<RecentEntry, 'openedAt'>): RecentEntry[] {
  const current = loadRecentItems();
  const normPath = entry.path;
  const unfiltered: RecentEntry[] = [
    { ...entry, openedAt: new Date().toISOString() },
    ...current.filter((item) => !(item.kind === entry.kind && item.path === normPath)),
  ];
  const next = enforcePerKindCap(unfiltered);
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    // ignore storage errors
  }
  return next;
}

export function removeRecentItem(targetPath: string): RecentEntry[] {
  const next = loadRecentItems().filter((item) => item.path !== targetPath);
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    // ignore
  }
  return next;
}

export function clearRecentItems(): void {
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch {
    // ignore
  }
}

export function getGroupedRecentItems(entries: RecentEntry[] = loadRecentItems()): {
  files: RecentEntry[];
  folders: RecentEntry[];
  workspaces: RecentEntry[];
} {
  return {
    files: entries.filter((e) => e.kind === 'file').slice(0, MAX_PER_KIND),
    folders: entries.filter((e) => e.kind === 'folder').slice(0, MAX_PER_KIND),
    workspaces: entries.filter((e) => e.kind === 'workspace').slice(0, MAX_PER_KIND),
  };
}

export async function pruneMissingRecentItems(
  existsFn: (p: string) => Promise<boolean>
): Promise<RecentEntry[]> {
  const current = loadRecentItems();
  const kept: RecentEntry[] = [];
  for (const item of current) {
    if (item.path.startsWith('browser://')) {
      kept.push(item);
      continue;
    }
    const ok = await existsFn(item.path).catch(() => false);
    if (ok) kept.push(item);
  }
  if (kept.length !== current.length) {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(kept));
    } catch {
      // ignore
    }
  }
  return kept;
}

export function shortenPathWithHome(fullPath: string, homeDir?: string): string {
  if (!fullPath) return '';
  if (homeDir && fullPath.toLowerCase().startsWith(homeDir.toLowerCase())) {
    return `~${fullPath.slice(homeDir.length)}`;
  }
  return fullPath;
}

export function pushClosedEditor(entry: ClosedEditorEntry): void {
  if (!entry.path || entry.path.startsWith('welcome://')) {
    return;
  }
  const filtered = closedEditorStack.filter((item) => item.path !== entry.path);
  closedEditorStack.length = 0;
  closedEditorStack.push(...filtered, entry);
  if (closedEditorStack.length > 25) {
    closedEditorStack.shift();
  }
}

export function popClosedEditor(): ClosedEditorEntry | undefined {
  return closedEditorStack.pop();
}

export function canReopenClosedEditor(): boolean {
  return closedEditorStack.length > 0;
}

export function clearClosedEditorsForTesting(): void {
  closedEditorStack.length = 0;
}
