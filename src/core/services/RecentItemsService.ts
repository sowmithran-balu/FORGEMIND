export interface RecentEntry {
  kind: 'file' | 'folder' | 'workspace';
  path: string;
  label: string;
  openedAt: string;
}

const STORAGE_KEY = 'forgemind.recentItems.v1';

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

export function recordRecentItem(entry: Omit<RecentEntry, 'openedAt'>): RecentEntry[] {
  const current = loadRecentItems();
  const next: RecentEntry[] = [
    { ...entry, openedAt: new Date().toISOString() },
    ...current.filter((item) => !(item.kind === entry.kind && item.path === entry.path)),
  ].slice(0, 15);
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    // ignore storage errors
  }
  return next;
}

export function removeRecentItem(path: string): RecentEntry[] {
  const next = loadRecentItems().filter((item) => item.path !== path);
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
