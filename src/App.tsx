import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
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
  getGroupedRecentItems,
  loadRecentItems,
  popClosedEditor,
  pruneMissingRecentItems,
  pushClosedEditor,
  recordRecentItem,
  canReopenClosedEditor,
  type RecentEntry,
} from './core/services/RecentItemsService';
import {
  getFileSystemProvider,
  type FileEncoding,
  type FileEol,
  type FsWatchEvent,
} from './core/fs';
import {
  isWorkspaceTrusted,
  trustWorkspace,
} from './core/services/WorkspaceTrustService';
import { validateNewFilePathInput } from './utils/entryNameValidator';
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
import { runFileAction, type FileActionId } from './renderer/commands/fileActions';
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
  glassIntensity: 100,
  material: 'auto',
  reduceMotion: false,
  accentPreset: 'cobalt',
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

function updateTreeNodeChildren(nodes: FileNode[], targetDir: string, children: FileNode[]): FileNode[] {
  return nodes.map((node) => {
    if (node.path === targetDir) {
      return { ...node, children, loaded: true };
    }
    if (node.children) {
      return { ...node, children: updateTreeNodeChildren(node.children, targetDir, children) };
    }
    return node;
  });
}

function saveWorkspaceSessionState(rootPath: string, tabs: EditorTab[], activePath: string | null) {
  if (!rootPath || typeof localStorage === 'undefined') return;
  try {
    const filePaths = tabs
      .filter((t) => !t.isDiff && !t.path.startsWith('untitled://') && !t.path.startsWith('welcome://') && !t.path.startsWith('walkthrough://'))
      .map((t) => t.path);
    localStorage.setItem(
      `forgemind.workspaceSession.${encodeURIComponent(rootPath)}`,
      JSON.stringify({ filePaths, activePath })
    );
  } catch {
    // ignore storage errors
  }
}

