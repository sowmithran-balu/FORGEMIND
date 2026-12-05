import type { TopMenuSpec } from '../commands/MenuManager';

export function buildEditMenu(): TopMenuSpec {
  return {
    id: 'Edit',
    label: 'Edit',
    items: [
      { type: 'command', id: 'edit.undo', commandId: 'edit.undo' },
      { type: 'command', id: 'edit.redo', commandId: 'edit.redo' },
      { type: 'separator', id: 'edit.sep1' },
      { type: 'command', id: 'edit.cut', commandId: 'edit.cut' },
      { type: 'command', id: 'edit.copy', commandId: 'edit.copy' },
      { type: 'command', id: 'edit.paste', commandId: 'edit.paste' },
      { type: 'separator', id: 'edit.sep2' },
      { type: 'command', id: 'edit.find', commandId: 'edit.find' },
      { type: 'command', id: 'edit.replace', commandId: 'edit.replace' },
      { type: 'separator', id: 'edit.sep3' },
      { type: 'command', id: 'edit.findInFiles', commandId: 'edit.findInFiles' },
      { type: 'command', id: 'edit.replaceInFiles', commandId: 'edit.replaceInFiles' },
      { type: 'separator', id: 'edit.sep4' },
      { type: 'command', id: 'edit.toggleLineComment', commandId: 'edit.toggleLineComment' },
      { type: 'command', id: 'edit.toggleBlockComment', commandId: 'edit.toggleBlockComment' },
      { type: 'command', id: 'edit.emmetExpand', commandId: 'edit.emmetExpand' },
      { type: 'command', id: 'edit.formatDocument', commandId: 'edit.formatDocument' },
      { type: 'command', id: 'edit.formatSelection', commandId: 'edit.formatSelection' },
      { type: 'separator', id: 'edit.sep5' },
      { type: 'command', id: 'edit.indentLines', commandId: 'edit.indentLines' },
      { type: 'command', id: 'edit.outdentLines', commandId: 'edit.outdentLines' },
      { type: 'command', id: 'edit.duplicateLine', commandId: 'edit.duplicateLine' },
      { type: 'command', id: 'edit.deleteLine', commandId: 'edit.deleteLine' },
    ],
  };
}
