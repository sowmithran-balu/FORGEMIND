import { describe, it, expect, beforeEach, vi } from 'vitest';
import { NavigationHistoryService, navigationHistory } from '../src/core/services/navigationHistory';
import {
  executeGoAction,
  GO_ACTION_SPECS,
  type GoActionId,
  type GoUiDeps,
} from '../src/renderer/commands/goActions';
import { CommandRegistry } from '../src/core/commands/CommandRegistry';
import { CommandExecutor } from '../src/core/commands/CommandExecutor';
import { KeyboardShortcutManager } from '../src/core/commands/KeyboardShortcutManager';
import { registerIdeCommands } from '../src/core/commands/registerIdeCommands';
import type { CommandExecutionContext } from '../src/core/commands/CommandContext';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const { parseUnifiedDiffHunks, computeBufferDiffHunks } = require('../electron/gitDiffUtils.cjs');
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { buildGoMenuTemplate } = require('../electron/goMenuTemplate.cjs');

function makeGoDeps(): GoUiDeps {
  return {
    openLocation: vi.fn(),
    getCurrentEditorEntry: vi.fn(() => ({
      filePath: 'C:/repo/src/index.ts',
      line: 12,
      column: 4,
    })),
    switchEditorRelative: vi.fn(),
    switchGroup: vi.fn(),
    openQuickOpen: vi.fn(),
    openWorkspaceSymbols: vi.fn(),
    cycleDiagnostic: vi.fn(() => true),
    jumpToGitHunk: vi.fn(() => true),
    reportStatus: vi.fn(),
  };
}

function makeGoMockEditor(language = 'typescript') {
  const actionsRun: string[] = [];
  const triggers: Array<{ source: string; id: string }> = [];
  const editor = {
    focus: vi.fn(),
    getAction: vi.fn((id: string) => ({
      run: vi.fn(async () => {
        actionsRun.push(id);
      }),
    })),
    trigger: vi.fn((source: string, id: string) => {
      triggers.push({ source, id });
    }),
    getModel: () => ({
      getLanguageId: () => language,
    }),
  };
  return { editor: editor as never, actionsRun, triggers };
}

describe('NavigationHistoryService', () => {
  it('supports push, back, forward, forward truncation, adjacent deduplication, and 50-entry cap', () => {
    const svc = new NavigationHistoryService();
    expect(svc.getState().canGoBack).toBe(false);
    expect(svc.getState().canGoForward).toBe(false);

    svc.push({ filePath: 'a.ts', line: 10, column: 1 });
    svc.push({ filePath: 'a.ts', line: 10, column: 1 }); // adjacent duplicate ignored
    expect(svc.getEntries()).toHaveLength(1);

    // <=10 line cursor move ignored, >10 lines recorded
    expect(svc.recordCursorMove(10, { filePath: 'a.ts', line: 15, column: 1 })).toBe(false);
    expect(svc.recordCursorMove(10, { filePath: 'a.ts', line: 35, column: 2 })).toBe(true);
    svc.push({ filePath: 'b.ts', line: 5, column: 3 });

    expect(svc.getState().canGoBack).toBe(true);
    expect(svc.getState().canGoForward).toBe(false);

    const back1 = svc.back();
    expect(back1).toEqual({ filePath: 'a.ts', line: 35, column: 2, selection: undefined });
    expect(svc.getState().canGoForward).toBe(true);

    const fwd1 = svc.forward();
    expect(fwd1?.filePath).toBe('b.ts');

    // Back then new push truncates forward stack
    svc.back();
    svc.push({ filePath: 'c.ts', line: 99, column: 1 });
    expect(svc.getState().canGoForward).toBe(false);
    expect(svc.getEntries().map((e) => e.filePath)).toEqual(['a.ts', 'a.ts', 'c.ts']);

    // Cap at 50 entries
    for (let i = 0; i < 60; i += 1) {
      svc.push({ filePath: `file-${i}.ts`, line: i + 1, column: 1 });
    }
    expect(svc.getEntries()).toHaveLength(50);
  });

  it('tracks Last Edit Location independently of active tab', () => {
    const svc = new NavigationHistoryService();
    expect(svc.getLastEditLocation()).toBeNull();
    svc.recordEditLocation({ filePath: 'src/App.tsx', line: 42, column: 8 });
    expect(svc.getLastEditLocation()).toEqual({
      filePath: 'src/App.tsx',
      line: 42,
      column: 8,
      selection: undefined,
    });
  });
});

