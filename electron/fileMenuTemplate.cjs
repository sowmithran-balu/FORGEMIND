const fs = require('node:fs');
const os = require('node:os');

function shortenHomePath(p) {
  if (!p) return '';
  const home = os.homedir();
  const str = String(p);
  if (home && str.toLowerCase().startsWith(home.toLowerCase())) {
    return `~${str.slice(home.length)}`;
  }
  return str;
}

function isFileItemEnabled(id, fileState) {
  const kind = fileState?.activeFileKind || 'none';
  const hasActive = kind !== 'none';
  const isSaved = kind === 'saved';
  const dirtyCount = Number(fileState?.dirtyCount) || 0;
  const activeDirty = Boolean(fileState?.activeDirty);
  const hasWorkspace = Boolean(fileState?.hasWorkspace);

  switch (id) {
    case 'file.save':
    case 'file.saveAs':
    case 'file.closeEditor':
      return hasActive;
    case 'file.saveAll':
      return dirtyCount > 0;
    case 'file.copyPath':
    case 'file.copyRelativePath':
    case 'file.revealInExplorer':
      return isSaved;
    case 'file.revert':
      return isSaved && activeDirty;
    case 'file.closeFolder':
      return hasWorkspace;
    case 'file.reopenClosedEditor':
      return Boolean(fileState?.canReopenClosed);
    default:
      return true;
  }
}

