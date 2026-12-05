const HELP_MENU_SPECS = [
  { id: 'help.welcome', label: 'Welcome' },
  { id: 'help.showAllCommands', label: 'Show All Commands', accelerator: 'CmdOrCtrl+Shift+P', commandId: 'view.commandPalette' },
  { type: 'separator' },
  { id: 'help.playground', label: 'Editor Playground' },
  { id: 'help.openWalkthrough', label: 'Open Walkthrough...' },
  { type: 'separator' },
  { id: 'help.provideFeedback', label: 'Provide Feedback' },
  { id: 'help.downloadDiagnostics', label: 'Download Diagnostics' },
  { type: 'separator' },
  { id: 'help.viewLicense', label: 'View License' },
  { type: 'separator' },
  {
    id: 'help.toggleDevTools',
    label: 'Toggle Developer Tools',
    accelerator: 'CmdOrCtrl+Shift+I',
    macAccelerator: 'Alt+Cmd+I',
    nativeDevTools: true,
  },
  { id: 'help.openProcessExplorer', label: 'Open Process Explorer' },
  { type: 'separator' },
  { id: 'help.checkForUpdates', label: 'Check for Updates...' },
  { type: 'separator', hideOnMac: true },
  { id: 'help.about', label: 'About', hideOnMac: true },
];

function buildHelpMenuTemplate(onSelectAction, onToggleDevTools) {
  const isMac = process.platform === 'darwin';
  const items = [];
  for (const spec of HELP_MENU_SPECS) {
    if (isMac && spec.hideOnMac) continue;
    if (spec.type === 'separator') {
      items.push({ type: 'separator' });
      continue;
    }
    const accelerator = isMac && spec.macAccelerator ? spec.macAccelerator : spec.accelerator;
    const item = {
      id: spec.id,
      label: spec.label,
      click: () => {
        if (spec.nativeDevTools && typeof onToggleDevTools === 'function') {
          onToggleDevTools();
          return;
        }
        onSelectAction(spec.commandId || spec.id);
      },
    };
    if (accelerator) {
      item.accelerator = accelerator;
      item.registerAccelerator = false;
    }
    items.push(item);
  }
  return {
    label: 'Help',
    submenu: items,
  };
}

module.exports = {
  HELP_MENU_SPECS,
  buildHelpMenuTemplate,
};
