export type BreakpointKind = 'line' | 'conditional' | 'inline' | 'function' | 'logpoint';

export interface BreakpointEntry {
  id: string;
  filePath: string;
  relativePath: string;
  line: number;
  column?: number;
  kind: BreakpointKind;
  condition?: string;
  logMessage?: string;
  functionName?: string;
  enabled: boolean;
  verified: boolean;
}

export interface DebugCallFrame {
  id: number;
  name: string;
  filePath: string;
  line: number;
  column: number;
}

export interface DebugVariableItem {
  name: string;
  value: string;
  type: string;
}

export interface DebugScopeEntry {
  scopeName: string;
  variables: DebugVariableItem[];
}

export interface DebugWatchEntry {
  id: string;
  expression: string;
  value?: string;
  isError?: boolean;
}

export interface DebugConsoleEntry {
  id: string;
  category: string;
  text: string;
}

export interface DebugSnapshot {
  active: boolean;
  paused: boolean;
  noDebug: boolean;
  sessionId: string | null;
  sessionName: string | null;
  hasLaunchJson: boolean;
  breakpoints: BreakpointEntry[];
  callFrames: DebugCallFrame[];
  activeFrameIndex: number;
  scopes: DebugScopeEntry[];
  watches: DebugWatchEntry[];
  consoleEntries: DebugConsoleEntry[];
}

const BP_STORAGE_KEY = 'forgemind.breakpoints.v1';
const WATCH_STORAGE_KEY = 'forgemind.debugWatches.v1';

class DebugServiceImpl {
  private listeners = new Set<() => void>();
  private breakpoints: BreakpointEntry[] = [];
  private watches: DebugWatchEntry[] = [];
  private active = false;
  private paused = false;
  private noDebug = false;
  private sessionId: string | null = null;
  private sessionName: string | null = null;
  private hasLaunchJson = false;
  private callFrames: DebugCallFrame[] = [];
  private activeFrameIndex = 0;
  private scopes: DebugScopeEntry[] = [];
  private consoleEntries: DebugConsoleEntry[] = [];
  private seq = 1;

  constructor() {
    this.loadPersisted();
  }

  private loadPersisted(): void {
    try {
      const rawBp = localStorage.getItem(BP_STORAGE_KEY);
      if (rawBp) {
        const parsed = JSON.parse(rawBp);
        if (Array.isArray(parsed)) this.breakpoints = parsed;
      }
      const rawWatch = localStorage.getItem(WATCH_STORAGE_KEY);
      if (rawWatch) {
        const parsedW = JSON.parse(rawWatch);
        if (Array.isArray(parsedW)) this.watches = parsedW;
      }
    } catch {
      // ignore
    }
  }

  private persist(): void {
    try {
      localStorage.setItem(BP_STORAGE_KEY, JSON.stringify(this.breakpoints));
      localStorage.setItem(WATCH_STORAGE_KEY, JSON.stringify(this.watches));
    } catch {
      // ignore
    }
  }

  private notify(): void {
    for (const cb of this.listeners) cb();
  }

  subscribe(cb: () => void): () => void {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }

  getSnapshot(): DebugSnapshot {
    return {
      active: this.active,
      paused: this.paused,
      noDebug: this.noDebug,
      sessionId: this.sessionId,
      sessionName: this.sessionName,
      hasLaunchJson: this.hasLaunchJson,
      breakpoints: this.breakpoints,
      callFrames: this.callFrames,
      activeFrameIndex: this.activeFrameIndex,
      scopes: this.scopes,
      watches: this.watches,
      consoleEntries: this.consoleEntries,
    };
  }

  getBreakpoints(): BreakpointEntry[] {
    return this.breakpoints;
  }

  setHasLaunchJson(val: boolean): void {
    if (this.hasLaunchJson !== val) {
      this.hasLaunchJson = val;
      this.notify();
    }
  }

  setSessionStarted(sessionId: string | null, sessionName: string | null, noDebug: boolean): void {
    this.active = Boolean(sessionId);
    this.sessionId = sessionId;
    this.sessionName = sessionName;
    this.noDebug = noDebug;
    this.paused = false;
    this.callFrames = [];
    this.scopes = [];
    this.notify();
  }

  setPaused(frames: DebugCallFrame[], scopes: DebugScopeEntry[], activeFrameIndex = 0): void {
    this.active = true;
    this.paused = true;
    this.callFrames = frames;
    this.scopes = scopes;
    this.activeFrameIndex = activeFrameIndex;
    this.notify();
  }

  setScopes(scopes: DebugScopeEntry[], activeFrameIndex: number): void {
    this.scopes = scopes;
    this.activeFrameIndex = activeFrameIndex;
    this.notify();
  }

  setResumed(): void {
    this.paused = false;
    this.notify();
  }

