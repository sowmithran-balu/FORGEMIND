import type { TopMenuSpec } from '../commands/MenuManager';
import { editorService } from '../services/EditorService';

export function buildSelectionMenu(): TopMenuSpec {
  return {
    id: 'Selection',
    label: 'Selection',
    items: [
      { type: 'command', id: 'selection.selectAll', commandId: 'selection.selectAll' },
      { type: 'command', id: 'selection.expand', commandId: 'selection.expand' },
      { type: 'command', id: 'selection.shrink', commandId: 'selection.shrink' },
      { type: 'separator', id: 'selection.sep1' },
      { type: 'command', id: 'selection.copyLineUp', commandId: 'selection.copyLineUp' },
      { type: 'command', id: 'selection.copyLineDown', commandId: 'selection.copyLineDown' },
      { type: 'command', id: 'selection.moveLineUp', commandId: 'selection.moveLineUp' },
      { type: 'command', id: 'selection.moveLineDown', commandId: 'selection.moveLineDown' },
      { type: 'command', id: 'selection.duplicateSelection', commandId: 'selection.duplicateSelection' },
      { type: 'separator', id: 'selection.sep2' },
      { type: 'command', id: 'selection.addCursorAbove', commandId: 'selection.addCursorAbove' },
      { type: 'command', id: 'selection.addCursorBelow', commandId: 'selection.addCursorBelow' },
      { type: 'command', id: 'selection.addCursorsToLineEnds', commandId: 'selection.addCursorsToLineEnds' },
      { type: 'command', id: 'selection.addNextOccurrence', commandId: 'selection.addNextOccurrence' },
      { type: 'command', id: 'selection.addPreviousOccurrence', commandId: 'selection.addPreviousOccurrence' },
      { type: 'command', id: 'selection.selectAllOccurrences', commandId: 'selection.selectAllOccurrences' },
      { type: 'separator', id: 'selection.sep3' },
      {
        type: 'command',
        id: 'selection.toggleMultiCursorModifier',
        commandId: 'selection.toggleMultiCursorModifier',
      },
      {
        type: 'command',
        id: 'selection.columnSelectionMode',
        commandId: 'selection.columnSelectionMode',
        checked: () => editorService.isColumnSelection(),
      },
    ],
  };
}
