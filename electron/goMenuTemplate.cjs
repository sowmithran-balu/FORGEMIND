const GO_MENU_SPECS = [
  { id: 'go.back', label: 'Back', accelerator: 'Alt+Left', macAccelerator: 'Ctrl+-' },
  { id: 'go.forward', label: 'Forward', accelerator: 'Alt+Right', macAccelerator: 'Ctrl+Shift+-' },
  { id: 'go.lastEditLocation', label: 'Last Edit Location', sublabel: 'Ctrl+K Ctrl+Q', macSublabel: '⌘K ⌘Q' },
  { type: 'separator' },
  { id: 'go.switchEditor', kind: 'switchEditor' },
  { id: 'go.switchGroup', kind: 'switchGroup' },
  { type: 'separator' },
  { id: 'go.toFile', label: 'Go to File...', accelerator: 'CmdOrCtrl+P' },
  { id: 'go.toSymbolInWorkspace', label: 'Go to Symbol in Workspace...', accelerator: 'CmdOrCtrl+T' },
  { type: 'separator' },
  { id: 'go.toSymbolInEditor', label: 'Go to Symbol in Editor...', accelerator: 'CmdOrCtrl+Shift+O', editorOnly: true },
  { id: 'go.toDefinition', label: 'Go to Definition', accelerator: 'F12', editorOnly: true },
  { id: 'go.toDeclaration', label: 'Go to Declaration', editorOnly: true },
  { id: 'go.toTypeDefinition', label: 'Go to Type Definition', editorOnly: true },
  { id: 'go.toImplementations', label: 'Go to Implementations', accelerator: 'CmdOrCtrl+F12', editorOnly: true },
  { id: 'go.toReferences', label: 'Go to References', accelerator: 'Shift+F12', editorOnly: true },
  { type: 'separator' },
  { id: 'go.toLine', label: 'Go to Line/Column...', accelerator: 'CmdOrCtrl+G', editorOnly: true },
  { id: 'go.toBracket', label: 'Go to Bracket', accelerator: 'CmdOrCtrl+Shift+\\', editorOnly: true },
  { type: 'separator' },
  { id: 'go.nextProblem', label: 'Next Problem', accelerator: 'F8' },
  { id: 'go.previousProblem', label: 'Previous Problem', accelerator: 'Shift+F8' },
  { type: 'separator' },
  { id: 'go.nextChange', label: 'Next Change', accelerator: 'Alt+F3', macAccelerator: 'Option+F3', scmOnly: true },
  { id: 'go.previousChange', label: 'Previous Change', accelerator: 'Shift+Alt+F3', macAccelerator: 'Shift+Option+F3', scmOnly: true },
];

function isGoItemEnabled(id, spec, editorState, goState) {
  const hasEditor = Boolean(editorState?.hasActiveEditor);
  if (id === 'go.back') return Boolean(goState?.canGoBack);
  if (id === 'go.forward') return Boolean(goState?.canGoForward);
  if (id === 'go.lastEditLocation') return Boolean(goState?.hasLastEdit);
  if (id === 'go.nextChange' || id === 'go.previousChange') {
    return hasEditor && Boolean(goState?.hasGitChanges);
  }
  if (spec?.editorOnly) return hasEditor;
  return true;
}

