export type FileActionId =
  | 'file.newTextFile'
  | 'file.newFileDialog'
  | 'file.newWindow'
  | 'file.newWindowWithProfile'
  | 'file.openFile'
  | 'file.openFolder'
  | 'file.openWorkspaceFromFile'
  | 'file.reopenClosedEditor'
  | 'file.openRecentMore'
  | 'file.clearRecent'
  | 'file.addFolderToWorkspace'
  | 'file.saveWorkspaceAs'
  | 'file.duplicateWorkspace'
  | 'file.save'
  | 'file.saveAs'
  | 'file.saveAll'
  | 'file.copyPath'
  | 'file.copyRelativePath'
  | 'file.revealInExplorer'
  | 'file.shareWorkspacePath'
  | 'file.shareWorkspaceSummary'
  | 'file.toggleAutoSave'
  | 'file.colorTheme'
  | 'file.openSettingsJson'
  | 'file.revert'
  | 'file.closeEditor'
  | 'file.closeFolder'
  | 'file.closeWindow'
  | 'file.exit';

export interface FileActionSpec {
  actionId: FileActionId;
  label: string;
  description?: string;
  shortcut?: string;
  macShortcut?: string;
  whenExpr?: string;
}

export const FILE_ACTION_SPECS: Record<FileActionId, FileActionSpec> = {
  'file.newTextFile': {
    actionId: 'file.newTextFile',
    label: 'New Text File',
    description: 'Create an untitled text buffer in the editor',
    shortcut: 'Ctrl+N',
    macShortcut: 'Cmd+N',
  },
  'file.newFileDialog': {
    actionId: 'file.newFileDialog',
    label: 'New File...',
    description: 'Create a new named file in the active workspace',
    shortcut: 'Ctrl+Alt+N',
    macShortcut: 'Ctrl+Cmd+N',
  },
  'file.newWindow': {
    actionId: 'file.newWindow',
    label: 'New Window',
    shortcut: 'Ctrl+Shift+N',
    macShortcut: 'Cmd+Shift+N',
  },
  'file.newWindowWithProfile': {
    actionId: 'file.newWindowWithProfile',
    label: 'New Window with Profile...',
  },
  'file.openFile': {
    actionId: 'file.openFile',
    label: 'Open File...',
    shortcut: 'Ctrl+O',
    macShortcut: 'Cmd+O',
  },
  'file.openFolder': {
    actionId: 'file.openFolder',
    label: 'Open Folder...',
    shortcut: 'Ctrl+K Ctrl+O',
    macShortcut: 'Cmd+K Cmd+O',
  },
  'file.openWorkspaceFromFile': {
    actionId: 'file.openWorkspaceFromFile',
    label: 'Open Workspace from File...',
  },
  'file.reopenClosedEditor': {
    actionId: 'file.reopenClosedEditor',
    label: 'Reopen Closed Editor',
    shortcut: 'Ctrl+Shift+T',
    macShortcut: 'Cmd+Shift+T',
    whenExpr: 'canReopenClosed',
  },
  'file.openRecentMore': {
    actionId: 'file.openRecentMore',
    label: 'Open Recent...',
    shortcut: 'Ctrl+R',
    macShortcut: 'Ctrl+R',
  },
  'file.clearRecent': {
    actionId: 'file.clearRecent',
    label: 'Clear Recently Opened',
  },
  'file.addFolderToWorkspace': {
    actionId: 'file.addFolderToWorkspace',
    label: 'Add Folder to Workspace...',
  },
  'file.saveWorkspaceAs': {
    actionId: 'file.saveWorkspaceAs',
    label: 'Save Workspace As...',
  },
  'file.duplicateWorkspace': {
    actionId: 'file.duplicateWorkspace',
    label: 'Duplicate Workspace',
  },
  'file.save': {
    actionId: 'file.save',
    label: 'Save',
    shortcut: 'Ctrl+S',
    macShortcut: 'Cmd+S',
    whenExpr: 'hasActiveTab',
  },
  'file.saveAs': {
    actionId: 'file.saveAs',
    label: 'Save As...',
    shortcut: 'Ctrl+Shift+S',
    macShortcut: 'Cmd+Shift+S',
    whenExpr: 'hasActiveTab',
  },
  'file.saveAll': {
    actionId: 'file.saveAll',
    label: 'Save All',
    shortcut: 'Ctrl+K S',
    macShortcut: 'Option+Cmd+S',
    whenExpr: 'hasDirtyTabs',
  },
  'file.copyPath': {
    actionId: 'file.copyPath',
    label: 'Copy Path',
    whenExpr: 'hasSavedActiveTab',
  },
  'file.copyRelativePath': {
    actionId: 'file.copyRelativePath',
    label: 'Copy Relative Path',
    whenExpr: 'hasSavedActiveTab',
  },
  'file.revealInExplorer': {
    actionId: 'file.revealInExplorer',
    label: 'Reveal in File Explorer',
    whenExpr: 'hasSavedActiveTab',
  },
  'file.shareWorkspacePath': {
    actionId: 'file.shareWorkspacePath',
    label: 'Share: Copy Workspace Path',
    whenExpr: 'hasWorkspace',
  },
  'file.shareWorkspaceSummary': {
    actionId: 'file.shareWorkspaceSummary',
    label: 'Share: Copy Workspace Summary',
  },
  'file.toggleAutoSave': {
    actionId: 'file.toggleAutoSave',
    label: 'Toggle Auto Save',
  },
  'file.colorTheme': {
    actionId: 'file.colorTheme',
    label: 'Color Theme...',
    shortcut: 'Ctrl+K Ctrl+T',
    macShortcut: 'Cmd+K Cmd+T',
  },
  'file.openSettingsJson': {
    actionId: 'file.openSettingsJson',
    label: 'Open User Settings (JSON)',
  },
  'file.revert': {
    actionId: 'file.revert',
    label: 'Revert File',
    whenExpr: 'hasSavedDirtyActiveTab',
  },
  'file.closeEditor': {
    actionId: 'file.closeEditor',
    label: 'Close Editor',
    shortcut: 'Ctrl+F4',
    macShortcut: 'Cmd+W',
    whenExpr: 'hasActiveTab',
  },
  'file.closeFolder': {
    actionId: 'file.closeFolder',
    label: 'Close Folder',
    shortcut: 'Ctrl+K F',
    macShortcut: 'Cmd+K F',
    whenExpr: 'hasWorkspace',
  },
  'file.closeWindow': {
    actionId: 'file.closeWindow',
    label: 'Close Window',
  },
  'file.exit': {
    actionId: 'file.exit',
    label: 'Exit',
  },
};

