const SELECTION_MENU_SPECS = [
  { id: 'selection.selectAll', label: 'Select All', accelerator: 'CmdOrCtrl+A', editorOnly: false },
  {
    id: 'selection.expand',
    label: 'Expand Selection',
    accelerator: 'Shift+Alt+Right',
    macAccelerator: 'Ctrl+Shift+Cmd+Right',
    editorOnly: true,
  },
  {
    id: 'selection.shrink',
    label: 'Shrink Selection',
    accelerator: 'Shift+Alt+Left',
    macAccelerator: 'Ctrl+Shift+Cmd+Left',
    editorOnly: true,
  },
  { type: 'separator' },
  {
    id: 'selection.copyLineUp',
    label: 'Copy Line Up',
    accelerator: 'Shift+Alt+Up',
    macAccelerator: 'Shift+Option+Up',
    editorOnly: true,
  },
  {
    id: 'selection.copyLineDown',
    label: 'Copy Line Down',
    accelerator: 'Shift+Alt+Down',
    macAccelerator: 'Shift+Option+Down',
    editorOnly: true,
  },
  {
    id: 'selection.moveLineUp',
    label: 'Move Line Up',
    accelerator: 'Alt+Up',
    macAccelerator: 'Option+Up',
    editorOnly: true,
  },
  {
    id: 'selection.moveLineDown',
    label: 'Move Line Down',
    accelerator: 'Alt+Down',
    macAccelerator: 'Option+Down',
    editorOnly: true,
  },
  { id: 'selection.duplicateSelection', label: 'Duplicate Selection', editorOnly: true },
  { type: 'separator' },
  {
    id: 'selection.addCursorAbove',
    label: 'Add Cursor Above',
    accelerator: 'CmdOrCtrl+Alt+Up',
    macAccelerator: 'Cmd+Alt+Up',
    editorOnly: true,
  },
  {
    id: 'selection.addCursorBelow',
    label: 'Add Cursor Below',
    accelerator: 'CmdOrCtrl+Alt+Down',
    macAccelerator: 'Cmd+Alt+Down',
    editorOnly: true,
  },
  {
    id: 'selection.addCursorsToLineEnds',
    label: 'Add Cursors to Line Ends',
    accelerator: 'Shift+Alt+I',
    macAccelerator: 'Shift+Option+I',
    editorOnly: true,
  },
  {
    id: 'selection.addNextOccurrence',
    label: 'Add Next Occurrence',
    accelerator: 'CmdOrCtrl+D',
    macAccelerator: 'Cmd+D',
    editorOnly: true,
  },
  { id: 'selection.addPreviousOccurrence', label: 'Add Previous Occurrence', editorOnly: true },
  {
    id: 'selection.selectAllOccurrences',
    label: 'Select All Occurrences',
    accelerator: 'CmdOrCtrl+Shift+L',
    macAccelerator: 'Cmd+Shift+L',
    editorOnly: true,
  },
  { type: 'separator' },
  {
    id: 'selection.toggleMultiCursorModifier',
    label: 'Switch to Ctrl+Click for Multi-Cursor',
    editorOnly: false,
  },
  {
    id: 'selection.columnSelectionMode',
    label: 'Column Selection Mode',
    type: 'checkbox',
    editorOnly: false,
  },
];

function getSelectionMenuLabel(spec, editorState) {
  if (spec.id === 'selection.toggleMultiCursorModifier') {
    return editorState.multiCursorModifier === 'ctrlCmd'
      ? 'Switch to Alt+Click for Multi-Cursor'
      : 'Switch to Ctrl+Click for Multi-Cursor';
  }
  return spec.label;
}

function buildSelectionMenuTemplate(editorState, onSelectAction) {
  const isMac = process.platform === 'darwin';
  const hasEditor = Boolean(editorState.hasActiveEditor);
  const canSelectAll = hasEditor || Boolean(editorState.isTextInputFocused);

  return {
    label: 'Selection',
    submenu: SELECTION_MENU_SPECS.map((spec) => {
      if (spec.type === 'separator') {
        return { type: 'separator' };
      }
      const accel = isMac && spec.macAccelerator ? spec.macAccelerator : spec.accelerator;
      const item = {
        id: spec.id,
        label: getSelectionMenuLabel(spec, editorState),
        registerAccelerator: false,
        enabled: spec.id === 'selection.selectAll' ? canSelectAll : spec.editorOnly ? hasEditor : true,
        click: () => onSelectAction(spec.id),
      };
      if (accel) item.accelerator = accel;
      if (spec.type === 'checkbox') {
        item.type = 'checkbox';
        item.checked = Boolean(editorState.columnSelection);
      }
      return item;
    }),
  };
}

module.exports = {
  SELECTION_MENU_SPECS,
  buildSelectionMenuTemplate,
};
