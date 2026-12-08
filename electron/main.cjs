const os = require('node:os');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { app, BrowserWindow, Menu, dialog, ipcMain, shell } = require('electron');
const chokidar = require('chokidar');

const ws = require('./workspaceService.cjs');
const pv = require('./pathValidator.cjs');
const lsp = require('./lspManager.cjs');
const gemini = require('./geminiService.cjs');
const ext = require('./extensionsService.cjs');
const { buildFileMenuTemplate, updateFileMenuState } = require('./fileMenuTemplate.cjs');
const { buildSelectionMenuTemplate } = require('./selectionMenuTemplate.cjs');
const { buildGoMenuTemplate } = require('./goMenuTemplate.cjs');
const { buildRunMenuTemplate, updateRunMenuState } = require('./runMenuTemplate.cjs');
const { buildTerminalMenuTemplate, updateTerminalMenuState } = require('./terminalMenuTemplate.cjs');
const { buildHelpMenuTemplate } = require('./helpMenuTemplate.cjs');
const { TerminalManager, detectAvailableShellProfiles } = require('./terminalManager.cjs');
const taskService = require('./taskService.cjs');
const diagnosticsService = require('./diagnosticsService.cjs');
const debugService = require('./debugService.cjs');

const isProd = process.argv.includes('--prod');
const isSmokeTest = process.argv.includes('--smoke-test');
const repoRoot = path.resolve(__dirname, '..');
pv.addGrantedRoot(repoRoot);

let mainWindow = null;
let processExplorerWindow = null;
let engineProc = null;
const activeSearches = new Map();
const forcedCloseWindows = new Set();
const winDirtyState = new Map();
const pendingOsOpenPaths = [];
let fileState = {
  hasWorkspace: true,
  activeFileKind: 'none',
  dirtyCount: 0,
  activeDirty: false,
  autoSave: false,
  canReopenClosed: false,
  profiles: [],
  recent: { files: [], folders: [], workspaces: [] },
};
let editorState = {
  hasActiveEditor: false,
  focusZone: 'workbench',
  isTextInputFocused: false,
  multiCursorModifier: 'alt',
  columnSelection: false,
};
let goState = {
  canGoBack: false,
  canGoForward: false,
  hasLastEdit: false,
  hasGitChanges: false,
  inGitRepo: false,
  openTabs: [],
  groupCount: 1,
  activeGroupIndex: 0,
};
let terminalState = {
  terminalCount: 0,
  runningTaskCount: 0,
};
let runState = {
  debugActive: false,
  debugPaused: false,
  hasLaunchJson: false,
  breakpointCount: 0,
};
let workspaceWatcher = null;

function broadcastToAllWindows(channel, payload) {
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.isDestroyed()) {
      win.webContents.send(channel, payload);
    }
  }
}

const terminalManager = new TerminalManager(broadcastToAllWindows);
const debugManager = new debugService.DebugSessionManager((channel, payload) => {
  if (channel === 'debug:event') {
    const st = debugManager.getState();
    runState = {
      ...runState,
      debugActive: Boolean(st.active),
      debugPaused: Boolean(st.paused),
    };
    updateApplicationMenuState();
  }
  broadcastToAllWindows(channel, payload);
});

function dispatchFileAction(payload) {
  const win = BrowserWindow.getFocusedWindow() || mainWindow;
  if (!win || win.isDestroyed()) return;
  win.webContents.send('menu:file', payload);
}

function dispatchRunAction(actionId) {
  const win = mainWindow || BrowserWindow.getFocusedWindow();
  if (!win || win.isDestroyed()) return;
  win.webContents.send('menu:run', actionId);
}

function dispatchTerminalAction(actionId) {
  const win = BrowserWindow.getFocusedWindow() || mainWindow;
  if (!win || win.isDestroyed()) return;
  win.webContents.send('menu:terminal', actionId);
}

function dispatchHelpAction(actionId) {
  const win = mainWindow || BrowserWindow.getFocusedWindow();
  if (!win || win.isDestroyed()) return;
  win.webContents.send('menu:help', actionId);
}

function dispatchGoAction(payload) {
  const win = BrowserWindow.getFocusedWindow() || mainWindow;
  if (!win || win.isDestroyed()) return;
  win.webContents.send('menu:go', payload);
}

function dispatchSelectionAction(actionId) {
  const win = BrowserWindow.getFocusedWindow() || mainWindow;
  if (!win || win.isDestroyed()) return;

  if (
    actionId === 'selection.selectAll' &&
    (editorState.isTextInputFocused || editorState.focusZone !== 'editor')
  ) {
    win.webContents.selectAll();
    return;
  }

  win.webContents.send('menu:selection', actionId);
}

function dispatchEditAction(actionId) {
  const win = BrowserWindow.getFocusedWindow() || mainWindow;
  if (!win || win.isDestroyed()) return;

  const nativeClipboardOrUndo = {
    'edit.undo': () => win.webContents.undo(),
    'edit.redo': () => win.webContents.redo(),
    'edit.cut': () => win.webContents.cut(),
    'edit.copy': () => win.webContents.copy(),
    'edit.paste': () => win.webContents.paste(),
  };

  // When focus is inside an <input>, <textarea>, terminal, or chat box (not Monaco Editor),
  // handle native editing operations directly on the focused DOM element.
  if (
    nativeClipboardOrUndo[actionId] &&
    (editorState.isTextInputFocused || editorState.focusZone !== 'editor')
  ) {
    nativeClipboardOrUndo[actionId]();
    return;
  }

  win.webContents.send('menu:edit', actionId);
}

