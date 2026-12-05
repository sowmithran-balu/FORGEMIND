import { describe, it, expect, beforeEach, vi } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  executeEditAction,
  expandEmmetAbbreviationAtCursor,
  type EditUiHandlers,
} from '../src/renderer/commands/editActions';
import { CommandRegistry } from '../src/core/commands/CommandRegistry';
import { CommandExecutor } from '../src/core/commands/CommandExecutor';
import { KeyboardShortcutManager } from '../src/core/commands/KeyboardShortcutManager';
import { registerIdeCommands } from '../src/core/commands/registerIdeCommands';
import type { CommandExecutionContext } from '../src/core/commands/CommandContext';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const ws = require('../electron/workspaceService.cjs');

interface MockEditorOptions {
  language?: string;
  uriPath?: string;
  lines?: string[];
  lineNumber?: number;
  column?: number;
  selectedText?: string;
  selectionEmpty?: boolean;
  simulateNativePasteWorks?: boolean;
  withSnippetController?: boolean;
}

function createMockEditor(opts: MockEditorOptions = {}) {
  const lines = opts.lines ?? ['const x = 1;', 'div.card>h1'];
  const lineNumber = opts.lineNumber ?? 1;
  const column = opts.column ?? 1;
  const selectedText = opts.selectedText ?? '';
  const selectionEmpty = opts.selectionEmpty ?? selectedText.length === 0;
  let version = 1;

  const triggers: Array<{ source: string; id: string; payload: unknown }> = [];
  const actionsRun: string[] = [];
  const executedEdits: Array<{ source: string; text: string; range: unknown }> = [];
  const insertedSnippets: string[] = [];

  const selection = {
    startLineNumber: lineNumber,
    startColumn: column,
    endLineNumber: lineNumber,
    endColumn: column + selectedText.length,
    isEmpty: () => selectionEmpty,
  };

  const model = {
    uri: { path: opts.uriPath ?? 'file:///workspace/src/App.tsx' },
    getLanguageId: () => opts.language ?? 'typescript',
    getLineContent: (ln: number) => lines[ln - 1] ?? '',
    getValueInRange: () => selectedText,
    getAlternativeVersionId: () => version,
  };

  const editor = {
    focus: vi.fn(),
    trigger: vi.fn((source: string, id: string, payload: unknown) => {
      triggers.push({ source, id, payload });
      if (id === 'editor.action.clipboardPasteAction' && opts.simulateNativePasteWorks) {
        version += 1;
      }
    }),
    getAction: vi.fn((id: string) => ({
      run: vi.fn(async () => {
        actionsRun.push(id);
      }),
    })),
    getModel: () => model,
    getPosition: () => ({ lineNumber, column }),
    getSelection: () => selection,
    executeEdits: vi.fn((source: string, edits: Array<{ range: unknown; text: string }>) => {
      for (const e of edits) {
        executedEdits.push({ source, text: e.text, range: e.range });
      }
      version += 1;
      return true;
    }),
    getContribution: vi.fn((id: string) => {
      if (id === 'snippetController2' && opts.withSnippetController) {
        return {
          insert: vi.fn((template: string) => {
            insertedSnippets.push(template);
          }),
        };
      }
      return null;
    }),
  };

  return { editor: editor as never, triggers, actionsRun, executedEdits, insertedSnippets };
}

function createUiHandlers(): EditUiHandlers {
  return {
    openFindInFiles: vi.fn(),
    openReplaceInFiles: vi.fn(),
    reportStatus: vi.fn(),
  };
}

