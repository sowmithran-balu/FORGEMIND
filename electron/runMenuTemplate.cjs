const RUN_MENU_SPECS = [
  { id: 'run.startDebugging', label: 'Start Debugging', accelerator: 'F5' },
  { id: 'run.runWithoutDebugging', label: 'Run Without Debugging', accelerator: 'Ctrl+F5' },
  { id: 'run.stopDebugging', label: 'Stop Debugging', accelerator: 'Shift+F5', requiresSession: true },
  {
    id: 'run.restartDebugging',
    label: 'Restart Debugging',
    accelerator: 'Ctrl+Shift+F5',
    macAccelerator: 'Cmd+Shift+F5',
    requiresSession: true,
  },
  { type: 'separator' },
  { id: 'run.openConfigurations', label: 'Open Configurations', requiresLaunchJson: true },
  { id: 'run.addConfiguration', label: 'Add Configuration...' },
  { type: 'separator' },
  { id: 'run.stepOver', label: 'Step Over', accelerator: 'F10', requiresPaused: true },
  { id: 'run.stepInto', label: 'Step Into', accelerator: 'F11', requiresPaused: true },
  { id: 'run.stepOut', label: 'Step Out', accelerator: 'Shift+F11', requiresPaused: true },
  { id: 'run.continue', label: 'Continue', accelerator: 'F5', requiresPaused: true },
  { type: 'separator' },
  { id: 'run.toggleBreakpoint', label: 'Toggle Breakpoint', accelerator: 'F9', editorOnly: true },
  {
    id: 'run.newBreakpoint',
    kind: 'submenu',
    label: 'New Breakpoint',
    items: [
      { id: 'run.conditionalBreakpoint', label: 'Conditional Breakpoint...', editorOnly: true },
      { id: 'run.inlineBreakpoint', label: 'Inline Breakpoint', accelerator: 'Shift+F9', editorOnly: true },
      { id: 'run.functionBreakpoint', label: 'Function Breakpoint...' },
      { id: 'run.logpoint', label: 'Logpoint...', editorOnly: true },
    ],
  },
  { id: 'run.enableAllBreakpoints', label: 'Enable All Breakpoints', requiresBreakpoints: true },
  { id: 'run.disableAllBreakpoints', label: 'Disable All Breakpoints', requiresBreakpoints: true },
  { id: 'run.removeAllBreakpoints', label: 'Remove All Breakpoints', requiresBreakpoints: true },
  { type: 'separator' },
  { id: 'run.installDebuggers', label: 'Install Additional Debuggers...' },
];

function isRunItemEnabled(spec, editorState, runState) {
  const hasEditor = Boolean(editorState?.hasActiveEditor);
  const active = Boolean(runState?.debugActive);
  const paused = Boolean(runState?.debugPaused);
  const hasLaunch = Boolean(runState?.hasLaunchJson);
  const bpCount = Number(runState?.breakpointCount) || 0;

  if (spec.id === 'run.startDebugging') return !active;
  if (spec.requiresSession) return active;
  if (spec.requiresPaused) return paused;
  if (spec.requiresLaunchJson) return hasLaunch;
  if (spec.requiresBreakpoints) return bpCount > 0;
  if (spec.editorOnly) return hasEditor;
  return true;
}

function mapRunNode(spec, isMac, editorState, runState, onSelectAction) {
  if (spec.type === 'separator') return { type: 'separator' };
  if (spec.kind === 'submenu') {
    return {
      label: spec.label,
      submenu: spec.items.map((child) => mapRunNode(child, isMac, editorState, runState, onSelectAction)),
    };
  }
  const accelerator = isMac && spec.macAccelerator ? spec.macAccelerator : spec.accelerator;
  const item = {
    id: spec.id,
    label: spec.label,
    enabled: isRunItemEnabled(spec, editorState, runState),
    click: () => onSelectAction(spec.id),
  };
  if (accelerator) {
    item.accelerator = accelerator;
    item.registerAccelerator = false;
  }
  return item;
}

function buildRunMenuTemplate(editorState, runState, onSelectAction) {
  const isMac = process.platform === 'darwin';
  return {
    label: 'Run',
    submenu: RUN_MENU_SPECS.map((spec) => mapRunNode(spec, isMac, editorState, runState, onSelectAction)),
  };
}

function updateRunMenuState(appMenu, editorState, runState) {
  if (!appMenu) return;
  const flatSpecs = [];
  for (const spec of RUN_MENU_SPECS) {
    if (spec.kind === 'submenu') flatSpecs.push(...spec.items);
    else if (spec.id) flatSpecs.push(spec);
  }
  for (const spec of flatSpecs) {
    const item = appMenu.getMenuItemById(spec.id);
    if (item) {
      item.enabled = isRunItemEnabled(spec, editorState, runState);
    }
  }
}

module.exports = {
  RUN_MENU_SPECS,
  isRunItemEnabled,
  buildRunMenuTemplate,
  updateRunMenuState,
};
