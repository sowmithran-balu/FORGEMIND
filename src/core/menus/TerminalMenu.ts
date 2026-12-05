import type { TopMenuSpec } from '../commands/MenuManager';

export function buildTerminalMenu(): TopMenuSpec {
  return {
    id: 'Terminal',
    label: 'Terminal',
    items: [
      { type: 'command', id: 'terminal.new', commandId: 'terminal.new' },
      { type: 'command', id: 'terminal.split', commandId: 'terminal.split' },
      { type: 'command', id: 'terminal.newWindow', commandId: 'terminal.newWindow' },
      { type: 'separator', id: 'term-sep-1' },
      { type: 'command', id: 'terminal.runTask', commandId: 'terminal.runTask' },
      { type: 'command', id: 'terminal.runBuildTask', commandId: 'terminal.runBuildTask' },
      { type: 'command', id: 'terminal.runActiveFile', commandId: 'terminal.runActiveFile' },
      { type: 'command', id: 'terminal.runSelectedText', commandId: 'terminal.runSelectedText' },
      { type: 'separator', id: 'term-sep-2' },
      { type: 'command', id: 'terminal.showRunningTasks', commandId: 'terminal.showRunningTasks' },
      { type: 'command', id: 'terminal.restartRunningTask', commandId: 'terminal.restartRunningTask' },
      { type: 'command', id: 'terminal.terminateTask', commandId: 'terminal.terminateTask' },
      { type: 'separator', id: 'term-sep-3' },
      { type: 'command', id: 'terminal.configureTasks', commandId: 'terminal.configureTasks' },
      {
        type: 'command',
        id: 'terminal.configureDefaultBuildTask',
        commandId: 'terminal.configureDefaultBuildTask',
      },
    ],
  };
}
