export type TerminalControlAction =
  | { type: 'new'; shell?: string }
  | { type: 'split'; shell?: string }
  | { type: 'newWindow'; shell?: string }
  | { type: 'kill'; id?: string }
  | { type: 'clear'; id?: string }
  | { type: 'runText'; text: string }
  | { type: 'runTask'; task: WorkspaceTaskSpec }
  | { type: 'reveal'; id: string }
  | { type: 'restartTask'; runningTaskId: string }
  | { type: 'terminateTask'; runningTaskId: string }
  | { type: 'focus' }
  | { type: 'rename'; id?: string; name: string }
  | { type: 'switchNext' }
  | { type: 'setProfile'; shell: string };

export interface WorkspaceTaskSpec {
  id: string;
  label: string;
  type: string;
  command: string;
  args: string[];
  cwd?: string;
  groupKind?: string | null;
  isDefaultBuild?: boolean;
  problemMatcher?: string;
  detail?: string;
  source: 'tasks.json' | 'package.json' | 'Makefile' | 'custom';
}

export interface RunningTaskInfo {
  id: string;
  taskId: string | null;
  label: string;
  command: string;
  cwd: string;
  status: 'running' | 'completed' | 'failed' | 'exited';
  exitCode: number | null;
  pid: number | null;
  startedAt: number;
}

class TerminalServiceImpl {
  private listeners = new Set<(action: TerminalControlAction) => void>();
  private stateListeners = new Set<() => void>();
  private terminalCount = 0;
  private runningTasks: RunningTaskInfo[] = [];

  subscribe(cb: (action: TerminalControlAction) => void): () => void {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }

  subscribeState(cb: () => void): () => void {
    this.stateListeners.add(cb);
    return () => this.stateListeners.delete(cb);
  }

  dispatch(action: TerminalControlAction): void {
    for (const cb of this.listeners) cb(action);
  }

  setStateSnapshot(terminalCount: number, runningTasks: RunningTaskInfo[]): void {
    this.terminalCount = terminalCount;
    this.runningTasks = runningTasks;
    for (const cb of this.stateListeners) cb();
  }

  getTerminalCount(): number {
    return this.terminalCount;
  }

  getRunningTasks(): RunningTaskInfo[] {
    return this.runningTasks.filter((t) => t.status === 'running');
  }

  getAllTasksSnapshot(): RunningTaskInfo[] {
    return this.runningTasks;
  }
}

export const terminalService = new TerminalServiceImpl();