  setTerminated(): void {
    this.active = false;
    this.paused = false;
    this.noDebug = false;
    this.sessionId = null;
    this.sessionName = null;
    this.callFrames = [];
    this.scopes = [];
    this.notify();
  }

  appendConsole(category: string, text: string): void {
    const clean = text.replace(/\n$/, '');
    if (!clean) return;
    this.consoleEntries = [
      ...this.consoleEntries.slice(-250),
      { id: `dbg-log-${Date.now()}-${this.seq++}`, category, text: clean },
    ];
    this.notify();
  }

  clearConsole(): void {
    this.consoleEntries = [];
    this.notify();
  }

  applyVerification(results: Array<{ id: string; verified: boolean }>): void {
    const map = new Map(results.map((r) => [r.id, r.verified]));
    let changed = false;
    this.breakpoints = this.breakpoints.map((bp) => {
      if (!map.has(bp.id)) return bp;
      const v = Boolean(map.get(bp.id));
      if (bp.verified !== v) changed = true;
      return { ...bp, verified: v };
    });
    if (changed) {
      this.persist();
      this.notify();
    }
  }

  toggleBreakpoint(filePath: string, relativePath: string, line: number): BreakpointEntry | null {
    const existing = this.breakpoints.find(
      (bp) => bp.filePath === filePath && bp.line === line && bp.kind !== 'function'
    );
    if (existing) {
      this.breakpoints = this.breakpoints.filter((bp) => bp.id !== existing.id);
      this.persist();
      this.notify();
      return null;
    }
    const created: BreakpointEntry = {
      id: `bp-${Date.now()}-${this.seq++}`,
      filePath,
      relativePath,
      line,
      kind: 'line',
      enabled: true,
      verified: true,
    };
    this.breakpoints = [...this.breakpoints, created];
    this.persist();
    this.notify();
    return created;
  }

  upsertSpecialBreakpoint(entry: Omit<BreakpointEntry, 'id' | 'enabled' | 'verified'>): BreakpointEntry {
    const existingIdx = this.breakpoints.findIndex(
      (bp) =>
        (entry.kind === 'function' && bp.kind === 'function' && bp.functionName === entry.functionName) ||
        (entry.kind !== 'function' && bp.filePath === entry.filePath && bp.line === entry.line && bp.column === entry.column)
    );
    const nextEntry: BreakpointEntry = {
      id: existingIdx >= 0 ? this.breakpoints[existingIdx].id : `bp-${Date.now()}-${this.seq++}`,
      enabled: true,
      verified: true,
      ...entry,
    };
    if (existingIdx >= 0) {
      const next = [...this.breakpoints];
      next[existingIdx] = nextEntry;
      this.breakpoints = next;
    } else {
      this.breakpoints = [...this.breakpoints, nextEntry];
    }
    this.persist();
    this.notify();
    return nextEntry;
  }

  toggleBreakpointEnabled(id: string): void {
    this.breakpoints = this.breakpoints.map((bp) =>
      bp.id === id ? { ...bp, enabled: !bp.enabled } : bp
    );
    this.persist();
    this.notify();
  }

  removeBreakpoint(id: string): void {
    this.breakpoints = this.breakpoints.filter((bp) => bp.id !== id);
    this.persist();
    this.notify();
  }

  enableAllBreakpoints(): void {
    this.breakpoints = this.breakpoints.map((bp) => ({ ...bp, enabled: true }));
    this.persist();
    this.notify();
  }

  disableAllBreakpoints(): void {
    this.breakpoints = this.breakpoints.map((bp) => ({ ...bp, enabled: false }));
    this.persist();
    this.notify();
  }

  removeAllBreakpoints(): void {
    this.breakpoints = [];
    this.persist();
    this.notify();
  }

  addWatch(expression: string): void {
    const clean = expression.trim();
    if (!clean) return;
    this.watches = [
      ...this.watches,
      { id: `watch-${Date.now()}-${this.seq++}`, expression: clean },
    ];
    this.persist();
    this.notify();
  }

  removeWatch(id: string): void {
    this.watches = this.watches.filter((w) => w.id !== id);
    this.persist();
    this.notify();
  }

  updateWatchResult(id: string, value: string, isError: boolean): void {
    this.watches = this.watches.map((w) =>
      w.id === id ? { ...w, value, isError } : w
    );
    this.notify();
  }

  resetForTesting(): void {
    this.breakpoints = [];
    this.watches = [];
    this.consoleEntries = [];
    this.active = false;
    this.paused = false;
    this.noDebug = false;
    this.sessionId = null;
    this.sessionName = null;
    this.hasLaunchJson = false;
    this.callFrames = [];
    this.scopes = [];
    this.notify();
  }
}

export const debugService = new DebugServiceImpl();
