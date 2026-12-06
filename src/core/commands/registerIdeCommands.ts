import type { CommandDefinition } from './CommandRegistry';
import type { CommandRegistry } from './CommandRegistry';
import { editorService } from '../services/EditorService';
import { terminalService } from '../services/TerminalService';
import { ORDERED_GO_ACTION_SPECS } from '../../renderer/commands/goActions';
import { ORDERED_FILE_ACTION_SPECS, type FileActionId } from '../../renderer/commands/fileActions';
import { ORDERED_RUN_ACTION_SPECS, type RunActionId } from '../../renderer/commands/runActions';
import { ORDERED_TERMINAL_ACTION_SPECS, type TerminalActionId } from '../../renderer/commands/terminalActions';
import { ORDERED_HELP_ACTION_SPECS, type HelpActionId } from '../../renderer/commands/helpActions';
import { navigationHistory } from '../services/navigationHistory';
import {
  ORDERED_SELECTION_ACTIONS,
  getSelectionMenuLabel,
} from '../../renderer/commands/selectionActions';
import type { WorkspaceSectionId } from '../../types/forgemind';

export interface IdeCommandHandlers {
  newTextFile: () => void | Promise<void>;
  openNewFileDialog: () => void;
  newWindow: (profile?: string) => void | Promise<void>;
  openProfileWindowDialog: () => void;
  openFileDialog: () => void | Promise<void>;
  openFolderDialog: () => void | Promise<void>;
  openWorkspaceFileDialog: () => void | Promise<void>;
  addFolderToWorkspace: () => void | Promise<void>;
  saveWorkspaceAs: () => void | Promise<void>;
  duplicateWorkspace: () => void | Promise<void>;
  saveActiveFile: () => void | Promise<void>;
  saveAsActiveFile: () => void | Promise<void>;
  saveAllFiles: () => void | Promise<void>;
  shareWorkspacePath: () => void | Promise<void>;
  shareActiveFilePath: () => void | Promise<void>;
  shareWorkspaceSummary: () => void | Promise<void>;
  toggleAutoSave: () => void;
  revertActiveFile: () => void | Promise<void>;
  closeActiveEditor: () => void | Promise<void>;
  closeFolder: () => void;
  closeWindow: () => void;
  exitApp: () => void;
  openCommandPalette: () => void;
  openQuickOpen: () => void;
  selectSection: (section: WorkspaceSectionId) => void;
  openKeyboardShortcuts: () => void;
  toggleExplorer: () => void;
  toggleTerminal: () => void;
  toggleAssistant: () => void;
  focusExplorerSearch: (withReplace?: boolean, initialQuery?: string) => void;
  toggleZenMode: () => void;
  toggleFullScreen: () => void | Promise<void>;
  zoomIn: () => void;
  zoomOut: () => void;
  zoomReset: () => void;
  showProblems: () => void;
  showOutput: () => void;
  goBack: () => void;
  goForward: () => void;
  nextEditorTab: () => void;
  previousEditorTab: () => void;
  runMenuAction: (actionId: RunActionId) => void | Promise<unknown>;
  terminalMenuAction: (actionId: TerminalActionId) => void | Promise<unknown>;
  helpMenuAction: (actionId: HelpActionId) => void | Promise<unknown>;
  fileMenuAction?: (actionId: FileActionId, args?: Record<string, unknown>) => void | Promise<unknown>;
  reopenClosedEditor?: () => void | Promise<void>;
  openRecentQuickPick?: () => void | Promise<void>;
  clearRecent?: () => void;
  revealInExplorer?: () => void | Promise<void>;
  openColorTheme?: () => void | Promise<void>;
  openSettingsJson?: () => void | Promise<void>;
  reportStatus: (msg: string) => void;
}