function buildAppMenu() {
  const isMac = process.platform === 'darwin';
  const hasEditor = Boolean(editorState.hasActiveEditor);
  const template = [
    ...(isMac
      ? [
          {
            label: app.name,
            submenu: [
              { role: 'about' },
              { type: 'separator' },
              { role: 'services' },
              { type: 'separator' },
              { role: 'hide' },
              { role: 'hideOthers' },
              { role: 'unhide' },
              { type: 'separator' },
              { role: 'quit' },
            ],
          },
        ]
      : []),
    buildFileMenuTemplate(fileState, dispatchFileAction),
    {
      label: 'Edit',
      submenu: [
        { id: 'edit.undo', label: 'Undo', accelerator: 'CmdOrCtrl+Z', registerAccelerator: false, enabled: hasEditor || editorState.isTextInputFocused, click: () => dispatchEditAction('edit.undo') },
        { id: 'edit.redo', label: 'Redo', accelerator: isMac ? 'CmdOrCtrl+Shift+Z' : 'CmdOrCtrl+Y', registerAccelerator: false, enabled: hasEditor || editorState.isTextInputFocused, click: () => dispatchEditAction('edit.redo') },
        { type: 'separator' },
        { id: 'edit.cut', label: 'Cut', accelerator: 'CmdOrCtrl+X', registerAccelerator: false, enabled: hasEditor || editorState.isTextInputFocused, click: () => dispatchEditAction('edit.cut') },
        { id: 'edit.copy', label: 'Copy', accelerator: 'CmdOrCtrl+C', registerAccelerator: false, enabled: hasEditor || editorState.isTextInputFocused, click: () => dispatchEditAction('edit.copy') },
        { id: 'edit.paste', label: 'Paste', accelerator: 'CmdOrCtrl+V', registerAccelerator: false, enabled: hasEditor || editorState.isTextInputFocused, click: () => dispatchEditAction('edit.paste') },
        { type: 'separator' },
        { id: 'edit.find', label: 'Find', accelerator: 'CmdOrCtrl+F', registerAccelerator: false, enabled: hasEditor, click: () => dispatchEditAction('edit.find') },
        { id: 'edit.replace', label: 'Replace', accelerator: 'CmdOrCtrl+H', registerAccelerator: false, enabled: hasEditor, click: () => dispatchEditAction('edit.replace') },
        { type: 'separator' },
        { id: 'edit.findInFiles', label: 'Find in Files', accelerator: 'CmdOrCtrl+Shift+F', registerAccelerator: false, enabled: true, click: () => dispatchEditAction('edit.findInFiles') },
        { id: 'edit.replaceInFiles', label: 'Replace in Files', accelerator: 'CmdOrCtrl+Shift+H', registerAccelerator: false, enabled: true, click: () => dispatchEditAction('edit.replaceInFiles') },
        { type: 'separator' },
        { id: 'edit.toggleLineComment', label: 'Toggle Line Comment', accelerator: 'CmdOrCtrl+/', registerAccelerator: false, enabled: hasEditor, click: () => dispatchEditAction('edit.toggleLineComment') },
        { id: 'edit.toggleBlockComment', label: 'Toggle Block Comment', accelerator: 'Shift+Alt+A', registerAccelerator: false, enabled: hasEditor, click: () => dispatchEditAction('edit.toggleBlockComment') },
        { id: 'edit.emmetExpand', label: 'Emmet: Expand Abbreviation', accelerator: 'Tab', registerAccelerator: false, enabled: hasEditor, click: () => dispatchEditAction('edit.emmetExpand') },
      ],
    },
    buildSelectionMenuTemplate(editorState, dispatchSelectionAction),
    buildGoMenuTemplate(editorState, goState, dispatchGoAction),
    {
      label: 'View',
      submenu: [
        { id: 'view.commandPalette', label: 'Command Palette...', accelerator: 'CmdOrCtrl+Shift+P', registerAccelerator: false, click: () => sendToRenderer('menu:edit', 'view.commandPalette') },
        { type: 'separator' },
        {
          id: 'view.fullScreen',
          label: 'Toggle Full Screen',
          accelerator: isMac ? 'Ctrl+Command+F' : 'F11',
          registerAccelerator: false,
          click: () => {
            const win = BrowserWindow.getFocusedWindow() || mainWindow;
            if (win) win.setFullScreen(!win.isFullScreen());
          },
        },
      ],
    },
    buildRunMenuTemplate(editorState, runState, dispatchRunAction),
    buildTerminalMenuTemplate(editorState, terminalState, dispatchTerminalAction),
    buildHelpMenuTemplate(dispatchHelpAction, () => {
      const win = BrowserWindow.getFocusedWindow() || mainWindow;
      if (win && !win.isDestroyed()) win.webContents.toggleDevTools();
    }),
  ];
  const appMenu = Menu.buildFromTemplate(template);
  Menu.setApplicationMenu(appMenu);
  return appMenu;
}

function updateApplicationMenuState() {
  const appMenu = Menu.getApplicationMenu();
  if (!appMenu) {
    buildAppMenu();
    return;
  }
  const hasEditor = Boolean(editorState.hasActiveEditor);
  const canText = hasEditor || Boolean(editorState.isTextInputFocused);
  for (const id of ['edit.undo', 'edit.redo', 'edit.cut', 'edit.copy', 'edit.paste']) {
    const item = appMenu.getMenuItemById(id);
    if (item) item.enabled = canText;
  }
  for (const id of [
    'edit.find',
    'edit.replace',
    'edit.toggleLineComment',
    'edit.toggleBlockComment',
    'edit.emmetExpand',
    'selection.expand',
    'selection.shrink',
    'selection.copyLineUp',
    'selection.copyLineDown',
    'selection.moveLineUp',
    'selection.moveLineDown',
    'selection.duplicateSelection',
    'selection.addCursorAbove',
    'selection.addCursorBelow',
    'selection.addCursorsToLineEnds',
    'selection.addNextOccurrence',
    'selection.addPreviousOccurrence',
    'selection.selectAllOccurrences',
  ]) {
    const item = appMenu.getMenuItemById(id);
    if (item) item.enabled = hasEditor;
  }
  const selectAllItem = appMenu.getMenuItemById('selection.selectAll');
  if (selectAllItem) selectAllItem.enabled = canText;

  const backItem = appMenu.getMenuItemById('go.back');
  if (backItem) backItem.enabled = Boolean(goState.canGoBack);
  const fwdItem = appMenu.getMenuItemById('go.forward');
  if (fwdItem) fwdItem.enabled = Boolean(goState.canGoForward);
  const lastEditItem = appMenu.getMenuItemById('go.lastEditLocation');
  if (lastEditItem) lastEditItem.enabled = Boolean(goState.hasLastEdit);
  for (const id of [
    'go.toSymbolInEditor',
    'go.toDefinition',
    'go.toDeclaration',
    'go.toTypeDefinition',
    'go.toImplementations',
    'go.toReferences',
    'go.toLine',
    'go.toBracket',
  ]) {
    const item = appMenu.getMenuItemById(id);
    if (item) item.enabled = hasEditor;
  }
  for (const id of ['go.nextChange', 'go.previousChange']) {
    const item = appMenu.getMenuItemById(id);
    if (item) item.enabled = hasEditor && Boolean(goState.hasGitChanges);
  }
  updateFileMenuState(appMenu, fileState);
  updateRunMenuState(appMenu, editorState, runState);
  updateTerminalMenuState(appMenu, editorState, terminalState);
}

function sendToRenderer(channel, payload) {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send(channel, payload);
  }
}

