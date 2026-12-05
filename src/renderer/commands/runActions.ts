import { debugService, type BreakpointEntry } from '../../core/services/DebugService';
import type { QuickPickOption } from '../../components/common/QuickPickModal';

export type RunActionId =
  | 'run.startDebugging'
  | 'run.runWithoutDebugging'
  | 'run.stopDebugging'
  | 'run.restartDebugging'
  | 'run.openConfigurations'
  | 'run.addConfiguration'
  | 'run.stepOver'
  | 'run.stepInto'
  | 'run.stepOut'
  | 'run.continue'
  | 'run.toggleBreakpoint'
  | 'run.conditionalBreakpoint'
  | 'run.inlineBreakpoint'
  | 'run.functionBreakpoint'
  | 'run.logpoint'
  | 'run.enableAllBreakpoints'
  | 'run.disableAllBreakpoints'
  | 'run.removeAllBreakpoints'
  | 'run.installDebuggers';

export interface RunActionSpec {
  actionId: RunActionId;
  label: string;
  shortcut?: string;
  macShortcut?: string;
  whenExpr?: string;
  priority?: number;
  editorOnly?: boolean;
}

export const RUN_ACTION_SPECS: Record<RunActionId, RunActionSpec> = {
  'run.startDebugging': {
    actionId: 'run.startDebugging',
    label: 'Start Debugging',
    shortcut: 'F5',
    whenExpr: '!debugActive',
  },
  'run.runWithoutDebugging': {
    actionId: 'run.runWithoutDebugging',
    label: 'Run Without Debugging',
    shortcut: 'Ctrl+F5',
  },
  'run.stopDebugging': {
    actionId: 'run.stopDebugging',
    label: 'Stop Debugging',
    shortcut: 'Shift+F5',
    whenExpr: 'debugActive',
  },
  'run.restartDebugging': {
    actionId: 'run.restartDebugging',
    label: 'Restart Debugging',
    shortcut: 'Ctrl+Shift+F5',
    macShortcut: 'Cmd+Shift+F5',
    whenExpr: 'debugActive',
  },
  'run.openConfigurations': {
    actionId: 'run.openConfigurations',
    label: 'Open Configurations',
    whenExpr: 'hasLaunchJson',
  },
  'run.addConfiguration': {
    actionId: 'run.addConfiguration',
    label: 'Add Configuration...',
  },
  'run.stepOver': {
    actionId: 'run.stepOver',
    label: 'Step Over',
    shortcut: 'F10',
    whenExpr: 'debugPaused',
    priority: 10,
  },
  'run.stepInto': {
    actionId: 'run.stepInto',
    label: 'Step Into',
    shortcut: 'F11',
    whenExpr: 'debugPaused',
    priority: 10,
  },
  'run.stepOut': {
    actionId: 'run.stepOut',
    label: 'Step Out',
    shortcut: 'Shift+F11',
    whenExpr: 'debugPaused',
    priority: 10,
  },
  'run.continue': {
    actionId: 'run.continue',
    label: 'Continue',
    shortcut: 'F5',
    whenExpr: 'debugPaused',
    priority: 10,
  },
  'run.toggleBreakpoint': {
    actionId: 'run.toggleBreakpoint',
    label: 'Toggle Breakpoint',
    shortcut: 'F9',
    editorOnly: true,
    whenExpr: 'hasActiveTab',
  },
  'run.conditionalBreakpoint': {
    actionId: 'run.conditionalBreakpoint',
    label: 'Conditional Breakpoint...',
    editorOnly: true,
    whenExpr: 'hasActiveTab',
  },
  'run.inlineBreakpoint': {
    actionId: 'run.inlineBreakpoint',
    label: 'Inline Breakpoint',
    shortcut: 'Shift+F9',
    editorOnly: true,
    whenExpr: 'hasActiveTab',
  },
  'run.functionBreakpoint': {
    actionId: 'run.functionBreakpoint',
    label: 'Function Breakpoint...',
  },
  'run.logpoint': {
    actionId: 'run.logpoint',
    label: 'Logpoint...',
    editorOnly: true,
    whenExpr: 'hasActiveTab',
  },
  'run.enableAllBreakpoints': {
    actionId: 'run.enableAllBreakpoints',
    label: 'Enable All Breakpoints',
    whenExpr: 'hasBreakpoints',
  },
  'run.disableAllBreakpoints': {
    actionId: 'run.disableAllBreakpoints',
    label: 'Disable All Breakpoints',
    whenExpr: 'hasBreakpoints',
  },
  'run.removeAllBreakpoints': {
    actionId: 'run.removeAllBreakpoints',
    label: 'Remove All Breakpoints',
    whenExpr: 'hasBreakpoints',
  },
  'run.installDebuggers': {
    actionId: 'run.installDebuggers',
    label: 'Install Additional Debuggers...',
  },
};

