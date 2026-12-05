import type * as monaco from 'monaco-editor';
import {
  executeEditAction,
  type EditActionId,
  type EditActionResult,
  type EditUiHandlers,
} from '../../renderer/commands/editActions';
import {
  executeSelectionAction,
  type SelectionActionId,
  type SelectionActionResult,
  type SelectionModeState,
} from '../../renderer/commands/selectionActions';
import {
  executeGoAction,
  type GoActionId,
  type GoUiDeps,
} from '../../renderer/commands/goActions';
import { debugService } from './DebugService';

export interface EditorBreakpoint {
  path: string;
  line: number;
  condition?: string;
}

class EditorServiceImpl {
  private editor: monaco.editor.IStandaloneCodeEditor | null = null;
  private editors = new Set<monaco.editor.IStandaloneCodeEditor>();
  private monacoApi: typeof monaco | null = null;
  private modeState: SelectionModeState = {
    multiCursorModifier: 'alt',
    columnSelection: false,
  };
  private breakpoints = new Map<string, EditorBreakpoint[]>();
  private decorationIds: string[] = [];
  private uiHandlers: EditUiHandlers = {
    openFindInFiles: () => {},
    openReplaceInFiles: () => {},
  };
  private goUiDeps: GoUiDeps = {
    openLocation: () => {},
    getCurrentEditorEntry: () => null,
    switchEditorRelative: () => {},
    switchGroup: () => {},
    openQuickOpen: () => {},
    openWorkspaceSymbols: () => {},
    cycleDiagnostic: () => false,
    jumpToGitHunk: () => false,
    reportStatus: () => {},
  };
  private goMetaState = {
    hasGitChanges: false,
    groupCount: 1,
  };
  private onModeChangeCb: ((next: SelectionModeState) => void) | null = null;

  attach(editor: monaco.editor.IStandaloneCodeEditor | null, monacoApi?: typeof monaco | null): void {
    this.editor = editor;
    if (monacoApi !== undefined) {
      this.monacoApi = monacoApi;
    }
    if (editor) {
      this.editors.add(editor);
      editor.updateOptions?.({
        multiCursorModifier: this.modeState.multiCursorModifier,
        columnSelection: this.modeState.columnSelection,
      });
      editor.onDidDispose?.(() => {
        this.editors.delete(editor);
        if (this.editor === editor) this.editor = null;
      });
    }
  }

  setEditUiHandlers(handlers: EditUiHandlers): void {
    this.uiHandlers = handlers;
  }

  setSelectionModeHooks(
    initialState: SelectionModeState,
    onChange: (next: SelectionModeState) => void
  ): void {
    this.modeState = { ...initialState };
    this.onModeChangeCb = onChange;
    this.updateAllEditorsOptions({
      multiCursorModifier: this.modeState.multiCursorModifier,
      columnSelection: this.modeState.columnSelection,
    });
  }

  getUiHandlers(): EditUiHandlers {
    return this.uiHandlers;
  }

  getModeState(): SelectionModeState {
    return this.modeState;
  }

  getMultiCursorModifier(): 'alt' | 'ctrlCmd' {
    return this.modeState.multiCursorModifier;
  }

  isColumnSelection(): boolean {
    return this.modeState.columnSelection;
  }

  updateAllEditorsOptions(opts: monaco.editor.IEditorOptions): void {
    for (const ed of this.editors) {
      ed.updateOptions?.(opts);
    }
    if (this.editor && !this.editors.has(this.editor)) {
      this.editor.updateOptions?.(opts);
    }
  }

  setGoUiDeps(deps: GoUiDeps): void {
    this.goUiDeps = deps;
  }

  setGoMetaState(meta: { hasGitChanges: boolean; groupCount: number }): void {
    this.goMetaState = { ...meta };
  }

  getGoMetaState(): { hasGitChanges: boolean; groupCount: number } {
    return this.goMetaState;
  }

  runGoAction(actionId: GoActionId): Promise<{ handled: boolean; reason?: string }> {
    return executeGoAction(actionId, this.editor, this.goUiDeps);
  }

  runEditAction(actionId: EditActionId): Promise<EditActionResult> {
    return executeEditAction(actionId, this.editor, this.uiHandlers);
  }

  runSelectionAction(actionId: SelectionActionId): Promise<SelectionActionResult> {
    return executeSelectionAction(actionId, this.editor, {
      getModeState: () => this.modeState,
      setMultiCursorModifier: (multiCursorModifier) => {
        this.modeState = { ...this.modeState, multiCursorModifier };
        this.onModeChangeCb?.(this.modeState);
      },
      setColumnSelection: (columnSelection) => {
        this.modeState = { ...this.modeState, columnSelection };
        this.onModeChangeCb?.(this.modeState);
      },
      updateAllEditorsOptions: (opts) => this.updateAllEditorsOptions(opts),
      reportStatus: this.uiHandlers.reportStatus,
    });
  }

