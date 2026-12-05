import { terminalService, type RunningTaskInfo, type WorkspaceTaskSpec } from '../../core/services/TerminalService';
import type { QuickPickOption } from '../../components/common/QuickPickModal';

export type TerminalActionId =
  | 'terminal.new'
  | 'terminal.split'
  | 'terminal.newWindow'
  | 'terminal.runTask'
  | 'terminal.runBuildTask'
  | 'terminal.runActiveFile'
  | 'terminal.runSelectedText'
  | 'terminal.showRunningTasks'
  | 'terminal.restartRunningTask'
  | 'terminal.terminateTask'
  | 'terminal.configureTasks'
  | 'terminal.configureDefaultBuildTask';

export interface TerminalActionSpec {
  actionId: TerminalActionId;
  label: string;
  shortcut?: string;
  macShortcut?: string;
  requiresTerminal?: boolean;
  requiresRunningTask?: boolean;
  editorOnly?: boolean;
}

export const TERMINAL_ACTION_SPECS: Record<TerminalActionId, TerminalActionSpec> = {
  'terminal.new': {
    actionId: 'terminal.new',
    label: 'New Terminal',
    shortcut: 'Ctrl+Shift+`',
    macShortcut: 'Cmd+Shift+`',
  },
  'terminal.split': {
    actionId: 'terminal.split',
    label: 'Split Terminal',
    shortcut: 'Ctrl+Shift+5',
    macShortcut: 'Cmd+\\',
    requiresTerminal: true,
  },
  'terminal.newWindow': {
    actionId: 'terminal.newWindow',
    label: 'New Terminal Window',
    shortcut: 'Ctrl+Shift+Alt+`',
    macShortcut: 'Cmd+Shift+Alt+`',
  },
  'terminal.runTask': {
    actionId: 'terminal.runTask',
    label: 'Run Task...',
  },
  'terminal.runBuildTask': {
    actionId: 'terminal.runBuildTask',
    label: 'Run Build Task...',
    shortcut: 'Ctrl+Shift+B',
    macShortcut: 'Cmd+Shift+B',
  },
  'terminal.runActiveFile': {
    actionId: 'terminal.runActiveFile',
    label: 'Run Active File',
    editorOnly: true,
  },
  'terminal.runSelectedText': {
    actionId: 'terminal.runSelectedText',
    label: 'Run Selected Text',
    editorOnly: true,
  },
  'terminal.showRunningTasks': {
    actionId: 'terminal.showRunningTasks',
    label: 'Show Running Tasks...',
    requiresRunningTask: true,
  },
  'terminal.restartRunningTask': {
    actionId: 'terminal.restartRunningTask',
    label: 'Restart Running Task...',
    requiresRunningTask: true,
  },
  'terminal.terminateTask': {
    actionId: 'terminal.terminateTask',
    label: 'Terminate Task...',
    requiresRunningTask: true,
  },
  'terminal.configureTasks': {
    actionId: 'terminal.configureTasks',
    label: 'Configure Tasks...',
  },
  'terminal.configureDefaultBuildTask': {
    actionId: 'terminal.configureDefaultBuildTask',
    label: 'Configure Default Build Task...',
  },
};

export const ORDERED_TERMINAL_ACTION_SPECS: TerminalActionSpec[] = Object.values(TERMINAL_ACTION_SPECS);

export interface TerminalActionDeps {
  getActiveFilePath: () => string | null;
  getSelectedOrCurrentLineText: () => string;
  showQuickPick: (
    title: string,
    options: QuickPickOption[],
    placeholder?: string,
    emptyMessage?: string
  ) => Promise<QuickPickOption | null>;
  listWorkspaceTasks: () => Promise<WorkspaceTaskSpec[]>;
  openTasksJson: () => Promise<void>;
  setDefaultBuildTask: (task: WorkspaceTaskSpec) => Promise<void>;
  openNewTerminalWindow: () => Promise<void>;
  revealTerminalPanel: () => void;
  reportStatus: (message: string) => void;
}

export function getRunnerCommandForFile(filePath: string): string | null {
  const lower = filePath.toLowerCase();
  const quoted = `"${filePath.replace(/"/g, '\\"')}"`;
  if (lower.endsWith('.js') || lower.endsWith('.mjs') || lower.endsWith('.cjs')) {
    return `node ${quoted}`;
  }
  if (lower.endsWith('.ts') || lower.endsWith('.tsx') || lower.endsWith('.mts')) {
    return `npx tsx ${quoted}`;
  }
  if (lower.endsWith('.py')) {
    return `python ${quoted}`;
  }
  if (lower.endsWith('.ps1')) {
    return `powershell -ExecutionPolicy Bypass -File ${quoted}`;
  }
  if (lower.endsWith('.sh')) {
    return `bash ${quoted}`;
  }
  return null;
}

export function isTerminalActionEnabled(
  actionId: TerminalActionId,
  hasActiveTab: boolean
): boolean {
  const spec = TERMINAL_ACTION_SPECS[actionId];
  if (!spec) return false;
  if (spec.requiresTerminal) return terminalService.getTerminalCount() > 0;
  if (spec.requiresRunningTask) return terminalService.getRunningTasks().length > 0;
  if (spec.editorOnly) return hasActiveTab;
  return true;
}

