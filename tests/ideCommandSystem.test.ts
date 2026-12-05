import { describe, it, expect, beforeEach, vi } from 'vitest';
import { CommandRegistry } from '../src/core/commands/CommandRegistry';
import { CommandExecutor } from '../src/core/commands/CommandExecutor';
import { KeyboardShortcutManager } from '../src/core/commands/KeyboardShortcutManager';
import type { CommandExecutionContext } from '../src/core/commands/CommandContext';
import type { MenuItemNode } from '../src/core/commands/MenuManager';
import { registerIdeCommands, type IdeCommandHandlers } from '../src/core/commands/registerIdeCommands';
import { buildAllMenus } from '../src/core/menus/menuSpecs';
import { formatShortcutLabel, parseShortcut } from '../src/core/commands/ShortcutParser';
import { editorService } from '../src/core/services/EditorService';
import {
  clearRecentItems,
  loadRecentItems,
  recordRecentItem,
  removeRecentItem,
} from '../src/core/services/RecentItemsService';
import { createProfile, loadProfiles } from '../src/core/services/ProfileService';

function createMemoryStorage() {
  const store = new Map<string, string>();
  return {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k),
    clear: () => void store.clear(),
  };
}

function makeContext(overrides: Partial<CommandExecutionContext> = {}): CommandExecutionContext {
  return {
    workspacePath: 'C:/repo/forgemind',
    workspaceName: 'FORGEMIND',
    extraRoots: [],
    activeTab: null,
    tabs: [],
    hasActiveTab: false,
    hasDirtyTabs: false,
    hasSelection: false,
    activeSection: 'editor-workspace',
    showExplorer: true,
    showTerminal: true,
    showAssistant: true,
    autoSave: false,
    zenMode: false,
    zoomLevel: 0,
    isDesktop: false,
    focusZone: 'workbench',
    ...overrides,
  };
}

function makeHandlers(): IdeCommandHandlers {
  return {
    newTextFile: vi.fn(),
    openNewFileDialog: vi.fn(),
    newWindow: vi.fn(),
    openProfileWindowDialog: vi.fn(),
    openFileDialog: vi.fn(),
    openFolderDialog: vi.fn(),
    openWorkspaceFileDialog: vi.fn(),
    addFolderToWorkspace: vi.fn(),
    saveWorkspaceAs: vi.fn(),
    duplicateWorkspace: vi.fn(),
    saveActiveFile: vi.fn(),
    saveAsActiveFile: vi.fn(),
    saveAllFiles: vi.fn(),
    shareWorkspacePath: vi.fn(),
    shareActiveFilePath: vi.fn(),
    shareWorkspaceSummary: vi.fn(),
    toggleAutoSave: vi.fn(),
    revertActiveFile: vi.fn(),
    closeActiveEditor: vi.fn(),
    closeFolder: vi.fn(),
    closeWindow: vi.fn(),
    exitApp: vi.fn(),
    openCommandPalette: vi.fn(),
    openQuickOpen: vi.fn(),
    selectSection: vi.fn(),
    openKeyboardShortcuts: vi.fn(),
    toggleExplorer: vi.fn(),
    toggleTerminal: vi.fn(),
    toggleAssistant: vi.fn(),
    focusExplorerSearch: vi.fn(),
    toggleZenMode: vi.fn(),
    toggleFullScreen: vi.fn(),
    zoomIn: vi.fn(),
    zoomOut: vi.fn(),
    zoomReset: vi.fn(),
    showProblems: vi.fn(),
    showOutput: vi.fn(),
    goBack: vi.fn(),
    goForward: vi.fn(),
    nextEditorTab: vi.fn(),
    previousEditorTab: vi.fn(),
    runMenuAction: vi.fn(),
    terminalMenuAction: vi.fn(),
    helpMenuAction: vi.fn(),
    reportStatus: vi.fn(),
  };
}

