export interface NavSelectionRange {
  startLineNumber: number;
  startColumn: number;
  endLineNumber: number;
  endColumn: number;
}

export interface NavigationEntry {
  filePath: string;
  line: number;
  column: number;
  selection?: NavSelectionRange;
}

export interface NavigationStateSnapshot {
  canGoBack: boolean;
  canGoForward: boolean;
  index: number;
  length: number;
  lastEditLocation: NavigationEntry | null;
}

const MAX_HISTORY_ENTRIES = 50;

function entriesAdjacentEqual(a: NavigationEntry | undefined, b: NavigationEntry): boolean {
  if (!a) return false;
  return a.filePath === b.filePath && a.line === b.line && a.column === b.column;
}

export class NavigationHistoryService {
  private entries: NavigationEntry[] = [];
  private cursor = -1;
  private lastEdit: NavigationEntry | null = null;
  private isRestoring = false;
  private listeners = new Set<(state: NavigationStateSnapshot) => void>();

  subscribe(cb: (state: NavigationStateSnapshot) => void): () => void {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }

  private notify(): void {
    const snap = this.getState();
    for (const cb of this.listeners) cb(snap);
  }

  getState(): NavigationStateSnapshot {
    return {
      canGoBack: this.cursor > 0,
      canGoForward: this.cursor >= 0 && this.cursor < this.entries.length - 1,
      index: this.cursor,
      length: this.entries.length,
      lastEditLocation: this.lastEdit ? { ...this.lastEdit } : null,
    };
  }

  getEntries(): NavigationEntry[] {
    return this.entries.map((e) => ({ ...e }));
  }

  getCurrent(): NavigationEntry | null {
    if (this.cursor < 0 || this.cursor >= this.entries.length) return null;
    return { ...this.entries[this.cursor] };
  }

  clear(): void {
    this.entries = [];
    this.cursor = -1;
    this.lastEdit = null;
    this.notify();
  }

  /**
   * Pushes a navigation stop onto the stack, truncating any forward entries when navigating
   * after going Back, dropping adjacent duplicates, and capping at 50 entries.
   */
  push(entry: NavigationEntry): void {
    if (this.isRestoring || !entry.filePath) return;
    const clean: NavigationEntry = {
      filePath: entry.filePath,
      line: Math.max(1, Math.round(entry.line || 1)),
      column: Math.max(1, Math.round(entry.column || 1)),
      selection: entry.selection ? { ...entry.selection } : undefined,
    };

    const current = this.entries[this.cursor];
    if (entriesAdjacentEqual(current, clean)) {
      if (clean.selection && current) {
        this.entries[this.cursor] = clean;
      }
      return;
    }

    const base = this.cursor >= 0 ? this.entries.slice(0, this.cursor + 1) : [];
    base.push(clean);

    if (base.length > MAX_HISTORY_ENTRIES) {
      const overflow = base.length - MAX_HISTORY_ENTRIES;
      this.entries = base.slice(overflow);
    } else {
      this.entries = base;
    }
    this.cursor = this.entries.length - 1;
    this.notify();
  }

  /**
   * Checks whether a cursor position move inside the same file represents a jump
   * (> 10 lines difference) rather than normal typing/arrow key movement.
   */
  recordCursorMove(prevLine: number | null, next: NavigationEntry): boolean {
    if (this.isRestoring) return false;
    if (prevLine === null) return false;
    if (Math.abs(next.line - prevLine) > 10) {
      this.push(next);
      return true;
    }
    return false;
  }

  back(): NavigationEntry | null {
    if (this.cursor <= 0) return null;
    this.cursor -= 1;
    this.notify();
    return this.getCurrent();
  }

  forward(): NavigationEntry | null {
    if (this.cursor < 0 || this.cursor >= this.entries.length - 1) return null;
    this.cursor += 1;
    this.notify();
    return this.getCurrent();
  }

  setRestoring(active: boolean): void {
    this.isRestoring = active;
  }

  recordEditLocation(entry: NavigationEntry): void {
    if (!entry.filePath) return;
    this.lastEdit = {
      filePath: entry.filePath,
      line: Math.max(1, Math.round(entry.line || 1)),
      column: Math.max(1, Math.round(entry.column || 1)),
      selection: entry.selection ? { ...entry.selection } : undefined,
    };
    this.notify();
  }

  getLastEditLocation(): NavigationEntry | null {
    return this.lastEdit ? { ...this.lastEdit } : null;
  }
}

export const navigationHistory = new NavigationHistoryService();