export function registerIdeCommands(
  registry: CommandRegistry,
  handlers: IdeCommandHandlers
): void {
  const defs: CommandDefinition[] = [
    // ======================== FILE MENU ========================
    {
      id: 'file.newTextFile',
      title: 'New Text File',
      category: 'File',
      description: 'Create an untitled text buffer in the editor',
      defaultShortcut: 'Ctrl+N',
      macShortcut: 'Cmd+N',
      execute: () => handlers.newTextFile(),
    },
    {
      id: 'file.newFileDialog',
      title: 'New File...',
      category: 'File',
      description: 'Create a new named file in the active workspace',
      defaultShortcut: 'Ctrl+Alt+N',
      macShortcut: 'Cmd+Alt+N',
      execute: () => handlers.openNewFileDialog(),
    },
    {
      id: 'file.newWindow',
      title: 'New Window',
      category: 'File',
      description: 'Open a new FORGEMIND IDE window',
      defaultShortcut: 'Ctrl+Shift+N',
      macShortcut: 'Cmd+Shift+N',
      execute: () => handlers.newWindow(),
    },
    {
      id: 'file.newWindowWithProfile',
      title: 'New Window with Profile...',
      category: 'File',
      description: 'Choose or create an IDE profile for a new window',
      execute: () => handlers.openProfileWindowDialog(),
    },
    {
      id: 'file.openFile',
      title: 'Open File...',
      category: 'File',
      description: 'Open a file from disk into the editor',
      defaultShortcut: 'Ctrl+O',
      macShortcut: 'Cmd+O',
      execute: () => handlers.openFileDialog(),
    },
    {
      id: 'file.openFolder',
      title: 'Open Folder...',
      category: 'File',
      description: 'Switch active workspace root folder',
      defaultShortcut: 'Ctrl+K Ctrl+O',
      macShortcut: 'Cmd+K Cmd+O',
      execute: () => handlers.openFolderDialog(),
    },
    {
      id: 'file.openWorkspaceFromFile',
      title: 'Open Workspace from File...',
      category: 'File',
      description: 'Load a .forgemind-workspace.json workspace definition',
      execute: () => handlers.openWorkspaceFileDialog(),
    },
    {
      id: 'file.addFolderToWorkspace',
      title: 'Add Folder to Workspace...',
      category: 'File',
      description: 'Attach an additional folder root to this session',
      execute: () => handlers.addFolderToWorkspace(),
    },
    {
      id: 'file.saveWorkspaceAs',
      title: 'Save Workspace As...',
      category: 'File',
      description: 'Save workspace folders & metadata to a workspace file',
      execute: () => handlers.saveWorkspaceAs(),
    },
    {
      id: 'file.duplicateWorkspace',
      title: 'Duplicate Workspace',
      category: 'File',
      description: 'Open a new window targeting the same workspace',
      execute: () => handlers.duplicateWorkspace(),
    },
    {
      id: 'file.save',
      title: 'Save',
      category: 'File',
      description: 'Save the active editor file to disk',
      defaultShortcut: 'Ctrl+S',
      macShortcut: 'Cmd+S',
      when: (ctx) => ctx.hasActiveTab,
      execute: () => handlers.saveActiveFile(),
    },
    {
      id: 'file.saveAs',
      title: 'Save As...',
      category: 'File',
      description: 'Save active buffer to a chosen filename or path',
      defaultShortcut: 'Ctrl+Shift+S',
      macShortcut: 'Cmd+Shift+S',
      when: (ctx) => ctx.hasActiveTab,
      execute: () => handlers.saveAsActiveFile(),
    },
    {
      id: 'file.saveAll',
      title: 'Save All',
      category: 'File',
      description: 'Save every dirty open editor tab',
      defaultShortcut: 'Ctrl+K S',
      macShortcut: 'Cmd+K S',
      when: (ctx) => ctx.hasDirtyTabs,
      execute: () => handlers.saveAllFiles(),
    },
    {
      id: 'file.shareWorkspacePath',
      title: 'Copy Workspace Path',
      category: 'File',
      description: 'Copy workspace root path to clipboard',
      execute: () => handlers.shareWorkspacePath(),
    },
    {
      id: 'file.shareActiveFilePath',
      title: 'Copy Active File Path',
      category: 'File',
      description: 'Copy active file path to clipboard',
      whenExpr: 'hasSavedActiveTab',
      execute: () => handlers.shareActiveFilePath(),
    },
    {
      id: 'file.shareWorkspaceSummary',
      title: 'Copy Workspace Summary',
      category: 'File',
      description: 'Copy workspace summary snapshot to clipboard',
      execute: () => handlers.shareWorkspaceSummary(),
    },
    {
      id: 'file.toggleAutoSave',
      title: 'Auto Save',
      category: 'File',
      description: 'Automatically save modified files after a short idle delay',
      execute: () => handlers.toggleAutoSave(),
    },
    {
      id: 'file.revert',
      title: 'Revert File',
      category: 'File',
      description: 'Reload active file from disk, discarding unsaved edits',
      whenExpr: 'hasSavedDirtyActiveTab',
      execute: () => handlers.revertActiveFile(),
    },
    {
      id: 'file.closeEditor',
      title: 'Close Editor',
      category: 'File',
      description: 'Close the active editor tab',
      defaultShortcut: 'Ctrl+F4',
      macShortcut: 'Cmd+W',
      whenExpr: 'hasActiveTab',
      execute: () => handlers.closeActiveEditor(),
    },
    {
      id: 'file.closeFolder',
      title: 'Close Folder',
      category: 'File',
      description: 'Close the active workspace folder session tabs',
      defaultShortcut: 'Ctrl+K F',
      macShortcut: 'Cmd+K F',
      whenExpr: 'hasWorkspace',
      execute: () => handlers.closeFolder(),
    },
    {
      id: 'file.closeWindow',
      title: 'Close Window',
      category: 'File',
      description: 'Close the current IDE window',
      macShortcut: 'Cmd+Shift+W',
      execute: () => handlers.closeWindow(),
    },
    {
      id: 'file.exit',
      title: 'Exit',
      category: 'File',
      description: 'Exit FORGEMIND application',
      execute: () => handlers.exitApp(),
    },
    ...(ORDERED_FILE_ACTION_SPECS.filter((s) =>
      [
        'file.reopenClosedEditor',
        'file.openRecentMore',
        'file.clearRecent',
        'file.copyPath',
        'file.copyRelativePath',
        'file.revealInExplorer',
        'file.colorTheme',
        'file.openSettingsJson',
      ].includes(s.actionId)
    ).map((spec) => ({
      id: spec.actionId,
      title: spec.label,
      category: 'File' as const,
      description: spec.description,
      defaultShortcut: spec.shortcut,
      macShortcut: spec.macShortcut,
      whenExpr: spec.whenExpr,
      execute: async () => {
        if (handlers.fileMenuAction) {
          await handlers.fileMenuAction(spec.actionId);
          return;
        }
        if (spec.actionId === 'file.reopenClosedEditor') await handlers.reopenClosedEditor?.();
        else if (spec.actionId === 'file.openRecentMore') await handlers.openRecentQuickPick?.();
        else if (spec.actionId === 'file.clearRecent') handlers.clearRecent?.();
        else if (spec.actionId === 'file.copyPath') await handlers.shareActiveFilePath();
        else if (spec.actionId === 'file.copyRelativePath') await handlers.shareActiveFilePath();
        else if (spec.actionId === 'file.revealInExplorer') await handlers.revealInExplorer?.();
        else if (spec.actionId === 'file.colorTheme') await handlers.openColorTheme?.();
        else if (spec.actionId === 'file.openSettingsJson') await handlers.openSettingsJson?.();
      },
    }))),

    // ======================== EDIT MENU ========================
    {
      id: 'edit.undo',
      title: 'Undo',
      category: 'Edit',
      defaultShortcut: 'Ctrl+Z',
      macShortcut: 'Cmd+Z',
      when: (ctx) => ctx.hasActiveTab,
      execute: async () => {
        await editorService.runEditAction('edit.undo');
      },
    },
    {
      id: 'edit.redo',
      title: 'Redo',
      category: 'Edit',
      defaultShortcut: 'Ctrl+Y',
      macShortcut: 'Cmd+Shift+Z',
      when: (ctx) => ctx.hasActiveTab,
      execute: async () => {
        await editorService.runEditAction('edit.redo');
      },
    },
    {
      id: 'edit.cut',
      title: 'Cut',
      category: 'Edit',
      defaultShortcut: 'Ctrl+X',
      macShortcut: 'Cmd+X',
      when: (ctx) => ctx.hasActiveTab,
      execute: async () => {
        await editorService.runEditAction('edit.cut');
      },
    },
    {
      id: 'edit.copy',
      title: 'Copy',
      category: 'Edit',
      defaultShortcut: 'Ctrl+C',
      macShortcut: 'Cmd+C',
      when: (ctx) => ctx.hasActiveTab,
      execute: async () => {
        await editorService.runEditAction('edit.copy');
      },
    },
    {
      id: 'edit.paste',
      title: 'Paste',
      category: 'Edit',
      defaultShortcut: 'Ctrl+V',
      macShortcut: 'Cmd+V',
      when: (ctx) => ctx.hasActiveTab,
      execute: async () => {
        await editorService.runEditAction('edit.paste');
      },
    },
    {
      id: 'edit.find',
      title: 'Find',
      category: 'Edit',
      defaultShortcut: 'Ctrl+F',
      macShortcut: 'Cmd+F',
      when: (ctx) => ctx.hasActiveTab,
      execute: async () => {
        const res = await editorService.runEditAction('edit.find');
        if (!res.handled) handlers.reportStatus('Open a file in Editor to search');
      },
    },
    {
      id: 'edit.replace',
      title: 'Replace',
      category: 'Edit',
      defaultShortcut: 'Ctrl+H',
      macShortcut: 'Cmd+Alt+F',
      when: (ctx) => ctx.hasActiveTab,
      execute: async () => {
        const res = await editorService.runEditAction('edit.replace');
        if (!res.handled) handlers.reportStatus('Open a file in Editor to replace');
      },
    },
    {
      id: 'edit.findInFiles',
      title: 'Find in Files',
      category: 'Edit',
      defaultShortcut: 'Ctrl+Shift+F',
      macShortcut: 'Cmd+Shift+F',
      execute: async () => {
        await editorService.runEditAction('edit.findInFiles');
      },
    },
    {
      id: 'edit.replaceInFiles',
      title: 'Replace in Files',
      category: 'Edit',
      defaultShortcut: 'Ctrl+Shift+H',
      macShortcut: 'Cmd+Shift+H',
      execute: async () => {
        await editorService.runEditAction('edit.replaceInFiles');
      },
    },
    {
      id: 'edit.toggleLineComment',
      title: 'Toggle Line Comment',
      category: 'Edit',
      defaultShortcut: 'Ctrl+/',
      macShortcut: 'Cmd+/',
      when: (ctx) => ctx.hasActiveTab,
      execute: async () => {
        await editorService.runEditAction('edit.toggleLineComment');
      },
    },
    {
      id: 'edit.toggleBlockComment',
      title: 'Toggle Block Comment',
      category: 'Edit',
      defaultShortcut: 'Shift+Alt+A',
      when: (ctx) => ctx.hasActiveTab,
      execute: async () => {
        await editorService.runEditAction('edit.toggleBlockComment');
      },
    },
    {
      id: 'edit.emmetExpand',
      title: 'Emmet: Expand Abbreviation',
      category: 'Edit',
      defaultShortcut: 'Tab',
      when: (ctx) => ctx.hasActiveTab,
      execute: async () => {
        await editorService.runEditAction('edit.emmetExpand');
      },
    },
    {
      id: 'edit.formatDocument',
      title: 'Format Document',
      category: 'Edit',
      defaultShortcut: 'Shift+Alt+F',
      when: (ctx) => ctx.hasActiveTab,
      execute: () => {
        if (!editorService.formatDocument()) {
          handlers.reportStatus('No formatter registered for this language yet');
        }
      },
    },
    {
      id: 'edit.formatSelection',
      title: 'Format Selection',
      category: 'Edit',
      defaultShortcut: 'Ctrl+K Ctrl+F',
      macShortcut: 'Cmd+K Cmd+F',
      when: (ctx) => ctx.hasActiveTab,
      execute: () => {
        editorService.formatSelection();
      },
    },
    {
      id: 'edit.indentLines',
      title: 'Indent Line',
      category: 'Edit',
      defaultShortcut: 'Ctrl+]',
      macShortcut: 'Cmd+]',
      when: (ctx) => ctx.hasActiveTab,
      execute: () => {
        editorService.indent();
      },
    },
    {
      id: 'edit.outdentLines',
      title: 'Outdent Line',
      category: 'Edit',
      defaultShortcut: 'Ctrl+[',
      macShortcut: 'Cmd+[',
      when: (ctx) => ctx.hasActiveTab,
      execute: () => {
        editorService.outdent();
      },
    },
    {
      id: 'edit.deleteLine',
      title: 'Delete Line',
      category: 'Edit',
      defaultShortcut: 'Ctrl+Shift+K',
      macShortcut: 'Cmd+Shift+K',
      when: (ctx) => ctx.hasActiveTab,
      execute: () => {
        editorService.deleteLine();
      },
    },
    {
      id: 'edit.duplicateLine',
      title: 'Copy Line Down',
      category: 'Edit',
      defaultShortcut: 'Shift+Alt+ArrowDown',
      when: (ctx) => ctx.hasActiveTab,
      execute: async () => {
        await editorService.runSelectionAction('selection.copyLineDown');
      },
    },

    // ======================== SELECTION MENU (Generated from single table) ========================
    ...ORDERED_SELECTION_ACTIONS.map((spec) => ({
      id: spec.actionId,
      title: spec.label,
      getTitle:
        spec.actionId === 'selection.toggleMultiCursorModifier'
          ? () => getSelectionMenuLabel(spec.actionId, editorService.getModeState())
          : undefined,
      category: 'Selection' as const,
      defaultShortcut: spec.shortcut,
      macShortcut: spec.macShortcut,
      when: (ctx: { hasActiveTab: boolean; focusZone: string }) => {
        if (spec.actionId === 'selection.selectAll') {
          return ctx.hasActiveTab || ctx.focusZone !== 'workbench';
        }
        return spec.editorOnly ? ctx.hasActiveTab : true;
      },
      execute: async () => {
        await editorService.runSelectionAction(spec.actionId);
      },
    })),

    // ======================== VIEW MENU ========================
    {
      id: 'view.commandPalette',
      title: 'Command Palette...',
      category: 'View',
      defaultShortcut: 'Ctrl+Shift+P',
      macShortcut: 'Cmd+Shift+P',
      execute: () => handlers.openCommandPalette(),
    },
    {
      id: 'view.explorer',
      title: 'Explorer',
      category: 'View',
      defaultShortcut: 'Ctrl+Shift+E',
      macShortcut: 'Cmd+Shift+E',
      execute: () => {
        handlers.selectSection('editor-workspace');
        handlers.toggleExplorer();
      },
    },
    {
      id: 'view.togglePrimarySidebar',
      title: 'Toggle Primary Side Bar',
      category: 'View',
      defaultShortcut: 'Ctrl+B',
      macShortcut: 'Cmd+B',
      execute: () => handlers.toggleExplorer(),
    },
    {
      id: 'view.togglePanel',
      title: 'Toggle Bottom Terminal Panel',
      category: 'View',
      defaultShortcut: 'Ctrl+`',
      macShortcut: 'Cmd+`',
      execute: () => handlers.toggleTerminal(),
    },
    {
      id: 'view.toggleAssistant',
      title: 'Toggle AI Assistant Sidebar',
      category: 'View',
      defaultShortcut: 'Ctrl+Shift+A',
      macShortcut: 'Cmd+Shift+A',
      execute: () => handlers.toggleAssistant(),
    },
    {
      id: 'view.search',
      title: 'Search',
      category: 'View',
      execute: () => handlers.focusExplorerSearch(false),
    },
    {
      id: 'view.sourceControl',
      title: 'Source Control (Git Diff)',
      category: 'View',
      defaultShortcut: 'Ctrl+Shift+G',
      macShortcut: 'Cmd+Shift+G',
      execute: () => handlers.selectSection('file-explorer'),
    },
    {
      id: 'view.runAndDebug',
      title: 'Run and Diagnostics (Truth Engine)',
      category: 'View',
      defaultShortcut: 'Ctrl+Shift+D',
      macShortcut: 'Cmd+Shift+D',
      execute: () => handlers.selectSection('truth-engine'),
    },
    {
      id: 'view.problems',
      title: 'Problems',
      category: 'View',
      defaultShortcut: 'Ctrl+Shift+M',
      macShortcut: 'Cmd+Shift+M',
      execute: () => handlers.showProblems(),
    },
    {
      id: 'view.output',
      title: 'Output',
      category: 'View',
      defaultShortcut: 'Ctrl+Shift+U',
      macShortcut: 'Cmd+Shift+U',
      execute: () => handlers.showOutput(),
    },
    {
      id: 'view.settings',
      title: 'Settings',
      category: 'View',
      defaultShortcut: 'Ctrl+,',
      macShortcut: 'Cmd+,',
      execute: () => handlers.selectSection('settings'),
    },
    {
      id: 'view.keyboardShortcuts',
      title: 'Keyboard Shortcuts',
      category: 'View',
      defaultShortcut: 'Ctrl+K Ctrl+S',
      macShortcut: 'Cmd+K Cmd+S',
      execute: () => handlers.openKeyboardShortcuts(),
    },
    {
      id: 'view.zenMode',
      title: 'Zen Mode',
      category: 'View',
      defaultShortcut: 'Ctrl+K Z',
      macShortcut: 'Cmd+K Z',
      execute: () => handlers.toggleZenMode(),
    },
    {
      id: 'view.fullScreen',
      title: 'Toggle Full Screen',
      category: 'View',
      defaultShortcut: 'F11',
      whenExpr: '!debugPaused',
      execute: () => handlers.toggleFullScreen(),
    },
    {
      id: 'view.zoomIn',
      title: 'Zoom In',
      category: 'View',
      defaultShortcut: 'Ctrl+=',
      macShortcut: 'Cmd+=',
      execute: () => handlers.zoomIn(),
    },
    {
      id: 'view.zoomOut',
      title: 'Zoom Out',
      category: 'View',
      defaultShortcut: 'Ctrl+-',
      macShortcut: 'Cmd+-',
      execute: () => handlers.zoomOut(),
    },
    {
      id: 'view.zoomReset',
      title: 'Reset Zoom',
      category: 'View',
      defaultShortcut: 'Ctrl+0',
      macShortcut: 'Cmd+0',
      execute: () => handlers.zoomReset(),
    },

    // ======================== GO MENU (Generated from single table) ========================
    ...ORDERED_GO_ACTION_SPECS.map((spec) => ({
      id: spec.actionId,
      title: spec.label,
      category: 'Go' as const,
      defaultShortcut: spec.shortcut,
      macShortcut: spec.macShortcut,
      when: (ctx: { hasActiveTab: boolean; tabs: unknown[] }) => {
        if (spec.actionId === 'go.back') return navigationHistory.getState().canGoBack;
        if (spec.actionId === 'go.forward') return navigationHistory.getState().canGoForward;
        if (spec.actionId === 'go.lastEditLocation') {
          return Boolean(navigationHistory.getLastEditLocation());
        }
        if (spec.scmOnly) {
          return ctx.hasActiveTab && editorService.getGoMetaState().hasGitChanges;
        }
        if (
          spec.actionId.startsWith('go.group') ||
          spec.actionId === 'go.lastGroup' ||
          spec.actionId === 'go.nextGroup' ||
          spec.actionId === 'go.previousGroup'
        ) {
          return editorService.getGoMetaState().groupCount > 1;
        }
        if (
          spec.actionId === 'go.nextEditor' ||
          spec.actionId === 'go.previousEditor' ||
          spec.actionId === 'go.nextUsedEditor' ||
          spec.actionId === 'go.previousUsedEditor' ||
          spec.actionId === 'go.nextEditorInGroup' ||
          spec.actionId === 'go.previousEditorInGroup' ||
          spec.actionId === 'go.nextUsedEditorInGroup' ||
          spec.actionId === 'go.previousUsedEditorInGroup'
        ) {
          return ctx.tabs.length > 1;
        }
        return spec.editorOnly ? ctx.hasActiveTab : true;
      },
      execute: async () => {
        await editorService.runGoAction(spec.actionId);
      },
    })),

    // ======================== RUN MENU (Generated from single table) ========================
    ...ORDERED_RUN_ACTION_SPECS.map((spec) => ({
      id: spec.actionId,
      title: spec.label,
      category: 'Run' as const,
      defaultShortcut: spec.shortcut,
      macShortcut: spec.macShortcut,
      whenExpr: spec.whenExpr,
      priority: spec.priority,
      execute: async () => {
        await handlers.runMenuAction(spec.actionId);
      },
    })),

    // ======================== TERMINAL MENU (Generated from single table) ========================
    ...ORDERED_TERMINAL_ACTION_SPECS.map((spec) => ({
      id: spec.actionId,
      title: spec.label,
      category: 'Terminal' as const,
      defaultShortcut: spec.shortcut,
      macShortcut: spec.macShortcut,
      whenExpr: spec.requiresTerminal
        ? 'hasTerminals'
        : spec.requiresRunningTask
        ? 'hasRunningTasks'
        : spec.editorOnly
        ? 'hasActiveTab'
        : undefined,
      execute: async () => {
        await handlers.terminalMenuAction(spec.actionId);
      },
    })),
    {
      id: 'terminal.focus',
      title: 'Focus Terminal',
      category: 'Terminal',
      execute: () => terminalService.dispatch({ type: 'focus' }),
    },

    // ======================== HELP MENU (Generated from single table) ========================
    ...ORDERED_HELP_ACTION_SPECS.map((spec) => ({
      id: spec.actionId,
      title: spec.label,
      category: 'Help' as const,
      defaultShortcut: spec.shortcut,
      macShortcut: spec.macShortcut,
      execute: async () => {
        await handlers.helpMenuAction(spec.actionId);
      },
    })),
  ];

  registry.registerMany(defs);
}