function loadWorkspaceSessionState(rootPath: string): { filePaths: string[]; activePath: string | null } | null {
  if (!rootPath || typeof localStorage === 'undefined') return null;
  try {
    if (localStorage.getItem('forgemind.window.restoreWindows') === 'false') return null;
    const raw = localStorage.getItem(`forgemind.workspaceSession.${encodeURIComponent(rootPath)}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { filePaths?: string[]; activePath?: string | null };
    return {
      filePaths: Array.isArray(parsed.filePaths) ? parsed.filePaths : [],
      activePath: parsed.activePath ?? null,
    };
  } catch {
    return null;
  }
}

export const App: React.FC = () => {
  const bridge = getBridge();
  const fsProvider = getFileSystemProvider();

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
  const [extraRootTrees, setExtraRootTrees] = useState<Array<{ rootPath: string; name: string; tree: FileNode[] }>>([]);
  const [workspaceTrusted, setWorkspaceTrusted] = useState<boolean>(true);
  const [trustPromptRoot, setTrustPromptRoot] = useState<{ rootPath: string; name: string } | null>(null);
  const [conflictModal, setConflictModal] = useState<{
    tab: EditorTab;
    reason: 'save' | 'external';
    diskContent?: string;
  } | null>(null);
  const [externalConflictPaths, setExternalConflictPaths] = useState<Record<string, boolean>>({});
  const [pendingCloseDecision, setPendingCloseDecision] = useState<{
    kind: 'window' | 'folder';
  } | null>(null);
  const [missingRecentTarget, setMissingRecentTarget] = useState<RecentEntry | null>(null);
  const [limitedBannerDismissed, setLimitedBannerDismissed] = useState<boolean>(false);
  const selectedExplorerDirRef = useRef<string>('');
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
  const [adaptiveBlurScale, setAdaptiveBlurScale] = useState<number>(1);
  const lowFpsCountRef = useRef(0);
  const highFpsCountRef = useRef(0);

  const handleFpsSample = useCallback((fpsValue: number) => {
    if (fpsValue < 45) {
      highFpsCountRef.current = 0;
      lowFpsCountRef.current += 1;
      if (lowFpsCountRef.current >= 3) {
        setAdaptiveBlurScale((prev) => (prev > 0.55 ? 0.5 : prev));
      }
    } else if (fpsValue >= 55) {
      lowFpsCountRef.current = 0;
      highFpsCountRef.current += 1;
      if (highFpsCountRef.current >= 3) {
        setAdaptiveBlurScale((prev) => (prev < 1 ? 1 : prev));
      }
    } else {
      lowFpsCountRef.current = 0;
      highFpsCountRef.current = 0;
    }
  }, []);

  useEffect(() => {
    if (typeof document === 'undefined') return;
    const root = document.documentElement;
    const motionQuery = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    const transparencyQuery = window.matchMedia?.('(prefers-reduced-transparency: reduce)');
    let activeMaterialClass: string = 'mat-css';
    let disposed = false;

    const applyDomState = () => {
      if (disposed) return;
      const intensity = Math.max(0, Math.min(100, settings.glassIntensity ?? 100)) / 100;
      const matSetting = settings.material ?? 'auto';
      const solidRequested =
        matSetting === 'solid' || Boolean(transparencyQuery?.matches) || intensity === 0;
      const reduceMotion = Boolean(settings.reduceMotion) || Boolean(motionQuery?.matches);

      root.classList.remove('mat-acrylic', 'mat-vibrancy', 'mat-css', 'mat-solid');
      if (solidRequested) {
        root.classList.add('mat-solid');
        root.style.setProperty('--glass-blur-scale', '0');
        root.style.setProperty('--glass-alpha-scale', '1');
      } else {
        root.classList.add(activeMaterialClass);
        root.style.setProperty(
          '--glass-blur-scale',
          String(Number((intensity * adaptiveBlurScale).toFixed(3)))
        );
        const nativeAlphaMul =
          activeMaterialClass === 'mat-acrylic' || activeMaterialClass === 'mat-vibrancy'
            ? 0.78
            : 1;
        root.style.setProperty(
          '--glass-alpha-scale',
          String(Number(((0.45 + 0.55 * intensity) * nativeAlphaMul).toFixed(3)))
        );
      }

      root.classList.toggle('reduce-motion', reduceMotion);
      root.dataset.accent = settings.accentPreset ?? 'cobalt';
    };

    const syncMaterial = async () => {
      const matSetting = settings.material ?? 'auto';
      if (bridge.window.setMaterial) {
        try {
          const res = await bridge.window.setMaterial(matSetting);
          activeMaterialClass = res.className || 'mat-css';
        } catch {
          activeMaterialClass = matSetting === 'solid' ? 'mat-solid' : 'mat-css';
        }
      } else if (bridge.window.getMaterialClass) {
        try {
          activeMaterialClass = await bridge.window.getMaterialClass();
        } catch {
          activeMaterialClass = 'mat-css';
        }
      } else {
        activeMaterialClass = matSetting === 'solid' ? 'mat-solid' : 'mat-css';
      }
      applyDomState();
    };

    void syncMaterial();
    motionQuery?.addEventListener?.('change', applyDomState);
    transparencyQuery?.addEventListener?.('change', applyDomState);
    return () => {
      disposed = true;
      motionQuery?.removeEventListener?.('change', applyDomState);
      transparencyQuery?.removeEventListener?.('change', applyDomState);
    };
  }, [
    adaptiveBlurScale,
    bridge.window,
    settings.accentPreset,
    settings.glassIntensity,
    settings.material,
    settings.reduceMotion,
  ]);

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
        if (rootPath.startsWith('browser://')) {
          const tree = await fsProvider.readDir(rootPath, rootPath);
          setFileTree(tree);
          return tree;
        }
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
    [appendLog, bridge, fsProvider]
  );

  const handleLoadDirChildren = useCallback(
    async (rootOwner: string, dirPath: string) => {
      try {
        const children = await fsProvider.readDir(rootOwner, dirPath);
        if (rootOwner === workspacePath) {
          setFileTree((prev) => updateTreeNodeChildren(prev, dirPath, children));
        } else {
          setExtraRootTrees((prev) =>
            prev.map((r) =>
              r.rootPath === rootOwner
                ? { ...r, tree: updateTreeNodeChildren(r.tree, dirPath, children) }
                : r
            )
          );
        }
      } catch (err) {
        appendLog(`Read folder failed: ${err instanceof Error ? err.message : String(err)}`);
      }
    },
    [appendLog, fsProvider, workspacePath]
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
      const safeRoot = info?.rootPath || '';
      const safeName = info?.name || safeRoot.split(/[\\/]/).filter(Boolean).pop() || 'FORGEMIND';
      setWorkspacePath(safeRoot);
      setWorkspaceName(safeName);
      appendLog(`Workspace initialized: ${safeRoot}`);
      const tree = await refreshWorkspace(safeRoot);
      refreshIntelligence(safeRoot);
      refreshDiagnostics(safeRoot);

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
      endColumn?: number,
      opts?: { forceReadLarge?: boolean; forceReadBinary?: boolean; rootOverride?: string }
    ) => {
      const existing = tabs.find((t) => t.path === targetPath);
      if (existing && !opts?.forceReadLarge && !opts?.forceReadBinary) {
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
      const effectiveRoot = opts?.rootOverride || workspacePath || targetPath;
      if (!effectiveRoot) return;
      try {
        const file = await fsProvider.readFile(effectiveRoot, targetPath, {
          forceReadLarge: opts?.forceReadLarge,
          forceReadBinary: opts?.forceReadBinary,
        });
        const name = file.name || file.relativePath.split('/').pop() || file.relativePath;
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
          isImage: file.isImage,
          dataUrl: file.dataUrl,
          size: file.size,
          mtimeMs: file.mtimeMs,
          encoding: file.encoding,
          eol: file.eol,
          rootPath: effectiveRoot,
          cursorLine: line,
          cursorColumn: column ?? 1,
        };
        setTabs((prev) => {
          const has = prev.some((t) => t.path === file.path);
          return has ? prev.map((t) => (t.path === file.path ? nextTab : t)) : [...prev, nextTab];
        });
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
    [activateTabWithHistory, appendLog, fsProvider, tabs, workspacePath]
  );

  const handleForceOpenTab = useCallback(
    async (tabPath: string, mode: 'binary' | 'large') => {
      await handleOpenFile(tabPath, 1, 1, undefined, undefined, {
        forceReadBinary: mode === 'binary',
        forceReadLarge: mode === 'large',
      });
    },
    [handleOpenFile]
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
    async (targetPath: string | null = activeTabPath, forceOverwrite = false): Promise<boolean> => {
      if (!targetPath) return false;
      const tab = tabs.find((t) => t.path === targetPath);
      if (!tab || tab.binary || tab.tooLarge || tab.isDiff) return false;
      if (tab.path.startsWith('untitled://')) {
        const saved = await fsProvider.saveAs({
          defaultName: tab.name,
          content: tab.content,
          encoding: tab.encoding,
          eol: tab.eol,
        });
        if (saved.canceled || !saved.path) return false;
        const filePath = saved.path;
        if (filePath.startsWith('/download/')) {
          appendLog(`Exported download copy: ${tab.name}`);
          return true;
        }
        const fileName = saved.name || filePath.split(/[\\/]/).pop() || tab.name;
        const rel = saved.relativePath || fileName;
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
                  mtimeMs: saved.mtimeMs,
                }
              : t
          )
        );
        setActiveTabPath(filePath);
        setRecentItems(recordRecentItem({ kind: 'file', path: filePath, label: fileName }));
        if (workspacePath) void refreshWorkspace(workspacePath);
        appendLog(`Saved ${filePath}`);
        return true;
      }

      const rootOwner = tab.rootPath || workspacePath || tab.path;
      try {
        const res = await fsProvider.writeFile(rootOwner, tab.path, tab.content, {
          encoding: tab.encoding,
          eol: tab.eol,
          expectedMtimeMs: forceOverwrite ? undefined : tab.mtimeMs,
        });
        setTabs((prev) =>
          prev.map((t) =>
            t.path === targetPath
              ? {
                  ...t,
                  savedContent: t.content,
                  isDirty: false,
                  mtimeMs: res.mtimeMs ?? t.mtimeMs,
                }
              : t
          )
        );
        setExternalConflictPaths((prev) => {
          if (!prev[targetPath]) return prev;
          const next = { ...prev };
          delete next[targetPath];
          return next;
        });
        appendLog(`Saved ${tab.relativePath}`);
        if (workspacePath) {
          void refreshWorkspace(workspacePath);
          void refreshDiagnostics(workspacePath);
        }
        return true;
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        if (msg.includes('ECONFLICT') || msg.toLowerCase().includes('modified on disk')) {
          let diskContent: string | undefined;
          try {
            const disk = await fsProvider.readFile(rootOwner, tab.path);
            diskContent = disk.content;
          } catch {
            // ignore
          }
          setConflictModal({ tab, reason: 'save', diskContent });
          return false;
        }
        appendLog(`Save failed: ${msg}`);
        return false;
      }
    },
    [activeTabPath, appendLog, fsProvider, refreshDiagnostics, refreshWorkspace, tabs, workspacePath]
  );

  const handleSaveAsTab = useCallback(
    async (targetPath: string | null = activeTabPath) => {
      if (!targetPath) return;
      const tab = tabs.find((t) => t.path === targetPath);
      if (!tab || tab.isDiff) return;
      const saved = await fsProvider.saveAs({
        defaultName: tab.name,
        content: tab.content,
        encoding: tab.encoding,
        eol: tab.eol,
      });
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
                mtimeMs: saved.mtimeMs,
              }
            : t
        )
      );
      setActiveTabPath(filePath);
      setRecentItems(recordRecentItem({ kind: 'file', path: filePath, label: fileName }));
      if (workspacePath) void refreshWorkspace(workspacePath);
      appendLog(`Saved As: ${filePath}`);
    },
    [activeTabPath, appendLog, fsProvider, refreshWorkspace, tabs, workspacePath]
  );

  const handleSaveAllFiles = useCallback(async () => {
    for (const tab of tabs) {
      if ((tab.isDirty || (tab.path.startsWith('untitled://') && tab.content.length > 0)) && !tab.isDiff && !tab.binary && !tab.tooLarge) {
        await handleSaveTab(tab.path);
      }
    }
  }, [handleSaveTab, tabs]);

  const handleCloseTab = useCallback(
    (targetPath: string) => {
      const closing = tabs.find((t) => t.path === targetPath);
      if (closing && !closing.isDiff && !closing.path.startsWith('welcome://') && !closing.path.startsWith('walkthrough://')) {
        pushClosedEditor({
          path: closing.path,
          name: closing.name,
          isUntitled: closing.path.startsWith('untitled://'),
          content: closing.path.startsWith('untitled://') ? closing.content : undefined,
          line: closing.cursorLine || 1,
          column: closing.cursorColumn || 1,
        });
      }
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
    [activeTabPath, tabs]
  );

  const handleRequestCloseTab = useCallback(
    (targetPath: string | null = activeTabPath) => {
      if (!targetPath) return;
      const tab = tabs.find((t) => t.path === targetPath);
      const needsPrompt =
        tab &&
        !tab.isDiff &&
        (tab.isDirty || (tab.path.startsWith('untitled://') && tab.content.length > 0));
      if (needsPrompt && tab) {
        setUnsavedCloseTab(tab);
        return;
      }
      handleCloseTab(targetPath);
    },
    [activeTabPath, handleCloseTab, tabs]
  );

  const handleNewTextFile = useCallback(() => {
    const idx = untitledCounterRef.current++;
    const path = `untitled://Untitled-${idx}`;
    const tab: EditorTab = {
      path,
      relativePath: `Untitled-${idx}`,
      name: `Untitled-${idx}`,
      language: 'plaintext',
      content: '',
      savedContent: '',
      isDirty: false,
      encoding: 'utf8',
      eol: 'LF',
      cursorLine: 1,
      cursorColumn: 1,
    };
    setTabs((prev) => [...prev, tab]);
    activateTabWithHistory(path);
    setActiveSection('editor-workspace');
    appendLog(`Created buffer Untitled-${idx}`);
  }, [activateTabWithHistory, appendLog]);

  const handleCreateNamedFile = useCallback(
    async (fileNameInput: string) => {
      const check = validateNewFilePathInput(fileNameInput);
      if (!check.valid || !check.segments) {
        setNewFileError(check.error || 'Enter a valid file name or relative path.');
        return;
      }
      const cleanedPath = check.segments.join('/');
      if (!workspacePath) {
        setNewFileError('Open a workspace folder first.');
        return;
      }
      const baseDir = selectedExplorerDirRef.current || workspacePath;
      try {
        const created = await fsProvider.createFile(workspacePath, baseDir, cleanedPath, true);
        await refreshWorkspace(workspacePath);
        await handleOpenFile(created.path, 1);
        setNewFileModalOpen(false);
        setNewFileName('');
        setNewFileError(null);
        appendLog(`Created file ${created.relativePath}`);
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        if (msg.includes('EEXIST') || msg.toLowerCase().includes('already exists')) {
          setNewFileError(`File already exists: "${cleanedPath}". Choose a different name.`);
        } else {
          setNewFileError(msg);
        }
      }
    },
    [appendLog, fsProvider, handleOpenFile, refreshWorkspace, workspacePath]
  );

  const handleOpenFileDialog = useCallback(async () => {
    const pickedFiles = await fsProvider.pickFiles({
      defaultPath: workspacePath || undefined,
      multiSelections: true,
    });
    if (!pickedFiles || pickedFiles.length === 0) return;

    for (const picked of pickedFiles) {
      const existing = tabs.find((t) => t.path === picked.path);
      if (!existing) {
        const nextTab: EditorTab = {
          path: picked.path,
          relativePath: picked.relativePath || picked.name,
          name: picked.name,
          language: detectMonacoLanguage(picked.name),
          content: picked.content,
          savedContent: picked.content,
          isDirty: false,
          tooLarge: picked.tooLarge,
          binary: picked.binary,
          isImage: picked.isImage,
          dataUrl: picked.dataUrl,
          size: picked.size,
          mtimeMs: picked.mtimeMs,
          encoding: picked.encoding,
          eol: picked.eol,
          rootPath: workspacePath || picked.path,
          cursorLine: 1,
          cursorColumn: 1,
        };
        setTabs((prev) => [...prev, nextTab]);
      }
      activateTabWithHistory(picked.path);
      setRecentItems(recordRecentItem({ kind: 'file', path: picked.path, label: picked.name }));
    }
    setActiveSection('editor-workspace');
  }, [activateTabWithHistory, fsProvider, tabs, workspacePath]);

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
    (rootPath: string, name: string, preserveSession = true) => {
      if (workspacePath) {
        saveWorkspaceSessionState(workspacePath, tabs, activeTabPath);
      }
      selectedExplorerDirRef.current = rootPath;
      setWorkspacePath(rootPath);
      setWorkspaceName(name);
      setExtraRoots([]);
      setExtraRootTrees([]);
      setTabs([]);
      setActiveTabPath(null);
      setTabHistory([]);
      setTabHistoryIndex(-1);
      setSecurityReport(null);
      const trusted = isWorkspaceTrusted(rootPath);
      setWorkspaceTrusted(trusted);
      setTrustPromptRoot(trusted ? null : { rootPath, name });
      setRecentItems(recordRecentItem({ kind: 'folder', path: rootPath, label: name }));
      appendLog(`Switched workspace to ${rootPath}`);
      void refreshWorkspace(rootPath).then(async () => {
        if (preserveSession) {
          const restored = loadWorkspaceSessionState(rootPath);
          if (restored && restored.filePaths.length > 0) {
            for (const fp of restored.filePaths.slice(0, 8)) {
              const exists = await fsProvider.pathExists(fp).catch(() => false);
              if (exists) await handleOpenFile(fp, 1, 1, undefined, undefined, { rootOverride: rootPath });
            }
            if (restored.activePath) setActiveTabPath(restored.activePath);
          }
        }
      });
      if (!rootPath.startsWith('browser://')) {
        void refreshIntelligence(rootPath);
        void refreshDiagnostics(rootPath);
      }
    },
    [
      activeTabPath,
      appendLog,
      fsProvider,
      handleOpenFile,
      refreshDiagnostics,
      refreshIntelligence,
      refreshWorkspace,
      tabs,
      workspacePath,
    ]
  );

  const handlePickFolder = useCallback(async () => {
    const picked = await fsProvider.pickFolder({ defaultPath: workspacePath || undefined });
    if (!picked) return;
    switchWorkspaceRoot(picked.rootPath, picked.name);
  }, [fsProvider, switchWorkspaceRoot, workspacePath]);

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
    (virtualPath: string, title: string, content = '', language = 'plaintext') => {
      setTabs((prev) => {
        if (prev.some((t) => t.path === virtualPath)) return prev;
        const tab: EditorTab = {
          path: virtualPath,
          relativePath: title,
          name: title,
          content,
          savedContent: content,
          language,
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

  const handleOpenRecentEntry = useCallback(
    async (entry: RecentEntry) => {
      if (entry.path.startsWith('browser://') && fsProvider.reopenRecentBrowserHandle) {
        const res = await fsProvider.reopenRecentBrowserHandle(entry.path);
        if (!res.ok) {
          setMissingRecentTarget(entry);
          return;
        }
        if (res.rootPath) {
          switchWorkspaceRoot(res.rootPath, entry.label);
          return;
        }
        if (res.file) {
          await handleOpenFile(res.file.path, 1);
          return;
        }
      }
      const exists = await fsProvider.pathExists(entry.path).catch(() => true);
      if (!exists) {
        setMissingRecentTarget(entry);
        return;
      }
      if (entry.kind === 'file') {
        await handleOpenFile(entry.path, 1);
      } else if (entry.kind === 'workspace') {
        try {
          const payload = await fsProvider.readFile(entry.path, entry.path);
          const parsed = JSON.parse(payload.content) as { folders?: Array<{ path: string; name?: string }> };
          const primary = parsed.folders?.[0];
          if (primary?.path) {
            switchWorkspaceRoot(primary.path, primary.name || primary.path.split(/[\\/]/).pop() || 'Workspace');
            const extras = parsed.folders!.slice(1).map((f) => f.path);
            setExtraRoots(extras);
            const loadedExtras: Array<{ rootPath: string; name: string; tree: FileNode[] }> = [];
            for (const ex of extras) {
              const exTree = await fsProvider.readDir(ex, ex).catch(() => []);
              loadedExtras.push({ rootPath: ex, name: ex.split(/[\\/]/).pop() || ex, tree: exTree });
            }
            setExtraRootTrees(loadedExtras);
          }
        } catch {
          appendLog(`Failed to open workspace file: ${entry.path}`);
        }
      } else {
        switchWorkspaceRoot(entry.path, entry.label || entry.path.split(/[\\/]/).pop() || 'Workspace');
      }
    },
    [appendLog, fsProvider, handleOpenFile, switchWorkspaceRoot]
  );

  const performCloseFolder = useCallback(() => {
    if (workspacePath) {
      saveWorkspaceSessionState(workspacePath, tabs, activeTabPath);
    }
    setWorkspacePath('');
    setWorkspaceName('FORGEMIND');
    setFileTree([]);
    setExtraRoots([]);
    setExtraRootTrees([]);
    setTabs([]);
    setActiveTabPath(null);
    setTabHistory([]);
    setTabHistoryIndex(-1);
    setActiveSection('editor-workspace');
    appendLog('Closed workspace folder');
  }, [activeTabPath, appendLog, tabs, workspacePath]);

  const handleOpenRecentQuickPick = useCallback(async () => {
    const grouped = getGroupedRecentItems();
    const all = [...grouped.workspaces, ...grouped.folders, ...grouped.files];
    const picked = await showQuickPick(
      'Open Recent',
      all.map((entry) => ({
        id: entry.path,
        label: entry.label,
        description: entry.path,
        detail: entry.kind.toUpperCase(),
      })),
      'Type to filter recently opened files and folders...',
      'No recently opened items.'
    );
    if (!picked) return;
    const match = all.find((r) => r.path === picked.id);
    if (match) await handleOpenRecentEntry(match);
  }, [handleOpenRecentEntry, showQuickPick]);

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

  const handleOpenColorThemePicker = useCallback(async () => {
    const themes = [
      { id: 'standard', label: 'FORGEMIND Dark Modern (Default)', description: 'Balanced slate & cobalt accents' },
      { id: 'vivid', label: 'FORGEMIND Vivid Electric', description: 'High-contrast blue/cyan highlight accents' },
      { id: 'muted', label: 'FORGEMIND Dark Muted', description: 'Soft low-glare studio palette' },
    ] as const;
    const picked = await showQuickPick(
      'Select Color Theme',
      themes.map((t) => ({ id: t.id, label: t.label, description: t.description })),
      'Select workbench accent theme...'
    );
    if (!picked) return;
    updateSettings({ accentIntensity: picked.id as ForgeSettings['accentIntensity'] });
    appendLog(`Theme set to ${picked.label}`);
  }, [appendLog, showQuickPick, updateSettings]);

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
      canReopenClosed: canReopenClosedEditor(),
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

  const fileActionDeps = useMemo(
    () => ({
      newTextFile: handleNewTextFile,
      openNewFilePrompt: () => {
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
      openProfileDialog: () => {
        setProfileError(null);
        setNewProfileName('');
        setProfileModalOpen(true);
      },
      openFileDialog: handleOpenFileDialog,
      openFolderDialog: handlePickFolder,
      openWorkspaceFromFile: async () => {
        const picked = await fsProvider.pickFiles({
          defaultPath: workspacePath || undefined,
          multiSelections: false,
          filters: [{ name: 'FORGEMIND Workspace', extensions: ['forgemind-workspace.json', 'json'] }],
        });
        const item = picked[0];
        if (!item?.content) return;
        try {
          const parsed = JSON.parse(item.content) as { folders?: Array<{ path: string; name?: string }> };
          const primary = parsed.folders?.[0];
          if (primary?.path) {
            switchWorkspaceRoot(primary.path, primary.name || primary.path.split(/[\\/]/).pop() || 'Workspace');
            const extras = parsed.folders!.slice(1).map((f) => f.path);
            setExtraRoots(extras);
            const loadedExtras: Array<{ rootPath: string; name: string; tree: FileNode[] }> = [];
            for (const ex of extras) {
              const exTree = await fsProvider.readDir(ex, ex).catch(() => []);
              loadedExtras.push({ rootPath: ex, name: ex.split(/[\\/]/).pop() || ex, tree: exTree });
            }
            setExtraRootTrees(loadedExtras);
            setRecentItems(recordRecentItem({ kind: 'workspace', path: item.path, label: item.name || 'workspace' }));
          }
        } catch {
          appendLog('Invalid .forgemind-workspace.json file');
        }
      },
      reopenClosedEditor: async () => {
        const closed = popClosedEditor();
        if (!closed) return;
        if (closed.isUntitled) {
          const path = closed.path;
          const displayName = closed.name || closed.path.replace(/^untitled:\/\//, '') || 'Untitled';
          const tab: EditorTab = {
            path,
            relativePath: displayName,
            name: displayName,
            language: 'plaintext',
            content: closed.content || '',
            savedContent: '',
            isDirty: Boolean(closed.content),
            encoding: 'utf8',
            eol: 'LF',
            cursorLine: closed.line || 1,
            cursorColumn: closed.column || 1,
          };
          setTabs((prev) => [...prev, tab]);
          activateTabWithHistory(path);
          setActiveSection('editor-workspace');
          return;
        }
        await handleOpenFile(closed.path, closed.line || 1, closed.column || 1);
      },
      openRecentQuickPick: handleOpenRecentQuickPick,
      clearRecent: () => {
        clearStoredRecentItems();
        setRecentItems([]);
        appendLog('Cleared recently opened files and folders');
      },
      addFolderToWorkspace: async () => {
        const picked = await fsProvider.pickFolder({ defaultPath: workspacePath || undefined });
        if (!picked) return;
        if (!workspacePath) {
          switchWorkspaceRoot(picked.rootPath, picked.name);
          return;
        }
        if (picked.rootPath === workspacePath || extraRoots.includes(picked.rootPath)) return;
        const tree = await fsProvider.readDir(picked.rootPath, picked.rootPath).catch(() => []);
        setExtraRoots((prev) => [...prev, picked.rootPath]);
        setExtraRootTrees((prev) => [...prev, { rootPath: picked.rootPath, name: picked.name, tree }]);
        appendLog(`Added folder to workspace: ${picked.rootPath}`);
      },
      saveWorkspaceAs: async () => {
        const payload = JSON.stringify(
          {
            folders: [
              ...(workspacePath ? [{ path: workspacePath, name: workspaceName }] : []),
              ...extraRoots.map((p) => ({ path: p, name: p.split(/[\\/]/).pop() || p })),
            ],
            savedAt: new Date().toISOString(),
          },
          null,
          2
        );
        const saved = await fsProvider.saveAs({
          defaultName: `${workspaceName || 'forgemind'}.forgemind-workspace.json`,
          content: payload,
        });
        if (!saved.canceled && saved.path) {
          setRecentItems(
            recordRecentItem({
              kind: 'workspace',
              path: saved.path,
              label: saved.name || saved.path.split(/[\\/]/).pop() || 'workspace',
            })
          );
          appendLog(`Workspace saved: ${saved.path}`);
        }
      },
      duplicateWorkspace: async () => {
        await bridge.window.newWindow?.({ workspaceRoot: workspacePath || undefined });
        appendLog(`Duplicated workspace window for ${workspacePath}`);
      },
      saveActiveFile: () => void handleSaveTab(),
      saveAsActiveFile: () => void handleSaveAsTab(),
      saveAllFiles: handleSaveAllFiles,
      copyActiveFilePath: async () => {
        if (!activeTabObj) return;
        await navigator.clipboard?.writeText(activeTabObj.path).catch(() => {});
        appendLog(`Copied path: ${activeTabObj.path}`);
      },
      copyActiveRelativePath: async () => {
        if (!activeTabObj) return;
        await navigator.clipboard?.writeText(activeTabObj.relativePath).catch(() => {});
        appendLog(`Copied relative path: ${activeTabObj.relativePath}`);
      },
      revealActiveFileInExplorer: async () => {
        const target = activeTabObj && !activeTabObj.path.startsWith('untitled://') ? activeTabObj.path : workspacePath;
        if (!target) return;
        await fsProvider.revealInExplorer(target);
      },
      shareWorkspacePath: async () => {
        await navigator.clipboard?.writeText(workspacePath).catch(() => {});
        appendLog(`Copied workspace path: ${workspacePath}`);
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
      openColorThemePicker: handleOpenColorThemePicker,
      openSettingsJson: () => {
        openVirtualTab('settings://user-settings.json', 'settings.json', JSON.stringify(settings, null, 2), 'json');
      },
      revertActiveFile: async () => {
        if (!activeTabObj || activeTabObj.path.startsWith('untitled://')) return;
        const rootOwner = activeTabObj.rootPath || workspacePath || activeTabObj.path;
        const disk = await fsProvider.readFile(rootOwner, activeTabObj.path);
        setTabs((prev) =>
          prev.map((t) =>
            t.path === activeTabObj.path
              ? {
                  ...t,
                  content: disk.content,
                  savedContent: disk.content,
                  isDirty: false,
                  mtimeMs: disk.mtimeMs,
                }
              : t
          )
        );
        appendLog(`Reverted ${activeTabObj.relativePath} from disk`);
      },
      closeActiveEditor: () => handleRequestCloseTab(),
      closeFolder: () => {
        const hasDirty = tabs.some((t) => t.isDirty && !t.isDiff);
        if (hasDirty) {
          setPendingCloseDecision({ kind: 'folder' });
          return;
        }
        performCloseFolder();
      },
      closeWindow: () => {
        const hasDirty = tabs.some((t) => t.isDirty && !t.isDiff);
        if (hasDirty) {
          setPendingCloseDecision({ kind: 'window' });
          return;
        }
        if (bridge.isDesktop) {
          bridge.window.close();
        } else {
          appendLog('Close Window is a native desktop shell action (not allowed by browser security)');
        }
      },
      exitApp: () => {
        const hasDirty = tabs.some((t) => t.isDirty && !t.isDiff);
        if (hasDirty) {
          setPendingCloseDecision({ kind: 'window' });
          return;
        }
        if (bridge.isDesktop && bridge.window.exit) {
          void bridge.window.exit();
        } else {
          appendLog('Exit Application requires Electron desktop runtime');
        }
      },
    }),
    [
      activateTabWithHistory,
      activeTabObj,
      appendLog,
      bridge,
      extraRoots,
      fsProvider,
      gitStatus.branch,
      handleNewTextFile,
      handleOpenColorThemePicker,
      handleOpenFile,
      handleOpenFileDialog,
      handleOpenRecentQuickPick,
      handlePickFolder,
      handleRequestCloseTab,
      handleSaveAllFiles,
      handleSaveAsTab,
      handleSaveTab,
      openVirtualTab,
      performCloseFolder,
      settings,
      switchWorkspaceRoot,
      tabs,
      updateSettings,
      workspaceName,
      workspacePath,
    ]
  );

  handlersRef.current = {
    newTextFile: fileActionDeps.newTextFile,
    openNewFileDialog: fileActionDeps.openNewFilePrompt,
    newWindow: fileActionDeps.newWindow,
    openProfileWindowDialog: fileActionDeps.openProfileDialog,
    openFileDialog: fileActionDeps.openFileDialog,
    openFolderDialog: fileActionDeps.openFolderDialog,
    openWorkspaceFileDialog: fileActionDeps.openWorkspaceFromFile,
    addFolderToWorkspace: fileActionDeps.addFolderToWorkspace,
    saveWorkspaceAs: fileActionDeps.saveWorkspaceAs,
    duplicateWorkspace: fileActionDeps.duplicateWorkspace,
    saveActiveFile: fileActionDeps.saveActiveFile,
    saveAsActiveFile: fileActionDeps.saveAsActiveFile,
    saveAllFiles: fileActionDeps.saveAllFiles,
    shareWorkspacePath: fileActionDeps.shareWorkspacePath,
    shareActiveFilePath: fileActionDeps.copyActiveFilePath,
    shareWorkspaceSummary: fileActionDeps.shareWorkspaceSummary,
    toggleAutoSave: fileActionDeps.toggleAutoSave,
    revertActiveFile: fileActionDeps.revertActiveFile,
    closeActiveEditor: fileActionDeps.closeActiveEditor,
    closeFolder: fileActionDeps.closeFolder,
    closeWindow: fileActionDeps.closeWindow,
    exitApp: fileActionDeps.exitApp,
    fileMenuAction: (actionId, args) =>
      runFileAction(actionId, fileActionDeps, args as { profileId?: string } | undefined),
    reopenClosedEditor: fileActionDeps.reopenClosedEditor,
    openRecentQuickPick: fileActionDeps.openRecentQuickPick,
    clearRecent: fileActionDeps.clearRecent,
    revealInExplorer: fileActionDeps.revealActiveFileInExplorer,
    openColorTheme: fileActionDeps.openColorThemePicker,
    openSettingsJson: fileActionDeps.openSettingsJson,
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

  // Menu listener for File menu (`menu:file`)
  useEffect(() => {
    return window.api?.onMenuFile?.((payload) => {
      if (typeof payload === 'string') {
        void handlersRef.current?.fileMenuAction?.(payload as FileActionId);
        return;
      }
      if (payload.actionId === 'file.openRecentEntry' && payload.path) {
        const entry: RecentEntry = {
          kind: (payload.kind as RecentEntry['kind']) || 'file',
          path: payload.path,
          label: payload.label || payload.path.split(/[\\/]/).pop() || payload.path,
          openedAt: new Date().toISOString(),
        };
        void handleOpenRecentEntry(entry);
        return;
      }
      void handlersRef.current?.fileMenuAction?.(
        payload.actionId as FileActionId,
        payload.profileId ? { profileId: payload.profileId } : undefined
      );
    });
  }, [handleOpenRecentEntry]);

  // Sync window title dirty dot ("● "), Electron `file:state`, and persisted workspace session
  useEffect(() => {
    const dirtyTabs = tabs.filter((t) => !t.isDiff && t.isDirty);
    const curTab = tabs.find((t) => t.path === activeTabPath) ?? null;
    const activeFileKind: 'none' | 'untitled' | 'saved' = !curTab
      ? 'none'
      : curTab.path.startsWith('untitled://')
        ? 'untitled'
        : 'saved';
    const titlePrefix = dirtyTabs.length > 0 ? '● ' : '';
    const titleLabel = curTab
      ? `${curTab.name} — ${workspaceName || 'FORGEMIND'}`
      : `${workspaceName || 'FORGEMIND'}`;
    const fullTitle = `${titlePrefix}${titleLabel}`;
    if (typeof document !== 'undefined') document.title = fullTitle;
    void window.api?.setWindowTitle?.(fullTitle);

    window.api?.sendFileState?.({
      hasWorkspace: Boolean(workspacePath),
      activeFileKind,
      dirtyCount: dirtyTabs.length,
      activeDirty: Boolean(curTab?.isDirty),
      autoSave: Boolean(settings.autoSave),
      canReopenClosed: canReopenClosedEditor(),
      profiles: profiles.map((p) => ({ id: p.id, name: p.name })),
      recent: getGroupedRecentItems(),
    });
    if (workspacePath) {
      saveWorkspaceSessionState(workspacePath, tabs, activeTabPath);
    }
    commandRegistry.notifyChange();
  }, [activeTabPath, commandRegistry, profiles, recentItems, settings.autoSave, tabs, workspaceName, workspacePath]);

  // Auto Save: debounced (1000ms) + save on window blur when enabled
  useEffect(() => {
    if (!settings.autoSave) return;
    const dirtyRealTabs = tabs.filter(
      (t) =>
        t.isDirty &&
        !t.isDiff &&
        !t.binary &&
        !t.tooLarge &&
        !t.path.startsWith('untitled://') &&
        !t.path.startsWith('welcome://') &&
        !t.path.startsWith('settings://')
    );
    if (dirtyRealTabs.length === 0) return;
    const timer = setTimeout(() => {
      for (const t of dirtyRealTabs) {
        void handleSaveTab(t.path);
      }
    }, 1000);
    const onBlur = () => {
      for (const t of dirtyRealTabs) {
        void handleSaveTab(t.path);
      }
    };
    window.addEventListener('blur', onBlur);
    return () => {
      clearTimeout(timer);
      window.removeEventListener('blur', onBlur);
    };
  }, [handleSaveTab, settings.autoSave, tabs]);

  // Real-time FS watcher (`chokidar` -> `fs:changed`): silent reload clean tabs, warn on dirty external edits
  useEffect(() => {
    return window.api?.onFsChanged?.((events: FsWatchEvent[]) => {
      let needsTreeRefresh = false;
      for (const ev of events) {
        if (ev.event === 'add' || ev.event === 'unlink' || ev.event === 'addDir' || ev.event === 'unlinkDir') {
          needsTreeRefresh = true;
        }
        if (ev.event === 'change') {
          const norm = ev.path.replace(/\\/g, '/').toLowerCase();
          const match = tabs.find(
            (t) => !t.isDiff && !t.path.startsWith('untitled://') && t.path.replace(/\\/g, '/').toLowerCase() === norm
          );
          if (match) {
            if (!match.isDirty) {
              const rootOwner = match.rootPath || workspacePath || match.path;
              void fsProvider.readFile(rootOwner, match.path).then((disk) => {
                setTabs((prev) =>
                  prev.map((t) =>
                    t.path === match.path && !t.isDirty
                      ? {
                          ...t,
                          content: disk.content,
                          savedContent: disk.content,
                          mtimeMs: disk.mtimeMs,
                        }
                      : t
                  )
                );
              }).catch(() => {});
            } else {
              setExternalConflictPaths((prev) => ({ ...prev, [match.path]: true }));
              appendLog(`[Conflict] ${match.relativePath} changed on disk while buffer has unsaved edits.`);
            }
          }
        }
      }
      if (needsTreeRefresh && workspacePath) {
        void refreshWorkspace(workspacePath);
      }
    });
  }, [appendLog, fsProvider, refreshWorkspace, tabs, workspacePath]);

  const tabsRef = useRef(tabs);
  tabsRef.current = tabs;

  // Prune missing local recent paths once & handle OS `open-file` / CLI argv + window close dirty prompt
  useEffect(() => {
    if (window.api?.fs?.pathExists) {
      void pruneMissingRecentItems((p) =>
        p.startsWith('browser://') ? Promise.resolve(true) : window.api!.fs!.pathExists(p)
      ).then(setRecentItems).catch(() => {});
    }
    const handleOsPath = (item: { path: string; isDirectory: boolean }) => {
      if (item.isDirectory) {
        switchWorkspaceRoot(item.path, item.path.split(/[\\/]/).pop() || 'Workspace');
      } else {
        void handleOpenFile(item.path, 1);
      }
    };
    void window.api?.consumeOsOpenPaths?.().then((items) => {
      for (const item of items || []) handleOsPath(item);
    }).catch(() => {});
    const unsubOs = window.api?.onOsOpenPath?.(handleOsPath);
    const unsubClose = window.api?.onWindowRequestClose?.(() => {
      const hasDirty = tabsRef.current.some((t) => t.isDirty && !t.isDiff);
      if (hasDirty) {
        setPendingCloseDecision({ kind: 'window' });
      } else {
        void window.api?.confirmWindowClose?.();
      }
    });
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (tabsRef.current.some((t) => t.isDirty && !t.isDiff)) {
        e.preventDefault();
        e.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => {
      unsubOs?.();
      unsubClose?.();
      window.removeEventListener('beforeunload', onBeforeUnload);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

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
      void handleOpenRecentEntry(item);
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

  const explorerSharedProps = {
    extraRoots: extraRootTrees,
    onLoadDirChildren: handleLoadDirChildren,
    onCreateEntry: async (parentPath: string, name: string, kind: 'file' | 'directory') => {
      const targetRoot = extraRootTrees.find((r) => parentPath.startsWith(r.rootPath))?.rootPath || workspacePath;
      if (!targetRoot) return;
      if (kind === 'directory') {
        await fsProvider.createFolder(targetRoot, parentPath, name);
      } else {
        await fsProvider.createFile(targetRoot, parentPath, name, true);
      }
      appendLog(`Created ${kind}: ${name}`);
      if (targetRoot === workspacePath) {
        void refreshWorkspace(workspacePath);
      } else {
        void handleLoadDirChildren(targetRoot, parentPath);
      }
    },
    onRenameEntry: async (oldPath: string, newName: string) => {
      const targetRoot = extraRootTrees.find((r) => oldPath.startsWith(r.rootPath))?.rootPath || workspacePath;
      if (!targetRoot) return;
      const res = await fsProvider.renameEntry(targetRoot, oldPath, newName);
      setTabs((prev) =>
        prev.map((t) =>
          t.path === oldPath
            ? {
                ...t,
                path: res.newPath,
                relativePath: res.relativePath || newName,
                name: newName,
                language: detectMonacoLanguage(newName),
              }
            : t
        )
      );
      if (activeTabPath === oldPath) setActiveTabPath(res.newPath);
      appendLog(`Renamed to ${newName}`);
      void refreshWorkspace(workspacePath);
    },
    onDeleteEntry: async (targetPath: string) => {
      const targetRoot = extraRootTrees.find((r) => targetPath.startsWith(r.rootPath))?.rootPath || workspacePath;
      if (!targetRoot) return;
      await fsProvider.trashEntry(targetRoot, targetPath);
      handleCloseTab(targetPath);
      appendLog(`Moved to Trash: ${targetPath.split(/[\\/]/).pop() || targetPath}`);
      void refreshWorkspace(workspacePath);
    },
    onMoveOrCopyEntry: async (sourcePath: string, destDirPath: string, mode: 'move' | 'copy') => {
      const targetRoot = extraRootTrees.find((r) => destDirPath.startsWith(r.rootPath))?.rootPath || workspacePath;
      if (!targetRoot) return;
      const res = await fsProvider.moveOrCopy(targetRoot, sourcePath, destDirPath, mode);
      if (mode === 'move') {
        setTabs((prev) =>
          prev.map((t) => (t.path === sourcePath ? { ...t, path: res.newPath, relativePath: res.relativePath } : t))
        );
        if (activeTabPath === sourcePath) setActiveTabPath(res.newPath);
      }
      appendLog(`${mode === 'copy' ? 'Copied' : 'Moved'} entry to ${destDirPath}`);
      void refreshWorkspace(workspacePath);
    },
    onDropExternalPaths: async (sourcePaths: string[], destDirPath: string) => {
      if (window.api?.fs?.copyExternal) {
        const res = await window.api.fs.copyExternal(sourcePaths, destDirPath, [workspacePath, ...extraRoots].filter(Boolean));
        appendLog(`Imported ${res.copied.length} external item(s)`);
        void refreshWorkspace(workspacePath);
      }
    },
    onRevealInExplorer: async (targetPath: string) => {
      await fsProvider.revealInExplorer(targetPath);
    },
    onOpenInTerminal: (dirPath: string) => {
      setShowTerminal(true);
      setRequestedTerminalTab({ tab: 'terminal', seq: Date.now() });
      appendLog(`Terminal target: ${dirPath}`);
    },
    onOpenFolder: () => void handlePickFolder(),
    onOpenRecent: () => void handleOpenRecentQuickPick(),
    onSelectedDirChange: (dir: string) => {
      selectedExplorerDirRef.current = dir;
    },
  };

  const queryParams = typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : null;
  if (queryParams?.get('processExplorer') === '1') {
    return <ProcessExplorerView standalone />;
  }
  if (queryParams?.get('detachedTerminal') === '1') {
    return (
      <div className="lg-mesh-root h-screen w-screen p-[10px]">
        <div className="lg-mesh-layer" aria-hidden="true" />
        <div className="relative z-10 h-full w-full">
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
      </div>
    );
  }

  const browserZoomScale = !bridge.isDesktop && zoomLevel !== 0 ? Math.max(0.75, Math.min(1.4, 1 + zoomLevel * 0.08)) : 1;

  return (
    <div
      style={browserZoomScale !== 1 ? { zoom: browserZoomScale } : undefined}
      className="lg-mesh-root relative flex h-screen w-screen flex-col gap-[10px] overflow-hidden p-[10px] text-[var(--text-1)]"
    >
      <div className="lg-mesh-layer" aria-hidden="true" />
      <div className="relative z-10 flex min-h-0 flex-1 flex-col gap-[10px] overflow-hidden">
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
        onFpsSample={handleFpsSample}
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
        onClose={() => void handlersRef.current?.closeWindow()}
      />

      {fsProvider.isLimitedBrowser && !limitedBannerDismissed && (
        <div
          role="status"
          className="lg-glass-2 flex shrink-0 items-center justify-between rounded-[16px] px-4 py-1.5 text-[12px] text-[var(--text-1)]"
        >
          <span>Limited mode: run the desktop app for full file access</span>
          <button
            type="button"
            onClick={() => setLimitedBannerDismissed(true)}
            className="rounded-full px-2.5 py-0.5 text-[11px] text-[var(--text-2)] hover:bg-[var(--surface-hover)] hover:text-[var(--text-1)]"
          >
            Dismiss
          </button>
        </div>
      )}

      {trustPromptRoot && !workspaceTrusted && (
        <div className="lg-glass-2 flex shrink-0 items-center justify-between rounded-[16px] border-[var(--cobalt-border)] px-4 py-2 text-[12px] text-[var(--text-1)]">
          <span>
            Workspace trust: do you trust the authors of <strong className="font-semibold">{trustPromptRoot.name}</strong>? Untrusted folders run in restricted mode.
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                trustWorkspace(trustPromptRoot.rootPath);
                setWorkspaceTrusted(true);
                setTrustPromptRoot(null);
                appendLog(`Trusted workspace: ${trustPromptRoot.rootPath}`);
              }}
              className="lg-btn-cobalt px-3 py-1 text-[11px]"
            >
              Trust folder
            </button>
            <button
              type="button"
              onClick={() => setTrustPromptRoot(null)}
              className="lg-btn-secondary px-3 py-1 text-[11px]"
            >
              Restricted mode
            </button>
          </div>
        </div>
      )}

      {activeTab && externalConflictPaths[activeTab.path] && (
        <div className="lg-glass-2 flex shrink-0 items-center justify-between rounded-[16px] px-4 py-1.5 text-[12px] text-[var(--text-1)]">
          <span>
            Conflict: <span className="font-mono text-[var(--cobalt-text)]">{activeTab.name}</span> was modified externally on disk while you have unsaved edits.
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void handlersRef.current?.revertActiveFile()}
              className="lg-btn-cobalt px-3 py-0.5 text-[11px]"
            >
              Reload from disk
            </button>
            <button
              type="button"
              onClick={() => {
                setExternalConflictPaths((prev) => {
                  const next = { ...prev };
                  delete next[activeTab.path];
                  return next;
                });
              }}
              className="lg-btn-secondary px-3 py-0.5 text-[11px]"
            >
              Keep my changes
            </button>
          </div>
        </div>
      )}

      <div className="flex min-h-0 flex-1 overflow-hidden">
        {!zenMode && (
          <div className="mr-[10px] flex shrink-0">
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
          </div>
        )}

        {showExplorer && activeSection !== 'file-explorer' && (
          <>
            <div
              style={{ width: explorerWidth }}
              className="lg-glass-1 flex h-full shrink-0 flex-col overflow-hidden rounded-[20px]"
            >
              <div className="flex shrink-0 items-center px-2.5 pt-2.5 pb-2 select-none">
                <div className="flex w-full items-center rounded-full bg-[var(--surface-segment)] p-[3px]">
                  <button
                    type="button"
                    onClick={() => setLeftSidebarMode('explorer')}
                    className={`flex-1 rounded-full px-3 py-1 text-[12px] font-medium transition-colors ${
                      leftSidebarMode === 'explorer'
                        ? 'bg-[var(--surface-segment-active)] text-[var(--text-1)] shadow-[var(--glass-shadow-segment)]'
                        : 'text-[var(--text-2)] hover:text-[var(--text-1)]'
                    }`}
                  >
                    Explorer
                  </button>
                  <button
                    type="button"
                    onClick={() => setLeftSidebarMode('run-debug')}
                    className={`flex-1 rounded-full px-3 py-1 text-[12px] font-medium transition-colors ${
                      leftSidebarMode === 'run-debug'
                        ? 'bg-[var(--surface-segment-active)] text-[var(--text-1)] shadow-[var(--glass-shadow-segment)]'
                        : 'text-[var(--text-2)] hover:text-[var(--text-1)]'
                    }`}
                  >
                    Run &amp; Debug
                  </button>
                </div>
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
                    {...explorerSharedProps}
                  />
                )}
              </div>
            </div>
            <div
              onMouseDown={(e) => startResize('explorer', e, explorerWidth)}
              className="group flex w-[10px] shrink-0 cursor-col-resize items-center justify-center bg-transparent"
              title="Drag to resize Explorer"
            >
              <span className="h-14 w-[3px] rounded-full bg-transparent transition-colors group-hover:bg-[var(--cobalt-text)]" />
            </div>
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
                onForceOpenTab={handleForceOpenTab}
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
                    void handleOpenRecentEntry({
                      kind,
                      path: p,
                      label: p.split(/[/\\]/).pop() || p,
                      openedAt: new Date().toISOString(),
                    });
                  },
                  onRunCommand: (cmdId) => {
                    void commandExecutor.execute(cmdId, getExecutionContext());
                  },
                }}
              />
            )}

            {activeSection === 'file-explorer' && (
              <div className="lg-glass-1 flex h-full flex-col overflow-hidden rounded-[20px]">
                <SectionHeader
                  title="File explorer"
                  subtitle="Workspace directory tree, Search, Outline symbols, Timeline, and file operations."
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
                    {...explorerSharedProps}
                  />
                </div>
              </div>
            )}

            {activeSection === 'integrated-terminal' && (
              <div className="lg-panel-solid flex h-full flex-col overflow-hidden rounded-[20px]">
                <SectionHeader
                  title="Integrated terminal"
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
                className="group flex h-[10px] shrink-0 cursor-row-resize items-center justify-center bg-transparent"
                title="Drag to resize Terminal"
              >
                <span className="h-[3px] w-16 rounded-full bg-transparent transition-colors group-hover:bg-[var(--cobalt-text)]" />
              </div>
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
              className="group flex w-[10px] shrink-0 cursor-col-resize items-center justify-center bg-transparent"
              title="Drag to resize Forgemind Engine"
            >
              <span className="h-14 w-[3px] rounded-full bg-transparent transition-colors group-hover:bg-[var(--cobalt-text)]" />
            </div>
            <div
              style={{ width: assistantWidth }}
              className="lg-glass-2 h-full shrink-0 overflow-hidden rounded-[20px]"
            >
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
        workspaceTrusted={workspaceTrusted}
        onTrustWorkspace={() => {
          if (workspacePath) {
            trustWorkspace(workspacePath);
            setWorkspaceTrusted(true);
            setTrustPromptRoot(null);
            appendLog(`Trusted workspace: ${workspacePath}`);
          }
        }}
        onChangeEncoding={async () => {
          if (!activeTab) return;
          const picked = await showQuickPick(
            'Select File Encoding',
            [
              { id: 'utf8', label: 'UTF-8', description: 'Standard Unicode without BOM' },
              { id: 'utf8bom', label: 'UTF-8 with BOM', description: 'UTF-8 with byte-order mark' },
              { id: 'utf16le', label: 'UTF-16 LE', description: 'Little-endian UTF-16' },
            ],
            'Select encoding for next save...'
          );
          if (!picked) return;
          const nextEnc = picked.id as FileEncoding;
          setTabs((prev) =>
            prev.map((t) =>
              t.path === activeTab.path ? { ...t, encoding: nextEnc, isDirty: true } : t
            )
          );
        }}
        onChangeEol={async () => {
          if (!activeTab) return;
          const picked = await showQuickPick(
            'Select End of Line Sequence',
            [
              { id: 'LF', label: 'LF', description: 'Unix / macOS (\\n)' },
              { id: 'CRLF', label: 'CRLF', description: 'Windows (\\r\\n)' },
            ],
            'Select line ending sequence...'
          );
          if (!picked) return;
          const nextEol = picked.id as FileEol;
          setTabs((prev) =>
            prev.map((t) =>
              t.path === activeTab.path ? { ...t, eol: nextEol, isDirty: true } : t
            )
          );
        }}
        onChangeLanguage={async () => {
          if (!activeTab) return;
          const langs = [
            'plaintext',
            'typescript',
            'javascript',
            'python',
            'json',
            'markdown',
            'html',
            'css',
            'rust',
            'go',
            'cpp',
            'shell',
            'sql',
            'yaml',
          ];
          const picked = await showQuickPick(
            'Select Language Mode',
            langs.map((l) => ({ id: l, label: l })),
            'Select language mode for active editor...'
          );
          if (!picked) return;
          setTabs((prev) =>
            prev.map((t) =>
              t.path === activeTab.path ? { ...t, language: picked.id } : t
            )
          );
        }}
        onToggleColumnSelection={() => {
          void editorService.runSelectionAction('selection.columnSelectionMode');
        }}
        onToggleTerminal={() => setShowTerminal((v) => !v)}
        onToggleAssistant={() => setShowAssistant((v) => !v)}
        onOpenTruthEngine={() => setActiveSection('truth-engine')}
        onOpenSettings={() => setActiveSection('settings')}
      />
      </div>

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
          className="fixed inset-0 z-50 flex items-start justify-center bg-black/45 pt-16"
          onMouseDown={() => setMruSwitcherOpen(false)}
        >
          <div className="lg-glass-3 lg-overlay-enter w-full max-w-md rounded-[20px] p-2">
            <div className="border-b border-[var(--glass-border-subtle)] px-3 py-1.5 text-[12px] font-semibold text-[var(--text-2)]">
              Recently used editors (release Ctrl to open)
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
                    className={`mt-1 flex w-full items-center justify-between rounded-full px-3.5 py-2 text-left text-[13px] font-medium transition-colors ${
                      idx === mruSwitcherIndex
                        ? 'bg-[var(--cobalt)] text-[var(--on-cobalt)]'
                        : 'text-[var(--text-1)] hover:bg-[var(--surface-hover)]'
                    }`}
                  >
                    <span className="truncate font-medium">{t.name}</span>
                    <span className="truncate font-mono text-[11px] text-[var(--text-2)]">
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
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50"
          onMouseDown={() => setNewFileModalOpen(false)}
        >
          <form
            onMouseDown={(e) => e.stopPropagation()}
            onSubmit={(e) => {
              e.preventDefault();
              void handleCreateNamedFile(newFileName);
            }}
            className="lg-glass-3 lg-overlay-enter w-full max-w-md rounded-[20px] p-5"
          >
            <h3 className="lg-panel-title">New file in workspace</h3>
            <p className="mt-1 text-[12.5px] text-[var(--text-2)]">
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
              className="mt-3.5 w-full rounded-full border border-[var(--glass-border)] bg-[var(--bg-deep)] px-3.5 py-2 text-[13px] text-[var(--text-1)] placeholder:text-[var(--text-3)] outline-none focus:border-[var(--cobalt-text)]"
            />
            {newFileError && <div className="mt-2 text-xs text-[var(--lime)]">{newFileError}</div>}
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setNewFileModalOpen(false)}
                className="lg-btn-secondary px-4 py-1.5 text-xs"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="lg-btn-cobalt px-4 py-1.5 text-xs"
              >
                Create file
              </button>
            </div>
          </form>
        </div>
      )}

      {/* New Window with Profile Dialog */}
      {profileModalOpen && (
        <div
          data-focus-zone="dialog"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50"
          onMouseDown={() => setProfileModalOpen(false)}
        >
          <div
            onMouseDown={(e) => e.stopPropagation()}
            className="lg-glass-3 lg-overlay-enter w-full max-w-md rounded-[20px] p-5"
          >
            <h3 className="lg-panel-title">IDE profiles &amp; new window</h3>
            <p className="mt-1 text-[12.5px] text-[var(--text-2)]">
              Select a profile to open in a new window or create a custom profile.
            </p>
            <div className="mt-3.5 space-y-2">
              {profiles.map((prof) => (
                <button
                  key={prof.id}
                  type="button"
                  onClick={() => {
                    setProfileModalOpen(false);
                    void handlersRef.current?.newWindow(prof.id);
                  }}
                  className="flex w-full items-center justify-between rounded-[16px] border border-[var(--glass-border-subtle)] bg-[var(--surface-subtle)] px-3.5 py-2.5 text-left text-xs transition-colors hover:border-[var(--cobalt-border)] hover:bg-[var(--surface-hover)]"
                >
                  <div>
                    <div className="font-semibold text-[var(--text-1)]">{prof.name}</div>
                    <div className="text-[11.5px] text-[var(--text-2)]">{prof.description}</div>
                  </div>
                  <span className="text-[11.5px] font-medium text-[var(--cobalt-text)]">Open</span>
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
              className="mt-3.5 flex gap-2 border-t border-[var(--glass-border-subtle)] pt-3.5"
            >
              <input
                value={newProfileName}
                onChange={(e) => setNewProfileName(e.target.value)}
                placeholder="New profile name..."
                className="flex-1 rounded-full border border-[var(--glass-border)] bg-[var(--bg-deep)] px-3.5 py-1.5 text-xs text-[var(--text-1)] placeholder:text-[var(--text-3)] outline-none focus:border-[var(--cobalt-text)]"
              />
              <button
                type="submit"
                disabled={!newProfileName.trim()}
                className="lg-btn-cobalt px-4 py-1.5 text-xs disabled:opacity-50"
              >
                Create
              </button>
            </form>
            {profileError && <div className="mt-2 text-xs text-[var(--lime)]">{profileError}</div>}
          </div>
        </div>
      )}

      {/* Conditional Breakpoint Dialog */}
      {conditionalBpModalOpen && activeTab && (
        <div
          data-focus-zone="dialog"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50"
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
            className="lg-glass-3 lg-overlay-enter w-full max-w-md rounded-[20px] p-5"
          >
            <h3 className="lg-panel-title">Add conditional breakpoint</h3>
            <p className="mt-1 text-[12.5px] text-[var(--text-2)]">
              File: {activeTab.name} · Line {activeTab.cursorLine}
            </p>
            <input
              autoFocus
              value={conditionalBpExpr}
              onChange={(e) => setConditionalBpExpr(e.target.value)}
              placeholder="Condition expression (e.g. count > 10)"
              className="mt-3.5 w-full rounded-full border border-[var(--glass-border)] bg-[var(--bg-deep)] px-3.5 py-2 font-mono text-xs text-[var(--text-1)] placeholder:text-[var(--text-3)] outline-none focus:border-[var(--cobalt-text)]"
            />
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConditionalBpModalOpen(false)}
                className="lg-btn-secondary px-4 py-1.5 text-xs"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={!conditionalBpExpr.trim()}
                className="lg-btn-cobalt px-4 py-1.5 text-xs disabled:opacity-50"
              >
                Set breakpoint
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Unsaved Changes Confirmation Dialog */}
      {unsavedCloseTab && (
        <div
          data-focus-zone="dialog"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50"
          onMouseDown={() => setUnsavedCloseTab(null)}
        >
          <div
            role="dialog"
            aria-label="Unsaved Changes"
            onMouseDown={(e) => e.stopPropagation()}
            className="lg-glass-3 lg-overlay-enter w-full max-w-md rounded-[20px] p-5"
          >
            <h3 className="lg-panel-title">
              Do you want to save the changes made to {unsavedCloseTab.name}?
            </h3>
            <p className="mt-1.5 text-[12.5px] text-[var(--text-2)]">
              Your changes will be lost if you don&apos;t save them.
            </p>
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  const p = unsavedCloseTab.path;
                  setUnsavedCloseTab(null);
                  handleCloseTab(p);
                }}
                className="lg-btn-secondary px-3.5 py-1.5 text-xs"
              >
                Don&apos;t save
              </button>
              <button
                type="button"
                onClick={() => setUnsavedCloseTab(null)}
                className="lg-btn-secondary px-3.5 py-1.5 text-xs"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={async () => {
                  const p = unsavedCloseTab.path;
                  setUnsavedCloseTab(null);
                  const saved = await handleSaveTab(p);
                  if (saved) handleCloseTab(p);
                }}
                className="lg-btn-cobalt px-4 py-1.5 text-xs"
              >
                Save
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Save Conflict / Mtime Guard Modal */}
      {conflictModal && (
        <div
          data-focus-zone="dialog"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50"
          onMouseDown={() => setConflictModal(null)}
        >
          <div
            role="dialog"
            aria-label="File Modified on Disk"
            onMouseDown={(e) => e.stopPropagation()}
            className="lg-glass-3 lg-overlay-enter w-full max-w-md rounded-[20px] p-5"
          >
            <h3 className="lg-panel-title">
              Failed to save &apos;{conflictModal.tab.name}&apos;: newer content on disk
            </h3>
            <p className="mt-1.5 text-[12.5px] text-[var(--text-2)]">
              The file has been modified externally since you opened it. Choose whether to overwrite disk changes, compare differences, or cancel.
            </p>
            <div className="mt-4 flex flex-wrap justify-end gap-2">
              {conflictModal.diskContent !== undefined && (
                <button
                  type="button"
                  onClick={() => {
                    const m = conflictModal;
                    setConflictModal(null);
                    handleOpenEditDiff(m.tab.relativePath, m.diskContent || '', m.tab.content);
                  }}
                  className="lg-btn-secondary px-3.5 py-1.5 text-xs"
                >
                  Compare
                </button>
              )}
              <button
                type="button"
                onClick={() => setConflictModal(null)}
                className="lg-btn-secondary px-3.5 py-1.5 text-xs"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={async () => {
                  const targetPath = conflictModal.tab.path;
                  setConflictModal(null);
                  await handleSaveTab(targetPath, true);
                }}
                className="lg-btn-cobalt px-4 py-1.5 text-xs"
              >
                Overwrite
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Pending Close Folder / Close Window Dirty Confirmation */}
      {pendingCloseDecision && (
        <div
          data-focus-zone="dialog"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50"
          onMouseDown={() => setPendingCloseDecision(null)}
        >
          <div
            role="dialog"
            aria-label="Unsaved Workspace Changes"
            onMouseDown={(e) => e.stopPropagation()}
            className="lg-glass-3 lg-overlay-enter w-full max-w-md rounded-[20px] p-5"
          >
            <h3 className="lg-panel-title">
              {pendingCloseDecision.kind === 'folder'
                ? 'Save unsaved files before closing workspace folder?'
                : 'Save unsaved files before closing FORGEMIND?'}
            </h3>
            <p className="mt-1.5 text-[12.5px] text-[var(--text-2)]">
              {tabs.filter((t) => t.isDirty && !t.isDiff).length} unsaved file(s) will lose changes if not saved.
            </p>
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  const kind = pendingCloseDecision.kind;
                  setPendingCloseDecision(null);
                  if (kind === 'folder') {
                    performCloseFolder();
                  } else if (bridge.isDesktop) {
                    void window.api?.confirmWindowClose?.();
                    bridge.window.close();
                  }
                }}
                className="lg-btn-secondary px-3.5 py-1.5 text-xs"
              >
                Don&apos;t save
              </button>
              <button
                type="button"
                onClick={() => setPendingCloseDecision(null)}
                className="lg-btn-secondary px-3.5 py-1.5 text-xs"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={async () => {
                  const kind = pendingCloseDecision.kind;
                  setPendingCloseDecision(null);
                  await handleSaveAllFiles();
                  if (kind === 'folder') {
                    performCloseFolder();
                  } else if (bridge.isDesktop) {
                    void window.api?.confirmWindowClose?.();
                    bridge.window.close();
                  }
                }}
                className="lg-btn-cobalt px-4 py-1.5 text-xs"
              >
                Save all
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Missing Recent Item Dialog */}
      {missingRecentTarget && (
        <div
          data-focus-zone="dialog"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50"
          onMouseDown={() => setMissingRecentTarget(null)}
        >
          <div
            role="dialog"
            aria-label="Recent Path Not Found"
            onMouseDown={(e) => e.stopPropagation()}
            className="lg-glass-3 lg-overlay-enter w-full max-w-md rounded-[20px] p-5"
          >
            <h3 className="lg-panel-title">Path no longer exists</h3>
            <p className="mt-1.5 break-all font-mono text-[11.5px] text-[var(--cobalt-text)]">
              {missingRecentTarget.path}
            </p>
            <p className="mt-2 text-[12.5px] text-[var(--text-2)]">
              This file or folder could not be found (or browser permission expired). Remove it from Open recent?
            </p>
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setMissingRecentTarget(null)}
                className="lg-btn-secondary px-3.5 py-1.5 text-xs"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={async () => {
                  const targetPath = missingRecentTarget.path;
                  setMissingRecentTarget(null);
                  const pruned = await pruneMissingRecentItems((p) => Promise.resolve(p !== targetPath));
                  setRecentItems(pruned);
                }}
                className="lg-btn-cobalt px-4 py-1.5 text-xs"
              >
                Remove from recent
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Help Info Dialog (Welcome / Release Notes / About) */}
      {infoModal && (
        <div
          data-focus-zone="dialog"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50"
          onMouseDown={() => setInfoModal(null)}
        >
          <div
            role="dialog"
            aria-label="FORGEMIND Info"
            onMouseDown={(e) => e.stopPropagation()}
            className="lg-glass-3 lg-overlay-enter w-full max-w-md rounded-[20px] p-5 text-[12.5px]"
          >
            <h3 className="lg-panel-title">
              {infoModal === 'about'
                ? 'About FORGEMIND IDE'
                : infoModal === 'releaseNotes'
                  ? 'FORGEMIND release notes'
                  : 'Welcome to FORGEMIND IDE'}
            </h3>
            <div className="mt-2.5 space-y-2 text-[var(--text-2)]">
              {infoModal === 'about' && (
                <>
                  <p>FORGEMIND — Antigravity-class engineering workspace &amp; autonomous coding environment.</p>
                  <p className="font-mono text-[11.5px] text-[var(--text-2)]">
                    Runtime: {bridge.isDesktop ? 'Electron desktop IDE' : 'Browser workbench + FastAPI engine'}
                  </p>
                  <p className="font-mono text-[11.5px] text-[var(--text-2)]">
                    Workspace: {workspacePath || 'None'}
                  </p>
                </>
              )}
              {infoModal === 'releaseNotes' && (
                <ul className="list-disc space-y-1 pl-4">
                  <li>Central command registry unifying menus, shortcuts, and command palette.</li>
                  <li>Two-key chord shortcut engine (Ctrl+K Ctrl+O, Ctrl+K S, Ctrl+K F) with StatusBar chord indicator.</li>
                  <li>Interactive keyboard shortcuts customizer with conflict detection &amp; JSON export/import.</li>
                  <li>RAM-only OpenAI GPT-4o Mini integration &amp; autonomous engineering agent.</li>
                </ul>
              )}
              {infoModal === 'welcome' && (
                <ul className="list-disc space-y-1 pl-4">
                  <li>Ctrl+Shift+P: Open unified command palette.</li>
                  <li>Ctrl+P: Quick open any workspace file.</li>
                  <li>Ctrl+K Ctrl+O: Open workspace folder.</li>
                  <li>Ctrl+K Ctrl+S: Customize keyboard shortcuts.</li>
                </ul>
              )}
            </div>
            <div className="mt-4 flex justify-end">
              <button
                type="button"
                onClick={() => setInfoModal(null)}
                className="lg-btn-cobalt px-4 py-1.5 text-xs"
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
