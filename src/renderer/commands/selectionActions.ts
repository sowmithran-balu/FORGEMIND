import type * as monaco from 'monaco-editor';
import {
  isDomTextInputFocused,
  runMonacoActionOrTrigger,
  selectAllInFocusedDomInput,
} from './editorHelpers';

export type SelectionActionId =
  | 'selection.selectAll'
  | 'selection.expand'
  | 'selection.shrink'
  | 'selection.copyLineUp'
  | 'selection.copyLineDown'
  | 'selection.moveLineUp'
  | 'selection.moveLineDown'
  | 'selection.duplicateSelection'
  | 'selection.addCursorAbove'
  | 'selection.addCursorBelow'
  | 'selection.addCursorsToLineEnds'
  | 'selection.addNextOccurrence'
  | 'selection.addPreviousOccurrence'
  | 'selection.selectAllOccurrences'
  | 'selection.toggleMultiCursorModifier'
  | 'selection.columnSelectionMode';

export interface SelectionModeState {
  multiCursorModifier: 'alt' | 'ctrlCmd';
  columnSelection: boolean;
}

export interface SelectionActionSpec {
  actionId: SelectionActionId;
  group: 'selection' | 'lines' | 'multicursor' | 'modes';
  monacoId?: string;
  label: string;
  accelerator?: string;
  macAccelerator?: string;
  shortcut?: string;
  macShortcut?: string;
  editorOnly: boolean;
  isCheckbox?: boolean;
}

