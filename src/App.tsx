import React, { useCallback, useEffect, useRef, useState } from 'react';
import { getBridge } from './services/desktopBridge';
import { engineClient } from './services/engineClient';
import type {
  DiagnosticItem,
  EditorTab,
  FileNode,
  ForgeSettings,
  GitHunkItem,
  GitStatus,
  LspCapability,
  ProjectConfigReport,
  SecurityAuditReport,
  TruthCheckResult,
  WorkspaceIntelligence,
  WorkspaceSectionId,
  WorkspaceSymbolEntry,
} from './types/forgemind';
import { detectMonacoLanguage, FORGEMIND_SECTIONS } from './utils/languages';
import { extractDocumentSymbols } from './utils/symbols';
import { TopCommandBar } from './components/layout/TopCommandBar';
import { LeftNavSidebar } from './components/layout/LeftNavSidebar';
import { StatusBar } from './components/layout/StatusBar';
import { CommandPalette } from './components/layout/CommandPalette';
import { ProjectExplorerPanel } from './components/workbench/ProjectExplorerPanel';
import { MonacoEditorPanel } from './components/workbench/MonacoEditorPanel';
import { TerminalPanel } from './components/workbench/TerminalPanel';
import { AssistantPanel } from './components/workbench/AssistantPanel';
import { AgentPanel } from './components/workbench/AgentPanel';
import { ProjectHomeSection } from './components/sections/ProjectHomeSection';
import { AgentCommandCenterSection } from './components/sections/AgentCommandCenterSection';
import { ResearchStudioSection } from './components/sections/ResearchStudioSection';
import { ProjectIntelligenceSection } from './components/sections/ProjectIntelligenceSection';
import { MemoryCenterSection } from './components/sections/MemoryCenterSection';
import { TruthEngineSection } from './components/sections/TruthEngineSection';
import { LivePreviewSection } from './components/sections/LivePreviewSection';
import { DomainHubSection } from './components/sections/DomainHubSection';
import { SecurityGovernanceSection } from './components/sections/SecurityGovernanceSection';
import { SettingsSection } from './components/sections/SettingsSection';
import { SectionHeader } from './components/common/StatusBadges';
import { CommandRegistry } from './core/commands/CommandRegistry';
import { CommandExecutor } from './core/commands/CommandExecutor';
import { KeyboardShortcutManager } from './core/commands/KeyboardShortcutManager';
import {
  detectActiveFocusZone,
  type CommandExecutionContext,
} from './core/commands/CommandContext';
import {
  registerIdeCommands,
  type IdeCommandHandlers,
} from './core/commands/registerIdeCommands';
import { buildAllMenus } from './core/menus/menuSpecs';
import {
  clearRecentItems as clearStoredRecentItems,
  loadRecentItems,
  recordRecentItem,
  type RecentEntry,
} from './core/services/RecentItemsService';
import {
  createProfile,
  loadProfiles,
  type IdeProfile,
} from './core/services/ProfileService';
import { editorService } from './core/services/EditorService';
import { navigationHistory } from './core/services/navigationHistory';
import { debugService } from './core/services/DebugService';
import { terminalService, type WorkspaceTaskSpec } from './core/services/TerminalService';
import { replaceInClosedFiles } from './services/workspaceSearchService';
import { QuickPickModal, type QuickPickOption, type QuickPickRequest } from './components/common/QuickPickModal';
import { AboutModal, FeedbackModal, ProcessExplorerView } from './components/workbench/HelpDialogsAndExplorer';
import { FloatingDebugToolbar, RunDebugSidebar } from './components/workbench/RunDebugSidebar';
import type { EditActionId } from './renderer/commands/editActions';
import type { SelectionActionId } from './renderer/commands/selectionActions';
import type { GoActionId } from './renderer/commands/goActions';
import { runDebugAction, type RunActionId } from './renderer/commands/runActions';
import { runTerminalAction, type TerminalActionId } from './renderer/commands/terminalActions';
import { runHelpAction, type HelpActionId } from './renderer/commands/helpActions';

const DEFAULT_SETTINGS: ForgeSettings = {
  fontSize: 14,
  tabSize: 2,
  minimap: true,
  wordWrap: 'off',
  lineNumbers: 'on',
  terminalShell: 'powershell',
  accentIntensity: 'standard',
  compactDensity: false,
  autoSave: false,
  autoSaveDelayMs: 1200,
  multiCursorModifier: 'alt',
};

const STARTUP_BUFFER_CANDIDATES = [
  'electron/main.cjs',
  'src/components/workbench/MonacoEditorPanel.tsx',
  'src/components/workbench/ProjectExplorerPanel.tsx',
  'src/components/workbench/TerminalPanel.tsx',
  'src/styles/index.css',
];

function loadSavedSettings(): ForgeSettings {
  try {
    const raw = localStorage.getItem('forgemind.settings');
    if (raw) return { ...DEFAULT_SETTINGS, ...JSON.parse(raw) };
  } catch {
    // ignore
  }
  return DEFAULT_SETTINGS;
}

function findMatchingTreePaths(nodes: FileNode[], targets: Set<string>, out: string[] = []): string[] {
  for (const node of nodes) {
    if (node.type === 'file' && targets.has(node.relativePath)) {
      out.push(node.path);
    }
    if (node.children && !node.ignored) {
      findMatchingTreePaths(node.children, targets, out);
    }
  }
  return out;
}

