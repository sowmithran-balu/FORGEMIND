import { describe, it, expect, beforeEach, vi } from 'vitest';
import {
  executeSelectionAction,
  getSelectionMenuLabel,
  ORDERED_SELECTION_ACTIONS,
  SELECTION_ACTION_SPECS,
  type SelectionActionId,
  type SelectionModeState,
} from '../src/renderer/commands/selectionActions';
import { CommandRegistry } from '../src/core/commands/CommandRegistry';
import { CommandExecutor } from '../src/core/commands/CommandExecutor';
import { KeyboardShortcutManager } from '../src/core/commands/KeyboardShortcutManager';
import { registerIdeCommands } from '../src/core/commands/registerIdeCommands';
import type { CommandExecutionContext } from '../src/core/commands/CommandContext';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const { buildSelectionMenuTemplate } = require('../electron/selectionMenuTemplate.cjs');

function makeSelectionMockEditor() {
  const actionsRun: string[] = [];
  const triggers: Array<{ source: string; id: string; payload: unknown }> = [];
  const optionsApplied: Array<Record<string, unknown>> = [];

  const editor = {
    focus: vi.fn(),
    getAction: vi.fn((id: string) => {
      // Simulate real Monaco: editor.action.selectAll is a core MultiCommand (getAction returns null),
      // while EditorActions like smartSelect.expand / copyLinesUpAction return runnable actions.
      if (id === 'editor.action.selectAll') return null;
      return {
        run: vi.fn(async () => {
          actionsRun.push(id);
        }),
      };
    }),
    trigger: vi.fn((source: string, id: string, payload: unknown) => {
      triggers.push({ source, id, payload });
    }),
    updateOptions: vi.fn((opts: Record<string, unknown>) => {
      optionsApplied.push(opts);
    }),
  };

  return { editor: editor as never, actionsRun, triggers, optionsApplied };
}

