import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Terminal as XTerm } from '@xterm/xterm';
import { FitAddon } from '@xterm/addon-fit';
import { WebLinksAddon } from '@xterm/addon-web-links';
import { SearchAddon } from '@xterm/addon-search';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  ChevronDown,
  Columns2,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Trash2,
  X,
  XCircle,
} from 'lucide-react';
import { getBridge } from '../../services/desktopBridge';
import {
  terminalService,
  type RunningTaskInfo,
  type WorkspaceTaskSpec,
} from '../../core/services/TerminalService';
import { engineClient } from '../../services/engineClient';
import type { DebugConsoleEntry } from '../../core/services/DebugService';
import type { DiagnosticItem } from '../../types/forgemind';
import { getXtermThemeColors } from '../../styles/themeRuntime';

interface TerminalSessionTab {
  id: string;
  label: string;
  shell: string;
  isTask?: boolean;
  taskStatus?: 'running' | 'completed' | 'failed';
  taskSpec?: WorkspaceTaskSpec;
}

interface TerminalGroup {
  id: string;
  paneIds: string[];
}

interface ShellProfileItem {
  id: string;
  label: string;
}

interface TerminalPanelProps {
  workspacePath: string;
  defaultShell: string;
  isDesktop: boolean;
  outputLogs: string[];
  diagnostics: DiagnosticItem[];
  debugConsoleEntries?: DebugConsoleEntry[];
  onEvaluateDebugExpression?: (expr: string) => Promise<{ result: string; isError: boolean }>;
  onClearDebugConsole?: () => void;
  onAddProblemDiagnostics?: (items: DiagnosticItem[]) => void;
  requestedTab?: { tab: 'terminal' | 'problems' | 'output' | 'debug-console'; seq: number } | null;
  onRefreshDiagnostics?: () => void;
  onOpenDiagnostic?: (item: DiagnosticItem) => void;
  onClosePanel?: () => void;
  fullHeight?: boolean;
  detachedOnly?: boolean;
}

interface TerminalEntryRecord {
  term: XTerm;
  fit: FitAddon;
  search: SearchAddon;
}

const DEFAULT_SHELL_PROFILES: ShellProfileItem[] = [
  { id: 'powershell', label: 'PowerShell' },
  { id: 'cmd', label: 'Command Prompt (cmd)' },
];

