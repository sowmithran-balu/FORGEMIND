import { describe, it, expect, beforeEach, vi } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { CommandRegistry } from '../src/core/commands/CommandRegistry';
import { CommandExecutor } from '../src/core/commands/CommandExecutor';
import { KeyboardShortcutManager } from '../src/core/commands/KeyboardShortcutManager';
import { registerIdeCommands, type IdeCommandHandlers } from '../src/core/commands/registerIdeCommands';
import type { CommandExecutionContext } from '../src/core/commands/CommandContext';
import { buildHelpMenu } from '../src/core/menus/HelpMenu';
import { buildRunMenu } from '../src/core/menus/RunMenu';
import { buildTerminalMenu } from '../src/core/menus/TerminalMenu';
import { debugService } from '../src/core/services/DebugService';
import { terminalService, type TerminalControlAction } from '../src/core/services/TerminalService';
import { runDebugAction } from '../src/renderer/commands/runActions';
import { getRunnerCommandForFile, runTerminalAction } from '../src/renderer/commands/terminalActions';
import { runHelpAction } from '../src/renderer/commands/helpActions';

const require = createRequire(import.meta.url);
const { buildRunMenuTemplate, isRunItemEnabled } = require('../electron/runMenuTemplate.cjs');
const { buildTerminalMenuTemplate, isTerminalMenuItemEnabled } = require('../electron/terminalMenuTemplate.cjs');
const { buildHelpMenuTemplate } = require('../electron/helpMenuTemplate.cjs');
const taskService = require('../electron/taskService.cjs');
const diagnosticsService = require('../electron/diagnosticsService.cjs');
const debugMainService = require('../electron/debugService.cjs');

function createMemoryStorage() {
  const store = new Map<string, string>();
  return {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k),
    clear: () => void store.clear(),
  };
}

function makeCtx(overrides: Partial<CommandExecutionContext> = {}): CommandExecutionContext {
  return {
    workspacePath: 'C:/repo/forgemind',
    workspaceName: 'FORGEMIND',
    extraRoots: [],
    activeTab: null,
    tabs: [],
    hasActiveTab: false,
    hasDirtyTabs: false,
    hasSelection: false,
    activeSection: 'editor-workspace',
    showExplorer: true,
    showTerminal: true,
    showAssistant: true,
    autoSave: false,
    zenMode: false,
    zoomLevel: 0,
    isDesktop: true,
    focusZone: 'workbench',
    debugActive: false,
    debugPaused: false,
    hasLaunchJson: false,
    breakpointCount: 0,
    terminalCount: 0,
    runningTaskCount: 0,
    ...overrides,
  };
}

function makeHandlers(): IdeCommandHandlers {
  return {
    newTextFile: vi.fn(),
    openNewFileDialog: vi.fn(),
    newWindow: vi.fn(),
    openProfileWindowDialog: vi.fn(),
    openFileDialog: vi.fn(),
    openFolderDialog: vi.fn(),
    openWorkspaceFileDialog: vi.fn(),
    addFolderToWorkspace: vi.fn(),
    saveWorkspaceAs: vi.fn(),
    duplicateWorkspace: vi.fn(),
    saveActiveFile: vi.fn(),
    saveAsActiveFile: vi.fn(),
    saveAllFiles: vi.fn(),
    shareWorkspacePath: vi.fn(),
    shareActiveFilePath: vi.fn(),
    shareWorkspaceSummary: vi.fn(),
    toggleAutoSave: vi.fn(),
    revertActiveFile: vi.fn(),
    closeActiveEditor: vi.fn(),
    closeFolder: vi.fn(),
    closeWindow: vi.fn(),
    exitApp: vi.fn(),
    openCommandPalette: vi.fn(),
    openQuickOpen: vi.fn(),
    selectSection: vi.fn(),
    openKeyboardShortcuts: vi.fn(),
    toggleExplorer: vi.fn(),
    toggleTerminal: vi.fn(),
    toggleAssistant: vi.fn(),
    focusExplorerSearch: vi.fn(),
    toggleZenMode: vi.fn(),
    toggleFullScreen: vi.fn(),
    zoomIn: vi.fn(),
    zoomOut: vi.fn(),
    zoomReset: vi.fn(),
    showProblems: vi.fn(),
    showOutput: vi.fn(),
    goBack: vi.fn(),
    goForward: vi.fn(),
    nextEditorTab: vi.fn(),
    previousEditorTab: vi.fn(),
    runMenuAction: vi.fn(),
    terminalMenuAction: vi.fn(),
    helpMenuAction: vi.fn(),
    reportStatus: vi.fn(),
  };
}