function getUvicornPath() {
  return path.join(
    repoRoot,
    'backend',
    '.venv',
    process.platform === 'win32' ? 'Scripts' : 'bin',
    process.platform === 'win32' ? 'uvicorn.exe' : 'uvicorn'
  );
}

let currentMaterialMode = 'auto';

function isWindows11OrNewer() {
  if (process.platform !== 'win32') return false;
  const parts = os.release().split('.').map((n) => Number.parseInt(n, 10) || 0);
  return parts[0] > 10 || (parts[0] === 10 && (parts[2] || 0) >= 22000);
}

function resolveMaterialSpec(mode = currentMaterialMode) {
  if (mode === 'solid') {
    return { className: 'mat-solid', winMaterial: 'none', macVibrancy: null, bgColor: '#030407' };
  }
  if (mode === 'css') {
    return { className: 'mat-css', winMaterial: 'none', macVibrancy: null, bgColor: '#030407' };
  }
  if (process.platform === 'darwin') {
    return { className: 'mat-vibrancy', winMaterial: 'none', macVibrancy: 'under-window', bgColor: '#00000000' };
  }
  if (
    process.platform === 'win32' &&
    (mode === 'acrylic' || mode === 'mica' || (mode === 'auto' && isWindows11OrNewer()))
  ) {
    const winMat = mode === 'mica' ? 'mica' : 'acrylic';
    return { className: 'mat-acrylic', winMaterial: winMat, macVibrancy: null, bgColor: '#00000000' };
  }
  return { className: 'mat-css', winMaterial: 'none', macVibrancy: null, bgColor: '#030407' };
}

function applyNativeMaterial(win, mode = currentMaterialMode) {
  const spec = resolveMaterialSpec(mode);
  if (!win || win.isDestroyed()) return spec;
  try {
    if (process.platform === 'win32' && typeof win.setBackgroundMaterial === 'function') {
      win.setBackgroundMaterial(spec.winMaterial);
      win.setBackgroundColor(spec.bgColor);
    } else if (process.platform === 'darwin' && typeof win.setVibrancy === 'function') {
      win.setVibrancy(spec.macVibrancy);
    }
  } catch {
    return {
      className: mode === 'solid' ? 'mat-solid' : 'mat-css',
      winMaterial: 'none',
      macVibrancy: null,
      bgColor: '#030407',
    };
  }
  return spec;
}