export const TerminalPanel: React.FC<TerminalPanelProps> = ({
  workspacePath,
  defaultShell,
  isDesktop,
  outputLogs,
  diagnostics,
  debugConsoleEntries = [],
  onEvaluateDebugExpression,
  onClearDebugConsole,
  onAddProblemDiagnostics,
  requestedTab,
  onRefreshDiagnostics,
  onOpenDiagnostic,
  onClosePanel,
  detachedOnly = false,
}) => {
  const [activeBottomTab, setActiveBottomTab] = useState<
    'terminal' | 'problems' | 'output' | 'debug-console'
  >('terminal');
  const [sessions, setSessions] = useState<TerminalSessionTab[]>([]);
  const [groups, setGroups] = useState<TerminalGroup[]>([]);
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null);
  const [shellProfiles, setShellProfiles] = useState<ShellProfileItem[]>(DEFAULT_SHELL_PROFILES);
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const [editingSessionId, setEditingSessionId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [debugReplInput, setDebugReplInput] = useState('');

  const paneContainersRef = useRef<Map<string, HTMLDivElement>>(new Map());
  const paneObserversRef = useRef<Map<string, ResizeObserver>>(new Map());
  const termsRef = useRef<Map<string, TerminalEntryRecord>>(new Map());
  const workspaceRef = useRef(workspacePath);
  workspaceRef.current = workspacePath;
  const sessionsRef = useRef(sessions);
  sessionsRef.current = sessions;
  const groupsRef = useRef(groups);
  groupsRef.current = groups;
  const activeSessionIdRef = useRef(activeSessionId);
  activeSessionIdRef.current = activeSessionId;
  const defaultShellRef = useRef(defaultShell);
  defaultShellRef.current = defaultShell;
  const searchInputRef = useRef<HTMLInputElement>(null);
  const bridge = getBridge();

  useEffect(() => {
    void bridge.terminal
      .listProfiles?.()
      .then((list) => {
        if (Array.isArray(list) && list.length > 0) setShellProfiles(list);
      })
      .catch(() => {});
  }, [bridge]);

  useEffect(() => {
    if (requestedTab) {
      setActiveBottomTab(requestedTab.tab);
    }
  }, [requestedTab]);

  // Publish live terminal + task counts to TerminalService -> Electron menu + CommandRegistry
  useEffect(() => {
    const taskList: RunningTaskInfo[] = sessions
      .filter((s) => s.isTask)
      .map((s) => ({
        id: s.id,
        taskId: s.taskSpec?.id ?? null,
        label: s.label,
        command: s.taskSpec
          ? [s.taskSpec.command, ...(s.taskSpec.args || [])].join(' ')
          : s.label,
        cwd: workspacePath,
        status: s.taskStatus || 'running',
        exitCode: null,
        pid: null,
        startedAt: Date.now(),
      }));
    terminalService.setStateSnapshot(sessions.length, taskList);
  }, [sessions, workspacePath]);

  const activeGroup = useMemo(() => {
    if (!activeSessionId) return groups[0] || null;
    return groups.find((g) => g.paneIds.includes(activeSessionId)) ?? groups[0] ?? null;
  }, [activeSessionId, groups]);

  const spawnSession = useCallback(
    async (
      shell: string,
      opts?: { splitFromActive?: boolean; task?: WorkspaceTaskSpec }
    ) => {
      const task = opts?.task;
      const created = task
        ? await bridge.terminal.create(task.cwd || workspaceRef.current, shell, {
            isTask: true,
            taskId: task.id,
            taskLabel: task.label,
            command: task.command,
            args: task.args,
            problemMatcher: task.problemMatcher,
          })
        : await bridge.terminal.create(workspaceRef.current, shell);

      const newTab: TerminalSessionTab = {
        id: created.id,
        label: task ? `Task: ${task.label}` : shell,
        shell,
        isTask: Boolean(task),
        taskStatus: task ? 'running' : undefined,
        taskSpec: task,
      };

      setSessions((prev) => [...prev, newTab]);
      setGroups((prev) => {
        if (opts?.splitFromActive && activeSessionIdRef.current) {
          const targetIdx = prev.findIndex((g) =>
            g.paneIds.includes(activeSessionIdRef.current!)
          );
          if (targetIdx >= 0) {
            const copy = [...prev];
            copy[targetIdx] = {
              ...copy[targetIdx],
              paneIds: [...copy[targetIdx].paneIds, created.id],
            };
            return copy;
          }
        }
        return [...prev, { id: `grp-${created.id}`, paneIds: [created.id] }];
      });
      setActiveSessionId(created.id);
      return created.id;
    },
    [bridge]
  );

  const closeSession = useCallback(
    async (id: string) => {
      await bridge.terminal.kill(id);
      paneObserversRef.current.get(id)?.disconnect();
      paneObserversRef.current.delete(id);
      const entry = termsRef.current.get(id);
      entry?.term.dispose();
      termsRef.current.delete(id);
      paneContainersRef.current.delete(id);

      setSessions((prev) => {
        const next = prev.filter((s) => s.id !== id);
        if (activeSessionIdRef.current === id) {
          setActiveSessionId(next[0]?.id ?? null);
        }
        return next;
      });
      setGroups((prev) =>
        prev
          .map((g) => ({ ...g, paneIds: g.paneIds.filter((pid) => pid !== id) }))
          .filter((g) => g.paneIds.length > 0)
      );
    },
    [bridge]
  );

  const ensureTermInstance = useCallback(
    (id: string): TerminalEntryRecord => {
      const existing = termsRef.current.get(id);
      if (existing) return existing;

      const term = new XTerm({
        cursorBlink: true,
        fontFamily: '"SF Mono", ui-monospace, Menlo, "JetBrains Mono", monospace',
        fontSize: 12.5,
        lineHeight: 1.45,
        theme: getXtermThemeColors(),
      });
      const fit = new FitAddon();
      const search = new SearchAddon();
      const webLinks = new WebLinksAddon((_event, uri) => {
        if (/^https?:\/\//i.test(uri)) {
          void bridge.window?.openExternal?.(uri);
        }
      });
      term.loadAddon(fit);
      term.loadAddon(search);
      term.loadAddon(webLinks);

      // Ctrl+C copies selection when present else passes SIGINT (\x03); Ctrl+V pastes; IDE chords pass through
      term.attachCustomKeyEventHandler((e) => {
        if (e.type !== 'keydown') return true;
        const ctrl = e.ctrlKey || e.metaKey;
        const low = e.key.toLowerCase();

        if (ctrl && !e.shiftKey && !e.altKey && low === 'f') {
          e.preventDefault();
          setSearchOpen(true);
          setTimeout(() => searchInputRef.current?.focus(), 10);
          return false;
        }
        if (ctrl && !e.shiftKey && !e.altKey && low === 'c' && term.hasSelection()) {
          const selected = term.getSelection();
          if (selected && typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
            void navigator.clipboard.writeText(selected).catch(() => {});
          }
          term.clearSelection();
          return false;
        }
        if (ctrl && !e.shiftKey && !e.altKey && low === 'v') {
          if (typeof navigator !== 'undefined' && navigator.clipboard?.readText) {
            void navigator.clipboard
              .readText()
              .then((text) => {
                if (text) bridge.terminal.write(id, text);
              })
              .catch(() => {});
          }
          return false;
        }
        if (
          e.key === 'F5' ||
          e.key === 'F10' ||
          e.key === 'F11' ||
          (ctrl && e.shiftKey && (low === 'p' || low === 'f' || low === 'h' || low === 'a' || low === 'b' || e.key === '`')) ||
          (ctrl && !e.shiftKey && !e.altKey && (low === 'p' || low === 'b' || e.key === '`'))
        ) {
          return false;
        }
        return true;
      });

      if (isDesktop) {
        term.onData((data) => {
          bridge.terminal.write(id, data);
        });
      } else {
        let lineBuf = '';
        let busy = false;
        const prompt = () => term.write('\r\n\x1b[38;2;212;255;36mforgemind>\x1b[0m ');
        term.writeln('\x1b[38;2;120;169;242mFORGEMIND integrated runner shell\x1b[0m');
        term.write('\x1b[38;2;212;255;36mforgemind>\x1b[0m ');
        term.onData((data) => {
          if (busy) return;
          if (data === '\r') {
            const cmdLine = lineBuf.trim();
            lineBuf = '';
            term.write('\r\n');
            if (!cmdLine) {
              term.write('\x1b[38;2;212;255;36mforgemind>\x1b[0m ');
              return;
            }
            if (cmdLine === 'clear' || cmdLine === 'cls') {
              term.clear();
              term.write('\x1b[38;2;212;255;36mforgemind>\x1b[0m ');
              return;
            }
            const parts =
              cmdLine.match(/"[^"]+"|'[^']+'|\S+/g)?.map((s) => s.replace(/^['"]|['"]$/g, '')) ??
              [];
            const [cmd, ...args] = parts;
            busy = true;
            engineClient
              .runWorkspace({ workspace_root: workspaceRef.current, command: cmd, args })
              .then((res) => {
                if (res.stdout) term.write(res.stdout.replace(/\r?\n/g, '\r\n'));
                if (res.stderr) term.write(`\x1b[33m${res.stderr.replace(/\r?\n/g, '\r\n')}\x1b[0m`);
              })
              .catch((err) => {
                term.writeln(`\x1b[31m${err instanceof Error ? err.message : 'Execution failed'}\x1b[0m`);
              })
              .finally(() => {
                busy = false;
                prompt();
              });
          } else if (data === '\u007f' || data === '\b') {
            if (lineBuf.length > 0) {
              lineBuf = lineBuf.slice(0, -1);
              term.write('\b \b');
            }
          } else if (data >= ' ' && data !== '\u007f') {
            lineBuf += data;
            term.write(data);
          }
        });
      }

      const record: TerminalEntryRecord = { term, fit, search };
      termsRef.current.set(id, record);
      return record;
    },
    [bridge, isDesktop]
  );

  const attachPaneDom = useCallback(
    (id: string, host: HTMLDivElement | null) => {
      if (!host) return;
      const prevHost = paneContainersRef.current.get(id);
      if (prevHost === host && host.childElementCount > 0) return;

      paneContainersRef.current.set(id, host);
      paneObserversRef.current.get(id)?.disconnect();

      const rec = ensureTermInstance(id);
      host.innerHTML = '';
      rec.term.open(host);
      try {
        rec.fit.fit();
        void bridge.terminal.resize?.(id, rec.term.cols, rec.term.rows);
      } catch {
        // ignore initial size errors before layout settles
      }

      const obs = new ResizeObserver(() => {
        try {
          rec.fit.fit();
          void bridge.terminal.resize?.(id, rec.term.cols, rec.term.rows);
        } catch {
          // ignore
        }
      });
      obs.observe(host);
      paneObserversRef.current.set(id, obs);
    },
    [bridge, ensureTermInstance]
  );

  useEffect(() => {
    return terminalService.subscribe((action) => {
      const activeId = activeSessionIdRef.current;
      const list = sessionsRef.current;

      if (action.type === 'new') {
        setActiveBottomTab('terminal');
        void spawnSession(action.shell ?? defaultShellRef.current);
      } else if (action.type === 'split') {
        setActiveBottomTab('terminal');
        void spawnSession(action.shell ?? defaultShellRef.current, { splitFromActive: true });
      } else if (action.type === 'newWindow') {
        void bridge.terminal.openWindow?.();
      } else if (action.type === 'setProfile') {
        setActiveBottomTab('terminal');
        void spawnSession(action.shell);
      } else if (action.type === 'runTask') {
        setActiveBottomTab('terminal');
        void spawnSession(defaultShellRef.current, { task: action.task });
      } else if (action.type === 'reveal') {
        setActiveBottomTab('terminal');
        setActiveSessionId(action.id);
        termsRef.current.get(action.id)?.term.focus();
      } else if (action.type === 'restartTask') {
        const target = list.find((s) => s.id === action.runningTaskId);
        if (target?.taskSpec) {
          const spec = target.taskSpec;
          void closeSession(target.id).then(() => {
            void spawnSession(defaultShellRef.current, { task: spec });
          });
        }
      } else if (action.type === 'terminateTask') {
        void closeSession(action.runningTaskId);
      } else if (action.type === 'kill') {
        const targetId = action.id || activeId;
        if (targetId) void closeSession(targetId);
      } else if (action.type === 'clear') {
        const targetId = action.id || activeId;
        if (targetId) termsRef.current.get(targetId)?.term.clear();
      } else if (action.type === 'focus') {
        setActiveBottomTab('terminal');
        if (activeId) termsRef.current.get(activeId)?.term.focus();
      } else if (action.type === 'rename' && (action.id || activeId)) {
        const targetId = action.id || activeId!;
        setSessions((prev) =>
          prev.map((s) => (s.id === targetId ? { ...s, label: action.name } : s))
        );
      } else if (action.type === 'switchNext' && list.length > 1 && activeId) {
        const idx = list.findIndex((s) => s.id === activeId);
        const next = list[(idx + 1) % list.length];
        if (next) setActiveSessionId(next.id);
      } else if (action.type === 'runText') {
        setActiveBottomTab('terminal');
        const ensureAndRun = async () => {
          const id = activeId || (await spawnSession(defaultShellRef.current));
          if (bridge.isDesktop) {
            await bridge.terminal.write(id, `${action.text}\r`);
          } else {
            termsRef.current.get(id)?.term.writeln(action.text);
          }
          termsRef.current.get(id)?.term.focus();
        };
        void ensureAndRun();
      }
    });
  }, [bridge, closeSession, spawnSession]);

  useEffect(() => {
    if (sessions.length === 0) {
      void spawnSession(defaultShell);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [workspacePath]);

  useEffect(() => {
    const unsubData = bridge.terminal.onData(({ id, data }) => {
      termsRef.current.get(id)?.term.write(data);
    });
    const unsubExit = bridge.terminal.onExit(({ id, code }) => {
      termsRef.current.get(id)?.term.write('\r\n\x1b[33m[session terminated]\x1b[0m\r\n');
      setSessions((prev) =>
        prev.map((s) =>
          s.id === id && s.isTask
            ? { ...s, taskStatus: code === 0 ? 'completed' : 'failed' }
            : s
        )
      );
    });
    const unsubProblems = bridge.terminal.onTaskProblems?.((payload) => {
      if (payload?.problems?.length && onAddProblemDiagnostics) {
        const mapped: DiagnosticItem[] = payload.problems.map((p, idx) => ({
          id: `task-prob-${Date.now()}-${idx}`,
          file: p.filePath,
          filePath: p.filePath,
          relativePath: p.relativePath,
          line: p.line,
          column: p.column,
          severity: p.severity === 'error' ? 'error' : 'warning',
          code: p.code,
          message: p.message,
          source: (p.source === 'eslint' || p.source === 'tsc' || p.source === 'json' || p.source === 'syntax' ? p.source : 'tsc') as DiagnosticItem['source'],
        }));
        onAddProblemDiagnostics(mapped);
      }
    });

    return () => {
      unsubData();
      unsubExit();
      unsubProblems?.();
    };
  }, [bridge, onAddProblemDiagnostics]);

  const runSearchNext = (dir: 'next' | 'prev') => {
    if (!activeSessionId || !searchQuery) return;
    const rec = termsRef.current.get(activeSessionId);
    if (!rec) return;
    if (dir === 'next') rec.search.findNext(searchQuery);
    else rec.search.findPrevious(searchQuery);
  };

  const handleDebugReplSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const expr = debugReplInput.trim();
    if (!expr || !onEvaluateDebugExpression) return;
    setDebugReplInput('');
    await onEvaluateDebugExpression(expr);
  };

  return (
    <div data-focus-zone="terminal" className="lg-panel-solid flex h-full flex-col overflow-hidden">
      <div className="flex h-10 shrink-0 items-center justify-between gap-2 border-b border-[var(--glass-border-subtle)] px-3 select-none">
        {!detachedOnly ? (
          <div className="flex items-center gap-1.5">
            {(
              [
                { id: 'problems', label: 'Problems', count: diagnostics.length },
                { id: 'output', label: 'Output', count: outputLogs.length },
                { id: 'debug-console', label: 'Debug console', count: debugConsoleEntries.length },
                { id: 'terminal', label: 'Terminal', count: sessions.length },
              ] as const
            ).map((tab) => {
              const active = activeBottomTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveBottomTab(tab.id)}
                  className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[12px] font-medium transition-colors ${
                    active
                      ? 'bg-[var(--surface-tab-active)] text-[var(--text-1)]'
                      : 'text-[var(--text-2)] hover:bg-[var(--surface-subtle)] hover:text-[var(--text-1)]'
                  }`}
                >
                  <span>{tab.label}</span>
                  <span
                    className={`inline-flex min-w-[18px] items-center justify-center rounded-full px-1.5 py-0.2 font-mono text-[10.5px] font-bold ${
                      active
                        ? 'bg-[var(--lime)] text-[var(--on-lime)]'
                        : 'bg-[var(--surface-secondary)] text-[var(--text-2)]'
                    }`}
                  >
                    {tab.count}
                  </span>
                </button>
              );
            })}
          </div>
        ) : (
          <div className="text-[12.5px] font-semibold text-[var(--text-1)]">
            FORGEMIND standalone terminal
          </div>
        )}

        <div className="flex items-center gap-1">
          {activeBottomTab === 'problems' && onRefreshDiagnostics && (
            <button
              type="button"
              aria-label="Refresh workspace diagnostics"
              title="Run workspace diagnostics (tsc + JSON)"
              onClick={onRefreshDiagnostics}
              className="rounded-full p-1.5 text-[var(--text-2)] hover:bg-[var(--surface-hover)] hover:text-[var(--text-1)]"
            >
              <RefreshCw className="h-3.5 w-3.5" />
            </button>
          )}

          {activeBottomTab === 'debug-console' && onClearDebugConsole && (
            <button
              type="button"
              aria-label="Clear debug console"
              title="Clear debug console"
              onClick={onClearDebugConsole}
              className="rounded-full p-1.5 text-[var(--text-2)] hover:bg-[var(--surface-hover)] hover:text-[var(--text-1)]"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          )}

          {activeBottomTab === 'terminal' && (
            <>
              {groups.map((grp, grpIdx) => {
                const isGrpActive = activeGroup?.id === grp.id;
                const firstPane = sessions.find((s) => s.id === grp.paneIds[0]);
                if (!firstPane) return null;
                return (
                  <div
                    key={grp.id}
                    className={`flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11.5px] ${
                      isGrpActive
                        ? 'bg-[var(--cobalt-soft)] text-[var(--cobalt-text)]'
                        : 'text-[var(--text-2)] hover:bg-[var(--surface-subtle)]'
                    }`}
                  >
                    {editingSessionId === firstPane.id ? (
                      <input
                        autoFocus
                        value={renameDraft}
                        onChange={(e) => setRenameDraft(e.target.value)}
                        onBlur={() => {
                          if (renameDraft.trim()) {
                            setSessions((prev) =>
                              prev.map((s) =>
                                s.id === firstPane.id ? { ...s, label: renameDraft.trim() } : s
                              )
                            );
                          }
                          setEditingSessionId(null);
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
                          if (e.key === 'Escape') setEditingSessionId(null);
                        }}
                        className="w-24 rounded-full bg-[var(--bg-deep)] px-2 text-[11px] text-[var(--text-1)] outline-none"
                      />
                    ) : (
                      <button
                        type="button"
                        onClick={() => setActiveSessionId(grp.paneIds[0])}
                        onDoubleClick={() => {
                          setEditingSessionId(firstPane.id);
                          setRenameDraft(firstPane.label);
                        }}
                        className="flex items-center gap-1.5"
                        title="Click to switch, double-click to rename"
                      >
                        {firstPane.isTask && (
                          <span
                            className={`inline-block h-1.5 w-1.5 rounded-full ${
                              firstPane.taskStatus === 'running'
                                ? 'animate-pulse bg-[var(--lime)]'
                                : firstPane.taskStatus === 'completed'
                                  ? 'bg-[var(--lime-dim)]'
                                  : 'bg-[var(--cobalt-text)]'
                            }`}
                          />
                        )}
                        <span>
                          {grp.paneIds.length > 1
                            ? `${firstPane.label} (${grp.paneIds.length} split)`
                            : `${firstPane.label}${groups.length > 1 ? ` #${grpIdx + 1}` : ''}`}
                        </span>
                      </button>
                    )}
                    {sessions.length > 1 && grp.paneIds.length === 1 && (
                      <button
                        type="button"
                        aria-label={`Close ${firstPane.label} session`}
                        onClick={() => void closeSession(firstPane.id)}
                        title="Close session"
                        className="rounded-full text-[var(--text-3)] hover:text-[var(--text-1)]"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    )}
                  </div>
                );
              })}

              <button
                type="button"
                aria-label="Find in terminal"
                title="Find in terminal (Ctrl+F)"
                onClick={() => {
                  setSearchOpen((prev) => !prev);
                  setTimeout(() => searchInputRef.current?.focus(), 10);
                }}
                className={`rounded-full p-1.5 hover:bg-[var(--surface-hover)] ${
                  searchOpen ? 'text-[var(--cobalt-text)]' : 'text-[var(--text-2)] hover:text-[var(--text-1)]'
                }`}
              >
                <Search className="h-3.5 w-3.5" />
              </button>

              <div className="relative flex items-center">
                <button
                  type="button"
                  aria-label="New terminal"
                  title="New terminal"
                  onClick={() => void spawnSession(defaultShell)}
                  className="rounded-l-full p-1.5 text-[var(--text-2)] hover:bg-[var(--surface-hover)] hover:text-[var(--text-1)]"
                >
                  <Plus className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  aria-label="Select shell profile"
                  title="Select shell profile"
                  onClick={() => setProfileMenuOpen((v) => !v)}
                  className="rounded-r-full px-1 py-1.5 text-[var(--text-2)] hover:bg-[var(--surface-hover)] hover:text-[var(--text-1)]"
                >
                  <ChevronDown className="h-3 w-3" />
                </button>
                {profileMenuOpen && (
                  <div className="lg-glass-3 lg-overlay-enter absolute top-full right-0 z-50 mt-1.5 min-w-[185px] rounded-[16px] p-1.5">
                    {shellProfiles.map((prof) => (
                      <button
                        key={prof.id}
                        type="button"
                        onClick={() => {
                          setProfileMenuOpen(false);
                          void spawnSession(prof.id);
                        }}
                        className="block w-full rounded-full px-3 py-1.5 text-left text-[12.5px] font-medium text-[var(--text-1)] hover:bg-[var(--surface-hover)]"
                      >
                        {prof.label}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <button
                type="button"
                aria-label="Split terminal"
                title="Split terminal (Ctrl+Shift+5)"
                disabled={sessions.length === 0}
                onClick={() => void spawnSession(defaultShell, { splitFromActive: true })}
                className="rounded-full p-1.5 text-[var(--text-2)] hover:bg-[var(--surface-hover)] hover:text-[var(--text-1)] disabled:opacity-35"
              >
                <Columns2 className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                aria-label="Kill active terminal"
                title="Kill active terminal"
                disabled={!activeSessionId}
                onClick={() => {
                  if (activeSessionId) void closeSession(activeSessionId);
                }}
                className="rounded-full p-1.5 text-[var(--text-2)] hover:bg-[var(--surface-hover)] hover:text-[var(--text-1)] disabled:opacity-35"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                aria-label="Interrupt terminal command"
                title="Interrupt (Ctrl+C)"
                onClick={() => {
                  if (activeSessionId) bridge.terminal.write(activeSessionId, '\x03');
                }}
                className="rounded-full p-1.5 text-[var(--text-2)] hover:bg-[var(--surface-hover)] hover:text-[var(--text-1)]"
              >
                <RotateCcw className="h-3 w-3" />
              </button>
            </>
          )}

          {onClosePanel && !detachedOnly && (
            <button
              type="button"
              aria-label="Close bottom panel"
              onClick={onClosePanel}
              title="Close panel"
              className="rounded-full p-1.5 text-[var(--text-2)] hover:bg-[var(--surface-hover)] hover:text-[var(--text-1)]"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>

      {activeBottomTab === 'terminal' && searchOpen && (
        <div className="flex shrink-0 items-center gap-2 border-b border-[var(--glass-border-subtle)] bg-[var(--surface-subtle)] px-3 py-1.5">
          <Search className="h-3.5 w-3.5 text-[var(--text-2)]" />
          <input
            ref={searchInputRef}
            type="text"
            value={searchQuery}
            onChange={(e) => {
              setSearchQuery(e.target.value);
              if (activeSessionId && e.target.value) {
                termsRef.current.get(activeSessionId)?.search.findNext(e.target.value);
              }
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') runSearchNext(e.shiftKey ? 'prev' : 'next');
              if (e.key === 'Escape') setSearchOpen(false);
            }}
            placeholder="Find in terminal..."
            className="w-60 rounded-full border border-[var(--glass-border)] bg-[var(--bg-deep)] px-3 py-1 text-[12px] text-[var(--text-1)] placeholder:text-[var(--text-3)] outline-none focus:border-[var(--cobalt-text)]"
          />
          <button
            type="button"
            aria-label="Previous terminal search match"
            onClick={() => runSearchNext('prev')}
            className="rounded-full p-1 text-[var(--text-2)] hover:bg-[var(--surface-hover)] hover:text-[var(--text-1)]"
            title="Previous match"
          >
            <ArrowUp className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            aria-label="Next terminal search match"
            onClick={() => runSearchNext('next')}
            className="rounded-full p-1 text-[var(--text-2)] hover:bg-[var(--surface-hover)] hover:text-[var(--text-1)]"
            title="Next match"
          >
            <ArrowDown className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            aria-label="Close terminal search"
            onClick={() => setSearchOpen(false)}
            className="ml-auto rounded-full p-1 text-[var(--text-2)] hover:bg-[var(--surface-hover)] hover:text-[var(--text-1)]"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {activeBottomTab === 'terminal' ? (
        <div className="flex min-h-0 flex-1 divide-x divide-[var(--glass-border-subtle)] overflow-hidden bg-[var(--surface-terminal)]">
          {activeGroup ? (
            activeGroup.paneIds.map((paneId) => {
              const paneMeta = sessions.find((s) => s.id === paneId);
              const isPaneActive = activeSessionId === paneId;
              return (
                <div
                  key={paneId}
                  onMouseDown={() => setActiveSessionId(paneId)}
                  className={`flex min-w-0 flex-1 flex-col ${
                    activeGroup.paneIds.length > 1 && isPaneActive ? 'ring-1 ring-inset ring-[var(--cobalt)]' : ''
                  }`}
                >
                  {activeGroup.paneIds.length > 1 && paneMeta && (
                    <div className="flex h-6 shrink-0 items-center justify-between border-b border-[var(--glass-border-subtle)] bg-[var(--surface-subtle)] px-3 text-[11px] text-[var(--text-2)]">
                      <span>{paneMeta.label}</span>
                      <button
                        type="button"
                        aria-label="Close split pane"
                        onClick={(e) => {
                          e.stopPropagation();
                          void closeSession(paneId);
                        }}
                        className="rounded-full hover:text-[var(--text-1)]"
                        title="Close split pane"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </div>
                  )}
                  <div
                    ref={(el) => attachPaneDom(paneId, el)}
                    className="min-h-0 flex-1 overflow-hidden"
                  />
                </div>
              );
            })
          ) : (
            <div className="flex flex-1 items-center justify-center text-[12.5px] text-[var(--text-3)]">
              <span>No active terminal session. Click + to open one.</span>
            </div>
          )}
        </div>
      ) : activeBottomTab === 'problems' ? (
        <div className="min-h-0 flex-1 overflow-y-auto bg-[var(--surface-terminal)] p-2 text-[12px]">
          {diagnostics.length === 0 ? (
            <div className="px-3 py-2 text-[var(--text-3)]">No problems detected in the workspace.</div>
          ) : (
            diagnostics.map((d) => (
              <button
                key={d.id}
                type="button"
                onClick={() => onOpenDiagnostic?.(d)}
                className="flex w-full items-center gap-2 rounded-full px-3 py-1.5 text-left hover:bg-[var(--surface-subtle)]"
              >
                {d.severity === 'error' ? (
                  <XCircle className="h-3.5 w-3.5 shrink-0 text-[var(--lime)]" />
                ) : (
                  <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-[var(--cobalt-text)]" />
                )}
                <span className="truncate text-[var(--text-1)]">{d.message}</span>
                <span className="shrink-0 font-mono text-[11px] text-[var(--text-3)]">
                  {d.relativePath}:{d.line}:{d.column} [{d.code}]
                </span>
              </button>
            ))
          )}
        </div>
      ) : activeBottomTab === 'debug-console' ? (
        <div className="flex min-h-0 flex-1 flex-col bg-[var(--surface-terminal)]">
          <div className="min-h-0 flex-1 overflow-y-auto px-3.5 py-2.5 font-mono text-[12px]">
            {debugConsoleEntries.length === 0 ? (
              <div className="text-[var(--text-3)]">
                Debug console — start a debug session (F5) to view output or evaluate expressions.
              </div>
            ) : (
              debugConsoleEntries.map((entry) => (
                <div
                  key={entry.id}
                  className={`whitespace-pre-wrap py-0.5 ${
                    entry.category === 'stderr' || entry.category === 'error'
                      ? 'text-[var(--lime)]'
                      : entry.category === 'result'
                        ? 'text-[var(--cobalt-text)]'
                        : 'text-[var(--text-1)]'
                  }`}
                >
                  {entry.text}
                </div>
              ))
            )}
          </div>
          {onEvaluateDebugExpression && (
            <form
              onSubmit={(e) => void handleDebugReplSubmit(e)}
              className="flex shrink-0 items-center gap-2 border-t border-[var(--glass-border-subtle)] bg-[var(--surface-subtle)] px-3.5 py-1.5"
            >
              <Play className="h-3 w-3 shrink-0 text-[var(--lime)]" />
              <input
                type="text"
                value={debugReplInput}
                onChange={(e) => setDebugReplInput(e.target.value)}
                placeholder="Evaluate expression in active debug frame..."
                className="w-full bg-transparent font-mono text-[12px] text-[var(--text-1)] placeholder:text-[var(--text-3)] outline-none"
              />
            </form>
          )}
        </div>
      ) : (
        <div className="min-h-0 flex-1 overflow-y-auto bg-[var(--surface-terminal)] p-3.5 font-mono text-[12px] text-[var(--text-1)]">
          {outputLogs.length === 0 ? (
            <div className="text-[var(--text-3)]">No output logged yet.</div>
          ) : (
            outputLogs.map((line, i) => (
              <div key={i} className="whitespace-pre-wrap py-0.5">
                {line}
              </div>
            ))
          )}
        </div>
      )}
    </div>
  );
};