export const ORDERED_RUN_ACTION_SPECS: RunActionSpec[] = Object.values(RUN_ACTION_SPECS);

export interface LaunchConfigEntry {
  name: string;
  type: string;
  request: string;
  program?: string;
  url?: string;
  port?: number;
  cwd?: string;
  args?: string[];
}

export interface RunActionDeps {
  saveDirtyFilesIfConfigured: () => Promise<void>;
  getActiveLocation: () => { filePath: string; relativePath: string; line: number; column: number } | null;
  getLaunchConfigurations: () => Promise<{ exists: boolean; filePath: string; configurations: LaunchConfigEntry[] }>;
  addLaunchConfiguration: (presetId: string) => Promise<{ filePath: string }>;
  openFileInEditor: (filePath: string) => Promise<void>;
  startDebugSession: (opts: { config?: LaunchConfigEntry; noDebug: boolean; breakpoints: BreakpointEntry[] }) => Promise<void>;
  stopDebugSession: () => Promise<void>;
  restartDebugSession: (breakpoints: BreakpointEntry[]) => Promise<void>;
  syncBreakpointsToAdapter: (breakpoints: BreakpointEntry[]) => Promise<void>;
  stepContinue: () => Promise<void>;
  stepOver: () => Promise<void>;
  stepInto: () => Promise<void>;
  stepOut: () => Promise<void>;
  showQuickPick: (
    title: string,
    options: QuickPickOption[],
    placeholder?: string
  ) => Promise<QuickPickOption | null>;
  showInputPrompt: (title: string, placeholder: string, initialValue?: string) => Promise<string | null>;
  confirmAction: (message: string) => Promise<boolean>;
  openDebuggerExtensions: () => void;
  revealRunSidebar: () => void;
  revealDebugConsole: () => void;
  reportStatus: (message: string) => void;
}

const LAUNCH_PRESET_OPTIONS: QuickPickOption[] = [
  { id: 'node-launch', label: 'Node.js: Launch Program', description: 'Launch local .js script with Inspector DAP', badge: 'node' },
  { id: 'node-attach', label: 'Node.js: Attach by Port', description: 'Attach to --inspect=9229', badge: 'attach' },
  { id: 'chrome-launch', label: 'Chrome / Edge: Launch against localhost', description: 'Debug frontend at localhost:5173', badge: 'chrome' },
  { id: 'python-file', label: 'Python: Current File', description: 'Launch Python via debugpy / python runner', badge: 'python' },
  { id: 'electron-main', label: 'Electron: Main Process', description: 'Debug electron/main.cjs', badge: 'electron' },
];

