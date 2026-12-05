import type * as monaco from 'monaco-editor';
import { runMonacoActionOrTrigger } from './editorHelpers';
import { navigationHistory } from '../../core/services/navigationHistory';

export type GoActionId =
  | 'go.back'
  | 'go.forward'
  | 'go.lastEditLocation'
  | 'go.nextEditor'
  | 'go.previousEditor'
  | 'go.nextUsedEditor'
  | 'go.previousUsedEditor'
  | 'go.nextEditorInGroup'
  | 'go.previousEditorInGroup'
  | 'go.nextUsedEditorInGroup'
  | 'go.previousUsedEditorInGroup'
  | 'go.group1'
  | 'go.group2'
  | 'go.group3'
  | 'go.group4'
  | 'go.group5'
  | 'go.lastGroup'
  | 'go.nextGroup'
  | 'go.previousGroup'
  | 'go.groupLeft'
  | 'go.groupRight'
  | 'go.groupAbove'
  | 'go.groupBelow'
  | 'go.toFile'
  | 'go.toSymbolInWorkspace'
  | 'go.toSymbolInEditor'
  | 'go.toDefinition'
  | 'go.toDeclaration'
  | 'go.toTypeDefinition'
  | 'go.toImplementations'
  | 'go.toReferences'
  | 'go.toLine'
  | 'go.toBracket'
  | 'go.nextProblem'
  | 'go.previousProblem'
  | 'go.nextChange'
  | 'go.previousChange';

export interface GoActionSpec {
  actionId: GoActionId;
  label: string;
  monacoId?: string;
  accelerator?: string;
  macAccelerator?: string;
  shortcut?: string;
  macShortcut?: string;
  editorOnly?: boolean;
  scmOnly?: boolean;
}

export const GO_ACTION_SPECS: Record<GoActionId, GoActionSpec> = {
  'go.back': { actionId: 'go.back', label: 'Back', shortcut: 'Alt+ArrowLeft', macShortcut: 'Ctrl+-' },
  'go.forward': { actionId: 'go.forward', label: 'Forward', shortcut: 'Alt+ArrowRight', macShortcut: 'Ctrl+Shift+-' },
  'go.lastEditLocation': { actionId: 'go.lastEditLocation', label: 'Last Edit Location', shortcut: 'Ctrl+K Ctrl+Q', macShortcut: 'Cmd+K Cmd+Q' },
  'go.nextEditor': { actionId: 'go.nextEditor', label: 'Next Editor', shortcut: 'Ctrl+PageDown' },
  'go.previousEditor': { actionId: 'go.previousEditor', label: 'Previous Editor', shortcut: 'Ctrl+PageUp' },
  'go.nextUsedEditor': { actionId: 'go.nextUsedEditor', label: 'Next Used Editor' },
  'go.previousUsedEditor': { actionId: 'go.previousUsedEditor', label: 'Previous Used Editor' },
  'go.nextEditorInGroup': { actionId: 'go.nextEditorInGroup', label: 'Next Editor in Group' },
  'go.previousEditorInGroup': { actionId: 'go.previousEditorInGroup', label: 'Previous Editor in Group' },
  'go.nextUsedEditorInGroup': { actionId: 'go.nextUsedEditorInGroup', label: 'Next Used Editor in Group' },
  'go.previousUsedEditorInGroup': { actionId: 'go.previousUsedEditorInGroup', label: 'Previous Used Editor in Group' },
  'go.group1': { actionId: 'go.group1', label: 'Group 1', shortcut: 'Ctrl+1', macShortcut: 'Cmd+1' },
  'go.group2': { actionId: 'go.group2', label: 'Group 2', shortcut: 'Ctrl+2', macShortcut: 'Cmd+2' },
  'go.group3': { actionId: 'go.group3', label: 'Group 3', shortcut: 'Ctrl+3', macShortcut: 'Cmd+3' },
  'go.group4': { actionId: 'go.group4', label: 'Group 4', shortcut: 'Ctrl+4', macShortcut: 'Cmd+4' },
  'go.group5': { actionId: 'go.group5', label: 'Group 5', shortcut: 'Ctrl+5', macShortcut: 'Cmd+5' },
  'go.lastGroup': { actionId: 'go.lastGroup', label: 'Last Group' },
  'go.nextGroup': { actionId: 'go.nextGroup', label: 'Next Group' },
  'go.previousGroup': { actionId: 'go.previousGroup', label: 'Previous Group' },
  'go.groupLeft': { actionId: 'go.groupLeft', label: 'Group Left' },
  'go.groupRight': { actionId: 'go.groupRight', label: 'Group Right' },
  'go.groupAbove': { actionId: 'go.groupAbove', label: 'Group Above' },
  'go.groupBelow': { actionId: 'go.groupBelow', label: 'Group Below' },
  'go.toFile': { actionId: 'go.toFile', label: 'Go to File...', shortcut: 'Ctrl+P', macShortcut: 'Cmd+P' },
  'go.toSymbolInWorkspace': { actionId: 'go.toSymbolInWorkspace', label: 'Go to Symbol in Workspace...', shortcut: 'Ctrl+T', macShortcut: 'Cmd+T' },
  'go.toSymbolInEditor': { actionId: 'go.toSymbolInEditor', label: 'Go to Symbol in Editor...', monacoId: 'editor.action.quickOutline', shortcut: 'Ctrl+Shift+O', macShortcut: 'Cmd+Shift+O', editorOnly: true },
  'go.toDefinition': { actionId: 'go.toDefinition', label: 'Go to Definition', monacoId: 'editor.action.revealDefinition', shortcut: 'F12', editorOnly: true },
  'go.toDeclaration': { actionId: 'go.toDeclaration', label: 'Go to Declaration', monacoId: 'editor.action.revealDeclaration', editorOnly: true },
  'go.toTypeDefinition': { actionId: 'go.toTypeDefinition', label: 'Go to Type Definition', monacoId: 'editor.action.goToTypeDefinition', editorOnly: true },
  'go.toImplementations': { actionId: 'go.toImplementations', label: 'Go to Implementations', monacoId: 'editor.action.goToImplementation', shortcut: 'Ctrl+F12', macShortcut: 'Cmd+F12', editorOnly: true },
  'go.toReferences': { actionId: 'go.toReferences', label: 'Go to References', monacoId: 'editor.action.goToReferences', shortcut: 'Shift+F12', editorOnly: true },
  'go.toLine': { actionId: 'go.toLine', label: 'Go to Line/Column...', monacoId: 'editor.action.gotoLine', shortcut: 'Ctrl+G', macShortcut: 'Ctrl+G', editorOnly: true },
  'go.toBracket': { actionId: 'go.toBracket', label: 'Go to Bracket', monacoId: 'editor.action.jumpToBracket', shortcut: 'Ctrl+Shift+\\', macShortcut: 'Cmd+Shift+\\', editorOnly: true },
  'go.nextProblem': { actionId: 'go.nextProblem', label: 'Next Problem', monacoId: 'editor.action.marker.nextInFiles', shortcut: 'F8' },
  'go.previousProblem': { actionId: 'go.previousProblem', label: 'Previous Problem', monacoId: 'editor.action.marker.prevInFiles', shortcut: 'Shift+F8' },
  'go.nextChange': { actionId: 'go.nextChange', label: 'Next Change', shortcut: 'Alt+F3', macShortcut: 'Option+F3', editorOnly: true, scmOnly: true },
  'go.previousChange': { actionId: 'go.previousChange', label: 'Previous Change', shortcut: 'Shift+Alt+F3', macShortcut: 'Shift+Option+F3', editorOnly: true, scmOnly: true },
};