describe('editActions.ts — Complete Edit Menu & Emmet Command Module', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('triggers Undo and Redo via editor.trigger', async () => {
    const { editor, triggers } = createMockEditor();
    const ui = createUiHandlers();

    expect((await executeEditAction('edit.undo', editor, ui)).handled).toBe(true);
    expect((await executeEditAction('edit.redo', editor, ui)).handled).toBe(true);
    expect(triggers.map((t) => [t.source, t.id])).toEqual([
      ['menu', 'undo'],
      ['menu', 'redo'],
    ]);
  });

  it('runs Cut and Copy actions including empty-selection whole-line clipboard copy', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal('navigator', { clipboard: { writeText, readText: vi.fn() } });

    const { editor, triggers } = createMockEditor({
      lines: ['export const greeting = "hello";'],
      lineNumber: 1,
      column: 3,
      selectionEmpty: true,
    });
    const ui = createUiHandlers();

    await executeEditAction('edit.cut', editor, ui);
    await executeEditAction('edit.copy', editor, ui);

    expect(writeText).toHaveBeenCalledWith('export const greeting = "hello";\n');
    expect(triggers.map((t) => t.id)).toEqual([
      'editor.action.clipboardCutAction',
      'editor.action.clipboardCopyAction',
    ]);
  });

  it('falls back to navigator.clipboard.readText + executeEdits when Paste permission/native trigger is blocked', async () => {
    const readText = vi.fn().mockResolvedValue('pasted_snippet()');
    vi.stubGlobal('navigator', { clipboard: { readText, writeText: vi.fn() } });

    // Native trigger does NOT mutate model version -> fallback executes
    const mock = createMockEditor({ simulateNativePasteWorks: false });
    const ui = createUiHandlers();

    const res = await executeEditAction('edit.paste', mock.editor, ui);
    expect(res.handled).toBe(true);
    expect(mock.triggers.some((t) => t.id === 'editor.action.clipboardPasteAction')).toBe(true);
    expect(readText).toHaveBeenCalledTimes(1);
    expect(mock.executedEdits).toHaveLength(1);
    expect(mock.executedEdits[0].text).toBe('pasted_snippet()');
  });

  it('runs Find, Replace, Line Comment, and Block Comment actions and skips comments in JSON', async () => {
    const ui = createUiHandlers();

    const tsMock = createMockEditor({ language: 'typescript' });
    await executeEditAction('edit.find', tsMock.editor, ui);
    await executeEditAction('edit.replace', tsMock.editor, ui);
    await executeEditAction('edit.toggleLineComment', tsMock.editor, ui);
    await executeEditAction('edit.toggleBlockComment', tsMock.editor, ui);
    expect(tsMock.actionsRun).toEqual([
      'actions.find',
      'editor.action.startFindReplaceAction',
      'editor.action.commentLine',
      'editor.action.blockComment',
    ]);

    const jsonMock = createMockEditor({ language: 'json', uriPath: 'file:///package.json' });
    const jsonLineRes = await executeEditAction('edit.toggleLineComment', jsonMock.editor, ui);
    expect(jsonLineRes.reason).toMatch(/JSON/i);
    expect(jsonMock.actionsRun).toEqual([]);
  });

  it('opens Find in Files / Replace in Files pre-filled with the active selection', async () => {
    const { editor } = createMockEditor({ selectedText: 'useEffect' });
    const ui = createUiHandlers();

    await executeEditAction('edit.findInFiles', editor, ui);
    expect(ui.openFindInFiles).toHaveBeenCalledWith('useEffect');

    await executeEditAction('edit.replaceInFiles', editor, ui);
    expect(ui.openReplaceInFiles).toHaveBeenCalledWith('useEffect');
  });

  it('expands Emmet abbreviations for HTML, CSS, and TSX while ignoring plain TS identifiers on Tab', async () => {
    const htmlMock = createMockEditor({
      language: 'html',
      uriPath: 'file:///index.html',
      lines: ['div.card>h1'],
      lineNumber: 1,
      column: 12,
      withSnippetController: true,
    });
    expect(expandEmmetAbbreviationAtCursor(htmlMock.editor, true)).toBe(true);
    expect(htmlMock.insertedSnippets[0]).toContain('<div class="card">');
    expect(htmlMock.insertedSnippets[0]).toContain('<h1>');

    const cssMock = createMockEditor({
      language: 'css',
      uriPath: 'file:///styles.css',
      lines: ['m10'],
      lineNumber: 1,
      column: 4,
    });
    expect(expandEmmetAbbreviationAtCursor(cssMock.editor, true)).toBe(true);
    expect(cssMock.executedEdits[0].text).toContain('margin: 10px;');

    const jsxMock = createMockEditor({
      language: 'typescript',
      uriPath: 'file:///Button.tsx',
      lines: ['button.primary'],
      lineNumber: 1,
      column: 15,
    });
    expect(expandEmmetAbbreviationAtCursor(jsxMock.editor, true)).toBe(true);
    expect(jsxMock.executedEdits[0].text).toContain('className="primary"');

    // Plain TS identifier + Tab must NOT hijack indentation
    const plainTsMock = createMockEditor({
      language: 'typescript',
      uriPath: 'file:///utils.ts',
      lines: ['returnValue'],
      lineNumber: 1,
      column: 12,
    });
    expect(expandEmmetAbbreviationAtCursor(plainTsMock.editor, true)).toBe(false);
  });

  it('prevents double-firing native Monaco shortcuts in KeyboardShortcutManager while keeping global shortcuts active', () => {
    const registry = new CommandRegistry(false);
    const executor = new CommandExecutor(registry);
    const openFindInFiles = vi.fn();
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
      focusExplorerSearch: openFindInFiles,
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

    const ctx: CommandExecutionContext = {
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
      focusZone: 'editor',
    };

    const manager = new KeyboardShortcutManager(registry, executor, () => ctx);
    const mkEvt = (key: string, ctrlKey = true, shiftKey = false) =>
      ({
        key,
        ctrlKey,
        shiftKey,
        altKey: false,
        metaKey: false,
        defaultPrevented: false,
        preventDefault: vi.fn(),
        target: null,
      }) as unknown as KeyboardEvent;

    // Native Monaco shortcuts pass straight through without double-execution when focusZone === 'editor',
    // while Ctrl+Shift+F / Ctrl+Shift+H trigger Search/Replace in Files cleanly.
    expect(manager.handleKeyDown(mkEvt('Tab', false, false))).toBe(false);
    expect(manager.handleKeyDown(mkEvt('z', true, false))).toBe(false);
    expect(manager.handleKeyDown(mkEvt('/', true, false))).toBe(false);
    expect(manager.handleKeyDown(mkEvt('f', true, false))).toBe(false);
    expect(manager.handleKeyDown(mkEvt('f', true, true))).toBe(true);
  });

  it('streams Search in Files with regex/case/wholeWord/glob filters and applies Replace in Files on disk', async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'forgemind-search-'));
    try {
      fs.mkdirSync(path.join(tmp, 'src'), { recursive: true });
      fs.mkdirSync(path.join(tmp, 'node_modules', 'pkg'), { recursive: true });
      fs.writeFileSync(
        path.join(tmp, 'src', 'alpha.ts'),
        'const foo = 1;\nconst fooBar = 2;\nreturn foo;\n',
        'utf8'
      );
      fs.writeFileSync(path.join(tmp, 'src', 'beta.css'), '.foo { color: red; }\n', 'utf8');
      fs.writeFileSync(path.join(tmp, 'node_modules', 'pkg', 'ignored.ts'), 'const foo = 9;\n', 'utf8');

      const groups: Array<{ relativePath: string; matches: Array<{ line: number; column: number; matchLength: number }> }> = [];
      const summary = await ws.streamWorkspaceSearch(
        tmp,
        {
          query: 'foo',
          matchCase: true,
          wholeWord: true,
          includeGlob: '*.ts',
        },
        {
          onFileMatches: (g: typeof groups[number]) => groups.push(g),
        }
      );

      // Should match `foo` whole word in src/alpha.ts ONLY (excluded node_modules and beta.css, skipped fooBar)
      expect(summary.totalFiles).toBe(1);
      expect(summary.totalMatches).toBe(2);
      expect(groups[0].relativePath).toBe('src/alpha.ts');

      const repRes = await ws.replaceInWorkspaceFiles(
        tmp,
        [{ path: path.join(tmp, 'src', 'alpha.ts'), matches: groups[0].matches }],
        { query: 'foo', matchCase: true, wholeWord: true },
        'baz'
      );
      expect(repRes.totalReplacements).toBe(2);
      const updated = fs.readFileSync(path.join(tmp, 'src', 'alpha.ts'), 'utf8');
      expect(updated).toBe('const baz = 1;\nconst fooBar = 2;\nreturn baz;\n');
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
});