function buildFileMenuTemplate(fileState = {}, onSelectAction) {
  const isMac = process.platform === 'darwin';
  const profiles = Array.isArray(fileState.profiles) ? fileState.profiles : [];
  const rawRecentFolders = Array.isArray(fileState.recent?.folders)
    ? fileState.recent.folders
    : [];
  const rawRecentWorkspaces = Array.isArray(fileState.recent?.workspaces)
    ? fileState.recent.workspaces
    : [];
  const rawRecentFiles = Array.isArray(fileState.recent?.files)
    ? fileState.recent.files
    : [];

  // Filter out entries whose path no longer exists on disk when rebuilding the menu
  const existingPath = (entry) => {
    if (!entry?.path) return false;
    if (String(entry.path).startsWith('browser://')) return true;
    try {
      return fs.existsSync(entry.path);
    } catch {
      return false;
    }
  };

  const recentFolders = [...rawRecentWorkspaces, ...rawRecentFolders].filter(existingPath).slice(0, 10);
  const recentFiles = rawRecentFiles.filter(existingPath).slice(0, 10);
  const hasRecentEntries = recentFolders.length > 0 || recentFiles.length > 0;

  const recentSubmenu = [
    {
      id: 'file.reopenClosedEditor',
      label: 'Reopen Closed Editor',
      accelerator: 'CmdOrCtrl+Shift+T',
      registerAccelerator: false,
      enabled: isFileItemEnabled('file.reopenClosedEditor', fileState),
      click: () => onSelectAction('file.reopenClosedEditor'),
    },
    { type: 'separator' },
    ...recentFolders.map((entry, idx) => ({
      id: `file.recent.folder.${idx}`,
      label: shortenHomePath(entry.path),
      click: () =>
        onSelectAction({
          actionId: 'file.openRecentEntry',
          kind: entry.kind || 'folder',
          path: entry.path,
          label: entry.label,
        }),
    })),
    ...(recentFolders.length > 0 && recentFiles.length > 0 ? [{ type: 'separator' }] : []),
    ...recentFiles.map((entry, idx) => ({
      id: `file.recent.file.${idx}`,
      label: shortenHomePath(entry.path),
      click: () =>
        onSelectAction({
          actionId: 'file.openRecentEntry',
          kind: 'file',
          path: entry.path,
          label: entry.label,
        }),
    })),
    ...(hasRecentEntries
      ? [
          { type: 'separator' },
          {
            id: 'file.openRecentMore',
            label: 'More...',
            accelerator: 'CmdOrCtrl+R',
            registerAccelerator: false,
            click: () => onSelectAction('file.openRecentMore'),
          },
          {
            id: 'file.clearRecent',
            label: 'Clear Recently Opened',
            click: () => onSelectAction('file.clearRecent'),
          },
        ]
      : [
          {
            id: 'file.recent.empty',
            label: 'No Recently Opened Items',
            enabled: false,
          },
        ]),
  ];

  const items = [
    {
      id: 'file.newTextFile',
      label: 'New Text File',
      accelerator: 'CmdOrCtrl+N',
      registerAccelerator: false,
      click: () => onSelectAction('file.newTextFile'),
    },
    {
      id: 'file.newFileDialog',
      label: 'New File...',
      accelerator: isMac ? 'Ctrl+Cmd+N' : 'CmdOrCtrl+Alt+N',
      registerAccelerator: false,
      click: () => onSelectAction('file.newFileDialog'),
    },
    {
      id: 'file.newWindow',
      label: 'New Window',
      accelerator: 'CmdOrCtrl+Shift+N',
      registerAccelerator: false,
      click: () => onSelectAction('file.newWindow'),
    },
    ...(profiles.length > 1
      ? [
          {
            id: 'file.newWindowWithProfile',
            label: 'New Window with Profile',
            submenu: [
              ...profiles.map((p) => ({
                label: p.name,
                click: () => onSelectAction({ actionId: 'file.newWindowWithProfile', profileId: p.id }),
              })),
              { type: 'separator' },
              {
                label: 'Manage Profiles...',
                click: () => onSelectAction('file.newWindowWithProfile'),
              },
            ],
          },
        ]
      : []),
    { type: 'separator' },
    {
      id: 'file.openFile',
      label: 'Open File...',
      accelerator: 'CmdOrCtrl+O',
      registerAccelerator: false,
      click: () => onSelectAction('file.openFile'),
    },
    {
      id: 'file.openFolder',
      label: 'Open Folder...',
      sublabel: isMac ? '⌘O' : 'Ctrl+K Ctrl+O',
      click: () => onSelectAction('file.openFolder'),
    },
    {
      id: 'file.openWorkspaceFromFile',
      label: 'Open Workspace from File...',
      click: () => onSelectAction('file.openWorkspaceFromFile'),
    },
    {
      id: 'file.openRecent',
      label: 'Open Recent',
      enabled: hasRecentEntries || Boolean(fileState.canReopenClosed),
      submenu: recentSubmenu,
    },
    { type: 'separator' },
    {
      id: 'file.addFolderToWorkspace',
      label: 'Add Folder to Workspace...',
      click: () => onSelectAction('file.addFolderToWorkspace'),
    },
    {
      id: 'file.saveWorkspaceAs',
      label: 'Save Workspace As...',
      click: () => onSelectAction('file.saveWorkspaceAs'),
    },
    {
      id: 'file.duplicateWorkspace',
      label: 'Duplicate Workspace',
      click: () => onSelectAction('file.duplicateWorkspace'),
    },
    { type: 'separator' },
    {
      id: 'file.save',
      label: 'Save',
      accelerator: 'CmdOrCtrl+S',
      registerAccelerator: false,
      enabled: isFileItemEnabled('file.save', fileState),
      click: () => onSelectAction('file.save'),
    },
    {
      id: 'file.saveAs',
      label: 'Save As...',
      accelerator: 'CmdOrCtrl+Shift+S',
      registerAccelerator: false,
      enabled: isFileItemEnabled('file.saveAs', fileState),
      click: () => onSelectAction('file.saveAs'),
    },
    {
      id: 'file.saveAll',
      label: 'Save All',
      sublabel: isMac ? '⌥⌘S' : 'Ctrl+K S',
      enabled: isFileItemEnabled('file.saveAll', fileState),
      click: () => onSelectAction('file.saveAll'),
    },
    { type: 'separator' },
    {
      id: 'file.share',
      label: 'Share',
      submenu: [
        {
          id: 'file.copyPath',
          label: 'Copy Path',
          enabled: isFileItemEnabled('file.copyPath', fileState),
          click: () => onSelectAction('file.copyPath'),
        },
        {
          id: 'file.copyRelativePath',
          label: 'Copy Relative Path',
          enabled: isFileItemEnabled('file.copyRelativePath', fileState),
          click: () => onSelectAction('file.copyRelativePath'),
        },
        {
          id: 'file.revealInExplorer',
          label: isMac ? 'Reveal in Finder' : 'Reveal in File Explorer',
          enabled: isFileItemEnabled('file.revealInExplorer', fileState),
          click: () => onSelectAction('file.revealInExplorer'),
        },
      ],
    },
    { type: 'separator' },
    {
      id: 'file.toggleAutoSave',
      label: 'Auto Save',
      type: 'checkbox',
      checked: Boolean(fileState.autoSave),
      click: () => onSelectAction('file.toggleAutoSave'),
    },
    {
      id: 'file.preferences',
      label: 'Preferences',
      submenu: [
        {
          id: 'file.pref.settings',
          label: 'Settings',
          accelerator: 'CmdOrCtrl+,',
          registerAccelerator: false,
          click: () => onSelectAction('view.settings'),
        },
        {
          id: 'file.pref.shortcuts',
          label: 'Keyboard Shortcuts',
          sublabel: isMac ? '⌘K ⌘S' : 'Ctrl+K Ctrl+S',
          click: () => onSelectAction('view.keyboardShortcuts'),
        },
        {
          id: 'file.pref.theme',
          label: 'Color Theme',
          sublabel: isMac ? '⌘K ⌘T' : 'Ctrl+K Ctrl+T',
          click: () => onSelectAction('file.colorTheme'),
        },
        {
          id: 'file.pref.settingsJson',
          label: 'Open User Settings (JSON)',
          click: () => onSelectAction('file.openSettingsJson'),
        },
      ],
    },
    { type: 'separator' },
    {
      id: 'file.revert',
      label: 'Revert File',
      enabled: isFileItemEnabled('file.revert', fileState),
      click: () => onSelectAction('file.revert'),
    },
    {
      id: 'file.closeEditor',
      label: 'Close Editor',
      accelerator: isMac ? 'Cmd+W' : 'CmdOrCtrl+F4',
      registerAccelerator: false,
      enabled: isFileItemEnabled('file.closeEditor', fileState),
      click: () => onSelectAction('file.closeEditor'),
    },
    {
      id: 'file.closeFolder',
      label: 'Close Folder',
      sublabel: isMac ? '⌘K F' : 'Ctrl+K F',
      enabled: isFileItemEnabled('file.closeFolder', fileState),
      click: () => onSelectAction('file.closeFolder'),
    },
    {
      id: 'file.closeWindow',
      label: 'Close Window',
      ...(isMac ? { accelerator: 'Cmd+Shift+W', registerAccelerator: false } : { sublabel: 'Alt+F4' }),
      click: () => onSelectAction('file.closeWindow'),
    },
    ...(isMac
      ? []
      : [
          { type: 'separator' },
          {
            id: 'file.exit',
            label: 'Exit',
            click: () => onSelectAction('file.exit'),
          },
        ]),
  ];

  return {
    label: 'File',
    submenu: items,
  };
}

function updateFileMenuState(appMenu, fileState) {
  if (!appMenu) return;
  for (const id of [
    'file.save',
    'file.saveAs',
    'file.saveAll',
    'file.copyPath',
    'file.copyRelativePath',
    'file.revealInExplorer',
    'file.revert',
    'file.closeEditor',
    'file.closeFolder',
    'file.reopenClosedEditor',
  ]) {
    const item = appMenu.getMenuItemById(id);
    if (item) {
      item.enabled = isFileItemEnabled(id, fileState);
    }
  }
  const autoSaveItem = appMenu.getMenuItemById('file.toggleAutoSave');
  if (autoSaveItem) {
    autoSaveItem.checked = Boolean(fileState?.autoSave);
  }
}

module.exports = {
  shortenHomePath,
  isFileItemEnabled,
  buildFileMenuTemplate,
  updateFileMenuState,
};