export const SELECTION_ACTION_SPECS: Record<SelectionActionId, SelectionActionSpec> = {
  'selection.selectAll': {
    actionId: 'selection.selectAll',
    group: 'selection',
    monacoId: 'editor.action.selectAll',
    label: 'Select All',
    accelerator: 'CmdOrCtrl+A',
    macAccelerator: 'CmdOrCtrl+A',
    shortcut: 'Ctrl+A',
    macShortcut: 'Cmd+A',
    editorOnly: false,
  },
  'selection.expand': {
    actionId: 'selection.expand',
    group: 'selection',
    monacoId: 'editor.action.smartSelect.expand',
    label: 'Expand Selection',
    accelerator: 'Shift+Alt+Right',
    macAccelerator: 'Ctrl+Shift+Cmd+Right',
    shortcut: 'Shift+Alt+ArrowRight',
    editorOnly: true,
  },
  'selection.shrink': {
    actionId: 'selection.shrink',
    group: 'selection',
    monacoId: 'editor.action.smartSelect.shrink',
    label: 'Shrink Selection',
    accelerator: 'Shift+Alt+Left',
    macAccelerator: 'Ctrl+Shift+Cmd+Left',
    shortcut: 'Shift+Alt+ArrowLeft',
    editorOnly: true,
  },
  'selection.copyLineUp': {
    actionId: 'selection.copyLineUp',
    group: 'lines',
    monacoId: 'editor.action.copyLinesUpAction',
    label: 'Copy Line Up',
    accelerator: 'Shift+Alt+Up',
    macAccelerator: 'Shift+Option+Up',
    shortcut: 'Shift+Alt+ArrowUp',
    editorOnly: true,
  },
  'selection.copyLineDown': {
    actionId: 'selection.copyLineDown',
    group: 'lines',
    monacoId: 'editor.action.copyLinesDownAction',
    label: 'Copy Line Down',
    accelerator: 'Shift+Alt+Down',
    macAccelerator: 'Shift+Option+Down',
    shortcut: 'Shift+Alt+ArrowDown',
    editorOnly: true,
  },
  'selection.moveLineUp': {
    actionId: 'selection.moveLineUp',
    group: 'lines',
    monacoId: 'editor.action.moveLinesUpAction',
    label: 'Move Line Up',
    accelerator: 'Alt+Up',
    macAccelerator: 'Option+Up',
    shortcut: 'Alt+ArrowUp',
    editorOnly: true,
  },
  'selection.moveLineDown': {
    actionId: 'selection.moveLineDown',
    group: 'lines',
    monacoId: 'editor.action.moveLinesDownAction',
    label: 'Move Line Down',
    accelerator: 'Alt+Down',
    macAccelerator: 'Option+Down',
    shortcut: 'Alt+ArrowDown',
    editorOnly: true,
  },
  'selection.duplicateSelection': {
    actionId: 'selection.duplicateSelection',
    group: 'lines',
    monacoId: 'editor.action.duplicateSelection',
    label: 'Duplicate Selection',
    editorOnly: true,
  },
  'selection.addCursorAbove': {
    actionId: 'selection.addCursorAbove',
    group: 'multicursor',
    monacoId: 'editor.action.insertCursorAbove',
    label: 'Add Cursor Above',
    accelerator: 'CmdOrCtrl+Alt+Up',
    macAccelerator: 'Cmd+Alt+Up',
    shortcut: 'Ctrl+Alt+ArrowUp',
    macShortcut: 'Cmd+Alt+ArrowUp',
    editorOnly: true,
  },
  'selection.addCursorBelow': {
    actionId: 'selection.addCursorBelow',
    group: 'multicursor',
    monacoId: 'editor.action.insertCursorBelow',
    label: 'Add Cursor Below',
    accelerator: 'CmdOrCtrl+Alt+Down',
    macAccelerator: 'Cmd+Alt+Down',
    shortcut: 'Ctrl+Alt+ArrowDown',
    macShortcut: 'Cmd+Alt+ArrowDown',
    editorOnly: true,
  },
  'selection.addCursorsToLineEnds': {
    actionId: 'selection.addCursorsToLineEnds',
    group: 'multicursor',
    monacoId: 'editor.action.insertCursorAtEndOfEachLineSelected',
    label: 'Add Cursors to Line Ends',
    accelerator: 'Shift+Alt+I',
    macAccelerator: 'Shift+Option+I',
    shortcut: 'Shift+Alt+I',
    editorOnly: true,
  },
  'selection.addNextOccurrence': {
    actionId: 'selection.addNextOccurrence',
    group: 'multicursor',
    monacoId: 'editor.action.addSelectionToNextFindMatch',
    label: 'Add Next Occurrence',
    accelerator: 'CmdOrCtrl+D',
    macAccelerator: 'Cmd+D',
    shortcut: 'Ctrl+D',
    macShortcut: 'Cmd+D',
    editorOnly: true,
  },
  'selection.addPreviousOccurrence': {
    actionId: 'selection.addPreviousOccurrence',
    group: 'multicursor',
    monacoId: 'editor.action.addSelectionToPreviousFindMatch',
    label: 'Add Previous Occurrence',
    editorOnly: true,
  },
  'selection.selectAllOccurrences': {
    actionId: 'selection.selectAllOccurrences',
    group: 'multicursor',
    monacoId: 'editor.action.selectHighlights',
    label: 'Select All Occurrences',
    accelerator: 'CmdOrCtrl+Shift+L',
    macAccelerator: 'Cmd+Shift+L',
    shortcut: 'Ctrl+Shift+L',
    macShortcut: 'Cmd+Shift+L',
    editorOnly: true,
  },
  'selection.toggleMultiCursorModifier': {
    actionId: 'selection.toggleMultiCursorModifier',
    group: 'modes',
    label: 'Switch to Ctrl+Click for Multi-Cursor',
    editorOnly: false,
  },
  'selection.columnSelectionMode': {
    actionId: 'selection.columnSelectionMode',
    group: 'modes',
    label: 'Column Selection Mode',
    editorOnly: false,
    isCheckbox: true,
  },
};