describe('selectionActions.ts — Complete Selection Menu & Multi-Cursor System', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('maps every Group 1-3 Selection action from the single spec table to the right Monaco action ID', async () => {
    const { editor, actionsRun, triggers } = makeSelectionMockEditor();
    const state: SelectionModeState = { multiCursorModifier: 'alt', columnSelection: false };
    const deps = {
      getModeState: () => state,
      setMultiCursorModifier: vi.fn(),
      setColumnSelection: vi.fn(),
      updateAllEditorsOptions: vi.fn(),
      reportStatus: vi.fn(),
    };

    const actionExpectations: Array<[SelectionActionId, string]> = [
      ['selection.expand', 'editor.action.smartSelect.expand'],
      ['selection.shrink', 'editor.action.smartSelect.shrink'],
      ['selection.copyLineUp', 'editor.action.copyLinesUpAction'],
      ['selection.copyLineDown', 'editor.action.copyLinesDownAction'],
      ['selection.moveLineUp', 'editor.action.moveLinesUpAction'],
      ['selection.moveLineDown', 'editor.action.moveLinesDownAction'],
      ['selection.duplicateSelection', 'editor.action.duplicateSelection'],
      ['selection.addCursorAbove', 'editor.action.insertCursorAbove'],
      ['selection.addCursorBelow', 'editor.action.insertCursorBelow'],
      ['selection.addCursorsToLineEnds', 'editor.action.insertCursorAtEndOfEachLineSelected'],
      ['selection.addNextOccurrence', 'editor.action.addSelectionToNextFindMatch'],
      ['selection.addPreviousOccurrence', 'editor.action.addSelectionToPreviousFindMatch'],
      ['selection.selectAllOccurrences', 'editor.action.selectHighlights'],
    ];

    for (const [actionId, expectedMonacoId] of actionExpectations) {
      expect(SELECTION_ACTION_SPECS[actionId].monacoId).toBe(expectedMonacoId);
      const res = await executeSelectionAction(actionId, editor, deps);
      expect(res.handled).toBe(true);
    }

    expect(actionsRun).toEqual(actionExpectations.map(([, monacoId]) => monacoId));

    // Select All falls back to editor.trigger('menu', 'editor.action.selectAll', null)
    const selectAllRes = await executeSelectionAction('selection.selectAll', editor, deps);
    expect(selectAllRes.handled).toBe(true);
    expect(triggers).toContainEqual({
      source: 'menu',
      id: 'editor.action.selectAll',
      payload: null,
    });
  });

  it('routes Select All to focused native DOM input when focus is outside Monaco Editor', async () => {
    const selectMock = vi.fn();
    vi.stubGlobal('document', {
      activeElement: {
        tagName: 'INPUT',
        isContentEditable: false,
        closest: () => null,
        select: selectMock,
      },
    });

    const { editor, triggers } = makeSelectionMockEditor();
    const deps = {
      getModeState: () => ({ multiCursorModifier: 'alt' as const, columnSelection: false }),
      setMultiCursorModifier: vi.fn(),
      setColumnSelection: vi.fn(),
      updateAllEditorsOptions: vi.fn(),
    };

    const res = await executeSelectionAction('selection.selectAll', editor, deps);
    expect(res.handled).toBe(true);
    expect(selectMock).toHaveBeenCalledTimes(1);
    expect(triggers).toHaveLength(0);
  });

  it('toggles Multi-Cursor Modifier & Column Selection Mode and flips labels & menu checked state', async () => {
    const { editor, optionsApplied } = makeSelectionMockEditor();
    const state: SelectionModeState = { multiCursorModifier: 'alt', columnSelection: false };
    const deps = {
      getModeState: () => state,
      setMultiCursorModifier: (mod: 'alt' | 'ctrlCmd') => {
        state.multiCursorModifier = mod;
      },
      setColumnSelection: (col: boolean) => {
        state.columnSelection = col;
      },
      updateAllEditorsOptions: (opts: Record<string, unknown>) => {
        (editor as { updateOptions: (o: Record<string, unknown>) => void }).updateOptions(opts);
      },
      reportStatus: vi.fn(),
    };

    // Initial label when alt -> Switch to Ctrl+Click
    expect(getSelectionMenuLabel('selection.toggleMultiCursorModifier', state)).toBe(
      'Switch to Ctrl+Click for Multi-Cursor'
    );

    // Toggle to ctrlCmd
    await executeSelectionAction('selection.toggleMultiCursorModifier', editor, deps);
    expect(state.multiCursorModifier).toBe('ctrlCmd');
    expect(optionsApplied).toContainEqual({ multiCursorModifier: 'ctrlCmd' });
    expect(getSelectionMenuLabel('selection.toggleMultiCursorModifier', state)).toBe(
      'Switch to Alt+Click for Multi-Cursor'
    );

    // Toggle Column Selection Mode on & verify Electron menu template checkbox + label
    await executeSelectionAction('selection.columnSelectionMode', editor, deps);
    expect(state.columnSelection).toBe(true);
    expect(optionsApplied).toContainEqual({ columnSelection: true });

    const menuTpl = buildSelectionMenuTemplate(
      {
        hasActiveEditor: true,
        isTextInputFocused: false,
        multiCursorModifier: state.multiCursorModifier,
        columnSelection: state.columnSelection,
      },
      vi.fn()
    );
    const modItem = menuTpl.submenu.find(
      (i: { id?: string }) => i.id === 'selection.toggleMultiCursorModifier'
    );
    const colItem = menuTpl.submenu.find(
      (i: { id?: string }) => i.id === 'selection.columnSelectionMode'
    );
    expect(modItem.label).toBe('Switch to Alt+Click for Multi-Cursor');
    expect(colItem.type).toBe('checkbox');
    expect(colItem.checked).toBe(true);
  });

  it('disables editor-only Selection items in Electron menu when no editor is open and keeps Select All input-aware', () => {
    const noEditorMenu = buildSelectionMenuTemplate(
      {
        hasActiveEditor: false,
        isTextInputFocused: true,
        multiCursorModifier: 'alt',
        columnSelection: false,
      },
      vi.fn()
    );

    const byId = new Map<string, { enabled?: boolean }>(
      noEditorMenu.submenu
        .filter((i: { id?: string }) => Boolean(i.id))
        .map((i: { id: string; enabled?: boolean }) => [i.id, i])
    );

    expect(byId.get('selection.selectAll')?.enabled).toBe(true);
    expect(byId.get('selection.expand')?.enabled).toBe(false);
    expect(byId.get('selection.moveLineUp')?.enabled).toBe(false);
    expect(byId.get('selection.addNextOccurrence')?.enabled).toBe(false);
    expect(byId.get('selection.toggleMultiCursorModifier')?.enabled).toBe(true);
    expect(byId.get('selection.columnSelectionMode')?.enabled).toBe(true);
    expect(ORDERED_SELECTION_ACTIONS).toHaveLength(16);
  });

  it('prevents double-firing Selection shortcuts in Monaco and blocks editor shortcuts when another input has focus', () => {
    const registry = new CommandRegistry(false);
    const executor = new CommandExecutor(registry);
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

    let focusZone: CommandExecutionContext['focusZone'] = 'editor';
    const ctx = (): CommandExecutionContext => ({
      workspacePath: '/repo',
      workspaceName: 'repo',
      extraRoots: [],
      activeTab: {
        path: '/repo/a.ts',
        relativePath: 'a.ts',
        name: 'a.ts',
        language: 'typescript',
        content: '',
        savedContent: '',
        isDirty: false,
        cursorLine: 1,
        cursorColumn: 1,
      },
      tabs: [],
      hasActiveTab: true,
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
      focusZone,
    });

    const manager = new KeyboardShortcutManager(registry, executor, ctx);
    const mkEvt = (
      key: string,
      mods: { ctrlKey?: boolean; shiftKey?: boolean; altKey?: boolean } = {},
      isInput = false
    ) =>
      ({
        key,
        ctrlKey: Boolean(mods.ctrlKey),
        shiftKey: Boolean(mods.shiftKey),
        altKey: Boolean(mods.altKey),
        metaKey: false,
        defaultPrevented: false,
        preventDefault: vi.fn(),
        target: isInput
          ? { tagName: 'INPUT', isContentEditable: false, closest: () => null }
          : null,
      }) as unknown as KeyboardEvent;

    // Inside editor -> Monaco handles Alt+Up, Shift+Alt+Up, Ctrl+D, Ctrl+Shift+L directly (no double fire)
    expect(manager.handleKeyDown(mkEvt('ArrowUp', { altKey: true }))).toBe(false);
    expect(manager.handleKeyDown(mkEvt('ArrowUp', { shiftKey: true, altKey: true }))).toBe(false);
    expect(manager.handleKeyDown(mkEvt('d', { ctrlKey: true }))).toBe(false);
    expect(manager.handleKeyDown(mkEvt('l', { ctrlKey: true, shiftKey: true }))).toBe(false);

    // Inside terminal/input -> editor shortcuts do NOT leak into hidden editor
    focusZone = 'terminal';
    expect(manager.handleKeyDown(mkEvt('d', { ctrlKey: true }))).toBe(false);
    expect(manager.handleKeyDown(mkEvt('a', { ctrlKey: true }, true))).toBe(false);
  });
});
