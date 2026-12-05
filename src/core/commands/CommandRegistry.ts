import { areWhenClausesMutuallyExclusive, type CommandExecutionContext } from './CommandContext';
import { canonicalizeShortcut, formatShortcutLabel, isMacPlatform } from './ShortcutParser';

export type CommandCategory =
  | 'File'
  | 'Edit'
  | 'Selection'
  | 'View'
  | 'Go'
  | 'Run'
  | 'Terminal'
  | 'Help';

export interface CommandDefinition {
  id: string;
  title: string;
  getTitle?: () => string;
  category: CommandCategory;
  description?: string;
  defaultShortcut?: string;
  macShortcut?: string;
  when?: (ctx: CommandExecutionContext) => boolean;
  whenExpr?: string;
  priority?: number;
  visible?: (ctx: CommandExecutionContext) => boolean;
  requiresPermission?: string;
  execute: (ctx: CommandExecutionContext, args?: Record<string, unknown>) => Promise<void> | void;
}

export interface ShortcutConflict {
  shortcut: string;
  commandIds: string[];
}

const KEYBINDING_STORAGE_KEY = 'forgemind.customKeybindings.v1';
const RECENTS_STORAGE_KEY = 'forgemind.recentCommands.v1';

export class CommandRegistry {
  private commands = new Map<string, CommandDefinition>();
  private customShortcuts: Record<string, string> = {};
  private recentCommandIds: string[] = [];
  private listeners = new Set<() => void>();

  constructor(loadStorage = true) {
    if (loadStorage) {
      this.loadPersistedState();
    }
  }

  private loadPersistedState(): void {
    try {
      const rawKb = localStorage.getItem(KEYBINDING_STORAGE_KEY);
      if (rawKb) {
        const parsed = JSON.parse(rawKb);
        if (parsed && typeof parsed === 'object') {
          this.customShortcuts = parsed as Record<string, string>;
        }
      }
      const rawRec = localStorage.getItem(RECENTS_STORAGE_KEY);
      if (rawRec) {
        const parsedRec = JSON.parse(rawRec);
        if (Array.isArray(parsedRec)) {
          this.recentCommandIds = parsedRec.map(String).slice(0, 15);
        }
      }
    } catch {
      // ignore storage errors
    }
  }

  private persistShortcuts(): void {
    try {
      localStorage.setItem(KEYBINDING_STORAGE_KEY, JSON.stringify(this.customShortcuts));
    } catch {
      // ignore
    }
    this.notify();
  }

  private notify(): void {
    for (const cb of this.listeners) cb();
  }

  notifyChange(): void {
    this.notify();
  }

  subscribe(cb: () => void): () => void {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }

  register(def: CommandDefinition): void {
    this.commands.set(def.id, def);
  }

  registerMany(defs: CommandDefinition[]): void {
    for (const d of defs) this.commands.set(d.id, d);
    this.notify();
  }

  clear(): void {
    this.commands.clear();
  }

  get(id: string): CommandDefinition | undefined {
    return this.commands.get(id);
  }

  listAll(): CommandDefinition[] {
    return Array.from(this.commands.values());
  }

  getRawShortcut(commandId: string, mac = isMacPlatform()): string | undefined {
    if (Object.prototype.hasOwnProperty.call(this.customShortcuts, commandId)) {
      return this.customShortcuts[commandId] || undefined;
    }
    const def = this.commands.get(commandId);
    if (!def) return undefined;
    return mac && def.macShortcut ? def.macShortcut : def.defaultShortcut;
  }

  getDisplayShortcut(commandId: string, mac = isMacPlatform()): string {
    const raw = this.getRawShortcut(commandId, mac);
    return formatShortcutLabel(raw, mac);
  }

  setCustomShortcut(commandId: string, shortcut: string): void {
    const clean = shortcut.trim();
    if (!clean) {
      this.customShortcuts[commandId] = '';
    } else {
      this.customShortcuts[commandId] = clean;
    }
    this.persistShortcuts();
  }

  removeCustomShortcut(commandId: string): void {
    this.customShortcuts[commandId] = '';
    this.persistShortcuts();
  }

  resetAllShortcuts(): void {
    this.customShortcuts = {};
    this.persistShortcuts();
  }

  exportKeybindingsJson(): string {
    const payload = this.listAll().map((c) => ({
      id: c.id,
      shortcut: this.getRawShortcut(c.id) ?? '',
    }));
    return JSON.stringify(payload, null, 2);
  }

  importKeybindingsJson(jsonStr: string): number {
    const parsed = JSON.parse(jsonStr);
    if (!Array.isArray(parsed)) {
      throw new Error('Keybindings JSON must be an array of { id, shortcut } objects.');
    }
    let count = 0;
    for (const item of parsed) {
      if (item && typeof item.id === 'string' && typeof item.shortcut === 'string') {
        this.customShortcuts[item.id] = item.shortcut.trim();
        count += 1;
      }
    }
    this.persistShortcuts();
    return count;
  }

  detectConflicts(mac = isMacPlatform()): ShortcutConflict[] {
    const byKey = new Map<string, CommandDefinition[]>();
    for (const def of this.commands.values()) {
      const sc = this.getRawShortcut(def.id, mac);
      if (!sc) continue;
      const canon = canonicalizeShortcut(sc);
      if (!canon) continue;
      const list = byKey.get(canon) ?? [];
      list.push(def);
      byKey.set(canon, list);
    }
    const conflicts: ShortcutConflict[] = [];
    for (const [shortcut, defs] of byKey.entries()) {
      if (defs.length <= 1) continue;
      const conflictingIds = new Set<string>();
      for (let i = 0; i < defs.length; i += 1) {
        for (let j = i + 1; j < defs.length; j += 1) {
          if (!areWhenClausesMutuallyExclusive(defs[i].whenExpr, defs[j].whenExpr)) {
            conflictingIds.add(defs[i].id);
            conflictingIds.add(defs[j].id);
          }
        }
      }
      if (conflictingIds.size > 1) {
        conflicts.push({ shortcut, commandIds: Array.from(conflictingIds) });
      }
    }
    return conflicts;
  }

  recordRecent(commandId: string): void {
    this.recentCommandIds = [commandId, ...this.recentCommandIds.filter((id) => id !== commandId)].slice(
      0,
      15
    );
    try {
      localStorage.setItem(RECENTS_STORAGE_KEY, JSON.stringify(this.recentCommandIds));
    } catch {
      // ignore
    }
  }

  getRecentCommandIds(): string[] {
    return [...this.recentCommandIds];
  }
}