describe('Git Diff Hunk Parser (gitDiffUtils.cjs)', () => {
  it('parses added, modified, and deleted unified diff hunks cleanly', () => {
    const sampleDiff = [
      '@@ -0,0 +1,2 @@',
      '+const a = 1;',
      '+const b = 2;',
      '@@ -10,2 +12,2 @@',
      '-old line 1',
      '-old line 2',
      '+new line 1',
      '+new line 2',
      '@@ -25 +27,0 @@',
      '-deleted line',
    ].join('\n');

    const hunks = parseUnifiedDiffHunks(sampleDiff);
    expect(hunks).toHaveLength(3);
    expect(hunks[0]).toMatchObject({ kind: 'added', startLine: 1, endLine: 2 });
    expect(hunks[1]).toMatchObject({
      kind: 'modified',
      startLine: 12,
      endLine: 13,
      originalText: 'old line 1\nold line 2',
      modifiedText: 'new line 1\nnew line 2',
    });
    expect(hunks[2]).toMatchObject({ kind: 'deleted', startLine: 27, originalText: 'deleted line' });
  });

  it('computes live buffer hunks between HEAD text and edited content', () => {
    const head = 'line1\nline2\nline3\nline4';
    const modified = 'line1\nline2-edited\nline3\nline4\nline5';
    const hunks = computeBufferDiffHunks(head, modified);
    expect(hunks.length).toBeGreaterThanOrEqual(1);
    expect(hunks[0].startLine).toBe(2);
  });
});