function buildGoMenuTemplate(editorState, goState, onSelectAction) {
  const isMac = process.platform === 'darwin';
  const openTabs = Array.isArray(goState?.openTabs) ? goState.openTabs : [];
  const groupCount = Math.max(1, Number(goState?.groupCount) || 1);
  const activeGroupIndex = Number(goState?.activeGroupIndex) || 0;
  const hasMultipleTabs = openTabs.length > 1;
  const hasMultipleGroups = groupCount > 1;

  const switchEditorSubmenu = [
    { id: 'go.nextEditor', label: 'Next Editor', accelerator: 'Ctrl+PageDown', registerAccelerator: false, enabled: hasMultipleTabs, click: () => onSelectAction('go.nextEditor') },
    { id: 'go.previousEditor', label: 'Previous Editor', accelerator: 'Ctrl+PageUp', registerAccelerator: false, enabled: hasMultipleTabs, click: () => onSelectAction('go.previousEditor') },
    { type: 'separator' },
    { id: 'go.nextUsedEditor', label: 'Next Used Editor', sublabel: 'Ctrl+Tab', registerAccelerator: false, enabled: hasMultipleTabs, click: () => onSelectAction('go.nextUsedEditor') },
    { id: 'go.previousUsedEditor', label: 'Previous Used Editor', sublabel: 'Ctrl+Shift+Tab', registerAccelerator: false, enabled: hasMultipleTabs, click: () => onSelectAction('go.previousUsedEditor') },
    { type: 'separator' },
    { id: 'go.nextEditorInGroup', label: 'Next Editor in Group', registerAccelerator: false, enabled: hasMultipleTabs, click: () => onSelectAction('go.nextEditorInGroup') },
    { id: 'go.previousEditorInGroup', label: 'Previous Editor in Group', registerAccelerator: false, enabled: hasMultipleTabs, click: () => onSelectAction('go.previousEditorInGroup') },
    { id: 'go.nextUsedEditorInGroup', label: 'Next Used Editor in Group', registerAccelerator: false, enabled: hasMultipleTabs, click: () => onSelectAction('go.nextUsedEditorInGroup') },
    { id: 'go.previousUsedEditorInGroup', label: 'Previous Used Editor in Group', registerAccelerator: false, enabled: hasMultipleTabs, click: () => onSelectAction('go.previousUsedEditorInGroup') },
    ...(openTabs.length > 0
      ? [
          { type: 'separator' },
          ...openTabs.map((t) => ({
            label: t.name || t.relativePath || t.path,
            type: 'checkbox',
            checked: Boolean(t.active),
            click: () => onSelectAction({ actionId: 'go.openEditorTab', path: t.path }),
          })),
        ]
      : []),
  ];

  const switchGroupSubmenu = [
    ...[1, 2, 3, 4, 5].map((n) => ({
      id: `go.group${n}`,
      label: `Group ${n}`,
      accelerator: `CmdOrCtrl+${n}`,
      registerAccelerator: false,
      enabled: n <= groupCount && activeGroupIndex !== n - 1,
      click: () => onSelectAction(`go.group${n}`),
    })),
    { type: 'separator' },
    { id: 'go.lastGroup', label: 'Last Group', registerAccelerator: false, enabled: hasMultipleGroups, click: () => onSelectAction('go.lastGroup') },
    { id: 'go.nextGroup', label: 'Next Group', registerAccelerator: false, enabled: hasMultipleGroups, click: () => onSelectAction('go.nextGroup') },
    { id: 'go.previousGroup', label: 'Previous Group', registerAccelerator: false, enabled: hasMultipleGroups, click: () => onSelectAction('go.previousGroup') },
    { type: 'separator' },
    { id: 'go.groupLeft', label: 'Group Left', registerAccelerator: false, enabled: hasMultipleGroups, click: () => onSelectAction('go.groupLeft') },
    { id: 'go.groupRight', label: 'Group Right', registerAccelerator: false, enabled: hasMultipleGroups, click: () => onSelectAction('go.groupRight') },
    { id: 'go.groupAbove', label: 'Group Above', registerAccelerator: false, enabled: hasMultipleGroups, click: () => onSelectAction('go.groupAbove') },
    { id: 'go.groupBelow', label: 'Group Below', registerAccelerator: false, enabled: hasMultipleGroups, click: () => onSelectAction('go.groupBelow') },
  ];

  return {
    label: 'Go',
    submenu: GO_MENU_SPECS.map((spec) => {
      if (spec.type === 'separator') return { type: 'separator' };
      if (spec.kind === 'switchEditor') {
        return { label: 'Switch Editor', submenu: switchEditorSubmenu };
      }
      if (spec.kind === 'switchGroup') {
        return { label: 'Switch Group', enabled: hasMultipleGroups || openTabs.length > 0, submenu: switchGroupSubmenu };
      }
      const accel = isMac && spec.macAccelerator ? spec.macAccelerator : spec.accelerator;
      const sublabel = isMac && spec.macSublabel ? spec.macSublabel : spec.sublabel;
      const item = {
        id: spec.id,
        label: spec.label,
        registerAccelerator: false,
        enabled: isGoItemEnabled(spec.id, spec, editorState, goState),
        click: () => onSelectAction(spec.id),
      };
      if (accel) item.accelerator = accel;
      if (sublabel) item.sublabel = sublabel;
      return item;
    }),
  };
}

module.exports = {
  GO_MENU_SPECS,
  buildGoMenuTemplate,
};