export async function runTerminalAction(
  actionId: TerminalActionId,
  deps: TerminalActionDeps
): Promise<boolean> {
  switch (actionId) {
    case 'terminal.new': {
      deps.revealTerminalPanel();
      terminalService.dispatch({ type: 'new' });
      return true;
    }

    case 'terminal.split': {
      if (terminalService.getTerminalCount() <= 0) {
        deps.reportStatus('Open a terminal first before splitting.');
        return false;
      }
      deps.revealTerminalPanel();
      terminalService.dispatch({ type: 'split' });
      return true;
    }

    case 'terminal.newWindow': {
      await deps.openNewTerminalWindow();
      return true;
    }

    case 'terminal.runActiveFile': {
      const filePath = deps.getActiveFilePath();
      if (!filePath || filePath.startsWith('untitled://')) {
        deps.reportStatus('Save the active file on disk before running it in Terminal.');
        return false;
      }
      const cmd = getRunnerCommandForFile(filePath);
      if (!cmd) {
        deps.reportStatus(`No automatic terminal runner configured for "${filePath}".`);
        return false;
      }
      deps.revealTerminalPanel();
      terminalService.dispatch({ type: 'runText', text: cmd });
      return true;
    }

    case 'terminal.runSelectedText': {
      const text = deps.getSelectedOrCurrentLineText().trim();
      if (!text) {
        deps.reportStatus('Place the cursor on a command line or select text to run.');
        return false;
      }
      deps.revealTerminalPanel();
      terminalService.dispatch({ type: 'runText', text });
      return true;
    }

    case 'terminal.runTask': {
      const tasks = await deps.listWorkspaceTasks();
      const picked = await deps.showQuickPick(
        'Run Task',
        tasks.map((t) => ({
          id: t.id,
          label: t.label,
          description: t.source,
          detail: t.args?.length ? `${t.command} ${t.args.join(' ')}` : t.command,
          badge: t.isDefaultBuild ? 'default build' : t.groupKind || undefined,
          data: t,
        })),
        'Select a task to run',
        'No tasks found in .forgemind/tasks.json, package.json, or Makefile.'
      );
      if (!picked?.data) return false;
      deps.revealTerminalPanel();
      terminalService.dispatch({ type: 'runTask', task: picked.data as WorkspaceTaskSpec });
      return true;
    }

    case 'terminal.runBuildTask': {
      const tasks = await deps.listWorkspaceTasks();
      const defaultBuild = tasks.find((t) => t.isDefaultBuild);
      if (defaultBuild) {
        deps.revealTerminalPanel();
        terminalService.dispatch({ type: 'runTask', task: defaultBuild });
        return true;
      }
      const buildCandidates = tasks.filter((t) => t.groupKind === 'build');
      const list = buildCandidates.length > 0 ? buildCandidates : tasks;
      const picked = await deps.showQuickPick(
        'Select Build Task to Run',
        list.map((t) => ({
          id: t.id,
          label: t.label,
          description: `${t.source} — choose "Configure Default Build Task" to save`,
          detail: t.args?.length ? `${t.command} ${t.args.join(' ')}` : t.command,
          badge: t.groupKind || undefined,
          data: t,
        })),
        'No default build task configured — pick one to run',
        'No build tasks available.'
      );
      if (!picked?.data) return false;
      deps.revealTerminalPanel();
      terminalService.dispatch({ type: 'runTask', task: picked.data as WorkspaceTaskSpec });
      return true;
    }

    case 'terminal.showRunningTasks': {
      const running = terminalService.getRunningTasks();
      const picked = await deps.showQuickPick(
        'Running Tasks',
        running.map((t: RunningTaskInfo) => ({
          id: t.id,
          label: t.label,
          description: `pid ${t.pid ?? 'N/A'}`,
          detail: t.command,
          badge: t.status,
          data: t,
        })),
        'Select a running task to reveal its terminal',
        'No tasks are currently running.'
      );
      if (!picked?.data) return false;
      const info = picked.data as RunningTaskInfo;
      deps.revealTerminalPanel();
      terminalService.dispatch({ type: 'reveal', id: info.id });
      return true;
    }

    case 'terminal.restartRunningTask': {
      const running = terminalService.getRunningTasks();
      const picked = await deps.showQuickPick(
        'Restart Running Task',
        running.map((t: RunningTaskInfo) => ({
          id: t.id,
          label: t.label,
          description: `pid ${t.pid ?? 'N/A'}`,
          detail: t.command,
          badge: 'restart',
          data: t,
        })),
        'Select a running task to restart',
        'No tasks are currently running.'
      );
      if (!picked?.data) return false;
      const info = picked.data as RunningTaskInfo;
      deps.revealTerminalPanel();
      terminalService.dispatch({ type: 'restartTask', runningTaskId: info.id });
      return true;
    }

    case 'terminal.terminateTask': {
      const running = terminalService.getRunningTasks();
      const picked = await deps.showQuickPick(
        'Terminate Running Task',
        running.map((t: RunningTaskInfo) => ({
          id: t.id,
          label: t.label,
          description: `pid ${t.pid ?? 'N/A'}`,
          detail: t.command,
          badge: 'terminate',
          data: t,
        })),
        'Select a running task to terminate',
        'No tasks are currently running.'
      );
      if (!picked?.data) return false;
      const info = picked.data as RunningTaskInfo;
      terminalService.dispatch({ type: 'terminateTask', runningTaskId: info.id });
      return true;
    }

    case 'terminal.configureTasks': {
      await deps.openTasksJson();
      return true;
    }

    case 'terminal.configureDefaultBuildTask': {
      const tasks = await deps.listWorkspaceTasks();
      const picked = await deps.showQuickPick(
        'Configure Default Build Task',
        tasks.map((t) => ({
          id: t.id,
          label: t.label,
          description: t.source,
          detail: t.args?.length ? `${t.command} ${t.args.join(' ')}` : t.command,
          badge: t.isDefaultBuild ? 'current default' : undefined,
          data: t,
        })),
        'Pick a task to mark as the default build task in .forgemind/tasks.json',
        'No tasks available.'
      );
      if (!picked?.data) return false;
      await deps.setDefaultBuildTask(picked.data as WorkspaceTaskSpec);
      return true;
    }
  }
}
