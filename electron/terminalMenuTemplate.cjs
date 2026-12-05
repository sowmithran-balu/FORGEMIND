const TERMINAL_MENU_SPECS = [
  { id: 'terminal.new', label: 'New Terminal', accelerator: 'CmdOrCtrl+Shift+`' },
  {
    id: 'terminal.split',
    label: 'Split Terminal',
    accelerator: 'CmdOrCtrl+Shift+5',
    macAccelerator: 'Cmd+\\',
    requiresTerminal: true,
  },
  { id: 'terminal.newWindow', label: 'New Terminal Window', accelerator: 'CmdOrCtrl+Shift+Alt+`' },
  { type: 'separator' },
  { id: 'terminal.runTask', label: 'Run Task...' },
  { id: 'terminal.runBuildTask', label: 'Run Build Task...', accelerator: 'CmdOrCtrl+Shift+B' },
  { id: 'terminal.runActiveFile', label: 'Run Active File', editorOnly: true },
  { id: 'terminal.runSelectedText', label: 'Run Selected Text', editorOnly: true },
  { type: 'separator' },
  { id: 'terminal.showRunningTasks', label: 'Show Running Tasks...', requiresRunningTask: true },
  { id: 'terminal.restartRunningTask', label: 'Restart Running Task...', requiresRunningTask: true },
  { id: 'terminal.terminateTask', label: 'Terminate Task...', requiresRunningTask: true },
  { type: 'separator' },
  { id: 'terminal.configureTasks', label: 'Configure Tasks...' },
  { id: 'terminal.configureDefaultBuildTask', label: 'Configure Default Build Task...' },
];

function isTerminalMenuItemEnabled(spec, editorState, terminalState) {
  const hasEditor = Boolean(editorState?.hasActiveEditor);
  const terminalCount = Number(terminalState?.terminalCount) || 0;
  const runningTasks = Number(terminalState?.runningTaskCount) || 0;
  if (spec.requiresTerminal) return terminalCount > 0;
  if (spec.requiresRunningTask) return runningTasks > 0;
  if (spec.editorOnly) return hasEditor;
  return true;
}

function buildTerminalMenuTemplate(editorState, terminalState, onSelectAction) {
  const isMac = process.platform === 'darwin';
  return {
    label: 'Terminal',
    submenu: TERMINAL_MENU_SPECS.map((spec) => {
      if (spec.type === 'separator') return { type: 'separator' };
      const accelerator = isMac && spec.macAccelerator ? spec.macAccelerator : spec.accelerator;
      const item = {
        id: spec.id,
        label: spec.label,
        enabled: isTerminalMenuItemEnabled(spec, editorState, terminalState),
        click: () => onSelectAction(spec.id),
      };
      if (accelerator) {
        item.accelerator = accelerator;
        item.registerAccelerator = false;
      }
      return item;
    }),
  };
}

function updateTerminalMenuState(appMenu, editorState, terminalState) {
  if (!appMenu) return;
  for (const spec of TERMINAL_MENU_SPECS) {
    if (spec.type === 'separator' || !spec.id) continue;
    const item = appMenu.getMenuItemById(spec.id);
    if (item) {
      item.enabled = isTerminalMenuItemEnabled(spec, editorState, terminalState);
    }
  }
}

module.exports = {
  TERMINAL_MENU_SPECS,
  isTerminalMenuItemEnabled,
  buildTerminalMenuTemplate,
  updateTerminalMenuState,
};