function collectCommandIds(nodes: MenuItemNode[], out: string[] = []): string[] {
  for (const node of nodes) {
    if (node.type === 'command') out.push(node.commandId);
    else if (node.type === 'submenu') collectCommandIds(node.items, out);
  }
  return out;
}

function makeKeyEvent(
  key: string,
  mods: { ctrlKey?: boolean; shiftKey?: boolean; altKey?: boolean; metaKey?: boolean } = {}
): KeyboardEvent {
  let defaultPrevented = false;
  return {
    key,
    ctrlKey: Boolean(mods.ctrlKey),
    shiftKey: Boolean(mods.shiftKey),
    altKey: Boolean(mods.altKey),
    metaKey: Boolean(mods.metaKey),
    get defaultPrevented() {
      return defaultPrevented;
    },
    preventDefault: () => {
      defaultPrevented = true;
    },
    target: null,
  } as unknown as KeyboardEvent;
}

describe('FORGEMIND Central Command, Menu & Chord Shortcut System', () => {
  beforeEach(() => {
    vi.stubGlobal('localStorage', createMemoryStorage());
  });

  it('registers every command referenced across all 8 top-level menus without decorative items', () => {
    const registry = new CommandRegistry(false);
    const handlers = makeHandlers();
    registerIdeCommands(registry, handlers);

    const menus = buildAllMenus({
      autoSave: false,
      profiles: loadProfiles(),
      recentItems: [],
      onOpenRecent: vi.fn(),
      onClearRecent: vi.fn(),
      onOpenWithProfile: vi.fn(),
      showExplorer: true,
      showTerminal: true,
      showAssistant: true,
      zenMode: false,
    });

    expect(menus.map((m) => m.id)).toEqual([
      'File',
      'Edit',
      'Selection',
      'View',
      'Go',
      'Run',
      'Terminal',
      'Help',
    ]);

    for (const menu of menus) {
      const cmdIds = collectCommandIds(menu.items);
      expect(cmdIds.length).toBeGreaterThan(0);
      for (const id of cmdIds) {
        const def = registry.get(id);
        expect(def, `Missing command definition for menu item ${id}`).toBeDefined();
      }
    }
  });

  it('executes single-key and two-key chord shortcuts identically to direct command execution', async () => {
    const registry = new CommandRegistry(false);
    const executor = new CommandExecutor(registry);
    const handlers = makeHandlers();
    registerIdeCommands(registry, handlers);

    let ctx = makeContext({ hasActiveTab: true, hasDirtyTabs: true });
    const chordEvents: Array<string | null> = [];
    const manager = new KeyboardShortcutManager(
      registry,
      executor,
      () => ctx,
      (lbl) => chordEvents.push(lbl),
      2000
    );

    // Single shortcut Ctrl+N -> New Text File
    expect(manager.handleKeyDown(makeKeyEvent('n', { ctrlKey: true }))).toBe(true);
    expect(handlers.newTextFile).toHaveBeenCalledTimes(1);

    // Direct menu/palette execution -> New Text File
    await executor.execute('file.newTextFile', ctx);
    expect(handlers.newTextFile).toHaveBeenCalledTimes(2);
    expect(registry.getRecentCommandIds()).toContain('file.newTextFile');

    // Two-key chord Ctrl+K then Ctrl+O -> Open Folder...
    expect(manager.handleKeyDown(makeKeyEvent('k', { ctrlKey: true }))).toBe(true);
    expect(chordEvents[chordEvents.length - 1]).toContain('Ctrl+K');
    expect(manager.handleKeyDown(makeKeyEvent('o', { ctrlKey: true }))).toBe(true);
    expect(handlers.openFolderDialog).toHaveBeenCalledTimes(1);
    expect(chordEvents[chordEvents.length - 1]).toBeNull();

    // Two-key chord Ctrl+K then S -> Save All
    expect(manager.handleKeyDown(makeKeyEvent('k', { ctrlKey: true }))).toBe(true);
    expect(manager.handleKeyDown(makeKeyEvent('s'))).toBe(true);
    expect(handlers.saveAllFiles).toHaveBeenCalledTimes(1);

    // Escape cancels pending chord cleanly
    expect(manager.handleKeyDown(makeKeyEvent('k', { ctrlKey: true }))).toBe(true);
    expect(chordEvents[chordEvents.length - 1]).toContain('Ctrl+K');
    expect(manager.handleKeyDown(makeKeyEvent('Escape'))).toBe(true);
    expect(chordEvents[chordEvents.length - 1]).toBeNull();
    expect(handlers.openFolderDialog).toHaveBeenCalledTimes(1);
  });

  it('enforces context conditions (when predicates) cleanly across active vs empty editor states', async () => {
    const registry = new CommandRegistry(false);
    const executor = new CommandExecutor(registry);
    const handlers = makeHandlers();
    registerIdeCommands(registry, handlers);

    const noEditorCtx = makeContext({ hasActiveTab: false, hasDirtyTabs: false });
    expect(executor.isEnabled('file.save', noEditorCtx)).toBe(false);
    const denied = await executor.execute('file.save', noEditorCtx);
    expect(denied.executed).toBe(false);
    expect(handlers.saveActiveFile).not.toHaveBeenCalled();

    const activeCtx = makeContext({
      hasActiveTab: true,
      hasDirtyTabs: true,
      activeTab: {
        path: 'C:/repo/forgemind/src/index.ts',
        relativePath: 'src/index.ts',
        name: 'index.ts',
        language: 'typescript',
        content: 'const x = 1;',
        savedContent: '',
        isDirty: true,
        cursorLine: 1,
        cursorColumn: 1,
      },
    });
    expect(executor.isEnabled('file.save', activeCtx)).toBe(true);
    const allowed = await executor.execute('file.save', activeCtx);
    expect(allowed.executed).toBe(true);
    expect(handlers.saveActiveFile).toHaveBeenCalledTimes(1);
  });

  it('supports platform-aware labels, custom keybindings, conflicts, JSON import/export, and reset', () => {
    const registry = new CommandRegistry(true);
    const handlers = makeHandlers();
    registerIdeCommands(registry, handlers);

    expect(formatShortcutLabel('Ctrl+Shift+P', true)).toBe('Cmd+Shift+P');
    expect(formatShortcutLabel('Alt+F4', true)).toBe('Option+F4');
    expect(formatShortcutLabel('Ctrl+Shift+P', false)).toBe('Ctrl+Shift+P');
    expect(parseShortcut('Ctrl+K Ctrl+O').chords).toHaveLength(2);

    // Customize file.save to conflict with file.newTextFile ('Ctrl+N')
    registry.setCustomShortcut('file.save', 'Ctrl+N');
    const conflicts = registry.detectConflicts(false);
    const conflict = conflicts.find((c) => c.commandIds.includes('file.save'));
    expect(conflict).toBeDefined();
    expect(conflict?.commandIds).toContain('file.newTextFile');

    // Persistence across fresh CommandRegistry instance
    const reloaded = new CommandRegistry(true);
    registerIdeCommands(reloaded, handlers);
    expect(reloaded.getRawShortcut('file.save', false)).toBe('Ctrl+N');

    // Export / Reset / Import
    const exported = reloaded.exportKeybindingsJson();
    reloaded.resetAllShortcuts();
    expect(reloaded.getRawShortcut('file.save', false)).toBe('Ctrl+S');

    const count = reloaded.importKeybindingsJson(exported);
    expect(count).toBeGreaterThan(10);
    expect(reloaded.getRawShortcut('file.save', false)).toBe('Ctrl+N');
  });

  it('dispatches Terminal menu commands cleanly through terminalMenuAction handler', async () => {
    const registry = new CommandRegistry(false);
    const executor = new CommandExecutor(registry);
    const handlers = makeHandlers();
    registerIdeCommands(registry, handlers);

    const ctx = makeContext({ terminalCount: 1, runningTaskCount: 1, hasActiveTab: true });
    await executor.execute('terminal.new', ctx);
    await executor.execute('terminal.split', ctx);
    await executor.execute('terminal.runTask', ctx);
    await executor.execute('terminal.runActiveFile', ctx);
    await executor.execute('terminal.terminateTask', ctx);

    expect(handlers.terminalMenuAction).toHaveBeenCalledWith('terminal.new');
    expect(handlers.terminalMenuAction).toHaveBeenCalledWith('terminal.split');
    expect(handlers.terminalMenuAction).toHaveBeenCalledWith('terminal.runTask');
    expect(handlers.terminalMenuAction).toHaveBeenCalledWith('terminal.runActiveFile');
    expect(handlers.terminalMenuAction).toHaveBeenCalledWith('terminal.terminateTask');
  });

  it('tracks Recent Items and IDE Profiles cleanly with duplicate protection', () => {
    clearRecentItems();
    recordRecentItem({ kind: 'file', path: 'C:/repo/a.ts', label: 'a.ts' });
    recordRecentItem({ kind: 'folder', path: 'C:/repo', label: 'repo' });
    expect(loadRecentItems()).toHaveLength(2);

    removeRecentItem('C:/repo/a.ts');
    expect(loadRecentItems()).toHaveLength(1);
    clearRecentItems();
    expect(loadRecentItems()).toHaveLength(0);

    const defaults = loadProfiles();
    expect(defaults.length).toBeGreaterThanOrEqual(3);
    const next = createProfile('QA Automation');
    expect(next.some((p) => p.id === 'qa-automation')).toBe(true);
    expect(() => createProfile('QA Automation')).toThrow(/already exists/i);
  });

  it('executes Edit & Selection & Breakpoint commands via attached EditorService', async () => {
    const triggered: string[] = [];
    const actionsRun: string[] = [];
    let decorationsApplied = 0;

    const fakeEditor = {
      focus: vi.fn(),
      trigger: vi.fn((_src: string, id: string) => triggered.push(id)),
      getAction: vi.fn((id: string) => ({
        run: vi.fn(async () => {
          actionsRun.push(id);
        }),
      })),
      getModel: vi.fn(() => ({
        getFullModelRange: () => ({ startLineNumber: 1, startColumn: 1, endLineNumber: 2, endColumn: 5 }),
        getValueInRange: () => 'hello world',
        getLanguageId: () => 'typescript',
      })),
      getSelection: vi.fn(() => ({ startLineNumber: 1, startColumn: 1, endLineNumber: 1, endColumn: 6, isEmpty: () => false })),
      setSelection: vi.fn(),
      getPosition: vi.fn(() => ({ lineNumber: 4, column: 1 })),
      updateOptions: vi.fn(),
      deltaDecorations: vi.fn(() => {
        decorationsApplied += 1;
        return ['dec-1'];
      }),
    };

    editorService.attach(fakeEditor as never);
    const registry = new CommandRegistry(false);
    const executor = new CommandExecutor(registry);
    const handlers = makeHandlers();
    registerIdeCommands(registry, handlers);

    const ctx = makeContext({ hasActiveTab: true });
    await executor.execute('edit.undo', ctx);
    await executor.execute('edit.find', ctx);
    await executor.execute('edit.toggleLineComment', ctx);
    await executor.execute('selection.addCursorAbove', ctx);
    await executor.execute('selection.columnSelectionMode', ctx);

    const bps = editorService.toggleBreakpoint('src/index.ts');
    expect(bps).toEqual([{ path: 'src/index.ts', line: 4, condition: undefined }]);
    expect(decorationsApplied).toBe(1);
    expect(triggered).toContain('undo');
    expect(actionsRun).toContain('actions.find');
    expect(actionsRun).toContain('editor.action.commentLine');
    expect(actionsRun).toContain('editor.action.insertCursorAbove');
    expect(editorService.isColumnSelection()).toBe(true);
    editorService.attach(null);
  });
});