  applyModelEdits(
    filePath: string,
    replacements: Array<{ line: number; column: number; matchLength: number }>,
    replacementText: string
  ): boolean {
    if (!this.monacoApi) return false;
    const normalizedTarget = filePath.replace(/\\/g, '/').toLowerCase();
    const models = this.monacoApi.editor.getModels();
    const model = models.find((m) => m.uri.path.replace(/\\/g, '/').toLowerCase().endsWith(normalizedTarget) || m.uri.fsPath?.replace(/\\/g, '/').toLowerCase() === normalizedTarget);
    if (!model || replacements.length === 0) return false;

    const edits: monaco.editor.IIdentifiedSingleEditOperation[] = replacements.map((r) => ({
      range: new this.monacoApi!.Range(r.line, r.column, r.line, r.column + r.matchLength),
      text: replacementText,
      forceMoveMarkers: true,
    }));
    model.pushStackElement();
    model.pushEditOperations([], edits, () => null);
    model.pushStackElement();
    return true;
  }

  getEditor(): monaco.editor.IStandaloneCodeEditor | null {
    return this.editor;
  }

  private runAction(actionId: string): boolean {
    if (!this.editor) return false;
    this.editor.focus();
    const act = this.editor.getAction(actionId);
    if (act) {
      void act.run();
      return true;
    }
    this.editor.trigger('menu', actionId, null);
    return true;
  }

  getSelectedText(): string {
    if (!this.editor) return '';
    const model = this.editor.getModel();
    const sel = this.editor.getSelection();
    return model && sel ? model.getValueInRange(sel) : '';
  }

  getCurrentLineText(): string {
    if (!this.editor) return '';
    const model = this.editor.getModel();
    const pos = this.editor.getPosition();
    return model && pos ? model.getLineContent(pos.lineNumber) : '';
  }

  indent(): boolean { return this.runAction('editor.action.indentLines'); }
  outdent(): boolean { return this.runAction('editor.action.outdentLines'); }
  deleteLine(): boolean { return this.runAction('editor.action.deleteLines'); }

  formatDocument(): boolean {
    if (!this.editor) return false;
    const act = this.editor.getAction('editor.action.formatDocument');
    if (act) {
      void act.run();
      return true;
    }
    const model = this.editor.getModel();
    if (!model) return false;
    const lang = model.getLanguageId();
    if (lang === 'json') {
      try {
        const formatted = JSON.stringify(JSON.parse(model.getValue()), null, 2) + '\n';
        this.editor.executeEdits('menu.format', [{ range: model.getFullModelRange(), text: formatted }]);
        return true;
      } catch {
        return false;
      }
    }
    return false;
  }

  formatSelection(): boolean { return this.runAction('editor.action.formatSelection'); }

  toggleBreakpoint(filePath: string, condition?: string): EditorBreakpoint[] {
    const line = this.editor?.getPosition()?.lineNumber ?? 1;
    const list = this.breakpoints.get(filePath) ?? [];
    const existsIdx = list.findIndex((b) => b.line === line);
    let next: EditorBreakpoint[];
    if (existsIdx >= 0 && !condition) {
      next = list.filter((b) => b.line !== line);
    } else if (existsIdx >= 0) {
      next = list.map((b, i) => (i === existsIdx ? { ...b, condition } : b));
    } else {
      next = [...list, { path: filePath, line, condition }];
    }
    this.breakpoints.set(filePath, next);
    this.syncBreakpointDecorations(filePath);
    return next;
  }

  syncBreakpointDecorations(filePath: string): void {
    if (!this.editor) return;
    const snap = debugService.getSnapshot();
    const bps = snap.breakpoints.filter(
      (bp) => bp.filePath === filePath && bp.kind !== 'function'
    );
    const decorations: monaco.editor.IModelDeltaDecoration[] = bps.map((bp) => {
      let glyphClass = 'fm-bp-active';
      if (!bp.enabled) glyphClass = 'fm-bp-disabled';
      else if (!bp.verified) glyphClass = 'fm-bp-unverified';
      else if (bp.kind === 'conditional') glyphClass = 'fm-bp-conditional';
      else if (bp.kind === 'logpoint') glyphClass = 'fm-bp-logpoint';

      return {
        range: {
          startLineNumber: bp.line,
          startColumn: 1,
          endLineNumber: bp.line,
          endColumn: 1,
        },
        options: {
          isWholeLine: true,
          glyphMarginClassName: glyphClass,
          glyphMarginHoverMessage: {
            value: bp.condition
              ? `Conditional Breakpoint (${bp.condition})`
              : bp.logMessage
              ? `Logpoint (${bp.logMessage})`
              : bp.enabled
              ? 'Breakpoint'
              : 'Breakpoint (disabled)',
          },
        },
      };
    });

    const topFrame = snap.paused ? snap.callFrames[snap.activeFrameIndex] : null;
    if (
      topFrame &&
      topFrame.filePath &&
      topFrame.filePath.replace(/\\/g, '/').toLowerCase() === filePath.replace(/\\/g, '/').toLowerCase()
    ) {
      decorations.push({
        range: {
          startLineNumber: topFrame.line,
          startColumn: 1,
          endLineNumber: topFrame.line,
          endColumn: 1,
        },
        options: {
          isWholeLine: true,
          className: 'fm-debug-paused-line',
          glyphMarginClassName: 'fm-debug-paused-glyph',
        },
      });
    }

    this.decorationIds = this.editor.deltaDecorations(this.decorationIds, decorations);
  }

  getBreakpoints(filePath: string): EditorBreakpoint[] {
    return this.breakpoints.get(filePath) ?? [];
  }
}

export const editorService = new EditorServiceImpl();