export const App: React.FC = () => {
  const bridge = getBridge();

  const [workspacePath, setWorkspacePath] = useState<string>('');
  const [workspaceName, setWorkspaceName] = useState<string>('FORGEMIND');
  const [activeSection, setActiveSection] = useState<WorkspaceSectionId>('editor-workspace');

  const [showExplorer, setShowExplorer] = useState<boolean>(true);
  const [showTerminal, setShowTerminal] = useState<boolean>(true);
  const [showAssistant, setShowAssistant] = useState<boolean>(true);
  const [commandPaletteOpen, setCommandPaletteOpen] = useState<boolean>(false);
  const [paletteMode, setPaletteMode] = useState<'commands' | 'files' | 'symbols'>('commands');
  const [paletteInitialPrefix, setPaletteInitialPrefix] = useState<string | undefined>(undefined);
  const [cachedWorkspaceFiles, setCachedWorkspaceFiles] = useState<
    Array<{ path: string; relativePath: string; name: string }>
  >([]);
  const [mruTabPaths, setMruTabPaths] = useState<string[]>([]);
  const [mruSwitcherOpen, setMruSwitcherOpen] = useState<boolean>(false);
  const [mruSwitcherIndex, setMruSwitcherIndex] = useState<number>(0);
  const [gitHunks, setGitHunks] = useState<GitHunkItem[]>([]);
  const [activeHunkPeek, setActiveHunkPeek] = useState<GitHunkItem | null>(null);
  const [diagCycleIndex, setDiagCycleIndex] = useState<number>(-1);
  const [groupCount] = useState<number>(1);
  const [activeGroupIndex] = useState<number>(0);
  const [zenMode, setZenMode] = useState<boolean>(false);
  const [columnSelectionMode, setColumnSelectionMode] = useState<boolean>(false);
  const [zoomLevel, setZoomLevel] = useState<number>(0);
  const [isFullScreen, setIsFullScreen] = useState<boolean>(false);
  const [extraRoots, setExtraRoots] = useState<string[]>([]);
  const [recentItems, setRecentItems] = useState<RecentEntry[]>(() => loadRecentItems());
  const [profiles, setProfiles] = useState<IdeProfile[]>(() => loadProfiles());
  const [pendingChord, setPendingChord] = useState<string | null>(null);
  const [explorerSidebarRequest, setExplorerSidebarRequest] = useState<{
    mode: 'files' | 'search';
    withReplace?: boolean;
    initialQuery?: string;
    seq: number;
  } | null>(null);
  const [newFileModalOpen, setNewFileModalOpen] = useState<boolean>(false);
  const [newFileName, setNewFileName] = useState<string>('');
  const [newFileError, setNewFileError] = useState<string | null>(null);
  const [profileModalOpen, setProfileModalOpen] = useState<boolean>(false);
  const [newProfileName, setNewProfileName] = useState<string>('');
  const [profileError, setProfileError] = useState<string | null>(null);
  const [conditionalBpModalOpen, setConditionalBpModalOpen] = useState<boolean>(false);
  const [conditionalBpExpr, setConditionalBpExpr] = useState<string>('');
  const [unsavedCloseTab, setUnsavedCloseTab] = useState<EditorTab | null>(null);
  const [infoModal, setInfoModal] = useState<null | 'welcome' | 'releaseNotes' | 'about'>(null);
  const [aboutModalOpen, setAboutModalOpen] = useState<boolean>(false);
  const [feedbackModalOpen, setFeedbackModalOpen] = useState<boolean>(false);
  const [runtimeInfo, setRuntimeInfo] = useState<{
    appName: string;
    version: string;
    electron?: string;
    chrome?: string;
    node?: string;
    v8?: string;
    os?: string;
  } | undefined>(undefined);
  const [leftSidebarMode, setLeftSidebarMode] = useState<'explorer' | 'run-debug'>('explorer');
  const [debugSnapshot, setDebugSnapshot] = useState(() => debugService.getSnapshot());
  const [terminalSnapshot, setTerminalSnapshot] = useState<{ count: number; runningTasks: number }>({
    count: 0,
    runningTasks: 0,
  });
  const [quickPickRequest, setQuickPickRequest] = useState<QuickPickRequest | null>(null);
  const [extFilterRequest, setExtFilterRequest] = useState<{ query: string; seq: number } | null>(null);
  const [showWelcomeOnStartup, setShowWelcomeOnStartup] = useState<boolean>(() => {
    try {
      return localStorage.getItem('forgemind.showWelcomeOnStartup') !== 'false';
    } catch {
      return true;
    }
  });
  const [walkthroughDoneSteps, setWalkthroughDoneSteps] = useState<Record<string, boolean>>(() => {
    try {
      const raw = localStorage.getItem('forgemind.walkthroughProgress.v1');
      return raw ? JSON.parse(raw) : {};
    } catch {
      return {};
    }
  });

  const [commandRegistry] = useState(() => new CommandRegistry(true));
  const [commandExecutor] = useState(() => new CommandExecutor(commandRegistry));
  const untitledCounterRef = useRef(1);
  const zenBackupRef = useRef<{ explorer: boolean; terminal: boolean; assistant: boolean } | null>(
    null
  );

  const [explorerWidth, setExplorerWidth] = useState<number>(250);
  const [assistantWidth, setAssistantWidth] = useState<number>(340);
  const [terminalHeight, setTerminalHeight] = useState<number>(210);

  const [fileTree, setFileTree] = useState<FileNode[]>([]);
  const [tabs, setTabs] = useState<EditorTab[]>([]);
  const [activeTabPath, setActiveTabPath] = useState<string | null>(null);
  const [tabHistory, setTabHistory] = useState<string[]>([]);
  const [tabHistoryIndex, setTabHistoryIndex] = useState<number>(-1);

  const [gitStatus, setGitStatus] = useState<GitStatus>({
    isRepo: false,
    branch: 'main',
    ahead: 0,
    behind: 0,
    files: [],
    recentCommits: [],
  });

  const [projectConfig, setProjectConfig] = useState<ProjectConfigReport | null>(null);
  const [lspCapabilities, setLspCapabilities] = useState<LspCapability[]>([]);
  const [diagnostics, setDiagnostics] = useState<DiagnosticItem[]>([]);
  const [intelligence, setIntelligence] = useState<WorkspaceIntelligence | null>(null);
  const [intelLoading, setIntelLoading] = useState<boolean>(false);
  const [securityReport, setSecurityReport] = useState<SecurityAuditReport | null>(null);
  const [securityLoading, setSecurityLoading] = useState<boolean>(false);
  const [truthResults, setTruthResults] = useState<TruthCheckResult[]>([]);
  const [outputLogs, setOutputLogs] = useState<string[]>([]);
  const [runningFile, setRunningFile] = useState<boolean>(false);
  const [jumpRequest, setJumpRequest] = useState<{
    path: string;
    line: number;
    column?: number;
    endLine?: number;
    endColumn?: number;
    seq: number;
  } | null>(null);
  const [requestedTerminalTab, setRequestedTerminalTab] = useState<{
    tab: 'terminal' | 'problems' | 'output' | 'debug-console';
    seq: number;
  } | null>(null);
  const [selectionInfo, setSelectionInfo] = useState<{
    path: string;
    text: string;
    range: string;
  } | null>(null);
  const [assistantRuntime, setAssistantRuntime] = useState<'native' | 'python'>(() =>
    typeof window !== 'undefined' && window.agent ? 'native' : 'python'
  );
  const [settings, setSettings] = useState<ForgeSettings>(loadSavedSettings);
  const [queuedPrompt, setQueuedPrompt] = useState<{ text: string; seq: number } | null>(null);

  const dragStateRef = useRef<{
    target: 'explorer' | 'assistant' | 'terminal' | null;
    startX: number;
    startY: number;
    startSize: number;
  }>({ target: null, startX: 0, startY: 0, startSize: 0 });

  const appendLog = useCallback((line: string) => {
    const stamp = new Date().toLocaleTimeString();
    setOutputLogs((prev) => [`[${stamp}] ${line}`, ...prev].slice(0, 200));
  }, []);

  const activateTabWithHistory = useCallback(
    (targetPath: string, line = 1, column = 1) => {
      setActiveTabPath(targetPath);
      setMruTabPaths((prev) => [targetPath, ...prev.filter((p) => p !== targetPath)]);
      navigationHistory.push({ filePath: targetPath, line, column });
      setTabHistory((prev) => {
        const sliced = prev.slice(0, tabHistoryIndex + 1);
        if (sliced[sliced.length - 1] === targetPath) return sliced;
        const next = [...sliced, targetPath];
        setTabHistoryIndex(next.length - 1);
        return next;
      });
    },
    [tabHistoryIndex]
  );

  const refreshDiagnostics = useCallback(
    async (rootPath: string) => {
      if (!rootPath) return;
      try {
        const diags = await bridge.workspace.getDiagnostics(rootPath);
        setDiagnostics(diags);
      } catch (err) {
        appendLog(`Diagnostics error: ${err instanceof Error ? err.message : String(err)}`);
      }
    },
    [appendLog, bridge]
  );

  const refreshWorkspace = useCallback(
    async (rootPath: string) => {
      if (!rootPath) return [];
      try {
        const [tree, git, cfg, lsp] = await Promise.all([
          bridge.workspace.getTree(rootPath),
          bridge.workspace.getGitStatus(rootPath),
          bridge.workspace.detectConfig(rootPath),
          bridge.lsp.inspect(),
        ]);
        setFileTree(tree);
        setGitStatus(git);
        setProjectConfig(cfg);
        setLspCapabilities(lsp);
        if (typeof window !== 'undefined' && window.api?.listWorkspaceFiles) {
          void window.api.listWorkspaceFiles(rootPath).then(setCachedWorkspaceFiles).catch(() => {});
          void window.api.watchWorkspace(rootPath).catch(() => {});
        }
        return tree;
      } catch (err) {
        appendLog(`Workspace refresh error: ${err instanceof Error ? err.message : String(err)}`);
        return [];
      }
    },
    [appendLog, bridge]
  );

  const refreshIntelligence = useCallback(
    async (rootPath: string) => {
      if (!rootPath) return;
      setIntelLoading(true);
      try {
        const report = await bridge.workspace.getIntelligence(rootPath);
        setIntelligence(report);
      } finally {
        setIntelLoading(false);
      }
    },
    [bridge]
  );

  const runSecurityAudit = useCallback(
    async (rootPath: string) => {
      if (!rootPath) return;
      setSecurityLoading(true);
      try {
        const report = await bridge.workspace.runSecurityAudit(rootPath);
        setSecurityReport(report);
        appendLog(`[Security] Scanned ${report.scannedFiles} files — ${report.findings.length} finding(s).`);
      } finally {
        setSecurityLoading(false);
      }
    },
    [appendLog, bridge]
  );

  useEffect(() => {
    bridge.workspace.getInitial().then(async (info) => {
      setWorkspacePath(info.rootPath);
      setWorkspaceName(info.name);
      appendLog(`Workspace initialized: ${info.rootPath}`);
      const tree = await refreshWorkspace(info.rootPath);
      refreshIntelligence(info.rootPath);
      refreshDiagnostics(info.rootPath);

      const candidateSet = new Set(STARTUP_BUFFER_CANDIDATES);
      const foundPaths = findMatchingTreePaths(tree, candidateSet);
      foundPaths.sort((a, b) => {
        const relA = STARTUP_BUFFER_CANDIDATES.findIndex((c) => a.replace(/\\/g, '/').endsWith(c));
        const relB = STARTUP_BUFFER_CANDIDATES.findIndex((c) => b.replace(/\\/g, '/').endsWith(c));
        return relA - relB;
      });

      if (foundPaths.length > 0) {
        const loadedTabs: EditorTab[] = [];
        for (const p of foundPaths) {
          try {
            const file = await bridge.workspace.readFile(info.rootPath, p);
            const name = file.relativePath.split('/').pop() || file.relativePath;
            loadedTabs.push({
              path: file.path,
              relativePath: file.relativePath,
              name,
              language: detectMonacoLanguage(name),
              content: file.content,
              savedContent: file.content,
              isDirty: false,
              tooLarge: file.tooLarge,
              binary: file.binary,
              cursorLine: 1,
              cursorColumn: 1,
            });
          } catch {
            // ignore missing startup file
          }
        }
        if (loadedTabs.length > 0) {
          setTabs((prev) => {
            const welcomeTabs = prev.filter((t) => t.path.startsWith('welcome://'));
            const merged = [...welcomeTabs, ...loadedTabs.filter((lt) => !welcomeTabs.some((wt) => wt.path === lt.path))];
            return merged;
          });
          setActiveTabPath((prevActive) =>
            prevActive && prevActive.startsWith('welcome://') ? prevActive : loadedTabs[0].path
          );
          setTabHistory([loadedTabs[0].path]);
          setTabHistoryIndex(0);
        }
      }
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleOpenFile = useCallback(
    async (
      targetPath: string,
      line = 1,
      column?: number,
      endLine?: number,
      endColumn?: number
    ) => {
      const existing = tabs.find((t) => t.path === targetPath);
      if (existing) {
        setTabs((prev) =>
          prev.map((t) => (t.path === targetPath ? { ...t, cursorLine: line, cursorColumn: column ?? 1 } : t))
        );
        activateTabWithHistory(targetPath);
        setActiveSection('editor-workspace');
        if (line > 0) {
          setJumpRequest({ path: targetPath, line, column, endLine, endColumn, seq: Date.now() });
        }
        return;
      }
      if (!workspacePath) return;
      try {
        const file = await bridge.workspace.readFile(workspacePath, targetPath);
        const name = file.relativePath.split('/').pop() || file.relativePath;
        const nextTab: EditorTab = {
          path: file.path,
          relativePath: file.relativePath,
          name,
          language: detectMonacoLanguage(name),
          content: file.content,
          savedContent: file.content,
          isDirty: false,
          tooLarge: file.tooLarge,
          binary: file.binary,
          cursorLine: line,
          cursorColumn: column ?? 1,
        };
        setTabs((prev) => [...prev, nextTab]);
        activateTabWithHistory(file.path);
        setActiveSection('editor-workspace');
        setRecentItems(recordRecentItem({ kind: 'file', path: file.path, label: name }));
        if (line > 1 || column) {
          setJumpRequest({ path: file.path, line, column, endLine, endColumn, seq: Date.now() });
        }
      } catch (err) {
        appendLog(`Failed to open file: ${err instanceof Error ? err.message : String(err)}`);
      }
    },
    [activateTabWithHistory, appendLog, bridge, tabs, workspacePath]
  );

  const handleReplaceInFiles = useCallback(
    async (
      targets: Array<{ path: string; matches?: Array<{ line: number; column: number; matchLength: number; matchText: string; lineText: string }> }>,
      searchOptions: {
        query: string;
        matchCase: boolean;
        wholeWord: boolean;
        isRegex: boolean;
        includeGlob: string;
        excludeGlob: string;
      },
      replacement: string
    ) => {
      const closedTargets: typeof targets = [];
      let totalReplacements = 0;
      let updatedCount = 0;

      for (const target of targets) {
        const normTarget = target.path.replace(/\\/g, '/').toLowerCase();
        const openTab = tabs.find(
          (t) => !t.isDiff && t.path.replace(/\\/g, '/').toLowerCase() === normTarget
        );
        if (openTab && target.matches && target.matches.length > 0) {
          const appliedToModel = editorService.applyModelEdits(
            openTab.path,
            target.matches,
            replacement
          );
          if (!appliedToModel) {
            // Update tab content state if model not yet mounted
            const eol = openTab.content.includes('\r\n') ? '\r\n' : '\n';
            const lines = openTab.content.split(/\r?\n/);
            const sorted = [...target.matches].sort((a, b) =>
              b.line !== a.line ? b.line - a.line : b.column - a.column
            );
            for (const m of sorted) {
              const li = m.line - 1;
              if (li >= 0 && li < lines.length) {
                lines[li] =
                  lines[li].slice(0, m.column - 1) +
                  replacement +
                  lines[li].slice(m.column - 1 + m.matchLength);
              }
            }
            const nextContent = lines.join(eol);
            setTabs((prev) =>
              prev.map((t) =>
                t.path === openTab.path
                  ? { ...t, content: nextContent, isDirty: nextContent !== t.savedContent }
                  : t
              )
            );
          }
          totalReplacements += target.matches.length;
          updatedCount += 1;
        } else {
          closedTargets.push(target);
        }
      }

      if (closedTargets.length > 0 && workspacePath) {
        const res = await replaceInClosedFiles({
          workspaceRoot: workspacePath,
          targets: closedTargets,
          searchOptions,
          replacement,
        });
        totalReplacements += res.totalReplacements;
        updatedCount += res.updatedFiles.length;
      }

      appendLog(`[Replace in Files] Replaced ${totalReplacements} occurrence(s) across ${updatedCount} file(s).`);
      if (workspacePath) refreshWorkspace(workspacePath);
      return { updatedFiles: updatedCount, totalReplacements };
    },
    [appendLog, refreshWorkspace, tabs, workspacePath]
  );

  const handleRunTab = useCallback(
    async (tab: EditorTab) => {
      if (!workspacePath || tab.isDiff) return;
      setRunningFile(true);
      setShowTerminal(true);
      setRequestedTerminalTab({ tab: 'output', seq: Date.now() });
      try {
        if (tab.isDirty) {
          await bridge.workspace.writeFile(workspacePath, tab.path, tab.content);
          setTabs((prev) =>
            prev.map((t) =>
              t.path === tab.path ? { ...t, savedContent: tab.content, isDirty: false } : t
            )
          );
        }
        appendLog(`[Run] Executing ${tab.relativePath}...`);
        const res = await engineClient.runWorkspace({
          workspace_root: workspacePath,
          file_path: tab.relativePath,
        });
        if (res.stdout) appendLog(res.stdout.trimEnd());
        if (res.stderr) appendLog(`[stderr] ${res.stderr.trimEnd()}`);
        appendLog(
          `[Run] ${res.command} -> exit ${res.exitCode} (${res.durationMs}ms)`
        );
      } catch (err) {
        appendLog(`[Run error] ${err instanceof Error ? err.message : String(err)}`);
      } finally {
        setRunningFile(false);
      }
    },
    [appendLog, bridge.workspace, workspacePath]
  );

  const handleOpenDiff = useCallback(
    async (relativePath: string) => {
      if (!workspacePath) return;
      const diffKey = `diff:${relativePath}`;
      const existing = tabs.find((t) => t.path === diffKey);
      if (existing) {
        activateTabWithHistory(diffKey);
        setActiveSection('editor-workspace');
        return;
      }
      try {
        const diff = await bridge.workspace.getGitDiff(workspacePath, relativePath);
        const fileName = relativePath.split('/').pop() || relativePath;
        const diffTab: EditorTab = {
          path: diffKey,
          relativePath,
          name: `${fileName} (Diff)`,
          language: detectMonacoLanguage(fileName),
          content: diff.modified,
          savedContent: diff.modified,
          diffOriginal: diff.original,
          isDiff: true,
          isDirty: false,
          cursorLine: 1,
          cursorColumn: 1,
        };
        setTabs((prev) => [...prev, diffTab]);
        activateTabWithHistory(diffKey);
        setActiveSection('editor-workspace');
      } catch (err) {
        appendLog(`Diff failed: ${err instanceof Error ? err.message : String(err)}`);
      }
    },
    [activateTabWithHistory, appendLog, bridge, tabs, workspacePath]
  );

  const handleOpenEditDiff = useCallback(
    (relativePath: string, original: string, modified: string) => {
      const diffKey = `ai-diff:${relativePath}`;
      const fileName = relativePath.split('/').pop() || relativePath;
      setTabs((prev) => {
        const filtered = prev.filter((t) => t.path !== diffKey);
        return [
          ...filtered,
          {
            path: diffKey,
            relativePath,
            name: `${fileName} (AI Diff)`,
            language: detectMonacoLanguage(fileName),
            content: modified,
            savedContent: modified,
            diffOriginal: original,
            isDiff: true,
            isDirty: false,
            cursorLine: 1,
            cursorColumn: 1,
          },
        ];
      });
      activateTabWithHistory(diffKey);
      setActiveSection('editor-workspace');
    },
    [activateTabWithHistory]
  );

  const handleApplyAssistantEdits = useCallback(
    async (
      edits: Array<{ relative_path: string; summary: string; content: string }>
    ): Promise<Array<{ relativePath: string; previousContent: string | null }>> => {
      if (!workspacePath || edits.length === 0) return [];
      const snapshots: Array<{ relativePath: string; previousContent: string | null }> = [];
      let lastWrittenFullPath: string | null = null;

      for (const edit of edits) {
        const cleanRel = edit.relative_path.replace(/^\/+/, '').replace(/\\/g, '/');
        const targetFullPath = `${workspacePath}/${cleanRel}`;
        let prevContent: string | null = null;
        try {
          const existing = await bridge.workspace.readFile(workspacePath, targetFullPath);
          prevContent = existing.content;
        } catch {
          prevContent = null;
        }
        snapshots.push({ relativePath: cleanRel, previousContent: prevContent });

        const writeRes = await bridge.workspace.writeFile(workspacePath, targetFullPath, edit.content);
        const finalPath = writeRes.path || targetFullPath;
        lastWrittenFullPath = finalPath;
        const name = cleanRel.split('/').pop() || cleanRel;

        setTabs((prev) => {
          const idx = prev.findIndex((t) => !t.isDiff && (t.relativePath === cleanRel || t.path === finalPath));
          if (idx >= 0) {
            return prev.map((t, i) =>
              i === idx
                ? { ...t, content: edit.content, savedContent: edit.content, isDirty: false }
                : t
            );
          }
          return [
            ...prev,
            {
              path: finalPath,
              relativePath: cleanRel,
              name,
              language: detectMonacoLanguage(name),
              content: edit.content,
              savedContent: edit.content,
              isDirty: false,
              cursorLine: 1,
              cursorColumn: 1,
            },
          ];
        });
        appendLog(`[Forgemind Engine] Applied edit to ${cleanRel}: ${edit.summary}`);
      }

      await refreshWorkspace(workspacePath);
      await refreshDiagnostics(workspacePath);
      if (lastWrittenFullPath) {
        activateTabWithHistory(lastWrittenFullPath);
        setActiveSection('editor-workspace');
      }
      return snapshots;
    },
    [activateTabWithHistory, appendLog, bridge, refreshDiagnostics, refreshWorkspace, workspacePath]
  );

  const handleRevertAssistantEdit = useCallback(
    async (relativePath: string, previousContent: string | null) => {
      if (!workspacePath) return;
      const targetFullPath = `${workspacePath}/${relativePath}`;
      if (previousContent === null) {
        await bridge.workspace.deleteEntry(workspacePath, targetFullPath);
        setTabs((prev) => prev.filter((t) => t.relativePath !== relativePath));
        appendLog(`[Forgemind Engine] Reverted (deleted) created file ${relativePath}`);
      } else {
        await bridge.workspace.writeFile(workspacePath, targetFullPath, previousContent);
        setTabs((prev) =>
          prev.map((t) =>
            !t.isDiff && t.relativePath === relativePath
              ? { ...t, content: previousContent, savedContent: previousContent, isDirty: false }
              : t
          )
        );
        appendLog(`[Forgemind Engine] Reverted ${relativePath} to previous content`);
      }
      await refreshWorkspace(workspacePath);
      await refreshDiagnostics(workspacePath);
    },
    [appendLog, bridge, refreshDiagnostics, refreshWorkspace, workspacePath]
  );

  const handleSaveTab = useCallback(
    async (targetPath: string | null = activeTabPath) => {
      if (!targetPath || !workspacePath) return;
      const tab = tabs.find((t) => t.path === targetPath);
      if (!tab || tab.binary || tab.tooLarge || tab.isDiff) return;
      if (tab.path.startsWith('untitled://')) {
        if (bridge.workspace.saveFileDialog) {
          const saved = await bridge.workspace.saveFileDialog(tab.name, tab.content);
          if (!saved.canceled && saved.path) {
            const filePath = saved.path;
            const fileName = saved.name || filePath.split(/[\\/]/).pop() || tab.name;
            const rel = saved.relativePath || fileName;
            if (!filePath.startsWith('/download/')) {
              setTabs((prev) =>
                prev.map((t) =>
                  t.path === tab.path
                    ? {
                        ...t,
                        path: filePath,
                        relativePath: rel,
                        name: fileName,
                        language: detectMonacoLanguage(fileName),
                        savedContent: t.content,
                        isDirty: false,
                      }
                    : t
                )
              );
              setActiveTabPath(filePath);
              refreshWorkspace(workspacePath);
            }
            appendLog(`Saved ${filePath}`);
          }
        }
        return;
      }
      try {
        await bridge.workspace.writeFile(workspacePath, tab.path, tab.content);
        setTabs((prev) =>
          prev.map((t) =>
            t.path === targetPath ? { ...t, savedContent: t.content, isDirty: false } : t
          )
        );
        appendLog(`Saved ${tab.relativePath}`);
        refreshWorkspace(workspacePath);
        refreshDiagnostics(workspacePath);
      } catch (err) {
        appendLog(`Save failed: ${err instanceof Error ? err.message : String(err)}`);
      }
    },
    [activeTabPath, appendLog, bridge, refreshDiagnostics, refreshWorkspace, tabs, workspacePath]
  );

  const handleSaveAsTab = useCallback(
    async (targetPath: string | null = activeTabPath) => {
      if (!targetPath) return;
      const tab = tabs.find((t) => t.path === targetPath);
      if (!tab || tab.isDiff) return;
      if (!bridge.workspace.saveFileDialog) return;
      const saved = await bridge.workspace.saveFileDialog(tab.name, tab.content);
      if (saved.canceled || !saved.path) return;
      const filePath = saved.path;
      if (filePath.startsWith('/download/')) {
        appendLog(`Exported download copy: ${tab.name}`);
        return;
      }
      const fileName = saved.name || filePath.split(/[\\/]/).pop() || tab.name;
      setTabs((prev) =>
        prev.map((t) =>
          t.path === tab.path
            ? {
                ...t,
                path: filePath,
                relativePath: saved.relativePath || fileName,
                name: fileName,
                language: detectMonacoLanguage(fileName),
                savedContent: t.content,
                isDirty: false,
              }
            : t
        )
      );
      setActiveTabPath(filePath);
      if (workspacePath) refreshWorkspace(workspacePath);
      appendLog(`Saved As: ${filePath}`);
    },
    [activeTabPath, appendLog, bridge.workspace, refreshWorkspace, tabs, workspacePath]
  );

  const handleSaveAllFiles = useCallback(async () => {
    for (const tab of tabs) {
      if (tab.isDirty && !tab.isDiff && !tab.binary && !tab.tooLarge) {
        await handleSaveTab(tab.path);
      }
    }
  }, [handleSaveTab, tabs]);

  const handleCloseTab = useCallback(
    (targetPath: string) => {
      setTabs((prev) => {
        const idx = prev.findIndex((t) => t.path === targetPath);
        const next = prev.filter((t) => t.path !== targetPath);
        if (activeTabPath === targetPath) {
          const fallback = next[Math.min(idx, next.length - 1)] ?? null;
          setActiveTabPath(fallback ? fallback.path : null);
        }
        return next;
      });
    },
    [activeTabPath]
  );

  const handleRequestCloseTab = useCallback(
    (targetPath: string | null = activeTabPath) => {
      if (!targetPath) return;
      const tab = tabs.find((t) => t.path === targetPath);
      if (tab && tab.isDirty && !tab.isDiff) {
        setUnsavedCloseTab(tab);
        return;
      }
      handleCloseTab(targetPath);
    },
    [activeTabPath, handleCloseTab, tabs]
  );

  const handleNewTextFile = useCallback(() => {
    const idx = untitledCounterRef.current++;
    const path = `untitled://Untitled-${idx}.txt`;
    const tab: EditorTab = {
      path,
      relativePath: `Untitled-${idx}.txt`,
      name: `Untitled-${idx}.txt`,
      language: 'plaintext',
      content: '',
      savedContent: '',
      isDirty: false,
      cursorLine: 1,
      cursorColumn: 1,
    };
    setTabs((prev) => [...prev, tab]);
    activateTabWithHistory(path);
    setActiveSection('editor-workspace');
    appendLog(`Created buffer Untitled-${idx}.txt`);
  }, [activateTabWithHistory, appendLog]);

  const handleCreateNamedFile = useCallback(
    async (fileNameInput: string) => {
      const cleaned = fileNameInput.trim().replace(/^[/\\]+/, '');
      if (!cleaned) {
        setNewFileError('Enter a valid file name or relative path.');
        return;
      }
      if (!workspacePath) {
        setNewFileError('Open a workspace folder first.');
        return;
      }
      const sep = workspacePath.includes('\\') ? '\\' : '/';
      const fullPath = `${workspacePath}${sep}${cleaned.replace(/\//g, sep)}`;
      await bridge.workspace.writeFile(workspacePath, fullPath, '');
      await refreshWorkspace(workspacePath);
      await handleOpenFile(fullPath, 1);
      setNewFileModalOpen(false);
      setNewFileName('');
      setNewFileError(null);
      appendLog(`Created file ${cleaned}`);
    },
    [appendLog, bridge.workspace, handleOpenFile, refreshWorkspace, workspacePath]
  );

  const handleOpenFileDialog = useCallback(async () => {
    if (!bridge.workspace.pickFile) return;
    const picked = await bridge.workspace.pickFile();
    if (!picked) return;
    const name = picked.path.split(/[\\/]/).pop() || 'file.txt';
    if (picked.content !== undefined) {
      const existing = tabs.find((t) => t.path === picked.path);
      if (!existing) {
        const nextTab: EditorTab = {
          path: picked.path,
          relativePath: name,
          name,
          language: detectMonacoLanguage(name),
          content: picked.content,
          savedContent: picked.content,
          isDirty: false,
          cursorLine: 1,
          cursorColumn: 1,
        };
        setTabs((prev) => [...prev, nextTab]);
      }
      activateTabWithHistory(picked.path);
      setActiveSection('editor-workspace');
      setRecentItems(recordRecentItem({ kind: 'file', path: picked.path, label: name }));
    } else {
      await handleOpenFile(picked.path, 1);
    }
  }, [activateTabWithHistory, bridge.workspace, handleOpenFile, tabs]);

  const handleGoBack = () => {
    if (tabHistoryIndex <= 0) return;
    const nextIdx = tabHistoryIndex - 1;
    const target = tabHistory[nextIdx];
    if (tabs.some((t) => t.path === target)) {
      setTabHistoryIndex(nextIdx);
      setActiveTabPath(target);
      setActiveSection('editor-workspace');
    }
  };

  const handleGoForward = () => {
    if (tabHistoryIndex >= tabHistory.length - 1) return;
    const nextIdx = tabHistoryIndex + 1;
    const target = tabHistory[nextIdx];
    if (tabs.some((t) => t.path === target)) {
      setTabHistoryIndex(nextIdx);
      setActiveTabPath(target);
      setActiveSection('editor-workspace');
    }
  };

  const switchWorkspaceRoot = useCallback(
    (rootPath: string, name: string) => {
      setWorkspacePath(rootPath);
      setWorkspaceName(name);
      setTabs([]);
      setActiveTabPath(null);
      setTabHistory([]);
      setTabHistoryIndex(-1);
      setSecurityReport(null);
      setRecentItems(recordRecentItem({ kind: 'folder', path: rootPath, label: name }));
      appendLog(`Switched workspace to ${rootPath}`);
      refreshWorkspace(rootPath);
      refreshIntelligence(rootPath);
      refreshDiagnostics(rootPath);
    },
    [appendLog, refreshDiagnostics, refreshIntelligence, refreshWorkspace]
  );

  const handlePickFolder = useCallback(async () => {
    const picked = await bridge.workspace.pickFolder();
    if (!picked) return;
    switchWorkspaceRoot(picked.rootPath, picked.name);
  }, [bridge, switchWorkspaceRoot]);

  const handleCreateProject = useCallback(
    async (projectName: string, template: 'node-ts' | 'python' | 'empty') => {
      const created = await bridge.workspace.createProject(projectName, template);
      if (!created) return;
      switchWorkspaceRoot(created.rootPath, created.name);
    },
    [bridge, switchWorkspaceRoot]
  );

  const activeTabObj = tabs.find((t) => t.path === activeTabPath) ?? null;

  const showQuickPick = useCallback(
    (
      title: string,
      options: QuickPickOption[],
      placeholder?: string,
      emptyMessage?: string
    ): Promise<QuickPickOption | null> =>
      new Promise((resolve) => {
        setQuickPickRequest({
          title,
          mode: 'pick',
          options,
          placeholder,
          emptyMessage,
          resolve: (val) => resolve(val && typeof val === 'object' ? val : null),
        });
      }),
    []
  );

  const showInputPrompt = useCallback(
    (title: string, placeholder: string, initialValue = ''): Promise<string | null> =>
      new Promise((resolve) => {
        setQuickPickRequest({
          title,
          mode: 'input',
          placeholder,
          initialValue,
          resolve: (val) => resolve(typeof val === 'string' ? val : null),
        });
      }),
    []
  );

  const openVirtualTab = useCallback(
    (virtualPath: string, title: string) => {
      setTabs((prev) => {
        if (prev.some((t) => t.path === virtualPath)) return prev;
        const tab: EditorTab = {
          path: virtualPath,
          relativePath: title,
          name: title,
          content: '',
          savedContent: '',
          language: 'plaintext',
          isDirty: false,
          cursorLine: 1,
          cursorColumn: 1,
        };
        return [...prev, tab];
      });
      setActiveTabPath(virtualPath);
      setActiveSection('editor-workspace');
    },
    []
  );

  const runDebugMenuAction = useCallback(
    (actionId: RunActionId) =>
      runDebugAction(actionId, {
        saveDirtyFilesIfConfigured: async () => {
          const dirty = tabs.filter(
            (t) =>
              t.isDirty &&
              !t.isDiff &&
              !t.binary &&
              !t.tooLarge &&
              !t.path.startsWith('untitled://') &&
              !t.path.startsWith('welcome://') &&
              !t.path.startsWith('walkthrough://') &&
              !t.path.startsWith('playground://')
          );
          for (const d of dirty) {
            await handleSaveTab(d.path);
          }
        },
        getActiveLocation: () => {
          const cur = tabs.find((t) => t.path === activeTabPath);
          if (
            !cur ||
            cur.path.startsWith('welcome://') ||
            cur.path.startsWith('walkthrough://') ||
            cur.path.startsWith('playground://')
          ) {
            return null;
          }
          return {
            filePath: cur.path,
            relativePath: cur.relativePath,
            line: cur.cursorLine || 1,
            column: cur.cursorColumn || 1,
          };
        },
        getLaunchConfigurations: async () => {
          if (!bridge.debug) {
            return { exists: false, filePath: '', configurations: [] };
          }
          return bridge.debug.getConfigurations(workspacePath);
        },
        addLaunchConfiguration: async (presetId: string) => {
          if (!bridge.debug) {
            throw new Error('Debug service unavailable');
          }
          const res = await bridge.debug.addConfiguration(workspacePath, presetId);
          return { filePath: res.filePath };
        },
        openFileInEditor: async (fp: string) => {
          await handleOpenFile(fp, 1, 1);
          await refreshWorkspace(workspacePath);
        },
        startDebugSession: async ({ config, noDebug, breakpoints }) => {
          const cur = tabs.find((t) => t.path === activeTabPath);
          const filePath =
            cur &&
            !cur.path.startsWith('untitled://') &&
            !cur.path.startsWith('welcome://') &&
            !cur.path.startsWith('walkthrough://') &&
            !cur.path.startsWith('playground://')
              ? cur.path
              : undefined;
          await bridge.debug?.start({
            workspaceFolder: workspacePath,
            filePath,
            config: config as unknown as Record<string, unknown>,
            noDebug,
            breakpoints,
          });
        },
        stopDebugSession: async () => {
          await bridge.debug?.stop();
          debugService.setTerminated();
        },
        restartDebugSession: async (breakpoints) => {
          await bridge.debug?.restart(breakpoints);
        },
        syncBreakpointsToAdapter: async (breakpoints) => {
          await bridge.debug?.setBreakpoints(breakpoints);
        },
        stepContinue: async () => {
          await bridge.debug?.continue();
        },
        stepOver: async () => {
          await bridge.debug?.stepOver();
        },
        stepInto: async () => {
          await bridge.debug?.stepInto();
        },
        stepOut: async () => {
          await bridge.debug?.stepOut();
        },
        showQuickPick,
        showInputPrompt,
        confirmAction: async (msg) =>
          typeof window !== 'undefined' && typeof window.confirm === 'function'
            ? window.confirm(msg)
            : true,
        openDebuggerExtensions: () => {
          setActiveSection('domain-hub');
          setExtFilterRequest({ query: '@category:debuggers', seq: Date.now() });
        },
        revealRunSidebar: () => {
          setShowExplorer(true);
          setLeftSidebarMode('run-debug');
        },
        revealDebugConsole: () => {
          setShowTerminal(true);
          setRequestedTerminalTab({ tab: 'debug-console', seq: Date.now() });
        },
        reportStatus: appendLog,
      }),
    [
      activeTabPath,
      appendLog,
      bridge.debug,
      handleOpenFile,
      handleSaveTab,
      refreshWorkspace,
      showInputPrompt,
      showQuickPick,
      tabs,
      workspacePath,
    ]
  );

  const runTerminalMenuAction = useCallback(
    (actionId: TerminalActionId) =>
      runTerminalAction(actionId, {
        getActiveFilePath: () => {
          const cur = tabs.find((t) => t.path === activeTabPath);
          return cur ? cur.path : null;
        },
        getSelectedOrCurrentLineText: () => {
          if (selectionInfo?.text?.trim()) return selectionInfo.text;
          return editorService.getCurrentLineText();
        },
        showQuickPick,
        listWorkspaceTasks: async (): Promise<WorkspaceTaskSpec[]> => {
          if (!bridge.tasks) return [];
          return bridge.tasks.list(workspacePath);
        },
        openTasksJson: async () => {
          if (!bridge.tasks) return;
          const res = await bridge.tasks.ensureJson(workspacePath);
          await handleOpenFile(res.filePath, 1, 1);
          await refreshWorkspace(workspacePath);
        },
        setDefaultBuildTask: async (task) => {
          if (!bridge.tasks) return;
          const res = await bridge.tasks.setDefaultBuild(
            workspacePath,
            task as unknown as Record<string, unknown>
          );
          appendLog(`Default build task saved: ${task.label} (${res.filePath})`);
          await handleOpenFile(res.filePath, 1, 1);
        },
        openNewTerminalWindow: async () => {
          await bridge.terminal.openWindow?.(workspacePath);
        },
        revealTerminalPanel: () => {
          setShowTerminal(true);
          setRequestedTerminalTab({ tab: 'terminal', seq: Date.now() });
        },
        reportStatus: appendLog,
      }),
    [
      activeTabPath,
      appendLog,
      bridge.tasks,
      bridge.terminal,
      handleOpenFile,
      refreshWorkspace,
      selectionInfo,
      showQuickPick,
      tabs,
      workspacePath,
    ]
  );

  const runHelpMenuAction = useCallback(
    (actionId: HelpActionId) =>
      runHelpAction(actionId, {
        openWelcomeTab: () => openVirtualTab('welcome://start', 'Welcome'),
        openPlaygroundTab: () => openVirtualTab('playground://interactive', 'Editor Playground'),
        openWalkthrough: (wtId: string) =>
          openVirtualTab(`walkthrough://${wtId}`, `Walkthrough: ${wtId}`),
        showQuickPick,
        openFeedbackForm: () => setFeedbackModalOpen(true),
        downloadDiagnostics: async () => {
          const res = await bridge.help?.downloadDiagnostics({
            workspacePath,
            settings,
            logs: outputLogs,
          });
          if (res && !res.canceled && res.filePath) {
            appendLog(`Diagnostics saved to ${res.filePath}`);
          }
        },
        openLicenseTab: async () => {
          const lic = await bridge.help?.readLicense();
          if (!lic) return;
          setTabs((prev) => {
            if (prev.some((t) => t.path === lic.filePath)) return prev;
            return [
              ...prev,
              {
                path: lic.filePath,
                relativePath: 'LICENSE.txt',
                name: 'LICENSE.txt',
                content: lic.content,
                savedContent: lic.content,
                language: 'plaintext',
                isDirty: false,
                cursorLine: 1,
                cursorColumn: 1,
              },
            ];
          });
          activateTabWithHistory(lic.filePath);
          setActiveSection('editor-workspace');
        },
        toggleDevTools: async () => {
          await bridge.help?.toggleDevTools();
        },
        openProcessExplorer: async () => {
          await bridge.help?.openProcessExplorer();
        },
        checkForUpdates: async () => {
          const res = await bridge.help?.checkForUpdates();
          if (res?.message) appendLog(`[Updates] ${res.message}`);
        },
        openAboutModal: () => {
          void bridge.help?.getRuntimeInfo().then(setRuntimeInfo).catch(() => {});
          setAboutModalOpen(true);
        },
      }),
    [
      activateTabWithHistory,
      appendLog,
      bridge.help,
      openVirtualTab,
      outputLogs,
      settings,
      showQuickPick,
      workspacePath,
    ]
  );

  const getExecutionContext = useCallback((): CommandExecutionContext => {
    const curTab = tabs.find((t) => t.path === activeTabPath) ?? null;
    return {
      workspacePath,
      workspaceName,
      extraRoots,
      activeTab: curTab,
      tabs,
      hasActiveTab: Boolean(curTab),
      hasDirtyTabs: tabs.some((t) => t.isDirty && !t.isDiff),
      hasSelection: Boolean(selectionInfo && selectionInfo.text.length > 0),
      activeSection,
      showExplorer,
      showTerminal,
      showAssistant,
      autoSave: Boolean(settings.autoSave),
      zenMode,
      zoomLevel,
      isDesktop: bridge.isDesktop,
      focusZone: detectActiveFocusZone(),
      debugActive: debugSnapshot.active,
      debugPaused: debugSnapshot.paused,
      hasLaunchJson: debugSnapshot.hasLaunchJson,
      breakpointCount: debugSnapshot.breakpoints.length,
      terminalCount: terminalSnapshot.count,
      runningTaskCount: terminalSnapshot.runningTasks,
    };
  }, [
    activeSection,
    activeTabPath,
    bridge.isDesktop,
    debugSnapshot.active,
    debugSnapshot.breakpoints.length,
    debugSnapshot.hasLaunchJson,
    debugSnapshot.paused,
    extraRoots,
    selectionInfo,
    settings.autoSave,
    showAssistant,
    showExplorer,
    showTerminal,
    tabs,
    terminalSnapshot.count,
    terminalSnapshot.runningTasks,
    workspaceName,
    workspacePath,
    zenMode,
    zoomLevel,
  ]);

  const handlersRef = useRef<IdeCommandHandlers | null>(null);

  const updateSettings = useCallback((patch: Partial<ForgeSettings>) => {
    setSettings((prev) => {
      const next = { ...prev, ...patch };
      try {
        localStorage.setItem('forgemind.settings', JSON.stringify(next));
      } catch {
        // ignore
      }
      return next;
    });
  }, []);

  handlersRef.current = {
    newTextFile: handleNewTextFile,
    openNewFileDialog: () => {
      setNewFileError(null);
      setNewFileName('');
      setNewFileModalOpen(true);
    },
    newWindow: async (profile?: string) => {
      const res = await bridge.window.newWindow?.({
        profile,
        workspaceRoot: workspacePath || undefined,
      });
      if (res && !res.created) {
        appendLog(res.error || 'Window open blocked (browser popup blocker or desktop IPC unavailable)');
      } else {
        appendLog(profile ? `Opened new window (profile: ${profile})` : 'Opened new IDE window');
      }
    },
    openProfileWindowDialog: () => {
      setProfileError(null);
      setNewProfileName('');
      setProfileModalOpen(true);
    },
    openFileDialog: handleOpenFileDialog,
    openFolderDialog: handlePickFolder,
    openWorkspaceFileDialog: async () => {
      if (!bridge.workspace.pickFile) return;
      const picked = await bridge.workspace.pickFile();
      if (!picked?.content) return;
      try {
        const parsed = JSON.parse(picked.content) as { folders?: Array<{ path: string; name?: string }> };
        const primary = parsed.folders?.[0];
        if (primary?.path) {
          switchWorkspaceRoot(primary.path, primary.name || primary.path.split(/[\\/]/).pop() || 'Workspace');
          setExtraRoots(parsed.folders!.slice(1).map((f) => f.path));
          setRecentItems(recordRecentItem({ kind: 'workspace', path: picked.path, label: picked.path.split(/[\\/]/).pop() || 'workspace' }));
        }
      } catch {
        appendLog('Invalid .forgemind-workspace.json file');
      }
    },
    addFolderToWorkspace: async () => {
      const picked = await bridge.workspace.pickFolder();
      if (!picked) return;
      setExtraRoots((prev) => (prev.includes(picked.rootPath) ? prev : [...prev, picked.rootPath]));
      appendLog(`Added folder to workspace: ${picked.rootPath}`);
    },
    saveWorkspaceAs: async () => {
      const payload = JSON.stringify(
        {
          folders: [
            { path: workspacePath, name: workspaceName },
            ...extraRoots.map((p) => ({ path: p })),
          ],
          savedAt: new Date().toISOString(),
        },
        null,
        2
      );
      const saved = await bridge.workspace.saveFileDialog?.(
        `${workspaceName}.forgemind-workspace.json`,
        payload
      );
      if (saved && !saved.canceled && saved.path) appendLog(`Workspace saved: ${saved.path}`);
    },
    duplicateWorkspace: async () => {
      await bridge.window.newWindow?.({ workspaceRoot: workspacePath });
      appendLog(`Duplicated workspace window for ${workspacePath}`);
    },
    saveActiveFile: () => handleSaveTab(),
    saveAsActiveFile: () => handleSaveAsTab(),
    saveAllFiles: handleSaveAllFiles,
    shareWorkspacePath: async () => {
      await navigator.clipboard?.writeText(workspacePath).catch(() => {});
      appendLog(`Copied workspace path: ${workspacePath}`);
    },
    shareActiveFilePath: async () => {
      if (!activeTabObj) return;
      await navigator.clipboard?.writeText(activeTabObj.path).catch(() => {});
      appendLog(`Copied file path: ${activeTabObj.path}`);
    },
    shareWorkspaceSummary: async () => {
      const summary = [
        `Project: ${workspaceName}`,
        `Path: ${workspacePath}`,
        `Branch: ${gitStatus.branch}`,
        `Open Tabs: ${tabs.map((t) => t.relativePath).join(', ') || 'none'}`,
      ].join('\n');
      await navigator.clipboard?.writeText(summary).catch(() => {});
      appendLog('Copied workspace summary to clipboard');
    },
    toggleAutoSave: () => {
      const next = !settings.autoSave;
      updateSettings({ autoSave: next });
      appendLog(`Auto Save ${next ? 'enabled' : 'disabled'}`);
    },
    revertActiveFile: async () => {
      if (!activeTabObj || !workspacePath || activeTabObj.path.startsWith('untitled://')) return;
      const disk = await bridge.workspace.readFile(workspacePath, activeTabObj.path);
      setTabs((prev) =>
        prev.map((t) =>
          t.path === activeTabObj.path
            ? { ...t, content: disk.content, savedContent: disk.content, isDirty: false }
            : t
        )
      );
      appendLog(`Reverted ${activeTabObj.relativePath} from disk`);
    },
    closeActiveEditor: () => handleRequestCloseTab(),
    closeFolder: () => {
      setTabs([]);
      setActiveTabPath(null);
      setActiveSection('project-home');
      appendLog(`Closed folder session tabs for ${workspaceName}`);
    },
    closeWindow: () => {
      if (bridge.isDesktop) {
        bridge.window.close();
      } else {
        appendLog('Close Window is a native desktop shell action (not allowed by browser security)');
      }
    },
    exitApp: () => {
      if (bridge.isDesktop && bridge.window.exit) {
        void bridge.window.exit();
      } else {
        appendLog('Exit Application requires Electron desktop runtime');
      }
    },
    openCommandPalette: () => {
      setPaletteMode('commands');
      setCommandPaletteOpen(true);
    },
    openQuickOpen: () => {
      setPaletteMode('files');
      setCommandPaletteOpen(true);
    },
    selectSection: setActiveSection,
    openKeyboardShortcuts: () => {
      setActiveSection('settings');
      setTimeout(() => {
        document.getElementById('keyboard-shortcuts-card')?.scrollIntoView({ behavior: 'smooth' });
      }, 60);
    },
    toggleExplorer: () => setShowExplorer((v) => !v),
    toggleTerminal: () => setShowTerminal((v) => !v),
    toggleAssistant: () => setShowAssistant((v) => !v),
    focusExplorerSearch: (withReplace = false, initialQuery?: string) => {
      setShowExplorer(true);
      setActiveSection('editor-workspace');
      setExplorerSidebarRequest({
        mode: 'search',
        withReplace,
        initialQuery,
        seq: Date.now(),
      });
    },
    toggleZenMode: () => {
      setZenMode((prev) => {
        if (!prev) {
          zenBackupRef.current = {
            explorer: showExplorer,
            terminal: showTerminal,
            assistant: showAssistant,
          };
          setShowExplorer(false);
          setShowTerminal(false);
          setShowAssistant(false);
          return true;
        }
        const restore = zenBackupRef.current;
        if (restore) {
          setShowExplorer(restore.explorer);
          setShowTerminal(restore.terminal);
          setShowAssistant(restore.assistant);
        }
        return false;
      });
    },
    toggleFullScreen: async () => {
      const next = !isFullScreen;
      setIsFullScreen(next);
      await bridge.window.setFullScreen?.(next);
    },
    zoomIn: () => {
      setZoomLevel((z) => {
        const next = Math.min(4, z + 1);
        bridge.window.setZoomLevel?.(next);
        return next;
      });
    },
    zoomOut: () => {
      setZoomLevel((z) => {
        const next = Math.max(-3, z - 1);
        bridge.window.setZoomLevel?.(next);
        return next;
      });
    },
    zoomReset: () => {
      setZoomLevel(0);
      bridge.window.setZoomLevel?.(0);
    },
    showProblems: () => {
      setShowTerminal(true);
      setRequestedTerminalTab({ tab: 'problems', seq: Date.now() });
    },
    showOutput: () => {
      setShowTerminal(true);
      setRequestedTerminalTab({ tab: 'output', seq: Date.now() });
    },
    goBack: handleGoBack,
    goForward: handleGoForward,
    nextEditorTab: () => {
      if (tabs.length < 2 || !activeTabPath) return;
      const idx = tabs.findIndex((t) => t.path === activeTabPath);
      activateTabWithHistory(tabs[(idx + 1) % tabs.length].path);
    },
    previousEditorTab: () => {
      if (tabs.length < 2 || !activeTabPath) return;
      const idx = tabs.findIndex((t) => t.path === activeTabPath);
      activateTabWithHistory(tabs[(idx - 1 + tabs.length) % tabs.length].path);
    },
    runMenuAction: runDebugMenuAction,
    terminalMenuAction: runTerminalMenuAction,
    helpMenuAction: runHelpMenuAction,
    reportStatus: appendLog,
  };

  useEffect(() => {
    editorService.setEditUiHandlers({
      openFindInFiles: (initialQuery) => handlersRef.current?.focusExplorerSearch(false, initialQuery),
      openReplaceInFiles: (initialQuery) => handlersRef.current?.focusExplorerSearch(true, initialQuery),
      reportStatus: appendLog,
    });
  }, [appendLog]);

  useEffect(() => {
    editorService.setSelectionModeHooks(
      {
        multiCursorModifier: settings.multiCursorModifier ?? 'alt',
        columnSelection: columnSelectionMode,
      },
      (next) => {
        if (next.multiCursorModifier !== (settings.multiCursorModifier ?? 'alt')) {
          updateSettings({ multiCursorModifier: next.multiCursorModifier });
        }
        setColumnSelectionMode(next.columnSelection);
        commandRegistry.notifyChange();
      }
    );
  }, [columnSelectionMode, commandRegistry, settings.multiCursorModifier, updateSettings]);

  useEffect(() => {
    const pushFocusState = () => {
      if (!window.api?.sendEditorState) return;
      const el = document.activeElement as HTMLElement | null;
      const isTextInputFocused = Boolean(
        el &&
          (el.tagName === 'INPUT' ||
            el.tagName === 'TEXTAREA' ||
            el.tagName === 'SELECT' ||
            el.isContentEditable) &&
          !el.closest('.monaco-editor')
      );
      window.api.sendEditorState({
        hasActiveEditor: Boolean(activeTabPath && activeSection === 'editor-workspace'),
        focusZone: detectActiveFocusZone(),
        isTextInputFocused,
        multiCursorModifier: settings.multiCursorModifier ?? 'alt',
        columnSelection: columnSelectionMode,
      });
    };
    pushFocusState();
    window.addEventListener('focusin', pushFocusState);
    window.addEventListener('focusout', pushFocusState);
    return () => {
      window.removeEventListener('focusin', pushFocusState);
      window.removeEventListener('focusout', pushFocusState);
    };
  }, [activeSection, activeTabPath, columnSelectionMode, settings.multiCursorModifier]);

  useEffect(() => {
    if (!window.api?.onMenuEdit) return;
    return window.api.onMenuEdit((actionId) => {
      if (actionId.startsWith('edit.')) {
        void editorService.runEditAction(actionId as EditActionId);
      } else {
        void commandExecutor.execute(actionId, getExecutionContext());
      }
    });
  }, [commandExecutor, getExecutionContext]);

  useEffect(() => {
    if (!window.api?.onMenuSelection) return;
    return window.api.onMenuSelection((actionId) => {
      void editorService.runSelectionAction(actionId as SelectionActionId);
    });
  }, []);

  useEffect(() => {
    if (!workspacePath || typeof window === 'undefined' || !window.api?.onWorkspaceFileChanged) return;
    return window.api.onWorkspaceFileChanged(() => {
      if (window.api?.listWorkspaceFiles) {
        void window.api.listWorkspaceFiles(workspacePath).then(setCachedWorkspaceFiles).catch(() => {});
      }
    });
  }, [workspacePath]);

  const activeTabObjForGo = tabs.find((t) => t.path === activeTabPath) ?? null;

  // Refresh Git diff hunks on active tab change, edit (debounced), and save
  const refreshActiveGitHunks = useCallback(async () => {
    if (!workspacePath || !activeTabObjForGo || activeTabObjForGo.isDiff || activeTabObjForGo.path.startsWith('untitled://')) {
      setGitHunks([]);
      editorService.setGoMetaState({ hasGitChanges: false, groupCount });
      return;
    }
    if (typeof window !== 'undefined' && window.api?.getGitHunks) {
      try {
        const res = await window.api.getGitHunks(
          workspacePath,
          activeTabObjForGo.path,
          activeTabObjForGo.content
        );
        setGitHunks(res.hunks);
        editorService.setGoMetaState({ hasGitChanges: res.hasChanges, groupCount });
      } catch {
        setGitHunks([]);
        editorService.setGoMetaState({ hasGitChanges: false, groupCount });
      }
    } else {
      setGitHunks([]);
      editorService.setGoMetaState({ hasGitChanges: false, groupCount });
    }
  }, [activeTabObjForGo, groupCount, workspacePath]);

  useEffect(() => {
    const t = setTimeout(() => {
      void refreshActiveGitHunks();
    }, 350);
    return () => clearTimeout(t);
  }, [refreshActiveGitHunks, activeTabObjForGo?.content, activeTabObjForGo?.path]);

  // Configure Go UI handlers on EditorService + push `go:state` to Electron menu
  useEffect(() => {
    const pushGoState = () => {
      const snap = navigationHistory.getState();
      editorService.setGoMetaState({
        hasGitChanges: gitHunks.length > 0,
        groupCount,
      });
      if (typeof window !== 'undefined' && window.api?.sendGoState) {
        window.api.sendGoState({
          canGoBack: snap.canGoBack,
          canGoForward: snap.canGoForward,
          hasLastEdit: Boolean(snap.lastEditLocation),
          hasGitChanges: gitHunks.length > 0,
          inGitRepo: gitStatus.isRepo,
          openTabs: tabs.map((t) => ({
            path: t.path,
            name: t.name,
            relativePath: t.relativePath,
            active: t.path === activeTabPath,
          })),
          groupCount,
          activeGroupIndex,
        });
      }
    };
    pushGoState();
    return navigationHistory.subscribe(() => {
      pushGoState();
      commandRegistry.notifyChange();
    });
  }, [activeGroupIndex, activeTabPath, commandRegistry, gitHunks.length, gitStatus.isRepo, groupCount, tabs]);

  useEffect(() => {
    editorService.setGoUiDeps({
      openLocation: async (loc) => {
        await handleOpenFile(
          loc.filePath,
          loc.line,
          loc.column,
          loc.selection?.endLineNumber,
          loc.selection?.endColumn
        );
      },
      getCurrentEditorEntry: () => {
        const cur = tabs.find((t) => t.path === activeTabPath);
        if (!cur) return null;
        return {
          filePath: cur.path,
          line: cur.cursorLine,
          column: cur.cursorColumn,
        };
      },
      switchEditorRelative: (mode) => {
        if (tabs.length < 2 || !activeTabPath) return;
        if (mode === 'next' || mode === 'prev') {
          const idx = tabs.findIndex((t) => t.path === activeTabPath);
          const nextIdx =
            mode === 'next' ? (idx + 1) % tabs.length : (idx - 1 + tabs.length) % tabs.length;
          activateTabWithHistory(tabs[nextIdx].path);
        } else {
          const validMru = mruTabPaths.filter((p) => tabs.some((t) => t.path === p));
          const pool = validMru.length > 1 ? validMru : tabs.map((t) => t.path);
          const idx = pool.indexOf(activeTabPath);
          const nextIdx =
            mode === 'nextUsed' ? (idx + 1) % pool.length : (idx - 1 + pool.length) % pool.length;
          activateTabWithHistory(pool[nextIdx]);
        }
      },
      switchGroup: () => {
        appendLog('Single editor group active; split groups unavailable until created.');
      },
      openQuickOpen: (prefix) => {
        setPaletteMode('files');
        setPaletteInitialPrefix(prefix);
        setCommandPaletteOpen(true);
      },
      openWorkspaceSymbols: () => {
        setPaletteMode('symbols');
        setPaletteInitialPrefix('');
        setCommandPaletteOpen(true);
      },
      cycleDiagnostic: async (dir) => {
        if (diagnostics.length === 0) {
          appendLog('No problems detected in workspace');
          return false;
        }
        const nextIdx =
          diagCycleIndex < 0
            ? dir > 0
              ? 0
              : diagnostics.length - 1
            : (diagCycleIndex + dir + diagnostics.length) % diagnostics.length;
        setDiagCycleIndex(nextIdx);
        const target = diagnostics[nextIdx];
        await handleOpenFile(target.file, target.line, target.column);
        return true;
      },
      jumpToGitHunk: async (dir) => {
        if (gitHunks.length === 0 || !activeTabObjForGo) return false;
        const curLine = activeTabObjForGo.cursorLine;
        let nextHunk: GitHunkItem;
        if (dir > 0) {
          nextHunk = gitHunks.find((h) => h.startLine > curLine) ?? gitHunks[0];
        } else {
          const prevList = gitHunks.filter((h) => h.startLine < curLine);
          nextHunk = prevList[prevList.length - 1] ?? gitHunks[gitHunks.length - 1];
        }
        navigationHistory.push({
          filePath: activeTabObjForGo.path,
          line: curLine,
          column: activeTabObjForGo.cursorColumn,
        });
        setActiveHunkPeek(nextHunk);
        setJumpRequest({
          path: activeTabObjForGo.path,
          line: nextHunk.startLine,
          column: 1,
          seq: Date.now(),
        });
        return true;
      },
      reportStatus: appendLog,
    });
  }, [
    activateTabWithHistory,
    activeTabObjForGo,
    activeTabPath,
    appendLog,
    diagCycleIndex,
    diagnostics,
    gitHunks,
    handleOpenFile,
    mruTabPaths,
    tabs,
  ]);

  useEffect(() => {
    if (!window.api?.onMenuGo) return;
    return window.api.onMenuGo((payload) => {
      if (typeof payload === 'object' && payload !== null && payload.actionId === 'go.openEditorTab' && payload.path) {
        activateTabWithHistory(payload.path);
        setActiveSection('editor-workspace');
      } else if (typeof payload === 'string') {
        void editorService.runGoAction(payload as GoActionId);
      }
    });
  }, [activateTabWithHistory]);

  // Menu listeners for Run, Terminal, Help
  useEffect(() => {
    const unsubRun = window.api?.onMenuRun?.((actionId) => {
      void runDebugMenuAction(actionId as RunActionId);
    });
    const unsubTerm = window.api?.onMenuTerminal?.((actionId) => {
      void runTerminalMenuAction(actionId as TerminalActionId);
    });
    const unsubHelp = window.api?.onMenuHelp?.((actionId) => {
      void runHelpMenuAction(actionId as HelpActionId);
    });
    return () => {
      unsubRun?.();
      unsubTerm?.();
      unsubHelp?.();
    };
  }, [runDebugMenuAction, runHelpMenuAction, runTerminalMenuAction]);

  // Subscribe to DebugService + TerminalService + DAP events + push run/terminal state to Electron menu
  useEffect(() => {
    const unsubDbg = debugService.subscribe(() => {
      const snap = debugService.getSnapshot();
      setDebugSnapshot(snap);
      commandRegistry.notifyChange();
      window.api?.sendRunState?.({
        debugActive: snap.active,
        debugPaused: snap.paused,
        hasLaunchJson: snap.hasLaunchJson,
        breakpointCount: snap.breakpoints.length,
      });
    });

    const unsubTerm = terminalService.subscribeState(() => {
      const count = terminalService.getTerminalCount();
      const runningTasks = terminalService.getRunningTasks().length;
      setTerminalSnapshot({ count, runningTasks });
      commandRegistry.notifyChange();
      window.api?.sendTerminalState?.({ terminalCount: count, runningTaskCount: runningTasks });
    });

    const unsubDap = bridge.debug?.onEvent((payload) => {
      if (!payload) return;
      const body = payload.body || {};
      if (payload.event === 'initialized') {
        debugService.setSessionStarted(
          (body.sessionId as string) || payload.sessionId || 'dbg',
          (body.name as string) || 'Debug Session',
          Boolean(body.noDebug)
        );
      } else if (payload.event === 'stopped') {
        const frames = (body.frames as Array<{ id: number; name: string; filePath: string; line: number; column: number }>) || [];
        const scopes = (body.scopes as Array<{ scopeName: string; variables: Array<{ name: string; value: string; type: string }> }>) || [];
        debugService.setPaused(frames, scopes, Number(body.activeFrameIndex) || 0);
        const top = frames[0];
        if (top?.filePath) {
          void handleOpenFile(top.filePath, top.line, top.column);
        }
        // Re-evaluate persisted Watch expressions on every pause
        for (const w of debugService.getSnapshot().watches) {
          void bridge.debug?.evaluate(w.expression, 0).then((res) => {
            if (res) debugService.updateWatchResult(w.id, res.result, res.isError);
          });
        }
      } else if (payload.event === 'continued') {
        debugService.setResumed();
      } else if (payload.event === 'terminated') {
        debugService.setTerminated();
      } else if (payload.event === 'output') {
        debugService.appendConsole(String(body.category || 'stdout'), String(body.output || ''));
      } else if (payload.event === 'breakpoints' && Array.isArray(body.results)) {
        debugService.applyVerification(body.results as Array<{ id: string; verified: boolean }>);
      }
    });

    return () => {
      unsubDbg();
      unsubTerm();
      unsubDap?.();
    };
  }, [bridge.debug, commandRegistry, handleOpenFile]);

  // Detect launch.json availability on workspace change
  useEffect(() => {
    if (!workspacePath || !bridge.debug) return;
    void bridge.debug
      .getConfigurations(workspacePath)
      .then((res) => debugService.setHasLaunchJson(Boolean(res.exists)))
      .catch(() => {});
  }, [bridge.debug, workspacePath]);

  // Show Welcome tab on launch if persisted preference is enabled
  useEffect(() => {
    const params = typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : null;
    if (params?.get('processExplorer') === '1' || params?.get('detachedTerminal') === '1') return;
    if (showWelcomeOnStartup) {
      openVirtualTab('welcome://start', 'Welcome');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    commandRegistry.clear();
    const proxy: IdeCommandHandlers = new Proxy({} as IdeCommandHandlers, {
      get(_target, prop: keyof IdeCommandHandlers) {
        return (...args: unknown[]) => {
          const fn = handlersRef.current?.[prop] as ((...a: unknown[]) => unknown) | undefined;
          return fn?.(...args);
        };
      },
    });
    registerIdeCommands(commandRegistry, proxy);
    const conflicts = commandRegistry.detectConflicts();
    if (conflicts.length > 0) {
      console.warn('[FORGEMIND] Keybinding conflicts detected:', conflicts);
    }
  }, [commandRegistry]);

  useEffect(() => {
    if (!settings.autoSave) return;
    const dirtyRealTabs = tabs.filter(
      (t) => t.isDirty && !t.isDiff && !t.binary && !t.tooLarge && !t.path.startsWith('untitled://')
    );
    if (dirtyRealTabs.length === 0) return;
    const timer = setTimeout(() => {
      for (const tab of dirtyRealTabs) {
        void handleSaveTab(tab.path);
      }
    }, settings.autoSaveDelayMs ?? 1200);
    return () => clearTimeout(timer);
  }, [handleSaveTab, settings.autoSave, settings.autoSaveDelayMs, tabs]);

  useEffect(() => {
    const manager = new KeyboardShortcutManager(
      commandRegistry,
      commandExecutor,
      getExecutionContext,
      setPendingChord
    );

    const onKeyDown = (e: KeyboardEvent) => {
      // MRU Switcher: Ctrl+Tab / Ctrl+Shift+Tab
      if ((e.ctrlKey || e.metaKey) && e.key === 'Tab') {
        const pool = (mruTabPaths.filter((p) => tabs.some((t) => t.path === p)).length > 0
          ? mruTabPaths.filter((p) => tabs.some((t) => t.path === p))
          : tabs.map((t) => t.path));
        if (pool.length > 1) {
          e.preventDefault();
          const step = e.shiftKey ? -1 : 1;
          setMruSwitcherOpen(true);
          setMruSwitcherIndex((prev) =>
            !mruSwitcherOpen
              ? (step > 0 ? 1 : pool.length - 1)
              : (prev + step + pool.length) % pool.length
          );
          return;
        }
      }

      if (manager.handleKeyDown(e)) return;
      const ctrl = e.ctrlKey || e.metaKey;
      if (ctrl && !e.shiftKey && !e.altKey) {
        const sectionByShortcut = FORGEMIND_SECTIONS.find((s) => s.shortcut === e.key);
        if (sectionByShortcut) {
          e.preventDefault();
          setActiveSection(sectionByShortcut.id);
        }
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      if ((e.key === 'Control' || e.key === 'Meta') && mruSwitcherOpen) {
        const pool = (mruTabPaths.filter((p) => tabs.some((t) => t.path === p)).length > 0
          ? mruTabPaths.filter((p) => tabs.some((t) => t.path === p))
          : tabs.map((t) => t.path));
        const pickedPath = pool[mruSwitcherIndex];
        setMruSwitcherOpen(false);
        if (pickedPath) {
          activateTabWithHistory(pickedPath);
          setActiveSection('editor-workspace');
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      manager.clearPendingChord();
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [activateTabWithHistory, commandExecutor, commandRegistry, getExecutionContext, mruSwitcherIndex, mruSwitcherOpen, mruTabPaths, tabs]);

  useEffect(() => {
    const onMouseMove = (e: MouseEvent) => {
      const drag = dragStateRef.current;
      if (!drag.target) return;
      if (drag.target === 'explorer') {
        const next = Math.min(460, Math.max(180, drag.startSize + (e.clientX - drag.startX)));
        setExplorerWidth(next);
      } else if (drag.target === 'assistant') {
        const next = Math.min(540, Math.max(260, drag.startSize - (e.clientX - drag.startX)));
        setAssistantWidth(next);
      } else if (drag.target === 'terminal') {
        const next = Math.min(480, Math.max(120, drag.startSize - (e.clientY - drag.startY)));
        setTerminalHeight(next);
      }
    };

    const onMouseUp = () => {
      dragStateRef.current.target = null;
      document.body.style.cursor = '';
    };

    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onMouseUp);
    return () => {
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onMouseUp);
    };
  }, []);

  const startResize = (
    target: 'explorer' | 'assistant' | 'terminal',
    e: React.MouseEvent,
    startSize: number
  ) => {
    e.preventDefault();
    dragStateRef.current = {
      target,
      startX: e.clientX,
      startY: e.clientY,
      startSize,
    };
    document.body.style.cursor = target === 'terminal' ? 'row-resize' : 'col-resize';
  };

  const activeTab = tabs.find((t) => t.path === activeTabPath) ?? null;
  const lastTruth = truthResults[0];
  const lastTruthSummary = lastTruth
    ? `${lastTruth.label}: ${lastTruth.ok ? 'PASS' : 'FAIL'}`
    : 'Ready';

  const errorCount =
    diagnostics.filter((d) => d.severity === 'error').length +
    truthResults.filter((r) => !r.ok).length;
  const warningCount =
    diagnostics.filter((d) => d.severity === 'warning').length +
    (securityReport ? securityReport.findings.length : 0);

  const ideMenus = buildAllMenus({
    autoSave: Boolean(settings.autoSave),
    profiles,
    recentItems,
    onOpenRecent: (item) => {
      if (item.kind === 'file') {
        void handleOpenFile(item.path, 1);
      } else {
        switchWorkspaceRoot(item.path, item.label);
      }
    },
    onClearRecent: () => {
      clearStoredRecentItems();
      setRecentItems([]);
    },
    onOpenWithProfile: (profileId) => {
      void handlersRef.current?.newWindow(profileId);
    },
    showExplorer,
    showTerminal,
    showAssistant,
    zenMode,
    goDeps: {
      openTabs: tabs.map((t) => ({
        path: t.path,
        name: t.name,
        active: t.path === activeTabPath,
      })),
      groupCount,
      activeGroupIndex,
      onSelectOpenTab: (path) => {
        activateTabWithHistory(path);
        setActiveSection('editor-workspace');
      },
    },
  });

  const queryParams = typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : null;
  if (queryParams?.get('processExplorer') === '1') {
    return <ProcessExplorerView standalone />;
  }
  if (queryParams?.get('detachedTerminal') === '1') {
    return (
      <div className="h-screen w-screen bg-[#181818]">
        <TerminalPanel
          workspacePath={workspacePath || queryParams.get('workspace') || ''}
          defaultShell={settings.terminalShell}
          isDesktop={bridge.isDesktop}
          outputLogs={outputLogs}
          diagnostics={diagnostics}
          fullHeight
          detachedOnly
        />
      </div>
    );
  }

  const browserZoomScale = !bridge.isDesktop && zoomLevel !== 0 ? Math.max(0.75, Math.min(1.4, 1 + zoomLevel * 0.08)) : 1;

  return (
    <div
      style={browserZoomScale !== 1 ? { zoom: browserZoomScale } : undefined}
      className="flex h-screen w-screen flex-col overflow-hidden bg-[#181818] text-[#CCCCCC]"
    >
      <TopCommandBar
        workspaceName={workspaceName}
        workspacePath={workspacePath}
        activeTab={activeTab}
        activeSection={activeSection}
        gitStatus={gitStatus}
        showExplorer={showExplorer}
        showTerminal={showTerminal}
        showAssistant={showAssistant}
        isDesktop={bridge.isDesktop}
        taskStatusText={lastTruthSummary}
        menus={ideMenus}
        registry={commandRegistry}
        executor={commandExecutor}
        getContext={getExecutionContext}
        onToggleExplorer={() => setShowExplorer((v) => !v)}
        onToggleTerminal={() => setShowTerminal((v) => !v)}
        onToggleAssistant={() => setShowAssistant((v) => !v)}
        onOpenCommandPalette={() => {
          setPaletteMode('commands');
          setCommandPaletteOpen(true);
        }}
        onPickFolder={handlePickFolder}
        onSelectSection={setActiveSection}
        onSaveFile={() => handleSaveTab()}
        onMinimize={() => bridge.window.minimize()}
        onMaximize={() => bridge.window.maximize()}
        onClose={() => bridge.window.close()}
      />

      <div className="flex min-h-0 flex-1 overflow-hidden">
        {!zenMode && (
          <LeftNavSidebar
            activeSection={activeSection}
            showExplorer={showExplorer}
            onSelectSection={setActiveSection}
            onToggleExplorer={() => setShowExplorer((v) => !v)}
            onOpenSearch={() => {
              setPaletteMode('files');
              setCommandPaletteOpen(true);
            }}
          />
        )}

        {showExplorer && activeSection !== 'file-explorer' && (
          <>
            <div style={{ width: explorerWidth }} className="flex h-full shrink-0 flex-col border-r border-[#2B2B2B]">
              <div className="flex h-7 shrink-0 items-center border-b border-[#2B2B2B] bg-[#181818] px-2 text-[10.5px] font-medium uppercase tracking-wider select-none">
                <button
                  type="button"
                  onClick={() => setLeftSidebarMode('explorer')}
                  className={`rounded px-2 py-0.5 ${
                    leftSidebarMode === 'explorer' ? 'bg-[#262930] text-white' : 'text-[#868686] hover:text-[#CCCCCC]'
                  }`}
                >
                  Explorer
                </button>
                <button
                  type="button"
                  onClick={() => setLeftSidebarMode('run-debug')}
                  className={`ml-1 rounded px-2 py-0.5 ${
                    leftSidebarMode === 'run-debug' ? 'bg-[#262930] text-white' : 'text-[#868686] hover:text-[#CCCCCC]'
                  }`}
                >
                  Run & Debug
                </button>
              </div>
              <div className="min-h-0 flex-1 overflow-hidden">
                {leftSidebarMode === 'run-debug' ? (
                  <RunDebugSidebar
                    snapshot={debugSnapshot}
                    onRunCommand={(id) => void runDebugMenuAction(id as RunActionId)}
                    onSelectFrame={(idx) => {
                      void bridge.debug?.selectFrame(idx).then((scopes) => {
                        debugService.setScopes(scopes || [], idx);
                      });
                    }}
                    onOpenBreakpointLocation={(fp, ln, col) => {
                      void handleOpenFile(fp, ln, col || 1);
                    }}
                    onSyncBreakpoints={() => {
                      void bridge.debug?.setBreakpoints(debugService.getBreakpoints());
                    }}
                    onEvaluateWatch={(id, expr) => {
                      void bridge.debug?.evaluate(expr, debugSnapshot.activeFrameIndex).then((res) => {
                        if (res) debugService.updateWatchResult(id, res.result, res.isError);
                      });
                    }}
                  />
                ) : (
                  <ProjectExplorerPanel
                    workspaceName={workspaceName}
                    workspacePath={workspacePath}
                    tree={fileTree}
                    activeFilePath={activeTabPath}
                    activeTabContent={activeTab?.content}
                    activeTabLanguage={activeTab?.language}
                    gitStatus={gitStatus}
                    isDesktop={bridge.isDesktop}
                    requestedSidebarMode={explorerSidebarRequest}
                    onOpenFile={handleOpenFile}
                    onOpenDiff={handleOpenDiff}
                    onSearchContent={(q) => bridge.workspace.searchFiles(workspacePath, q)}
                    onReplaceInFiles={handleReplaceInFiles}
                    onRefresh={() => refreshWorkspace(workspacePath)}
                    onCreateEntry={async (parentPath, name, kind) => {
                      await bridge.workspace.createEntry(workspacePath, parentPath, name, kind);
                      appendLog(`Created ${kind}: ${name}`);
                      refreshWorkspace(workspacePath);
                    }}
                    onRenameEntry={async (oldPath, newName) => {
                      await bridge.workspace.renameEntry(workspacePath, oldPath, newName);
                      appendLog(`Renamed to ${newName}`);
                      refreshWorkspace(workspacePath);
                    }}
                    onDeleteEntry={async (targetPath) => {
                      await bridge.workspace.deleteEntry(workspacePath, targetPath);
                      handleCloseTab(targetPath);
                      appendLog(`Deleted entry`);
                      refreshWorkspace(workspacePath);
                    }}
                  />
                )}
              </div>
            </div>
            <div
              onMouseDown={(e) => startResize('explorer', e, explorerWidth)}
              className="w-[2px] shrink-0 cursor-col-resize bg-transparent transition hover:bg-[#3B82F6]/60"
              title="Drag to resize Explorer"
            />
          </>
        )}

        <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
          <div className="min-h-0 flex-1 overflow-hidden">
            {activeSection === 'project-home' && (
              <ProjectHomeSection
                workspaceName={workspaceName}
                workspacePath={workspacePath}
                gitStatus={gitStatus}
                intelligence={intelligence}
                projectConfig={projectConfig}
                lspCapabilities={lspCapabilities}
                openTabs={tabs}
                isDesktop={bridge.isDesktop}
                onPickFolder={handlePickFolder}
                onCreateProject={handleCreateProject}
                onStartLsp={async (serverId) => {
                  const res = await bridge.lsp.start(serverId, workspacePath);
                  appendLog(
                    res.started
                      ? `[LSP] Started ${serverId} (PID ${res.pid})`
                      : `[LSP] ${res.reason}`
                  );
                  refreshWorkspace(workspacePath);
                }}
                onNavigate={setActiveSection}
                onOpenFile={handleOpenFile}
                onRefreshIntelligence={() => refreshIntelligence(workspacePath)}
              />
            )}

            {activeSection === 'editor-workspace' && (
              <MonacoEditorPanel
                tabs={tabs}
                activeTabPath={activeTabPath}
                settings={settings}
                columnSelectionMode={columnSelectionMode}
                workspacePath={workspacePath}
                gitHunks={gitHunks}
                activeHunkPeek={activeHunkPeek}
                diagnostics={diagnostics}
                canGoBack={navigationHistory.getState().canGoBack}
                canGoForward={navigationHistory.getState().canGoForward}
                runningFile={runningFile}
                jumpRequest={jumpRequest}
                onGoBack={() => void editorService.runGoAction('go.back')}
                onGoForward={() => void editorService.runGoAction('go.forward')}
                onOpenResource={(fp, ln, col, endLn, endCol) => {
                  void handleOpenFile(fp, ln, col, endLn, endCol);
                }}
                onCloseHunkPeek={() => setActiveHunkPeek(null)}
                onJumpToHunk={(dir) => {
                  void editorService.runGoAction(dir > 0 ? 'go.nextChange' : 'go.previousChange');
                }}
                onToggleAssistant={() => setShowAssistant((v) => !v)}
                onSelectTab={activateTabWithHistory}
                onCloseTab={handleRequestCloseTab}
                onChangeContent={(path, value) => {
                  setTabs((prev) =>
                    prev.map((t) =>
                      t.path === path
                        ? { ...t, content: value, isDirty: value !== t.savedContent }
                        : t
                    )
                  );
                }}
                onCursorChange={(path, line, col) => {
                  setTabs((prev) =>
                    prev.map((t) =>
                      t.path === path ? { ...t, cursorLine: line, cursorColumn: col } : t
                    )
                  );
                }}
                onSelectionChange={(path, text, range) => {
                  setSelectionInfo(text ? { path, text, range } : null);
                }}
                onSaveTab={handleSaveTab}
                onRunTab={handleRunTab}
                onOpenCommandPalette={() => setCommandPaletteOpen(true)}
                onTriggerAssistantAction={(prompt) => {
                  setShowAssistant(true);
                  setQueuedPrompt({ text: prompt, seq: Date.now() });
                }}
                onToggleBreakpointAtLine={(fp, rel, ln) => {
                  debugService.toggleBreakpoint(fp, rel, ln);
                  void bridge.debug?.setBreakpoints(debugService.getBreakpoints());
                }}
                onEvaluateHoverVariable={async (expr) => {
                  const res = await bridge.debug?.evaluate(expr, debugSnapshot.activeFrameIndex);
                  return res && !res.isError ? res.result : null;
                }}
                welcomeContext={{
                  recentEntries: recentItems,
                  showWelcomeOnStartup,
                  onToggleWelcomeOnStartup: (v) => {
                    setShowWelcomeOnStartup(v);
                    try {
                      localStorage.setItem('forgemind.showWelcomeOnStartup', String(v));
                    } catch {
                      // ignore
                    }
                  },
                  walkthroughDoneSteps,
                  onToggleWalkthroughStep: (stepId) => {
                    setWalkthroughDoneSteps((prev) => {
                      const next = { ...prev, [stepId]: !prev[stepId] };
                      try {
                        localStorage.setItem('forgemind.walkthroughProgress.v1', JSON.stringify(next));
                      } catch {
                        // ignore
                      }
                      return next;
                    });
                  },
                  onSelectWalkthrough: (wtId) =>
                    openVirtualTab(`walkthrough://${wtId}`, `Walkthrough: ${wtId}`),
                  onNewFile: () => {
                    setNewFileError(null);
                    setNewFileName('');
                    setNewFileModalOpen(true);
                  },
                  onOpenFile: () => void handleOpenFileDialog(),
                  onOpenFolder: () => void handlePickFolder(),
                  onOpenRecent: (p, kind) => {
                    if (kind === 'file') void handleOpenFile(p, 1);
                    else switchWorkspaceRoot(p, p.split(/[/\\]/).pop() || p);
                  },
                  onRunCommand: (cmdId) => {
                    void commandExecutor.execute(cmdId, getExecutionContext());
                  },
                }}
              />
            )}

            {activeSection === 'file-explorer' && (
              <div className="flex h-full flex-col bg-[#1F1F1F]">
                <SectionHeader
                  title="File Explorer"
                  subtitle="Workspace directory tree, Search, Outline Symbols, Timeline, and file operations."
                  maturity="live"
                />
                <div className="min-h-0 flex-1">
                  <ProjectExplorerPanel
                    workspaceName={workspaceName}
                    workspacePath={workspacePath}
                    tree={fileTree}
                    activeFilePath={activeTabPath}
                    activeTabContent={activeTab?.content}
                    activeTabLanguage={activeTab?.language}
                    gitStatus={gitStatus}
                    isDesktop={bridge.isDesktop}
                    onOpenFile={handleOpenFile}
                    onOpenDiff={handleOpenDiff}
                    onSearchContent={(q) => bridge.workspace.searchFiles(workspacePath, q)}
                    onReplaceInFiles={handleReplaceInFiles}
                    onRefresh={() => refreshWorkspace(workspacePath)}
                    onCreateEntry={async (parentPath, name, kind) => {
                      await bridge.workspace.createEntry(workspacePath, parentPath, name, kind);
                      refreshWorkspace(workspacePath);
                    }}
                    onRenameEntry={async (oldPath, newName) => {
                      await bridge.workspace.renameEntry(workspacePath, oldPath, newName);
                      refreshWorkspace(workspacePath);
                    }}
                    onDeleteEntry={async (targetPath) => {
                      await bridge.workspace.deleteEntry(workspacePath, targetPath);
                      handleCloseTab(targetPath);
                      refreshWorkspace(workspacePath);
                    }}
                  />
                </div>
              </div>
            )}

            {activeSection === 'integrated-terminal' && (
              <div className="flex h-full flex-col bg-[#18191C]">
                <SectionHeader
                  title="Integrated Terminal"
                  subtitle="Multi-session PowerShell & CMD workspace runtime."
                  maturity="live"
                />
                <div className="min-h-0 flex-1">
                  <TerminalPanel
                    workspacePath={workspacePath}
                    defaultShell={settings.terminalShell}
                    isDesktop={bridge.isDesktop}
                    outputLogs={outputLogs}
                    diagnostics={diagnostics}
                    debugConsoleEntries={debugSnapshot.consoleEntries}
                    onEvaluateDebugExpression={async (expr) => {
                      debugService.appendConsole('input', `> ${expr}`);
                      const res = (await bridge.debug?.evaluate(expr, debugSnapshot.activeFrameIndex)) ?? {
                        result: 'No active debug session',
                        isError: true,
                      };
                      debugService.appendConsole(res.isError ? 'error' : 'result', res.result);
                      return res;
                    }}
                    onClearDebugConsole={() => debugService.clearConsole()}
                    onAddProblemDiagnostics={(items) => {
                      setDiagnostics((prev) => [...prev, ...items].slice(-200));
                    }}
                    onRefreshDiagnostics={() => refreshDiagnostics(workspacePath)}
                    onOpenDiagnostic={(d) => handleOpenFile(d.file, d.line)}
                    fullHeight
                  />
                </div>
              </div>
            )}

            {activeSection === 'agent-command-center' && (
              <AgentCommandCenterSection
                workspaceName={workspaceName}
                workspacePath={workspacePath}
              />
            )}

            {activeSection === 'research-studio' && (
              <ResearchStudioSection workspacePath={workspacePath} />
            )}

            {activeSection === 'project-intelligence' && (
              <ProjectIntelligenceSection
                workspacePath={workspacePath}
                intelligence={intelligence}
                loading={intelLoading}
                onRefresh={() => refreshIntelligence(workspacePath)}
                onOpenFile={handleOpenFile}
              />
            )}

            {activeSection === 'memory-center' && (
              <MemoryCenterSection workspacePath={workspacePath} />
            )}

            {activeSection === 'truth-engine' && (
              <TruthEngineSection
                workspacePath={workspacePath}
                intelligence={intelligence}
                isDesktop={bridge.isDesktop}
                results={truthResults}
                onRecordResult={(r) => setTruthResults((prev) => [r, ...prev])}
                onLog={appendLog}
              />
            )}

            {activeSection === 'live-preview' && (
              <LivePreviewSection
                workspaceName={workspaceName}
                workspacePath={workspacePath}
                onSwitchWorkspace={(rootPath, name) => {
                  setWorkspacePath(rootPath);
                  if (name) setWorkspaceName(name);
                  setTabs([]);
                  setActiveTabPath(null);
                  refreshWorkspace(rootPath);
                  appendLog(`[Project] Switched active workspace to ${rootPath}`);
                }}
                onRefreshWorkspace={() => refreshWorkspace(workspacePath)}
              />
            )}

            {activeSection === 'domain-hub' && (
              <DomainHubSection
                workspacePath={workspacePath}
                requestedFilter={extFilterRequest}
                onRunScript={async (scriptName) => {
                  setShowTerminal(true);
                  setRequestedTerminalTab({ tab: 'output', seq: Date.now() });
                  appendLog(`[npm run ${scriptName}] Starting...`);
                  try {
                    const res = await engineClient.runWorkspace({
                      workspace_root: workspacePath,
                      command: 'npm',
                      args: ['run', scriptName],
                    });
                    if (res.stdout) appendLog(res.stdout.trimEnd());
                    if (res.stderr) appendLog(`[stderr] ${res.stderr.trimEnd()}`);
                    appendLog(`[npm run ${scriptName}] Exit ${res.exitCode} (${res.durationMs}ms)`);
                  } catch (err) {
                    appendLog(`[npm error] ${err instanceof Error ? err.message : String(err)}`);
                  }
                }}
              />
            )}

            {activeSection === 'security-governance' && (
              <SecurityGovernanceSection
                workspacePath={workspacePath}
                report={securityReport}
                loading={securityLoading}
                onRunAudit={() => runSecurityAudit(workspacePath)}
                onOpenFile={handleOpenFile}
              />
            )}

            {activeSection === 'settings' && (
              <SettingsSection
                workspacePath={workspacePath}
                settings={settings}
                registry={commandRegistry}
                onUpdateSettings={updateSettings}
                onResetSettings={() => updateSettings(DEFAULT_SETTINGS)}
                onPickFolder={handlePickFolder}
              />
            )}
          </div>

          {showTerminal && activeSection !== 'integrated-terminal' && (
            <>
              <div
                onMouseDown={(e) => startResize('terminal', e, terminalHeight)}
                className="h-[2px] shrink-0 cursor-row-resize border-t border-[#2A2D34] bg-transparent transition hover:bg-[#3B82F6]/60"
                title="Drag to resize Terminal"
              />
              <div style={{ height: terminalHeight }} className="shrink-0">
                <TerminalPanel
                  workspacePath={workspacePath}
                  defaultShell={settings.terminalShell}
                  isDesktop={bridge.isDesktop}
                  outputLogs={outputLogs}
                  diagnostics={diagnostics}
                  debugConsoleEntries={debugSnapshot.consoleEntries}
                  onEvaluateDebugExpression={async (expr) => {
                    debugService.appendConsole('input', `> ${expr}`);
                    const res = (await bridge.debug?.evaluate(expr, debugSnapshot.activeFrameIndex)) ?? {
                      result: 'No active debug session',
                      isError: true,
                    };
                    debugService.appendConsole(res.isError ? 'error' : 'result', res.result);
                    return res;
                  }}
                  onClearDebugConsole={() => debugService.clearConsole()}
                  onAddProblemDiagnostics={(items) => {
                    setDiagnostics((prev) => [...prev, ...items].slice(-200));
                  }}
                  requestedTab={requestedTerminalTab}
                  onRefreshDiagnostics={() => refreshDiagnostics(workspacePath)}
                  onOpenDiagnostic={(d) => handleOpenFile(d.file, d.line)}
                  onClosePanel={() => setShowTerminal(false)}
                />
              </div>
            </>
          )}
        </div>

        {showAssistant && (
          <>
            <div
              onMouseDown={(e) => startResize('assistant', e, assistantWidth)}
              className="w-[2px] shrink-0 cursor-col-resize bg-transparent transition hover:bg-[#3B82F6]/60"
              title="Drag to resize Forgemind Engine"
            />
            <div style={{ width: assistantWidth }} className="h-full shrink-0">
              {assistantRuntime === 'native' && window.agent ? (
                <AgentPanel
                  workspacePath={workspacePath}
                  workspaceName={workspaceName}
                  fileTree={fileTree}
                  activeTab={activeTab}
                  selectionText={
                    selectionInfo && activeTab && selectionInfo.path === activeTab.path
                      ? selectionInfo.text
                      : undefined
                  }
                  selectionRange={
                    selectionInfo && activeTab && selectionInfo.path === activeTab.path
                      ? selectionInfo.range
                      : undefined
                  }
                  onOpenFile={handleOpenFile}
                  onOpenEditDiff={handleOpenEditDiff}
                  onRefreshWorkspace={() => refreshWorkspace(workspacePath)}
                  onSwitchToPythonEngine={() => setAssistantRuntime('python')}
                  onClose={() => setShowAssistant(false)}
                />
              ) : (
                <AssistantPanel
                  workspacePath={workspacePath}
                  fileTree={fileTree}
                  openTabs={tabs}
                  activeTab={activeTab}
                  gitStatus={gitStatus}
                  workspaceName={workspaceName}
                  isDesktop={bridge.isDesktop}
                  onOpenFile={handleOpenFile}
                  onOpenEditDiff={handleOpenEditDiff}
                  onApplyEdits={handleApplyAssistantEdits}
                  onRevertEdit={handleRevertAssistantEdit}
                  onSwitchToNativeSdk={
                    window.agent ? () => setAssistantRuntime('native') : undefined
                  }
                  onClose={() => setShowAssistant(false)}
                  onNavigateSection={setActiveSection}
                  queuedPrompt={queuedPrompt}
                />
              )}
            </div>
          </>
        )}
      </div>

      <StatusBar
        workspacePath={workspacePath}
        gitStatus={gitStatus}
        activeTab={activeTab}
        activeSection={activeSection}
        settings={settings}
        showTerminal={showTerminal}
        showAssistant={showAssistant}
        lastTruthSummary={lastTruthSummary}
        errorCount={errorCount}
        warningCount={warningCount}
        pendingChord={pendingChord}
        zoomLevel={zoomLevel}
        columnSelection={columnSelectionMode}
        onToggleColumnSelection={() => {
          void editorService.runSelectionAction('selection.columnSelectionMode');
        }}
        onToggleTerminal={() => setShowTerminal((v) => !v)}
        onToggleAssistant={() => setShowAssistant((v) => !v)}
        onOpenTruthEngine={() => setActiveSection('truth-engine')}
        onOpenSettings={() => setActiveSection('settings')}
      />

      <CommandPalette
        open={commandPaletteOpen}
        mode={paletteMode}
        initialPrefix={paletteInitialPrefix}
        workspacePath={workspacePath}
        activeTab={activeTab}
        recentFiles={recentItems}
        fileTree={fileTree}
        cachedWorkspaceFiles={cachedWorkspaceFiles}
        registry={commandRegistry}
        executor={commandExecutor}
        getContext={getExecutionContext}
        onClose={() => {
          setCommandPaletteOpen(false);
          setPaletteInitialPrefix(undefined);
        }}
        onSelectSection={setActiveSection}
        onOpenFile={handleOpenFile}
        onJumpToLine={(line, col = 1) => {
          if (!activeTabPath) return;
          navigationHistory.push({ filePath: activeTabPath, line, column: col });
          setJumpRequest({ path: activeTabPath, line, column: col, seq: Date.now() });
        }}
        onSearchWorkspaceSymbols={async (q) => {
          if (typeof window !== 'undefined' && window.api?.searchWorkspaceSymbols && workspacePath) {
            return window.api.searchWorkspaceSymbols(workspacePath, q);
          }
          // Browser preview fallback using open tabs + cached file tree
          const out: WorkspaceSymbolEntry[] = [];
          const qLow = q.toLowerCase();
          for (const t of tabs) {
            for (const s of extractDocumentSymbols(t.content, t.language)) {
              if (!qLow || s.name.toLowerCase().includes(qLow)) {
                out.push({ ...s, path: t.path, relativePath: t.relativePath });
              }
            }
          }
          return out;
        }}
        onPickFolder={handlePickFolder}
        onSaveFile={() => handleSaveTab()}
        onToggleTerminal={() => setShowTerminal((v) => !v)}
      />

      {/* MRU Editor Switcher (Ctrl+Tab hold Ctrl) */}
      {mruSwitcherOpen && (
        <div
          data-focus-zone="palette"
          data-testid="mru-switcher"
          className="fixed inset-0 z-50 flex items-start justify-center bg-black/40 pt-16"
          onMouseDown={() => setMruSwitcherOpen(false)}
        >
          <div className="w-full max-w-md rounded-md border border-[#3C3C3C] bg-[#252526] py-1.5 shadow-2xl">
            <div className="border-b border-[#333333] px-3 py-1 text-[11px] font-medium text-[#9CA3AF]">
              Recently Used Editors (release Ctrl to open)
            </div>
            {(() => {
              const pool =
                mruTabPaths.filter((p) => tabs.some((t) => t.path === p)).length > 0
                  ? mruTabPaths.filter((p) => tabs.some((t) => t.path === p))
                  : tabs.map((t) => t.path);
              return pool.map((p, idx) => {
                const t = tabs.find((x) => x.path === p);
                if (!t) return null;
                return (
                  <button
                    key={t.path}
                    type="button"
                    onClick={() => {
                      setMruSwitcherOpen(false);
                      activateTabWithHistory(t.path);
                    }}
                    className={`flex w-full items-center justify-between px-3 py-1.5 text-left text-xs ${
                      idx === mruSwitcherIndex ? 'bg-[#04395E] text-white' : 'text-[#CCCCCC]'
                    }`}
                  >
                    <span className="truncate font-medium">{t.name}</span>
                    <span className="truncate font-mono text-[10.5px] text-[#868686]">
                      {t.relativePath}
                    </span>
                  </button>
                );
              });
            })()}
          </div>
        </div>
      )}

      {/* New Named File Dialog */}
      {newFileModalOpen && (
        <div
          data-focus-zone="dialog"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60"
          onMouseDown={() => setNewFileModalOpen(false)}
        >
          <form
            onMouseDown={(e) => e.stopPropagation()}
            onSubmit={(e) => {
              e.preventDefault();
              void handleCreateNamedFile(newFileName);
            }}
            className="w-full max-w-md rounded-md border border-[#3C3C3C] bg-[#202022] p-4 shadow-2xl"
          >
            <h3 className="text-sm font-medium text-[#E5E5E5]">New File in Workspace</h3>
            <p className="mt-1 text-xs text-[#868686]">
              Relative path inside {workspaceName} (e.g. src/utils/helper.ts)
            </p>
            <input
              autoFocus
              value={newFileName}
              onChange={(e) => {
                setNewFileName(e.target.value);
                setNewFileError(null);
              }}
              placeholder="path/to/file.ts"
              className="mt-3 w-full rounded border border-[#2B2B2B] bg-[#141416] px-2.5 py-1.5 text-xs text-[#E5E5E5] outline-none focus:border-[#0078D4]"
            />
            {newFileError && <div className="mt-1.5 text-xs text-rose-400">{newFileError}</div>}
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setNewFileModalOpen(false)}
                className="rounded border border-[#2B2B2B] px-3 py-1 text-xs text-[#CCCCCC] hover:bg-[#2A2D34]"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="rounded bg-[#0078D4] px-3 py-1 text-xs font-medium text-white hover:bg-[#1084DD]"
              >
                Create File
              </button>
            </div>
          </form>
        </div>
      )}

      {/* New Window with Profile Dialog */}
      {profileModalOpen && (
        <div
          data-focus-zone="dialog"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60"
          onMouseDown={() => setProfileModalOpen(false)}
        >
          <div
            onMouseDown={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-md border border-[#3C3C3C] bg-[#202022] p-4 shadow-2xl"
          >
            <h3 className="text-sm font-medium text-[#E5E5E5]">IDE Profiles & New Window</h3>
            <p className="mt-1 text-xs text-[#868686]">
              Select a profile to open in a new window or create a custom profile.
            </p>
            <div className="mt-3 space-y-1.5">
              {profiles.map((prof) => (
                <button
                  key={prof.id}
                  type="button"
                  onClick={() => {
                    setProfileModalOpen(false);
                    void handlersRef.current?.newWindow(prof.id);
                  }}
                  className="flex w-full items-center justify-between rounded border border-[#2B2B2B] bg-[#18181A] px-3 py-2 text-left text-xs hover:border-[#0078D4]"
                >
                  <div>
                    <div className="font-medium text-[#E5E5E5]">{prof.name}</div>
                    <div className="text-[11px] text-[#868686]">{prof.description}</div>
                  </div>
                  <span className="text-[11px] text-[#3794FF]">Open</span>
                </button>
              ))}
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                try {
                  const next = createProfile(newProfileName);
                  setProfiles(next);
                  setNewProfileName('');
                  setProfileError(null);
                } catch (err) {
                  setProfileError(err instanceof Error ? err.message : String(err));
                }
              }}
              className="mt-3 flex gap-2 border-t border-[#2B2B2B] pt-3"
            >
              <input
                value={newProfileName}
                onChange={(e) => setNewProfileName(e.target.value)}
                placeholder="New profile name..."
                className="flex-1 rounded border border-[#2B2B2B] bg-[#141416] px-2.5 py-1 text-xs text-[#E5E5E5] outline-none focus:border-[#0078D4]"
              />
              <button
                type="submit"
                disabled={!newProfileName.trim()}
                className="rounded bg-[#2563EB] px-3 py-1 text-xs text-white hover:bg-[#1D4ED8] disabled:opacity-50"
              >
                Create
              </button>
            </form>
            {profileError && <div className="mt-1.5 text-xs text-rose-400">{profileError}</div>}
          </div>
        </div>
      )}

      {/* Conditional Breakpoint Dialog */}
      {conditionalBpModalOpen && activeTab && (
        <div
          data-focus-zone="dialog"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60"
          onMouseDown={() => setConditionalBpModalOpen(false)}
        >
          <form
            onMouseDown={(e) => e.stopPropagation()}
            onSubmit={(e) => {
              e.preventDefault();
              if (!conditionalBpExpr.trim()) return;
              const list = editorService.toggleBreakpoint(
                activeTab.path,
                conditionalBpExpr.trim()
              );
              appendLog(
                `Conditional breakpoint in ${activeTab.name}: ${list.map((b) => `L${b.line}(${b.condition ?? ''})`).join(', ')}`
              );
              setConditionalBpModalOpen(false);
            }}
            className="w-full max-w-md rounded-md border border-[#3C3C3C] bg-[#202022] p-4 shadow-2xl"
          >
            <h3 className="text-sm font-medium text-[#E5E5E5]">Add Conditional Breakpoint</h3>
            <p className="mt-1 text-xs text-[#868686]">
              File: {activeTab.name} · Line {activeTab.cursorLine}
            </p>
            <input
              autoFocus
              value={conditionalBpExpr}
              onChange={(e) => setConditionalBpExpr(e.target.value)}
              placeholder="Condition expression (e.g. count > 10)"
              className="mt-3 w-full rounded border border-[#2B2B2B] bg-[#141416] px-2.5 py-1.5 font-mono text-xs text-[#E5E5E5] outline-none focus:border-[#0078D4]"
            />
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConditionalBpModalOpen(false)}
                className="rounded border border-[#2B2B2B] px-3 py-1 text-xs text-[#CCCCCC] hover:bg-[#2A2D34]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={!conditionalBpExpr.trim()}
                className="rounded bg-[#0078D4] px-3 py-1 text-xs font-medium text-white disabled:opacity-50"
              >
                Set Breakpoint
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Unsaved Changes Confirmation Dialog */}
      {unsavedCloseTab && (
        <div
          data-focus-zone="dialog"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60"
          onMouseDown={() => setUnsavedCloseTab(null)}
        >
          <div
            role="dialog"
            aria-label="Unsaved Changes"
            onMouseDown={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-md border border-[#3C3C3C] bg-[#202022] p-4 shadow-2xl"
          >
            <h3 className="text-sm font-medium text-[#E5E5E5]">
              Do you want to save the changes made to {unsavedCloseTab.name}?
            </h3>
            <p className="mt-1 text-xs text-[#868686]">
              Your changes will be lost if you don't save them.
            </p>
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  const p = unsavedCloseTab.path;
                  setUnsavedCloseTab(null);
                  handleCloseTab(p);
                }}
                className="rounded border border-[#2B2B2B] px-3 py-1 text-xs text-[#CCCCCC] hover:bg-[#2A2D34]"
              >
                Don't Save
              </button>
              <button
                type="button"
                onClick={() => setUnsavedCloseTab(null)}
                className="rounded border border-[#2B2B2B] px-3 py-1 text-xs text-[#CCCCCC] hover:bg-[#2A2D34]"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={async () => {
                  const p = unsavedCloseTab.path;
                  setUnsavedCloseTab(null);
                  await handleSaveTab(p);
                  handleCloseTab(p);
                }}
                className="rounded bg-[#0078D4] px-3 py-1 text-xs font-medium text-white hover:bg-[#1084DD]"
              >
                Save
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Help Info Dialog (Welcome / Release Notes / About) */}
      {infoModal && (
        <div
          data-focus-zone="dialog"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60"
          onMouseDown={() => setInfoModal(null)}
        >
          <div
            role="dialog"
            aria-label="FORGEMIND Info"
            onMouseDown={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-md border border-[#3C3C3C] bg-[#202022] p-4 text-xs shadow-2xl"
          >
            <h3 className="text-sm font-semibold text-[#E5E5E5]">
              {infoModal === 'about'
                ? 'About FORGEMIND IDE'
                : infoModal === 'releaseNotes'
                ? 'FORGEMIND Release Notes'
                : 'Welcome to FORGEMIND IDE'}
            </h3>
            <div className="mt-2 space-y-2 text-[#CCCCCC]">
              {infoModal === 'about' && (
                <>
                  <p>FORGEMIND — Antigravity-class Engineering Workspace & Autonomous Coding Environment.</p>
                  <p className="font-mono text-[11px] text-[#9CA3AF]">
                    Runtime: {bridge.isDesktop ? 'Electron Desktop IDE' : 'Browser Workbench + FastAPI Engine'}
                  </p>
                  <p className="font-mono text-[11px] text-[#9CA3AF]">
                    Workspace: {workspacePath || 'None'}
                  </p>
                </>
              )}
              {infoModal === 'releaseNotes' && (
                <ul className="list-disc space-y-1 pl-4">
                  <li>Central Command Registry unifying Menus, Shortcuts, and Command Palette.</li>
                  <li>Two-key Chord Shortcut Engine (Ctrl+K Ctrl+O, Ctrl+K S, Ctrl+K F) with StatusBar chord indicator.</li>
                  <li>Interactive Keyboard Shortcuts customizer with conflict detection & JSON export/import.</li>
                  <li>RAM-only OpenAI GPT-4o Mini integration & Autonomous Engineering Agent.</li>
                </ul>
              )}
              {infoModal === 'welcome' && (
                <ul className="list-disc space-y-1 pl-4">
                  <li>Ctrl+Shift+P: Open Unified Command Palette.</li>
                  <li>Ctrl+P: Quick Open any workspace file.</li>
                  <li>Ctrl+K Ctrl+O: Open Workspace Folder.</li>
                  <li>Ctrl+K Ctrl+S: Customize Keyboard Shortcuts.</li>
                </ul>
              )}
            </div>
            <div className="mt-4 flex justify-end">
              <button
                type="button"
                onClick={() => setInfoModal(null)}
                className="rounded bg-[#0078D4] px-3 py-1 text-xs font-medium text-white hover:bg-[#1084DD]"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      <FloatingDebugToolbar
        snapshot={debugSnapshot}
        onAction={(actionId) => void runDebugMenuAction(actionId as RunActionId)}
      />

      <QuickPickModal
        request={quickPickRequest}
        onClose={() => setQuickPickRequest(null)}
      />

      <AboutModal
        open={aboutModalOpen}
        onClose={() => setAboutModalOpen(false)}
        runtimeInfo={runtimeInfo}
      />

      <FeedbackModal
        open={feedbackModalOpen}
        onClose={() => setFeedbackModalOpen(false)}
        onSubmitted={(summary) => appendLog(`[Feedback] ${summary}`)}
      />
    </div>
  );
};