function makeKeyEvent(
  key: string,
  mods: { ctrlKey?: boolean; shiftKey?: boolean; altKey?: boolean; metaKey?: boolean } = {}
): KeyboardEvent {
  let prevented = false;
  return {
    key,
    ctrlKey: Boolean(mods.ctrlKey),
    shiftKey: Boolean(mods.shiftKey),
    altKey: Boolean(mods.altKey),
    metaKey: Boolean(mods.metaKey),
    get defaultPrevented() {
      return prevented;
    },
    preventDefault: () => {
      prevented = true;
    },
    target: null,
  } as unknown as KeyboardEvent;
}

describe('Run, Terminal & Help Menus + Subsystems', () => {
  beforeEach(() => {
    vi.stubGlobal('localStorage', createMemoryStorage());
    debugService.resetForTesting();
    terminalService.setStateSnapshot(0, []);
  });

  it('resolves F5 and F11 cleanly via when-clauses with zero shortcut conflicts', () => {
    const registry = new CommandRegistry(false);
    const executor = new CommandExecutor(registry);
    const handlers = makeHandlers();
    registerIdeCommands(registry, handlers);

    // Zero duplicate conflicts for F5 / F11 / Ctrl+Shift+P across Run, Terminal, Help & View
    const relevantConflicts = registry
      .detectConflicts(false)
      .filter((c) => c.commandIds.some((id) => /^(run|terminal|help|view)\./.test(id)));
    expect(relevantConflicts).toEqual([]);

    let ctx = makeCtx({ debugActive: false, debugPaused: false });
    const manager = new KeyboardShortcutManager(registry, executor, () => ctx);

    // F5 when idle -> run.startDebugging
    expect(manager.handleKeyDown(makeKeyEvent('F5'))).toBe(true);
    expect(handlers.runMenuAction).toHaveBeenLastCalledWith('run.startDebugging');

    // F11 when not paused -> view.fullScreen
    expect(manager.handleKeyDown(makeKeyEvent('F11'))).toBe(true);
    expect(handlers.toggleFullScreen).toHaveBeenCalledTimes(1);

    // Switch context to paused debugging session
    ctx = makeCtx({ debugActive: true, debugPaused: true });

    // F5 when paused -> run.continue (not startDebugging)
    expect(manager.handleKeyDown(makeKeyEvent('F5'))).toBe(true);
    expect(handlers.runMenuAction).toHaveBeenLastCalledWith('run.continue');

    // F11 when paused -> run.stepInto (not fullScreen)
    expect(manager.handleKeyDown(makeKeyEvent('F11'))).toBe(true);
    expect(handlers.runMenuAction).toHaveBeenLastCalledWith('run.stepInto');
    expect(handlers.toggleFullScreen).toHaveBeenCalledTimes(1);

    // F1 -> view.commandPalette
    expect(manager.handleKeyDown(makeKeyEvent('F1'))).toBe(true);
    expect(handlers.openCommandPalette).toHaveBeenCalledTimes(1);

    // Check shared menu command between Help and View
    const helpMenu = buildHelpMenu();
    const showAllNode = helpMenu.items.find((i) => i.type === 'command' && i.id === 'help.showAllCommands');
    expect(showAllNode).toMatchObject({ type: 'command', commandId: 'view.commandPalette', label: 'Show All Commands' });
    expect(buildRunMenu().items.length).toBeGreaterThanOrEqual(16);
    expect(buildTerminalMenu().items.length).toBeGreaterThanOrEqual(14);
  });

  it('builds Electron main Run/Terminal/Help menu templates with registerAccelerator: false and live enabled states', () => {
    const clicked: string[] = [];
    const idleRunMenu = buildRunMenuTemplate(
      { hasActiveEditor: false },
      { debugActive: false, debugPaused: false, hasLaunchJson: false, breakpointCount: 0 },
      (id: string) => clicked.push(id)
    );
    const byId = (items: any[]) => {
      const map = new Map<string, any>();
      for (const item of items) {
        if (item.id) map.set(item.id, item);
        if (Array.isArray(item.submenu)) {
          for (const sub of item.submenu) {
            if (sub.id) map.set(sub.id, sub);
          }
        }
      }
      return map;
    };

    const runIdleMap = byId(idleRunMenu.submenu);
    expect(runIdleMap.get('run.startDebugging')?.enabled).toBe(true);
    expect(runIdleMap.get('run.startDebugging')?.registerAccelerator).toBe(false);
    expect(runIdleMap.get('run.stopDebugging')?.enabled).toBe(false);
    expect(runIdleMap.get('run.restartDebugging')?.enabled).toBe(false);
    expect(runIdleMap.get('run.openConfigurations')?.enabled).toBe(false);
    expect(runIdleMap.get('run.stepOver')?.enabled).toBe(false);
    expect(runIdleMap.get('run.continue')?.enabled).toBe(false);
    expect(runIdleMap.get('run.toggleBreakpoint')?.enabled).toBe(false);
    expect(runIdleMap.get('run.removeAllBreakpoints')?.enabled).toBe(false);

    expect(
      isRunItemEnabled(
        { id: 'run.stepOver', requiresPaused: true },
        { hasActiveEditor: true },
        { debugActive: true, debugPaused: true }
      )
    ).toBe(true);

    const termIdleMenu = buildTerminalMenuTemplate(
      { hasActiveEditor: false },
      { terminalCount: 0, runningTaskCount: 0 },
      (id: string) => clicked.push(id)
    );
    const termIdleMap = byId(termIdleMenu.submenu);
    expect(termIdleMap.get('terminal.new')?.enabled).toBe(true);
    expect(termIdleMap.get('terminal.split')?.enabled).toBe(false);
    expect(termIdleMap.get('terminal.showRunningTasks')?.enabled).toBe(false);
    expect(termIdleMap.get('terminal.restartRunningTask')?.enabled).toBe(false);
    expect(termIdleMap.get('terminal.terminateTask')?.enabled).toBe(false);
    expect(
      isTerminalMenuItemEnabled(
        { id: 'terminal.split', requiresTerminal: true },
        { hasActiveEditor: true },
        { terminalCount: 2, runningTaskCount: 0 }
      )
    ).toBe(true);

    let devToolsToggled = false;
    const helpMenu = buildHelpMenuTemplate(
      (id: string) => clicked.push(id),
      () => {
        devToolsToggled = true;
      }
    );
    const helpMap = byId(helpMenu.submenu);
    expect(helpMap.get('help.showAllCommands')?.accelerator).toBe('CmdOrCtrl+Shift+P');
    helpMap.get('help.showAllCommands').click();
    expect(clicked).toContain('view.commandPalette');
    helpMap.get('help.toggleDevTools').click();
    expect(devToolsToggled).toBe(true);
  });

  it('parses workspace tasks, updates default build task, and matches tsc/eslint problem output', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'fg-tasks-'));
    try {
      fs.mkdirSync(path.join(tmpDir, '.forgemind'), { recursive: true });
      fs.writeFileSync(
        path.join(tmpDir, '.forgemind', 'tasks.json'),
        JSON.stringify({
          version: '2.0.0',
          tasks: [
            { label: 'compile', type: 'shell', command: 'tsc --noEmit', group: 'build' },
          ],
        }),
        'utf8'
      );
      fs.writeFileSync(
        path.join(tmpDir, 'package.json'),
        JSON.stringify({ name: 'demo', scripts: { build: 'vite build', lint: 'eslint .' } }),
        'utf8'
      );
      fs.writeFileSync(tmpDir, ''); // no-op safety check bypassed? remove invalid write
    } catch {
      // tmpDir is a directory
    }
    fs.writeFileSync(
      path.join(tmpDir, 'Makefile'),
      'all:\n\techo building\ntest:\n\techo testing\n',
      'utf8'
    );

    const tasks = taskService.parseTasksFromWorkspace(tmpDir);
    expect(tasks.some((t: any) => t.label === 'compile')).toBe(true);
    expect(tasks.some((t: any) => t.label === 'npm: build')).toBe(true);
    expect(tasks.some((t: any) => t.label === 'make: all')).toBe(true);

    taskService.setDefaultBuildTask(tmpDir, {
      label: 'npm: build',
      type: 'npm',
      command: 'npm',
      args: ['run', 'build'],
    });
    const refreshed = taskService.parseTasksFromWorkspace(tmpDir);
    const defaultBuild = refreshed.find((t: any) => t.isDefaultBuild);
    expect(defaultBuild?.label).toBe('npm: build');

    const problems = taskService.parseProblemMatcherOutput(
      'src/app.ts(14,3): error TS2304: Cannot find name \'foo\'.\nsrc/util.ts: line 8, col 2, Warning - Unexpected console (no-console)',
      tmpDir
    );
    expect(problems).toHaveLength(2);
    expect(problems[0]).toMatchObject({ relativePath: 'src/app.ts', line: 14, column: 3, severity: 'error', code: 'TS2304' });
    expect(problems[1]).toMatchObject({ relativePath: 'src/util.ts', line: 8, column: 2, severity: 'warning', source: 'eslint' });

    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('strictly redacts secrets from diagnostics bundles and builds valid zip archives', () => {
    const raw = {
      settings: {
        theme: 'dark',
        openaiApiKey: 'sk-1234567890abcdef123456',
        gemini_token: 'AIzaSyDummySecretValue1234567890',
        nested: { password: 'super-secret-password', authHeader: 'Bearer my-jwt-token' },
      },
      logs: ['Connected with Bearer secret-token-xyz', 'OpenAI key sk-abcdefghij123456 rejected'],
    };
    const redacted = diagnosticsService.redactDiagnosticsObject(raw);
    expect(redacted.settings.theme).toBe('dark');
    expect(redacted.settings.openaiApiKey).toBe('[REDACTED]');
    expect(redacted.settings.gemini_token).toBe('[REDACTED]');
    expect(redacted.settings.nested.password).toBe('[REDACTED]');
    expect(redacted.settings.nested.authHeader).toBe('[REDACTED]');
    expect(JSON.stringify(redacted)).not.toContain('sk-1234567890abcdef123456');
    expect(JSON.stringify(redacted)).not.toContain('AIzaSyDummySecretValue');
    expect(JSON.stringify(redacted)).not.toContain('secret-token-xyz');

    const zipBuf: Buffer = diagnosticsService.buildZipBuffer([
      { name: 'diagnostics.json', content: JSON.stringify(redacted) },
    ]);
    expect(zipBuf.subarray(0, 2).toString('utf8')).toBe('PK');
    expect(zipBuf.toString('utf8')).toContain('diagnostics.json');
  });

  it('dispatches Terminal, Help, and Run renderer actions accurately', async () => {
    const dispatched: TerminalControlAction[] = [];
    const unsub = terminalService.subscribe((a) => dispatched.push(a));

    expect(getRunnerCommandForFile('C:/proj/app.js')).toBe('node "C:/proj/app.js"');
    expect(getRunnerCommandForFile('C:/proj/app.ts')).toBe('npx tsx "C:/proj/app.ts"');
    expect(getRunnerCommandForFile('C:/proj/app.py')).toBe('python "C:/proj/app.py"');

    const openWindowSpy = vi.fn(async () => {});
    const deps = {
      getActiveFilePath: () => 'C:/proj/app.ts',
      getSelectedOrCurrentLineText: () => 'npm test',
      showQuickPick: vi.fn(async (_t, opts) => opts[0] || null),
      listWorkspaceTasks: vi.fn(async () => [
        { id: 'build', label: 'build', type: 'shell', command: 'npm run build', args: [], isDefaultBuild: true, source: 'tasks.json' as const },
      ]),
      openTasksJson: vi.fn(async () => {}),
      setDefaultBuildTask: vi.fn(async () => {}),
      openNewTerminalWindow: openWindowSpy,
      revealTerminalPanel: vi.fn(),
      reportStatus: vi.fn(),
    };

    await runTerminalAction('terminal.new', deps);
    await runTerminalAction('terminal.runActiveFile', deps);
    await runTerminalAction('terminal.runSelectedText', deps);
    await runTerminalAction('terminal.runBuildTask', deps);
    await runTerminalAction('terminal.newWindow', deps);
    unsub();

    expect(dispatched.map((d) => d.type)).toEqual(['new', 'runText', 'runText', 'runTask']);
    expect(openWindowSpy).toHaveBeenCalledTimes(1);

    // Help actions
    const openWelcomeTab = vi.fn();
    const openPlaygroundTab = vi.fn();
    const openWalkthrough = vi.fn();
    await runHelpAction('help.welcome', {
      openWelcomeTab,
      openPlaygroundTab,
      openWalkthrough,
      showQuickPick: vi.fn(async (_t, opts) => opts[1] || null),
      openFeedbackForm: vi.fn(),
      downloadDiagnostics: vi.fn(async () => {}),
      openLicenseTab: vi.fn(async () => {}),
      toggleDevTools: vi.fn(async () => {}),
      openProcessExplorer: vi.fn(async () => {}),
      checkForUpdates: vi.fn(async () => {}),
      openAboutModal: vi.fn(),
    });
    expect(openWelcomeTab).toHaveBeenCalledTimes(1);
  });

  it('executes a real Node.js debug session with breakpoints, variable inspection, stepping, and evaluation', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'fg-dbg-'));
    const scriptPath = path.join(tmpDir, 'sample.js');
    fs.writeFileSync(
      scriptPath,
      [
        'let x = 10;',
        'let y = 32;',
        'let sum = x + y;',
        'console.log("RESULT=" + sum);',
      ].join('\n'),
      'utf8'
    );

    const events: Array<{ event: string; body: any }> = [];
    const manager = new debugMainService.DebugSessionManager((channel: string, payload: any) => {
      if (channel === 'debug:event') events.push(payload);
    });

    const waitForEvent = (eventName: string, timeoutMs = 6000) =>
      new Promise<any>((resolve, reject) => {
        const started = Date.now();
        const check = () => {
          const hit = events.find((e) => e.event === eventName);
          if (hit) return resolve(hit);
          if (Date.now() - started > timeoutMs) {
            return reject(new Error(`Timed out waiting for debug event: ${eventName}`));
          }
          setTimeout(check, 30);
        };
        check();
      });

    await manager.startSession({
      workspaceFolder: tmpDir,
      filePath: scriptPath,
      noDebug: false,
      breakpoints: [
        { id: 'bp-1', filePath: scriptPath, relativePath: 'sample.js', line: 3, kind: 'line', enabled: true, verified: true },
      ],
    });

    const stopped = await waitForEvent('stopped');
    expect(stopped.body.frames[0].line).toBe(3);

    const evalRes = await manager.evaluate('x + y', 0);
    expect(evalRes).toEqual({ result: '42', isError: false });

    const prevCount = events.filter((e) => e.event === 'stopped').length;
    await manager.stepOver();
    await new Promise<void>((resolve) => {
      const checkStep = () => {
        if (events.filter((e) => e.event === 'stopped').length > prevCount) return resolve();
        setTimeout(checkStep, 20);
      };
      checkStep();
    });
    await manager.continue();

    const terminated = await waitForEvent('terminated');
    expect(terminated).toBeDefined();

    // Also verify Remove All Breakpoints confirmation guard in runActions
    debugService.toggleBreakpoint(scriptPath, 'sample.js', 1);
    debugService.toggleBreakpoint(scriptPath, 'sample.js', 2);
    const confirmFn = vi.fn(async () => false);
    const removed = await runDebugAction('run.removeAllBreakpoints', {
      saveDirtyFilesIfConfigured: async () => {},
      getActiveLocation: () => null,
      getLaunchConfigurations: async () => ({ exists: false, filePath: '', configurations: [] }),
      addLaunchConfiguration: async () => ({ filePath: '' }),
      openFileInEditor: async () => {},
      startDebugSession: async () => {},
      stopDebugSession: async () => {},
      restartDebugSession: async () => {},
      syncBreakpointsToAdapter: async () => {},
      stepContinue: async () => {},
      stepOver: async () => {},
      stepInto: async () => {},
      stepOut: async () => {},
      showQuickPick: async () => null,
      showInputPrompt: async () => null,
      confirmAction: confirmFn,
      openDebuggerExtensions: () => {},
      revealRunSidebar: () => {},
      revealDebugConsole: () => {},
      reportStatus: () => {},
    });
    expect(confirmFn).toHaveBeenCalledTimes(1);
    expect(removed).toBe(false);
    expect(debugService.getBreakpoints()).toHaveLength(2);

    fs.rmSync(tmpDir, { recursive: true, force: true });
  }, 12000);
});