function createWindow(options = {}) {
  const isDetachedTerm = Boolean(options.detachedTerminal);
  const isProcExplorer = Boolean(options.processExplorer);
  const materialSpec = resolveMaterialSpec(currentMaterialMode);
  const isMacMain = process.platform === 'darwin' && !isProcExplorer && !isDetachedTerm;
  const win = new BrowserWindow({
    width: isProcExplorer ? 760 : isDetachedTerm ? 980 : 1460,
    height: isProcExplorer ? 520 : isDetachedTerm ? 580 : 920,
    minWidth: isProcExplorer ? 620 : isDetachedTerm ? 640 : 1024,
    minHeight: isProcExplorer ? 380 : isDetachedTerm ? 380 : 680,
    resizable: true,
    frame: isProcExplorer || isDetachedTerm ? true : isMacMain ? true : false,
    show: !isSmokeTest,
    title: isProcExplorer
      ? 'FORGEMIND — Process Explorer'
      : isDetachedTerm
      ? 'FORGEMIND — Terminal'
      : 'FORGEMIND',
    backgroundColor: materialSpec.bgColor,
    ...(isMacMain
      ? {
          titleBarStyle: 'hiddenInset',
          vibrancy: materialSpec.macVibrancy || undefined,
          visualEffectState: 'active',
        }
      : {}),
    ...(process.platform === 'win32' && materialSpec.winMaterial !== 'none'
      ? { backgroundMaterial: materialSpec.winMaterial }
      : {}),
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  if (!mainWindow && !isProcExplorer && !isDetachedTerm) {
    mainWindow = win;
  }

  win.on('maximize', () => sendToRenderer('window:maximizedChange', true));
  win.on('unmaximize', () => sendToRenderer('window:maximizedChange', false));
  win.on('close', (e) => {
    if (isSmokeTest || isProcExplorer || isDetachedTerm) return;
    if (forcedCloseWindows.has(win.id)) return;
    if (winDirtyState.get(win.id)) {
      e.preventDefault();
      if (!win.isDestroyed()) {
        win.webContents.send('window:requestClose');
      }
    }
  });
  win.on('closed', () => {
    forcedCloseWindows.delete(win.id);
    winDirtyState.delete(win.id);
    if (processExplorerWindow === win) processExplorerWindow = null;
    if (mainWindow === win) mainWindow = BrowserWindow.getAllWindows().find((w) => w !== processExplorerWindow) || null;
  });

  if (options.workspaceRoot) {
    pv.addGrantedRoot(options.workspaceRoot);
  }

  const query = {};
  if (options.profile) query.profile = String(options.profile);
  if (options.workspaceRoot) query.workspace = String(options.workspaceRoot);
  if (isDetachedTerm) query.detachedTerminal = '1';
  if (isProcExplorer) query.processExplorer = '1';

  if (isProd || isSmokeTest) {
    win.loadFile(path.join(repoRoot, 'dist', 'index.html'), { query });
  } else {
    const qs = new URLSearchParams(query).toString();
    win.loadURL(qs ? `http://127.0.0.1:5173/?${qs}` : 'http://127.0.0.1:5173/');
  }

  if (isSmokeTest && win === mainWindow) {
    win.webContents.once('did-finish-load', async () => {
      try {
        const ok = await win.webContents.executeJavaScript('Boolean(window.forgemind && window.forgemind.isDesktop)');
        console.log(`SMOKE_TEST_BRIDGE_OK: ${Boolean(ok)}`);
        app.exit(ok ? 0 : 1);
      } catch (err) {
        console.error('SMOKE_TEST_ERROR:', err);
        app.exit(1);
      }
    });
  }
  return win;
}

function registerIpc() {
  ipcMain.handle('window:minimize', (e) => BrowserWindow.fromWebContents(e.sender)?.minimize());
  ipcMain.handle('window:maximize', (e) => {
    const win = BrowserWindow.fromWebContents(e.sender) || mainWindow;
    if (!win) return false;
    if (win.isMaximized()) win.unmaximize();
    else win.maximize();
    return win.isMaximized();
  });
  ipcMain.handle('window:close', (e) => BrowserWindow.fromWebContents(e.sender)?.close());
  ipcMain.handle('window:confirmClose', (e) => {
    const win = BrowserWindow.fromWebContents(e.sender) || mainWindow;
    if (!win || win.isDestroyed()) return false;
    forcedCloseWindows.add(win.id);
    win.close();
    return true;
  });
  ipcMain.handle('window:setTitle', (e, title) => {
    const win = BrowserWindow.fromWebContents(e.sender) || mainWindow;
    if (win && !win.isDestroyed()) {
      win.setTitle(String(title || 'FORGEMIND'));
    }
    return true;
  });
  ipcMain.handle('window:isMaximized', (e) => Boolean((BrowserWindow.fromWebContents(e.sender) || mainWindow)?.isMaximized()));
  ipcMain.handle('window:newWindow', (_e, opts) => {
    if (opts?.workspaceRoot) pv.addGrantedRoot(opts.workspaceRoot);
    if (Array.isArray(opts?.extraRoots)) {
      for (const r of opts.extraRoots) pv.addGrantedRoot(r);
    }
    const win = createWindow(opts || {});
    return { created: true, id: win.id };
  });
  ipcMain.handle('window:setFullScreen', (e, full) => {
    const win = BrowserWindow.fromWebContents(e.sender) || mainWindow;
    if (!win) return false;
    const next = typeof full === 'boolean' ? full : !win.isFullScreen();
    win.setFullScreen(next);
    return win.isFullScreen();
  });
  ipcMain.handle('window:setZoomLevel', (e, level) => {
    e.sender.setZoomLevel(Number(level) || 0);
    return e.sender.getZoomLevel();
  });
  ipcMain.handle('window:getMaterialClass', () => resolveMaterialSpec(currentMaterialMode).className);
  ipcMain.handle('window:setMaterial', (_e, material) => {
    const allowed = ['auto', 'acrylic', 'mica', 'css', 'solid'];
    currentMaterialMode = allowed.includes(material) ? material : 'auto';
    let lastSpec = resolveMaterialSpec(currentMaterialMode);
    for (const win of BrowserWindow.getAllWindows()) {
      lastSpec = applyNativeMaterial(win, currentMaterialMode);
    }
    return { applied: currentMaterialMode, className: lastSpec.className };
  });
  ipcMain.handle('app:exit', () => {
    const anyDirty = Array.from(winDirtyState.values()).some(Boolean);
    if (anyDirty) {
      for (const win of BrowserWindow.getAllWindows()) {
        if (!win.isDestroyed() && winDirtyState.get(win.id)) {
          win.webContents.send('window:requestClose');
          win.focus();
          return { exiting: false, prompted: true };
        }
      }
    }
    app.quit();
    return { exiting: true };
  });
  ipcMain.handle('app:consumeOpenPaths', () => pendingOsOpenPaths.splice(0, pendingOsOpenPaths.length));
  ipcMain.handle('shell:openExternal', async (_e, url) => {
    const clean = String(url || '').trim();
    if (!clean.startsWith('https://') && !clean.startsWith('http://')) {
      throw new Error('Only http/https external URLs are permitted.');
    }
    await shell.openExternal(clean);
    return { opened: true };
  });

  ipcMain.handle('dialog:openFile', async (e, opts = {}) => {
    const win = BrowserWindow.fromWebContents(e.sender) || mainWindow;
    const res = await dialog.showOpenDialog(win, {
      properties: ['openFile', ...(opts.multiSelections !== false ? ['multiSelections'] : [])],
      defaultPath: opts.defaultPath || undefined,
      filters: Array.isArray(opts.filters) ? opts.filters : undefined,
    });
    if (res.canceled || !res.filePaths?.length) return { canceled: true, filePaths: [] };
    for (const p of res.filePaths) {
      pv.addGrantedRoot(path.dirname(p));
    }
    return { canceled: false, filePaths: res.filePaths };
  });

  ipcMain.handle('dialog:openFolder', async (e, opts = {}) => {
    const win = BrowserWindow.fromWebContents(e.sender) || mainWindow;
    const res = await dialog.showOpenDialog(win, {
      properties: ['openDirectory', 'createDirectory'],
      defaultPath: opts.defaultPath || undefined,
    });
    if (res.canceled || !res.filePaths?.[0]) return { canceled: true, folderPath: null };
    const picked = pv.addGrantedRoot(res.filePaths[0]);
    return { canceled: false, folderPath: picked, name: path.basename(picked) };
  });

  ipcMain.handle('dialog:saveAs', async (e, opts = {}) => {
    const win = BrowserWindow.fromWebContents(e.sender) || mainWindow;
    const res = await dialog.showSaveDialog(win, {
      defaultPath: opts.defaultPath || undefined,
      filters: Array.isArray(opts.filters) ? opts.filters : undefined,
    });
    if (res.canceled || !res.filePath) return { canceled: true, filePath: null };
    pv.addGrantedRoot(path.dirname(res.filePath));
    return { canceled: false, filePath: res.filePath };
  });

  ipcMain.handle('fs:readFile', (_e, rootPath, targetPath, opts) =>
    ws.readWorkspaceFile(rootPath || path.dirname(path.resolve(targetPath)), targetPath, opts || {})
  );
  ipcMain.handle('fs:writeFile', (_e, rootPath, targetPath, content, opts) =>
    ws.writeWorkspaceFile(rootPath || path.dirname(path.resolve(targetPath)), targetPath, content, opts || {})
  );
  ipcMain.handle('fs:stat', async (_e, targetPath) => {
    const safe = pv.resolveValidatedPath(targetPath);
    const st = await fsp.stat(safe);
    return {
      path: safe,
      isDirectory: st.isDirectory(),
      isFile: st.isFile(),
      size: st.size,
      mtimeMs: st.mtimeMs,
    };
  });
  ipcMain.handle('fs:readDir', (_e, rootPath, dirPath) =>
    ws.readDirSingleLevel(rootPath || dirPath, dirPath || rootPath)
  );
  ipcMain.handle('fs:mkdir', (_e, rootPath, parentPath, name) =>
    ws.createWorkspaceEntry(rootPath || parentPath, parentPath, name, 'directory', { failIfExists: true })
  );
  ipcMain.handle('fs:rename', (_e, rootPath, oldPath, newName) =>
    ws.renameWorkspaceEntry(rootPath || path.dirname(path.resolve(oldPath)), oldPath, newName)
  );
  ipcMain.handle('fs:trash', (_e, rootPath, targetPath) =>
    ws.trashWorkspaceEntry(rootPath || path.dirname(path.resolve(targetPath)), targetPath, (p) => shell.trashItem(p))
  );
  ipcMain.handle('fs:moveOrCopy', (_e, rootPath, sourcePath, destDirPath, mode) =>
    ws.moveOrCopyWorkspaceEntry(rootPath || destDirPath, sourcePath, destDirPath, mode)
  );
  ipcMain.handle('fs:copyExternal', async (_e, sourcePaths, destDirPath, roots) => {
    const destSafe = pv.resolveValidatedPath(destDirPath, roots);
    const copied = [];
    for (const srcRaw of Array.isArray(sourcePaths) ? sourcePaths : []) {
      const srcAbs = path.resolve(String(srcRaw || ''));
      if (!fs.existsSync(srcAbs)) continue;
      const base = path.basename(srcAbs);
      const check = pv.validateEntryName(base);
      if (!check.valid) continue;
      const destTarget = pv.resolveValidatedPath(path.join(destSafe, base));
      await fsp.cp(srcAbs, destTarget, { recursive: true });
      copied.push(destTarget);
    }
    return { ok: true, copied };
  });
  ipcMain.handle('fs:revealInExplorer', (_e, targetPath) => {
    const safe = pv.resolveValidatedPath(targetPath);
    shell.showItemInFolder(safe);
    return { ok: true };
  });
  ipcMain.handle('fs:pathExists', (_e, targetPath) => {
    try {
      const clean = String(targetPath || '').trim();
      if (!clean || !path.isAbsolute(clean) || pv.hasRawTraversal(clean)) return false;
      return fs.existsSync(clean);
    } catch {
      return false;
    }
  });

  ipcMain.handle('workspace:getInitial', () => ({ rootPath: repoRoot, name: path.basename(repoRoot) }));
  ipcMain.handle('workspace:grantRoot', (_e, rootPath) => {
    if (!rootPath || !path.isAbsolute(String(rootPath))) return false;
    pv.addGrantedRoot(rootPath);
    return true;
  });
  ipcMain.handle('workspace:pickFolder', async (e, defaultPath) => {
    const win = BrowserWindow.fromWebContents(e.sender) || mainWindow;
    const res = await dialog.showOpenDialog(win, {
      properties: ['openDirectory', 'createDirectory'],
      defaultPath: defaultPath || undefined,
    });
    if (res.canceled || !res.filePaths[0]) return null;
    const picked = pv.addGrantedRoot(res.filePaths[0]);
    return { rootPath: picked, name: path.basename(picked) };
  });
  ipcMain.handle('workspace:pickFile', async (e, defaultPath) => {
    const win = BrowserWindow.fromWebContents(e.sender) || mainWindow;
    const res = await dialog.showOpenDialog(win, {
      properties: ['openFile'],
      defaultPath: defaultPath || undefined,
    });
    if (res.canceled || !res.filePaths[0]) return null;
    const target = res.filePaths[0];
    pv.addGrantedRoot(path.dirname(target));
    return ws.readWorkspaceFile(path.dirname(target), target);
  });
  ipcMain.handle('workspace:saveFileDialog', async (e, defaultPath, content, opts = {}) => {
    const win = BrowserWindow.fromWebContents(e.sender) || mainWindow;
    const res = await dialog.showSaveDialog(win, {
      defaultPath: defaultPath || undefined,
      filters: Array.isArray(opts?.filters) ? opts.filters : undefined,
    });
    if (res.canceled || !res.filePath) return { canceled: true };
    pv.addGrantedRoot(path.dirname(res.filePath));
    const saved = await pv.atomicWriteFile(res.filePath, String(content ?? ''), opts);
    return {
      canceled: false,
      path: res.filePath,
      relativePath: path.basename(res.filePath),
      name: path.basename(res.filePath),
      mtimeMs: saved.mtimeMs,
      encoding: saved.encoding,
      eol: saved.eol,
    };
  });
  ipcMain.handle('workspace:createProject', (_e, name, template) =>
    ws.createProjectOnDisk(path.join(repoRoot, 'projects'), name, template)
  );
  ipcMain.handle('workspace:getTree', (_e, rootPath) => ws.buildFileTree(rootPath));
  ipcMain.handle('workspace:readFile', (_e, rootPath, targetPath, opts) =>
    ws.readWorkspaceFile(rootPath, targetPath, opts)
  );
  ipcMain.handle('workspace:writeFile', (_e, rootPath, targetPath, content, opts) =>
    ws.writeWorkspaceFile(rootPath, targetPath, content, opts)
  );
  ipcMain.handle('workspace:createEntry', (_e, rootPath, parentPath, name, kind, opts) =>
    ws.createWorkspaceEntry(rootPath, parentPath, name, kind, opts)
  );
  ipcMain.handle('workspace:renameEntry', (_e, rootPath, oldPath, newName) =>
    ws.renameWorkspaceEntry(rootPath, oldPath, newName)
  );
  ipcMain.handle('workspace:deleteEntry', (_e, rootPath, targetPath) =>
    ws.trashWorkspaceEntry(rootPath, targetPath, (p) => shell.trashItem(p))
  );
  ipcMain.handle('workspace:searchFiles', (_e, rootPath, query) => ws.searchWorkspaceFiles(rootPath, query));
  ipcMain.handle('workspace:listFiles', (_e, rootPath) => ws.listWorkspaceFiles(rootPath || repoRoot));
  ipcMain.handle('workspace:searchSymbols', (_e, rootPath, query) => ws.searchWorkspaceSymbols(rootPath || repoRoot, query));
  ipcMain.handle('workspace:getTsLibs', (_e, rootPath) => ws.getWorkspaceTsLibFiles(rootPath || repoRoot));
  ipcMain.handle('workspace:getGitHunks', (_e, rootPath, filePath, currentContent) =>
    ws.getGitFileHunks(rootPath || repoRoot, filePath, currentContent)
  );
  ipcMain.handle('workspace:watch', async (_e, rootPathsInput) => {
    const roots = (Array.isArray(rootPathsInput) ? rootPathsInput : [rootPathsInput || repoRoot])
      .filter(Boolean)
      .map((r) => path.resolve(String(r)));
    for (const r of roots) pv.addGrantedRoot(r);

    if (workspaceWatcher) {
      try { await workspaceWatcher.close(); } catch { /* ignore */ }
      workspaceWatcher = null;
    }

    try {
      let pendingBatch = [];
      let flushTimer = null;
      const flushEvents = () => {
        flushTimer = null;
        if (pendingBatch.length === 0) return;
        const batch = pendingBatch.splice(0, pendingBatch.length);
        broadcastToAllWindows('fs:changed', batch);
        for (const item of batch) {
          void ws.updateIndexedSymbolFile(item.root, item.path);
          sendToRenderer('workspace:fileChanged', { path: item.path, relativePath: item.relativePath });
        }
      };

      workspaceWatcher = chokidar.watch(roots, {
        ignoreInitial: true,
        ignored: /(^|[\\/])(node_modules|\.git|dist|build|\.venv|__pycache__)([\\/]|$)/,
        awaitWriteFinish: { stabilityThreshold: 180, pollInterval: 50 },
      });

      const onFsEvent = (event, changedPath) => {
        const cleanFull = path.resolve(changedPath);
        const ownerRoot = roots.find((r) => pv.isWithinRoot(cleanFull, r)) || roots[0];
        const rel = path.relative(ownerRoot, cleanFull).replace(/\\/g, '/');
        pendingBatch.push({ event, root: ownerRoot, path: cleanFull, relativePath: rel });
        if (!flushTimer) {
          flushTimer = setTimeout(flushEvents, 180);
        }
      };

      workspaceWatcher.on('add', (p) => onFsEvent('add', p));
      workspaceWatcher.on('change', (p) => onFsEvent('change', p));
      workspaceWatcher.on('unlink', (p) => onFsEvent('unlink', p));
      workspaceWatcher.on('addDir', (p) => onFsEvent('addDir', p));
      workspaceWatcher.on('unlinkDir', (p) => onFsEvent('unlinkDir', p));

      return { watching: true, roots };
    } catch {
      return { watching: false, roots: [] };
    }
  });
  ipcMain.handle('workspace:unwatch', async () => {
    if (workspaceWatcher) {
      try { await workspaceWatcher.close(); } catch { /* ignore */ }
      workspaceWatcher = null;
    }
    return { watching: false };
  });
  ipcMain.on('file:state', (e, nextFileState) => {
    const senderWin = BrowserWindow.fromWebContents(e.sender);
    if (senderWin) {
      winDirtyState.set(senderWin.id, Number(nextFileState?.dirtyCount || 0) > 0);
    }
    const recentChanged =
      JSON.stringify(nextFileState?.recent || {}) !== JSON.stringify(fileState.recent || {}) ||
      JSON.stringify(nextFileState?.profiles || []) !== JSON.stringify(fileState.profiles || []);
    fileState = {
      hasWorkspace: Boolean(nextFileState?.hasWorkspace),
      activeFileKind: nextFileState?.activeFileKind || 'none',
      dirtyCount: Number(nextFileState?.dirtyCount) || 0,
      activeDirty: Boolean(nextFileState?.activeDirty),
      autoSave: Boolean(nextFileState?.autoSave),
      canReopenClosed: Boolean(nextFileState?.canReopenClosed),
      profiles: Array.isArray(nextFileState?.profiles) ? nextFileState.profiles : [],
      recent: nextFileState?.recent || { files: [], folders: [], workspaces: [] },
    };
    if (recentChanged) buildAppMenu();
    else updateApplicationMenuState();
  });
  ipcMain.on('go:state', (_e, nextGoState) => {
    const tabsChanged =
      JSON.stringify(nextGoState?.openTabs || []) !== JSON.stringify(goState.openTabs || []) ||
      Number(nextGoState?.groupCount || 1) !== Number(goState.groupCount || 1) ||
      Number(nextGoState?.activeGroupIndex || 0) !== Number(goState.activeGroupIndex || 0);
    goState = {
      canGoBack: Boolean(nextGoState?.canGoBack),
      canGoForward: Boolean(nextGoState?.canGoForward),
      hasLastEdit: Boolean(nextGoState?.hasLastEdit),
      hasGitChanges: Boolean(nextGoState?.hasGitChanges),
      inGitRepo: Boolean(nextGoState?.inGitRepo),
      openTabs: Array.isArray(nextGoState?.openTabs) ? nextGoState.openTabs : [],
      groupCount: Math.max(1, Number(nextGoState?.groupCount) || 1),
      activeGroupIndex: Number(nextGoState?.activeGroupIndex) || 0,
    };
    if (tabsChanged) buildAppMenu();
    else updateApplicationMenuState();
  });
  ipcMain.on('editor:state', (_e, nextState) => {
    const prevModifier = editorState.multiCursorModifier;
    const prevCol = editorState.columnSelection;
    editorState = {
      hasActiveEditor: Boolean(nextState?.hasActiveEditor),
      focusZone: String(nextState?.focusZone || 'workbench'),
      isTextInputFocused: Boolean(nextState?.isTextInputFocused),
      multiCursorModifier:
        nextState?.multiCursorModifier === 'ctrlCmd' ? 'ctrlCmd' : 'alt',
      columnSelection: Boolean(nextState?.columnSelection),
    };
    // Rebuild Electron menu when multiCursorModifier label or columnSelection checkbox changes
    if (
      prevModifier !== editorState.multiCursorModifier ||
      prevCol !== editorState.columnSelection
    ) {
      buildAppMenu();
    } else {
      updateApplicationMenuState();
    }
  });
  ipcMain.handle('search:start', async (e, opts) => {
    const searchId = String(opts?.searchId || `search-${Date.now()}`);
    const existing = activeSearches.get(searchId);
    if (existing) existing.abort();
    const ac = new AbortController();
    activeSearches.set(searchId, ac);
    try {
      const summary = await ws.streamWorkspaceSearch(opts?.workspaceRoot || repoRoot, opts, {
        signal: ac.signal,
        onFileMatches: (group) => {
          if (!ac.signal.aborted && !e.sender.isDestroyed()) {
            e.sender.send('search:match', { searchId, group });
          }
        },
      });
      if (!e.sender.isDestroyed()) {
        e.sender.send('search:done', { searchId, ...summary });
      }
      return { searchId, ...summary };
    } finally {
      if (activeSearches.get(searchId) === ac) activeSearches.delete(searchId);
    }
  });
  ipcMain.handle('search:cancel', (_e, searchId) => {
    const ac = activeSearches.get(String(searchId || ''));
    if (ac) {
      ac.abort();
      activeSearches.delete(String(searchId || ''));
      return { canceled: true };
    }
    return { canceled: false };
  });
  ipcMain.handle('search:replaceInFiles', (_e, opts) =>
    ws.replaceInWorkspaceFiles(
      opts?.workspaceRoot || repoRoot,
      opts?.targets || [],
      opts?.searchOptions || {},
      opts?.replacement ?? ''
    )
  );
  ipcMain.handle('workspace:getGitStatus', (_e, rootPath) => ws.getWorkspaceGitStatus(rootPath));
  ipcMain.handle('workspace:getGitDiff', (_e, rootPath, relPath) => ws.getWorkspaceGitDiff(rootPath, relPath));
  ipcMain.handle('workspace:detectConfig', (_e, rootPath) => ws.detectProjectConfig(rootPath));
  ipcMain.handle('workspace:getDiagnostics', (_e, rootPath) => ws.collectWorkspaceDiagnostics(rootPath));
  ipcMain.handle('workspace:getIntelligence', (_e, rootPath) => ws.getWorkspaceIntelligence(rootPath));
  ipcMain.handle('workspace:runSecurityAudit', (_e, rootPath) => ws.runSecurityAudit(rootPath));
  ipcMain.handle('workspace:runCheck', (_e, rootPath, command, args) => ws.runCheck(rootPath, command, args));

  ipcMain.handle('lsp:inspect', () => lsp.inspectCapabilities());
  ipcMain.handle('lsp:start', (_e, serverId, rootPath) => lsp.startServer(serverId, rootPath));

  ipcMain.handle('engine:status', () => ({
    running: Boolean(engineProc && engineProc.exitCode === null),
    pid: engineProc?.pid ?? null,
    venvFound: fs.existsSync(getUvicornPath()),
  }));
  ipcMain.handle('engine:start', () => {
    if (engineProc && engineProc.exitCode === null) {
      return { started: true, pid: engineProc.pid, alreadyRunning: true };
    }
    const uv = getUvicornPath();
    if (!fs.existsSync(uv)) return { started: false, error: 'backend/.venv uvicorn not found' };
    engineProc = spawn(uv, ['forgemind_engine.api:app', '--app-dir', 'backend', '--host', '127.0.0.1', '--port', '8787'], {
      cwd: repoRoot,
      windowsHide: true,
    });
    return { started: true, pid: engineProc.pid };
  });
  ipcMain.handle('engine:stop', () => {
    if (engineProc && engineProc.exitCode === null) {
      engineProc.kill();
      engineProc = null;
      return { stopped: true };
    }
    return { stopped: false };
  });

  ipcMain.on('terminal:state', (_e, nextTermState) => {
    terminalState = {
      terminalCount: Number(nextTermState?.terminalCount) || 0,
      runningTaskCount: Number(nextTermState?.runningTaskCount) || 0,
    };
    updateApplicationMenuState();
  });
  ipcMain.on('run:state', (_e, nextRunState) => {
    runState = {
      debugActive: Boolean(nextRunState?.debugActive),
      debugPaused: Boolean(nextRunState?.debugPaused),
      hasLaunchJson: Boolean(nextRunState?.hasLaunchJson),
      breakpointCount: Number(nextRunState?.breakpointCount) || 0,
    };
    updateApplicationMenuState();
  });

  ipcMain.handle('terminal:create', (_e, cwd, shell, opts) => {
    return terminalManager.createSession({
      cwd: cwd || repoRoot,
      shell: shell || (process.platform === 'win32' ? 'powershell' : 'bash'),
      ...(opts && typeof opts === 'object' ? opts : {}),
    });
  });
  ipcMain.handle('terminal:write', (_e, id, data) => terminalManager.write(id, data));
  ipcMain.handle('terminal:resize', (_e, id, cols, rows) => terminalManager.resize(id, cols, rows));
  ipcMain.handle('terminal:kill', (_e, id) => terminalManager.kill(id));
  ipcMain.handle('terminal:listProfiles', () => detectAvailableShellProfiles());
  ipcMain.handle('terminal:openWindow', (_e, cwd) => {
    const win = createWindow({ detachedTerminal: true, workspaceRoot: cwd || repoRoot });
    return { created: true, id: win.id };
  });

  ipcMain.handle('tasks:list', (_e, rootPath) => taskService.parseTasksFromWorkspace(rootPath || repoRoot));
  ipcMain.handle('tasks:ensureJson', (_e, rootPath) => ({
    filePath: taskService.ensureTasksJsonTemplate(rootPath || repoRoot),
  }));
  ipcMain.handle('tasks:setDefaultBuild', (_e, rootPath, task) => ({
    filePath: taskService.setDefaultBuildTask(rootPath || repoRoot, task || {}),
  }));

  ipcMain.handle('help:readLicense', async () => {
    const licPath = path.join(repoRoot, 'LICENSE.txt');
    const content = fs.existsSync(licPath) ? await fsp.readFile(licPath, 'utf8') : 'MIT License (LICENSE.txt missing)';
    return { filePath: licPath, content };
  });
  ipcMain.handle('help:getRuntimeInfo', () => ({
    appName: 'FORGEMIND IDE',
    version: app.getVersion?.() || '0.1.0',
    electron: process.versions.electron,
    chrome: process.versions.chrome,
    node: process.versions.node,
    v8: process.versions.v8,
    os: `${process.platform} ${process.arch}`,
    packaged: app.isPackaged,
  }));
  ipcMain.handle('help:downloadDiagnostics', async (e, rendererExtra) => {
    const win = BrowserWindow.fromWebContents(e.sender) || mainWindow;
    const gpuStatus = app.getGPUFeatureStatus?.() || {};
    const extOverview = ext.getExtensionsOverview(rendererExtra?.workspacePath || repoRoot);
    const diagnosticsPayload = diagnosticsService.collectSystemDiagnostics({
      appVersion: app.getVersion?.() || '0.1.0',
      isPackaged: app.isPackaged,
      gpuStatus,
      settings: rendererExtra?.settings || {},
      extensions: extOverview,
      logs: rendererExtra?.logs || [],
      extra: { workspacePath: rendererExtra?.workspacePath || repoRoot },
    });
    return diagnosticsService.saveDiagnosticsBundle({
      dialog,
      shell,
      win,
      repoRoot: rendererExtra?.workspacePath || repoRoot,
      diagnosticsPayload,
    });
  });
  ipcMain.handle('help:toggleDevTools', (e) => {
    const win = BrowserWindow.fromWebContents(e.sender) || mainWindow;
    if (win && !win.isDestroyed()) win.webContents.toggleDevTools();
    return { toggled: true };
  });
  ipcMain.handle('help:openProcessExplorer', () => {
    if (processExplorerWindow && !processExplorerWindow.isDestroyed()) {
      processExplorerWindow.focus();
      return { opened: true, id: processExplorerWindow.id };
    }
    processExplorerWindow = createWindow({ processExplorer: true });
    return { opened: true, id: processExplorerWindow.id };
  });
  ipcMain.handle('help:getProcessMetrics', () => {
    const metrics = app.getAppMetrics();
    const childMap = new Map();
    for (const c of terminalManager.getProcessIds()) childMap.set(c.pid, c);
    for (const d of debugManager.getProcessIds()) childMap.set(d.pid, d);

    const rows = metrics.map((m) => ({
      pid: m.pid,
      name: m.name || `Electron (${m.type})`,
      type: m.type,
      cpuPercent: Number(m.cpu?.percentCPUUsage || 0),
      memoryMB: Number((m.memory?.workingSetSize || 0) / 1024),
      killable: false,
    }));
    const existingPids = new Set(rows.map((r) => r.pid));
    for (const child of childMap.values()) {
      if (!existingPids.has(child.pid)) {
        rows.push({
          pid: child.pid,
          name: child.name,
          type: child.isTask ? 'task/debug' : 'terminal',
          cpuPercent: 0,
          memoryMB: 0,
          killable: true,
        });
      }
    }
    return rows;
  });
  ipcMain.handle('help:killChildProcess', async (_e, pid) => {
    const allowed = new Set([
      ...terminalManager.getProcessIds().map((p) => p.pid),
      ...debugManager.getProcessIds().map((p) => p.pid),
    ]);
    if (!allowed.has(Number(pid))) return { killed: false, reason: 'Only child task/debug processes can be terminated.' };
    const ok = await taskService.killProcessTree(Number(pid));
    return { killed: ok };
  });
  ipcMain.handle('help:checkForUpdates', () => {
    if (!app.isPackaged) {
      return { status: 'disabled-dev', message: 'Updates are disabled in development.' };
    }
    return { status: 'up-to-date', message: `FORGEMIND IDE ${app.getVersion?.() || '0.1.0'} is up to date.` };
  });

  ipcMain.handle('debug:getConfigurations', (_e, rootPath) =>
    debugService.parseLaunchConfigurations(rootPath || repoRoot)
  );
  ipcMain.handle('debug:addConfiguration', (_e, rootPath, presetId) =>
    debugService.addLaunchConfiguration(rootPath || repoRoot, presetId)
  );
  ipcMain.handle('debug:start', (_e, opts) => debugManager.startSession(opts || {}));
  ipcMain.handle('debug:stop', () => debugManager.terminateSession());
  ipcMain.handle('debug:restart', (_e, breakpoints) => debugManager.restartSession(breakpoints));
  ipcMain.handle('debug:setBreakpoints', (_e, breakpoints) =>
    debugManager.applyBreakpointsToSession(breakpoints || [])
  );
  ipcMain.handle('debug:continue', () => debugManager.continue());
  ipcMain.handle('debug:stepOver', () => debugManager.stepOver());
  ipcMain.handle('debug:stepInto', () => debugManager.stepInto());
  ipcMain.handle('debug:stepOut', () => debugManager.stepOut());
  ipcMain.handle('debug:selectFrame', (_e, frameIdx) => debugManager.selectFrame(frameIdx));
  ipcMain.handle('debug:evaluate', (_e, expr, frameIdx) => debugManager.evaluate(expr, frameIdx));

  ipcMain.handle('agent:send', (_e, req) =>
    gemini.runAgentTurn(req, {
      onChunk: (p) => sendToRenderer('agent:chunk', p),
      onDone: (p) => sendToRenderer('agent:done', p),
    }).catch((err) => {
      const msg = err instanceof Error ? err.message : String(err);
      sendToRenderer('agent:error', { id: req.id, message: msg });
      return { ok: false, error: msg };
    })
  );
  ipcMain.handle('agent:run', (_e, req) => ({ ok: true, runId: req.runId || `run-${Date.now()}` }));
  ipcMain.handle('agent:approve', (_e, runId, approved) => ({ ok: true, resolved: true, runId, approved }));
  ipcMain.handle('agent:stop', (_e, requestId) => gemini.stopRequest(requestId));
  ipcMain.handle('agent:configure', (_e, apiKey) => gemini.setApiKey(apiKey));
  ipcMain.handle('agent:status', () => gemini.getStatus());
  ipcMain.handle('agent:clearSession', (_e, sessionId) => gemini.clearSession(sessionId));
  ipcMain.handle('agent:getExtensions', (_e, rootPath) => ext.getExtensionsOverview(rootPath || repoRoot));
  ipcMain.handle('agent:resolveApproval', (_e, approvalId, approved) => gemini.resolveApproval(approvalId, approved));
}

function collectPathArgs(argv) {
  const out = [];
  for (const arg of argv.slice(1)) {
    if (!arg || arg.startsWith('-')) continue;
    const normalized = arg.replace(/\\/g, '/');
    if (normalized === '.' || normalized.endsWith('electron/main.cjs') || normalized.endsWith('electron/launch.cjs')) {
      continue;
    }
    const candidate = path.resolve(arg);
    if (fs.existsSync(candidate)) {
      const stat = fs.statSync(candidate);
      pv.addGrantedRoot(stat.isDirectory() ? candidate : path.dirname(candidate));
      out.push({ path: candidate, isDirectory: stat.isDirectory() });
    }
  }
  return out;
}

const gotSingleInstanceLock = isSmokeTest ? true : app.requestSingleInstanceLock();
if (!gotSingleInstanceLock) {
  app.quit();
} else {
  app.on('second-instance', (_event, commandLine) => {
    const items = collectPathArgs(commandLine);
    if (mainWindow && !mainWindow.isDestroyed()) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
      for (const item of items) {
        mainWindow.webContents.send('os:openPath', item);
      }
    } else {
      pendingOsOpenPaths.push(...items);
    }
  });

  app.on('open-file', (event, filePath) => {
    event.preventDefault();
    const resolved = path.resolve(filePath);
    if (fs.existsSync(resolved)) {
      const stat = fs.statSync(resolved);
      pv.addGrantedRoot(stat.isDirectory() ? resolved : path.dirname(resolved));
      const payload = { path: resolved, isDirectory: stat.isDirectory() };
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('os:openPath', payload);
      } else {
        pendingOsOpenPaths.push(payload);
      }
    }
  });

  app.whenReady().then(() => {
    pendingOsOpenPaths.push(...collectPathArgs(process.argv));
    buildAppMenu();
    registerIpc();
    createWindow();
  });
}

app.on('window-all-closed', () => {
  ext.closeAllMcp();
  void terminalManager.killAll();
  void debugManager.terminateSession();
  if (engineProc && engineProc.exitCode === null) {
    try { engineProc.kill(); } catch { /* ignore */ }
  }
  if (process.platform !== 'darwin') app.quit();
});
