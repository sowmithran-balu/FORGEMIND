import type { TopMenuSpec } from '../commands/MenuManager';

export function buildHelpMenu(): TopMenuSpec {
  return {
    id: 'Help',
    label: 'Help',
    items: [
      { type: 'command', id: 'help.welcome', commandId: 'help.welcome' },
      {
        type: 'command',
        id: 'help.showAllCommands',
        commandId: 'view.commandPalette',
        label: 'Show All Commands',
      },
      { type: 'separator', id: 'help-sep-1' },
      { type: 'command', id: 'help.playground', commandId: 'help.playground' },
      { type: 'command', id: 'help.openWalkthrough', commandId: 'help.openWalkthrough' },
      { type: 'separator', id: 'help-sep-2' },
      { type: 'command', id: 'help.provideFeedback', commandId: 'help.provideFeedback' },
      { type: 'command', id: 'help.downloadDiagnostics', commandId: 'help.downloadDiagnostics' },
      { type: 'separator', id: 'help-sep-3' },
      { type: 'command', id: 'help.viewLicense', commandId: 'help.viewLicense' },
      { type: 'separator', id: 'help-sep-4' },
      { type: 'command', id: 'help.toggleDevTools', commandId: 'help.toggleDevTools' },
      { type: 'command', id: 'help.openProcessExplorer', commandId: 'help.openProcessExplorer' },
      { type: 'separator', id: 'help-sep-5' },
      { type: 'command', id: 'help.checkForUpdates', commandId: 'help.checkForUpdates' },
      { type: 'separator', id: 'help-sep-6' },
      { type: 'command', id: 'help.about', commandId: 'help.about' },
    ],
  };
}