export const ORDERED_SELECTION_ACTIONS: SelectionActionSpec[] = [
  SELECTION_ACTION_SPECS['selection.selectAll'],
  SELECTION_ACTION_SPECS['selection.expand'],
  SELECTION_ACTION_SPECS['selection.shrink'],
  SELECTION_ACTION_SPECS['selection.copyLineUp'],
  SELECTION_ACTION_SPECS['selection.copyLineDown'],
  SELECTION_ACTION_SPECS['selection.moveLineUp'],
  SELECTION_ACTION_SPECS['selection.moveLineDown'],
  SELECTION_ACTION_SPECS['selection.duplicateSelection'],
  SELECTION_ACTION_SPECS['selection.addCursorAbove'],
  SELECTION_ACTION_SPECS['selection.addCursorBelow'],
  SELECTION_ACTION_SPECS['selection.addCursorsToLineEnds'],
  SELECTION_ACTION_SPECS['selection.addNextOccurrence'],
  SELECTION_ACTION_SPECS['selection.addPreviousOccurrence'],
  SELECTION_ACTION_SPECS['selection.selectAllOccurrences'],
  SELECTION_ACTION_SPECS['selection.toggleMultiCursorModifier'],
  SELECTION_ACTION_SPECS['selection.columnSelectionMode'],
];

export function getSelectionMenuLabel(
  actionId: SelectionActionId,
  state: SelectionModeState
): string {
  if (actionId === 'selection.toggleMultiCursorModifier') {
    return state.multiCursorModifier === 'ctrlCmd'
      ? 'Switch to Alt+Click for Multi-Cursor'
      : 'Switch to Ctrl+Click for Multi-Cursor';
  }
  return SELECTION_ACTION_SPECS[actionId].label;
}

export interface SelectionExecutionDeps {
  getModeState: () => SelectionModeState;
  setMultiCursorModifier: (modifier: 'alt' | 'ctrlCmd') => void;
  setColumnSelection: (enabled: boolean) => void;
  updateAllEditorsOptions: (opts: monaco.editor.IEditorOptions) => void;
  reportStatus?: (msg: string) => void;
}

export interface SelectionActionResult {
  handled: boolean;
  reason?: string;
}

export async function executeSelectionAction(
  actionId: SelectionActionId,
  editor: monaco.editor.IStandaloneCodeEditor | null,
  deps: SelectionExecutionDeps
): Promise<SelectionActionResult> {
  if (actionId === 'selection.selectAll') {
    if (isDomTextInputFocused()) {
      const ok = selectAllInFocusedDomInput();
      return { handled: ok };
    }
    if (!editor) return { handled: false, reason: 'No active editor or text input focused.' };
    const ok = await runMonacoActionOrTrigger(editor, 'editor.action.selectAll', 'menu');
    return { handled: ok };
  }

  if (actionId === 'selection.toggleMultiCursorModifier') {
    const current = deps.getModeState().multiCursorModifier;
    const next: 'alt' | 'ctrlCmd' = current === 'ctrlCmd' ? 'alt' : 'ctrlCmd';
    deps.setMultiCursorModifier(next);
    deps.updateAllEditorsOptions({ multiCursorModifier: next });
    deps.reportStatus?.(
      next === 'ctrlCmd'
        ? 'Multi-cursor modifier set to Ctrl+Click (Cmd+Click on macOS)'
        : 'Multi-cursor modifier set to Alt+Click'
    );
    return { handled: true };
  }

  if (actionId === 'selection.columnSelectionMode') {
    const next = !deps.getModeState().columnSelection;
    deps.setColumnSelection(next);
    deps.updateAllEditorsOptions({ columnSelection: next });
    deps.reportStatus?.(`Column Selection Mode ${next ? 'enabled' : 'disabled'}`);
    return { handled: true };
  }

  const spec = SELECTION_ACTION_SPECS[actionId];
  if (!spec || !spec.monacoId) {
    return { handled: false, reason: `Unknown selection action: ${actionId}` };
  }

  if (!editor) {
    return { handled: false, reason: 'Open an editor to perform selection actions.' };
  }

  const ok = await runMonacoActionOrTrigger(editor, spec.monacoId, 'menu');
  return { handled: ok };
}