describe('goActions.ts & Go Menu State', () => {
  beforeEach(() => {
    navigationHistory.clear();
  });

  it('executes every Monaco Go code-navigation, position, and problem action with exact action IDs', async () => {
    const { editor, actionsRun } = makeGoMockEditor();
    const deps = makeGoDeps();

    const monacoGoActions: Array<[GoActionId, string]> = [
      ['go.toSymbolInEditor', 'editor.action.quickOutline'],
      ['go.toDefinition', 'editor.action.revealDefinition'],
      ['go.toDeclaration', 'editor.action.revealDeclaration'],
      ['go.toTypeDefinition', 'editor.action.goToTypeDefinition'],
      ['go.toImplementations', 'editor.action.goToImplementation'],
      ['go.toReferences', 'editor.action.goToReferences'],
      ['go.toLine', 'editor.action.gotoLine'],
      ['go.toBracket', 'editor.action.jumpToBracket'],
      ['go.nextProblem', 'editor.action.marker.nextInFiles'],
      ['go.previousProblem', 'editor.action.marker.prevInFiles'],
    ];

    for (const [id, expectedMonacoId] of monacoGoActions) {
      expect(GO_ACTION_SPECS[id].monacoId).toBe(expectedMonacoId);
      const res = await executeGoAction(id, editor, deps);
      expect(res.handled).toBe(true);
    }

    expect(actionsRun).toEqual(monacoGoActions.map(([, m]) => m));

    await executeGoAction('go.toFile', editor, deps);
    expect(deps.openQuickOpen).toHaveBeenCalledWith('');
    await executeGoAction('go.toSymbolInWorkspace', editor, deps);
    expect(deps.openWorkspaceSymbols).toHaveBeenCalledTimes(1);
    await executeGoAction('go.nextChange', editor, deps);
    expect(deps.jumpToGitHunk).toHaveBeenCalledWith(1);
    await executeGoAction('go.previousChange', editor, deps);
    expect(deps.jumpToGitHunk).toHaveBeenCalledWith(-1);
  });

  it('handles Back, Forward, and Last Edit Location via navigationHistory', async () => {
    const { editor } = makeGoMockEditor();
    const deps = makeGoDeps();
    navigationHistory.push({ filePath: 'a.ts', line: 10, column: 2 });
    navigationHistory.push({ filePath: 'b.ts', line: 20, column: 5 });
    navigationHistory.recordEditLocation({ filePath: 'edited.ts', line: 88, column: 3 });

    const backRes = await executeGoAction('go.back', editor, deps);
    expect(backRes.handled).toBe(true);
    expect(deps.openLocation).toHaveBeenCalledWith(
      expect.objectContaining({ filePath: 'a.ts', line: 10, column: 2 })
    );

    const fwdRes = await executeGoAction('go.forward', editor, deps);
    expect(fwdRes.handled).toBe(true);
    expect(deps.openLocation).toHaveBeenLastCalledWith(
      expect.objectContaining({ filePath: 'b.ts', line: 20, column: 5 })
    );

    const lastEditRes = await executeGoAction('go.lastEditLocation', editor, deps);
    expect(lastEditRes.handled).toBe(true);
    expect(deps.openLocation).toHaveBeenLastCalledWith(
      expect.objectContaining({ filePath: 'edited.ts', line: 88, column: 3 })
    );
  });

  it('updates Electron Go menu enabled states, dynamic Switch Editor tabs, and Switch Group items accurately', () => {
    const menuTpl = buildGoMenuTemplate(
      { hasActiveEditor: true },
      {
        canGoBack: true,
        canGoForward: false,
        hasLastEdit: true,
        hasGitChanges: false,
        openTabs: [
          { path: 'a.ts', name: 'a.ts', active: true },
          { path: 'b.ts', name: 'b.ts', active: false },
        ],
        groupCount: 1,
        activeGroupIndex: 0,
      },
      vi.fn()
    );

    const byId = new Map<string, { enabled?: boolean; sublabel?: string; submenu?: unknown[] }>();
    for (const item of menuTpl.submenu) {
      if (item.id) byId.set(item.id, item);
      if (item.label === 'Switch Group') byId.set('switchGroup', item);
      if (item.label === 'Switch Editor') byId.set('switchEditor', item);
    }

    expect(byId.get('go.back')?.enabled).toBe(true);
    expect(byId.get('go.forward')?.enabled).toBe(false);
    expect(byId.get('go.lastEditLocation')?.enabled).toBe(true);
    expect(byId.get('go.lastEditLocation')?.sublabel).toBeTruthy();
    expect(byId.get('go.nextChange')?.enabled).toBe(false);
    expect(byId.get('go.toDefinition')?.enabled).toBe(true);

    const groupSub = (byId.get('switchGroup')?.submenu ?? []) as Array<{ id?: string; enabled?: boolean }>;
    const group2 = groupSub.find((g) => g.id === 'go.group2');
    expect(group2?.enabled).toBe(false);
  });

  it('executes Ctrl+K Ctrl+Q and Ctrl+K Z chords cleanly and preserves terminal readline keys', async () => {
    const registry = new CommandRegistry(false);
    const executor = new CommandExecutor(registry);
    const toggleZenMode = vi.fn();
    registerIdeCommands(registry, {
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
      toggleZenMode,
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
      runActiveFile: vi.fn(),
      startDebugging: vi.fn(),
      stopDebugging: vi.fn(),
      runBuildTask: vi.fn(),
      runTestTask: vi.fn(),
      toggleBreakpoint: vi.fn(),
      addConditionalBreakpoint: vi.fn(),
      openWelcome: vi.fn(),
      openReleaseNotes: vi.fn(),
      openAbout: vi.fn(),
      openExternalUrl: vi.fn(),
      reportStatus: vi.fn(),
    });

    navigationHistory.recordEditLocation({ filePath: 'a.ts', line: 5, column: 1 });
    let zone: CommandExecutionContext['focusZone'] = 'workbench';
    const ctx = (): CommandExecutionContext => ({
      workspacePath: '/repo',
      workspaceName: 'repo',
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
      focusZone: zone,
    });

    const chords: Array<string | null> = [];
    const manager = new KeyboardShortcutManager(registry, executor, ctx, (lbl) => chords.push(lbl), 2000);
    const mkEvt = (key: string, mods: { ctrlKey?: boolean; altKey?: boolean } = {}) =>
      ({
        key,
        ctrlKey: Boolean(mods.ctrlKey),
        shiftKey: false,
        altKey: Boolean(mods.altKey),
        metaKey: false,
        defaultPrevented: false,
        preventDefault: vi.fn(),
        target: null,
      }) as unknown as KeyboardEvent;

    // Ctrl+K Z chord still invokes Zen Mode
    expect(manager.handleKeyDown(mkEvt('k', { ctrlKey: true }))).toBe(true);
    expect(chords[chords.length - 1]).toContain('Ctrl+K');
    expect(manager.handleKeyDown(mkEvt('z'))).toBe(true);
    expect(toggleZenMode).toHaveBeenCalledTimes(1);

    // Ctrl+K Ctrl+Q triggers Last Edit Location cleanly
    expect(manager.handleKeyDown(mkEvt('k', { ctrlKey: true }))).toBe(true);
    expect(manager.handleKeyDown(mkEvt('q', { ctrlKey: true }))).toBe(true);

    // Terminal readline keys (Alt+ArrowLeft, Ctrl+G) are NOT hijacked in terminal focus zone
    zone = 'terminal';
    expect(manager.handleKeyDown(mkEvt('ArrowLeft', { altKey: true }))).toBe(false);
    expect(manager.handleKeyDown(mkEvt('g', { ctrlKey: true }))).toBe(false);
  });
});
