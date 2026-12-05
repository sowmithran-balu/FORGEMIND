import type { TopMenuSpec } from '../commands/MenuManager';

export interface ViewMenuDeps {
  showExplorer: boolean;
  showTerminal: boolean;
  showAssistant: boolean;
  zenMode: boolean;
}

export function buildViewMenu(deps: ViewMenuDeps): TopMenuSpec {
  return {
    id: 'View',
    label: 'View',
    items: [
      { type: 'command', id: 'view.commandPalette', commandId: 'view.commandPalette' },
      { type: 'separator', id: 'view.sep1' },
      {
        type: 'submenu',
        id: 'view.appearance',
        label: 'Appearance',
        items: [
          { type: 'command', id: 'view.fullScreen', commandId: 'view.fullScreen' },
          {
            type: 'command',
            id: 'view.zenMode',
            commandId: 'view.zenMode',
            checked: () => deps.zenMode,
          },
          { type: 'separator', id: 'view.app.sep1' },
          {
            type: 'command',
            id: 'view.togglePrimarySidebar',
            commandId: 'view.togglePrimarySidebar',
            checked: () => deps.showExplorer,
          },
          {
            type: 'command',
            id: 'view.togglePanel',
            commandId: 'view.togglePanel',
            checked: () => deps.showTerminal,
          },
          {
            type: 'command',
            id: 'view.toggleAssistant',
            commandId: 'view.toggleAssistant',
            checked: () => deps.showAssistant,
          },
          { type: 'separator', id: 'view.app.sep2' },
          { type: 'command', id: 'view.zoomIn', commandId: 'view.zoomIn' },
          { type: 'command', id: 'view.zoomOut', commandId: 'view.zoomOut' },
          { type: 'command', id: 'view.zoomReset', commandId: 'view.zoomReset' },
        ],
      },
      { type: 'separator', id: 'view.sep2' },
      { type: 'command', id: 'view.explorer', commandId: 'view.explorer' },
      { type: 'command', id: 'view.search', commandId: 'view.search' },
      { type: 'command', id: 'view.sourceControl', commandId: 'view.sourceControl' },
      { type: 'command', id: 'view.runAndDebug', commandId: 'view.runAndDebug' },
      { type: 'separator', id: 'view.sep3' },
      { type: 'command', id: 'view.problems', commandId: 'view.problems' },
      { type: 'command', id: 'view.output', commandId: 'view.output' },
      { type: 'command', id: 'view.terminal', commandId: 'terminal.focus' },
      { type: 'separator', id: 'view.sep4' },
      { type: 'command', id: 'view.settings', commandId: 'view.settings' },
      { type: 'command', id: 'view.keyboardShortcuts', commandId: 'view.keyboardShortcuts' },
    ],
  };
}