export async function runDebugAction(
  actionId: RunActionId,
  deps: RunActionDeps
): Promise<boolean> {
  const snap = debugService.getSnapshot();

  switch (actionId) {
    case 'run.startDebugging':
    case 'run.runWithoutDebugging': {
      const noDebug = actionId === 'run.runWithoutDebugging';
      if (!noDebug && snap.active && snap.paused) {
        await deps.stepContinue();
        return true;
      }
      await deps.saveDirtyFilesIfConfigured();
      const { exists, configurations } = await deps.getLaunchConfigurations();
      debugService.setHasLaunchJson(exists);

      let chosenConfig: LaunchConfigEntry | undefined;
      if (configurations.length === 1) {
        chosenConfig = configurations[0];
      } else if (configurations.length > 1) {
        const picked = await deps.showQuickPick(
          noDebug ? 'Run Without Debugging' : 'Start Debugging',
          configurations.map((c, idx) => ({
            id: `${idx}-${c.name}`,
            label: c.name,
            description: `${c.type} (${c.request})`,
            detail: c.program || c.url || (c.port ? `port ${c.port}` : undefined),
            data: c,
          })),
          'Select launch configuration'
        );
        if (!picked?.data) return false;
        chosenConfig = picked.data as LaunchConfigEntry;
      } else {
        const loc = deps.getActiveLocation();
        if (!loc || loc.filePath.startsWith('untitled://')) {
          const preset = await deps.showQuickPick(
            'Select Debugger Environment',
            LAUNCH_PRESET_OPTIONS,
            'No launch.json or active disk file — choose environment or create launch.json'
          );
          if (!preset) return false;
          const res = await deps.addLaunchConfiguration(preset.id);
          debugService.setHasLaunchJson(true);
          await deps.openFileInEditor(res.filePath);
          return true;
        }
      }

      deps.revealRunSidebar();
      deps.revealDebugConsole();
      await deps.startDebugSession({
        config: chosenConfig,
        noDebug,
        breakpoints: debugService.getBreakpoints(),
      });
      return true;
    }

    case 'run.stopDebugging': {
      if (!snap.active) return false;
      await deps.stopDebugSession();
      return true;
    }

    case 'run.restartDebugging': {
      if (!snap.active) return false;
      await deps.saveDirtyFilesIfConfigured();
      await deps.restartDebugSession(debugService.getBreakpoints());
      return true;
    }

    case 'run.openConfigurations': {
      const cfg = await deps.getLaunchConfigurations();
      debugService.setHasLaunchJson(cfg.exists);
      if (!cfg.exists) {
        deps.reportStatus('No launch.json found yet — choose Add Configuration... to create one.');
        return false;
      }
      await deps.openFileInEditor(cfg.filePath);
      return true;
    }

    case 'run.addConfiguration': {
      const picked = await deps.showQuickPick(
        'Add Debug Configuration',
        LAUNCH_PRESET_OPTIONS,
        'Choose a debug configuration snippet to append to launch.json'
      );
      if (!picked) return false;
      const res = await deps.addLaunchConfiguration(picked.id);
      debugService.setHasLaunchJson(true);
      await deps.openFileInEditor(res.filePath);
      return true;
    }

    case 'run.stepOver':
      if (!snap.paused) return false;
      await deps.stepOver();
      return true;

    case 'run.stepInto':
      if (!snap.paused) return false;
      await deps.stepInto();
      return true;

    case 'run.stepOut':
      if (!snap.paused) return false;
      await deps.stepOut();
      return true;

    case 'run.continue':
      if (!snap.paused) return false;
      await deps.stepContinue();
      return true;

    case 'run.toggleBreakpoint': {
      const loc = deps.getActiveLocation();
      if (!loc) return false;
      debugService.toggleBreakpoint(loc.filePath, loc.relativePath, loc.line);
      await deps.syncBreakpointsToAdapter(debugService.getBreakpoints());
      return true;
    }

    case 'run.conditionalBreakpoint': {
      const loc = deps.getActiveLocation();
      if (!loc) return false;
      const cond = await deps.showInputPrompt(
        `Conditional Breakpoint (${loc.relativePath}:${loc.line})`,
        'Break when expression evaluates to true (e.g. i === 5)'
      );
      if (!cond) return false;
      debugService.upsertSpecialBreakpoint({
        filePath: loc.filePath,
        relativePath: loc.relativePath,
        line: loc.line,
        kind: 'conditional',
        condition: cond,
      });
      await deps.syncBreakpointsToAdapter(debugService.getBreakpoints());
      return true;
    }

    case 'run.inlineBreakpoint': {
      const loc = deps.getActiveLocation();
      if (!loc) return false;
      debugService.upsertSpecialBreakpoint({
        filePath: loc.filePath,
        relativePath: loc.relativePath,
        line: loc.line,
        column: loc.column,
        kind: 'inline',
      });
      await deps.syncBreakpointsToAdapter(debugService.getBreakpoints());
      return true;
    }

    case 'run.functionBreakpoint': {
      const fnName = await deps.showInputPrompt(
        'Function Breakpoint',
        'Function name to break on when entered'
      );
      if (!fnName) return false;
      debugService.upsertSpecialBreakpoint({
        filePath: 'function://breakpoint',
        relativePath: fnName,
        line: 1,
        kind: 'function',
        functionName: fnName,
      });
      await deps.syncBreakpointsToAdapter(debugService.getBreakpoints());
      return true;
    }

    case 'run.logpoint': {
      const loc = deps.getActiveLocation();
      if (!loc) return false;
      const msg = await deps.showInputPrompt(
        `Logpoint (${loc.relativePath}:${loc.line})`,
        'Message to log to Debug Console without pausing'
      );
      if (!msg) return false;
      debugService.upsertSpecialBreakpoint({
        filePath: loc.filePath,
        relativePath: loc.relativePath,
        line: loc.line,
        kind: 'logpoint',
        logMessage: msg,
      });
      await deps.syncBreakpointsToAdapter(debugService.getBreakpoints());
      return true;
    }

    case 'run.enableAllBreakpoints': {
      debugService.enableAllBreakpoints();
      await deps.syncBreakpointsToAdapter(debugService.getBreakpoints());
      return true;
    }

    case 'run.disableAllBreakpoints': {
      debugService.disableAllBreakpoints();
      await deps.syncBreakpointsToAdapter(debugService.getBreakpoints());
      return true;
    }

    case 'run.removeAllBreakpoints': {
      const count = snap.breakpoints.length;
      if (count === 0) return false;
      if (count > 1) {
        const ok = await deps.confirmAction(`Remove all ${count} breakpoints?`);
        if (!ok) return false;
      }
      debugService.removeAllBreakpoints();
      await deps.syncBreakpointsToAdapter([]);
      return true;
    }

    case 'run.installDebuggers': {
      deps.openDebuggerExtensions();
      return true;
    }
  }
}