export const ORDERED_FILE_ACTION_SPECS: FileActionSpec[] = Object.values(FILE_ACTION_SPECS);

export interface FileActionDeps {
  newTextFile: () => void | Promise<void>;
  openNewFilePrompt: () => void | Promise<void>;
  newWindow: (profile?: string) => void | Promise<void>;
  openProfileDialog: () => void;
  openFileDialog: () => void | Promise<void>;
  openFolderDialog: () => void | Promise<void>;
  openWorkspaceFromFile: () => void | Promise<void>;
  reopenClosedEditor: () => void | Promise<void>;
  openRecentQuickPick: () => void | Promise<void>;
  clearRecent: () => void;
  addFolderToWorkspace: () => void | Promise<void>;
  saveWorkspaceAs: () => void | Promise<void>;
  duplicateWorkspace: () => void | Promise<void>;
  saveActiveFile: () => void | Promise<void>;
  saveAsActiveFile: () => void | Promise<void>;
  saveAllFiles: () => void | Promise<void>;
  copyActiveFilePath: () => void | Promise<void>;
  copyActiveRelativePath: () => void | Promise<void>;
  revealActiveFileInExplorer: () => void | Promise<void>;
  shareWorkspacePath: () => void | Promise<void>;
  shareWorkspaceSummary: () => void | Promise<void>;
  toggleAutoSave: () => void;
  openColorThemePicker: () => void | Promise<void>;
  openSettingsJson: () => void | Promise<void>;
  revertActiveFile: () => void | Promise<void>;
  closeActiveEditor: () => void | Promise<void>;
  closeFolder: () => void | Promise<void>;
  closeWindow: () => void | Promise<void>;
  exitApp: () => void | Promise<void>;
}

export async function runFileAction(
  actionId: FileActionId,
  deps: FileActionDeps,
  args?: { profileId?: string }
): Promise<boolean> {
  switch (actionId) {
    case 'file.newTextFile':
      await deps.newTextFile();
      return true;
    case 'file.newFileDialog':
      await deps.openNewFilePrompt();
      return true;
    case 'file.newWindow':
      await deps.newWindow();
      return true;
    case 'file.newWindowWithProfile':
      if (args?.profileId) await deps.newWindow(args.profileId);
      else deps.openProfileDialog();
      return true;
    case 'file.openFile':
      await deps.openFileDialog();
      return true;
    case 'file.openFolder':
      await deps.openFolderDialog();
      return true;
    case 'file.openWorkspaceFromFile':
      await deps.openWorkspaceFromFile();
      return true;
    case 'file.reopenClosedEditor':
      await deps.reopenClosedEditor();
      return true;
    case 'file.openRecentMore':
      await deps.openRecentQuickPick();
      return true;
    case 'file.clearRecent':
      deps.clearRecent();
      return true;
    case 'file.addFolderToWorkspace':
      await deps.addFolderToWorkspace();
      return true;
    case 'file.saveWorkspaceAs':
      await deps.saveWorkspaceAs();
      return true;
    case 'file.duplicateWorkspace':
      await deps.duplicateWorkspace();
      return true;
    case 'file.save':
      await deps.saveActiveFile();
      return true;
    case 'file.saveAs':
      await deps.saveAsActiveFile();
      return true;
    case 'file.saveAll':
      await deps.saveAllFiles();
      return true;
    case 'file.copyPath':
      await deps.copyActiveFilePath();
      return true;
    case 'file.copyRelativePath':
      await deps.copyActiveRelativePath();
      return true;
    case 'file.revealInExplorer':
      await deps.revealActiveFileInExplorer();
      return true;
    case 'file.shareWorkspacePath':
      await deps.shareWorkspacePath();
      return true;
    case 'file.shareWorkspaceSummary':
      await deps.shareWorkspaceSummary();
      return true;
    case 'file.toggleAutoSave':
      deps.toggleAutoSave();
      return true;
    case 'file.colorTheme':
      await deps.openColorThemePicker();
      return true;
    case 'file.openSettingsJson':
      await deps.openSettingsJson();
      return true;
    case 'file.revert':
      await deps.revertActiveFile();
      return true;
    case 'file.closeEditor':
      await deps.closeActiveEditor();
      return true;
    case 'file.closeFolder':
      await deps.closeFolder();
      return true;
    case 'file.closeWindow':
      await deps.closeWindow();
      return true;
    case 'file.exit':
      await deps.exitApp();
      return true;
  }
}
