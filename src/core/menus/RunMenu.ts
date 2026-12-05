import type { TopMenuSpec } from '../commands/MenuManager';

export function buildRunMenu(): TopMenuSpec {
  return {
    id: 'Run',
    label: 'Run',
    items: [
      { type: 'command', id: 'run.startDebugging', commandId: 'run.startDebugging' },
      { type: 'command', id: 'run.runWithoutDebugging', commandId: 'run.runWithoutDebugging' },
      { type: 'command', id: 'run.stopDebugging', commandId: 'run.stopDebugging' },
      { type: 'command', id: 'run.restartDebugging', commandId: 'run.restartDebugging' },
      { type: 'separator', id: 'run-sep-1' },
      { type: 'command', id: 'run.openConfigurations', commandId: 'run.openConfigurations' },
      { type: 'command', id: 'run.addConfiguration', commandId: 'run.addConfiguration' },
      { type: 'separator', id: 'run-sep-2' },
      { type: 'command', id: 'run.stepOver', commandId: 'run.stepOver' },
      { type: 'command', id: 'run.stepInto', commandId: 'run.stepInto' },
      { type: 'command', id: 'run.stepOut', commandId: 'run.stepOut' },
      { type: 'command', id: 'run.continue', commandId: 'run.continue' },
      { type: 'separator', id: 'run-sep-3' },
      { type: 'command', id: 'run.toggleBreakpoint', commandId: 'run.toggleBreakpoint' },
      {
        type: 'submenu',
        id: 'run.newBreakpoint',
        label: 'New Breakpoint',
        items: [
          {
            type: 'command',
            id: 'run.conditionalBreakpoint',
            commandId: 'run.conditionalBreakpoint',
          },
          { type: 'command', id: 'run.inlineBreakpoint', commandId: 'run.inlineBreakpoint' },
          { type: 'command', id: 'run.functionBreakpoint', commandId: 'run.functionBreakpoint' },
          { type: 'command', id: 'run.logpoint', commandId: 'run.logpoint' },
        ],
      },
      { type: 'command', id: 'run.enableAllBreakpoints', commandId: 'run.enableAllBreakpoints' },
      { type: 'command', id: 'run.disableAllBreakpoints', commandId: 'run.disableAllBreakpoints' },
      { type: 'command', id: 'run.removeAllBreakpoints', commandId: 'run.removeAllBreakpoints' },
      { type: 'separator', id: 'run-sep-4' },
      { type: 'command', id: 'run.installDebuggers', commandId: 'run.installDebuggers' },
    ],
  };
}