export const ORDERED_GO_ACTION_SPECS: GoActionSpec[] = Object.values(GO_ACTION_SPECS);

export interface GoUiDeps {
  openLocation: (entry: {
    filePath: string;
    line: number;
    column: number;
    selection?: {
      startLineNumber: number;
      startColumn: number;
      endLineNumber: number;
      endColumn: number;
    };
  }) => Promise<void> | void;
  getCurrentEditorEntry: () => {
    filePath: string;
    line: number;
    column: number;
  } | null;
  switchEditorRelative: (mode: 'next' | 'prev' | 'nextUsed' | 'prevUsed') => void;
  switchGroup: (target: number | 'last' | 'next' | 'prev' | 'left' | 'right' | 'above' | 'below') => void;
  openQuickOpen: (prefix?: '' | '@' | ':') => void;
  openWorkspaceSymbols: () => void;
  cycleDiagnostic: (direction: 1 | -1) => Promise<boolean> | boolean;
  jumpToGitHunk: (direction: 1 | -1) => Promise<boolean> | boolean;
  reportStatus: (message: string) => void;
}

export async function executeGoAction(
  actionId: GoActionId,
  editor: monaco.editor.IStandaloneCodeEditor | null,
  deps: GoUiDeps
): Promise<{ handled: boolean; reason?: string }> {
  switch (actionId) {
    case 'go.back': {
      const target = navigationHistory.back();
      if (!target) return { handled: false, reason: 'No previous location in history' };
      navigationHistory.setRestoring(true);
      try {
        await deps.openLocation(target);
      } finally {
        navigationHistory.setRestoring(false);
      }
      return { handled: true };
    }
    case 'go.forward': {
      const target = navigationHistory.forward();
      if (!target) return { handled: false, reason: 'No forward location in history' };
      navigationHistory.setRestoring(true);
      try {
        await deps.openLocation(target);
      } finally {
        navigationHistory.setRestoring(false);
      }
      return { handled: true };
    }
    case 'go.lastEditLocation': {
      const target = navigationHistory.getLastEditLocation();
      if (!target) {
        deps.reportStatus('No edit recorded yet');
        return { handled: false, reason: 'No edit recorded yet' };
      }
      const cur = deps.getCurrentEditorEntry();
      if (cur) navigationHistory.push(cur);
      navigationHistory.setRestoring(true);
      try {
        await deps.openLocation(target);
      } finally {
        navigationHistory.setRestoring(false);
      }
      return { handled: true };
    }
    case 'go.nextEditor':
    case 'go.nextEditorInGroup':
      deps.switchEditorRelative('next');
      return { handled: true };
    case 'go.previousEditor':
    case 'go.previousEditorInGroup':
      deps.switchEditorRelative('prev');
      return { handled: true };
    case 'go.nextUsedEditor':
    case 'go.nextUsedEditorInGroup':
      deps.switchEditorRelative('nextUsed');
      return { handled: true };
    case 'go.previousUsedEditor':
    case 'go.previousUsedEditorInGroup':
      deps.switchEditorRelative('prevUsed');
      return { handled: true };
    case 'go.group1':
      deps.switchGroup(0);
      return { handled: true };
    case 'go.group2':
      deps.switchGroup(1);
      return { handled: true };
    case 'go.group3':
      deps.switchGroup(2);
      return { handled: true };
    case 'go.group4':
      deps.switchGroup(3);
      return { handled: true };
    case 'go.group5':
      deps.switchGroup(4);
      return { handled: true };
    case 'go.lastGroup':
      deps.switchGroup('last');
      return { handled: true };
    case 'go.nextGroup':
      deps.switchGroup('next');
      return { handled: true };
    case 'go.previousGroup':
      deps.switchGroup('prev');
      return { handled: true };
    case 'go.groupLeft':
      deps.switchGroup('left');
      return { handled: true };
    case 'go.groupRight':
      deps.switchGroup('right');
      return { handled: true };
    case 'go.groupAbove':
      deps.switchGroup('above');
      return { handled: true };
    case 'go.groupBelow':
      deps.switchGroup('below');
      return { handled: true };
    case 'go.toFile':
      deps.openQuickOpen('');
      return { handled: true };
    case 'go.toSymbolInWorkspace':
      deps.openWorkspaceSymbols();
      return { handled: true };
    case 'go.nextProblem': {
      const cur = deps.getCurrentEditorEntry();
      if (cur) navigationHistory.push(cur);
      if (editor) {
        await runMonacoActionOrTrigger(editor, 'editor.action.marker.nextInFiles', 'menu');
      }
      await deps.cycleDiagnostic(1);
      return { handled: true };
    }
    case 'go.previousProblem': {
      const cur = deps.getCurrentEditorEntry();
      if (cur) navigationHistory.push(cur);
      if (editor) {
        await runMonacoActionOrTrigger(editor, 'editor.action.marker.prevInFiles', 'menu');
      }
      await deps.cycleDiagnostic(-1);
      return { handled: true };
    }
    case 'go.nextChange': {
      const moved = await deps.jumpToGitHunk(1);
      if (!moved) deps.reportStatus('No changes in file');
      return { handled: moved };
    }
    case 'go.previousChange': {
      const moved = await deps.jumpToGitHunk(-1);
      if (!moved) deps.reportStatus('No changes in file');
      return { handled: moved };
    }
    case 'go.toSymbolInEditor':
    case 'go.toDefinition':
    case 'go.toDeclaration':
    case 'go.toTypeDefinition':
    case 'go.toImplementations':
    case 'go.toReferences':
    case 'go.toLine':
    case 'go.toBracket': {
      if (!editor) {
        deps.reportStatus('Open an editor first');
        return { handled: false, reason: 'No active editor' };
      }
      const cur = deps.getCurrentEditorEntry();
      if (cur) navigationHistory.push(cur);

      const monacoId = GO_ACTION_SPECS[actionId].monacoId!;
      const act = editor.getAction(monacoId);
      if (act && typeof act.run === 'function') {
        await act.run();
        return { handled: true };
      }
      if (actionId === 'go.toSymbolInEditor') {
        deps.openQuickOpen('@');
        return { handled: true };
      }
      if (actionId === 'go.toLine') {
        deps.openQuickOpen(':');
        return { handled: true };
      }
      editor.trigger('menu', monacoId, null);
      if (
        actionId === 'go.toDefinition' ||
        actionId === 'go.toDeclaration' ||
        actionId === 'go.toTypeDefinition' ||
        actionId === 'go.toImplementations'
      ) {
        const lang =
          typeof (editor.getModel() as { getLanguageId?: () => string } | null)?.getLanguageId === 'function'
            ? editor.getModel()!.getLanguageId()
            : '';
        if (lang !== 'typescript' && lang !== 'javascript') {
          deps.reportStatus('No definition found');
        }
      }
      return { handled: true };
    }
  }
}
