export type WorkspaceSectionId =
  | 'project-home'
  | 'editor-workspace'
  | 'file-explorer'
  | 'integrated-terminal'
  | 'agent-command-center'
  | 'research-studio'
  | 'project-intelligence'
  | 'memory-center'
  | 'truth-engine'
  | 'live-preview'
  | 'domain-hub'
  | 'security-governance'
  | 'settings';

export interface SectionDefinition {
  id: WorkspaceSectionId;
  label: string;
  shortLabel: string;
  group: 'workbench' | 'intelligence' | 'assurance' | 'system';
  shortcut: string;
  description: string;
  maturity: 'live' | 'hybrid' | 'scaffold';
}

export interface FileNode {
  name: string;
  path: string;
  relativePath: string;
  type: 'file' | 'directory';
  ext?: string;
  ignored?: boolean;
  loaded?: boolean;
  children?: FileNode[];
}

export interface EditorTab {
  path: string;
  relativePath: string;
  name: string;
  language: string;
  content: string;
  savedContent: string;
  isDirty: boolean;
  tooLarge?: boolean;
  binary?: boolean;
  isImage?: boolean;
  dataUrl?: string;
  size?: number;
  mtimeMs?: number;
  encoding?: 'utf8' | 'utf8bom' | 'utf16le';
  eol?: 'LF' | 'CRLF';
  rootPath?: string;
  cursorLine: number;
  cursorColumn: number;
  diffOriginal?: string;
  isDiff?: boolean;
}

export interface SearchMatch {
  path: string;
  relativePath: string;
  line: number;
  column: number;
  preview: string;
  kind: 'filename' | 'content';
}

export interface GitFileChange {
  code: string;
  path: string;
  staged: boolean;
  untracked: boolean;
}

export interface GitCommitSummary {
  hash: string;
  subject: string;
  author: string;
  relativeTime: string;
}

export interface GitStatus {
  isRepo: boolean;
  branch: string;
  ahead: number;
  behind: number;
  files: GitFileChange[];
  recentCommits: GitCommitSummary[];
  error?: string;
}

export interface GitDiffResult {
  relativePath: string;
  original: string;
  modified: string;
  unifiedDiff: string;
  isNew: boolean;
}

export interface ProjectConfigReport {
  projectTypes: string[];
  frameworks: string[];
  packageManager: string | null;
  scripts: Record<string, string>;
  configFiles: string[];
  hasTypeScript: boolean;
  hasPython: boolean;
  hasDocker: boolean;
}

export interface DiagnosticItem {
  id: string;
  file: string;
  relativePath: string;
  line: number;
  column: number;
  severity: 'error' | 'warning';
  code: string;
  message: string;
  source: string;
}

export interface LspCapability {
  id: string;
  languageIds: string[];
  command: string;
  available: boolean;
  resolvedPath: string | null;
  installHint: string;
  running: boolean;
  pid: number | null;
}

export interface LanguageStat {
  language: string;
  files: number;
  lines: number;
  bytes: number;
}

export interface WorkspaceIntelligence {
  totalFiles: number;
  totalBytes: number;
  totalLines: number;
  languages: LanguageStat[];
  largestFiles: Array<{ relativePath: string; size: number; lines: number }>;
  packageManifest: {
    name: string;
    version: string;
    scripts: Record<string, string>;
    dependenciesCount: number;
    devDependenciesCount: number;
    dependencies: string[];
    devDependencies: string[];
  } | null;
  scannedAt: string;
}

export interface SecurityFinding {
  id: string;
  severity: 'critical' | 'high' | 'medium' | 'low';
  category: string;
  file: string;
  line: number;
  detail: string;
}

export interface SecurityAuditReport {
  scannedFiles: number;
  envFiles: string[];
  hasGitignore: boolean;
  findings: SecurityFinding[];
  scannedAt: string;
}

export interface TruthCheckResult {
  id: string;
  label: string;
  command: string;
  args: string[];
  ok: boolean;
  exitCode: number;
  durationMs: number;
  stdout: string;
  stderr: string;
  ranAt: string;
}

export type WindowMaterialMode = 'auto' | 'acrylic' | 'mica' | 'css' | 'solid';
export type AccentPreset = 'cobalt' | 'cobalt-bright' | 'cobalt-deep';

export interface ForgeSettings {
  fontSize: number;
  tabSize: number;
  minimap: boolean;
  wordWrap: 'off' | 'on';
  lineNumbers: 'on' | 'relative';
  terminalShell: 'powershell' | 'cmd';
  accentIntensity: 'standard' | 'vivid';
  compactDensity: boolean;
  autoSave?: boolean;
  autoSaveDelayMs?: number;
  multiCursorModifier?: 'alt' | 'ctrlCmd';
  glassIntensity?: number;
  material?: WindowMaterialMode;
  reduceMotion?: boolean;
  accentPreset?: AccentPreset;
}

export interface WorkspaceInfo {
  rootPath: string;
  name: string;
}

export interface ForgemindBridge {
  isDesktop: boolean;
  platform: string;
  window: {
    minimize: () => Promise<void>;
    maximize: () => Promise<boolean>;
    close: () => Promise<void>;
    isMaximized: () => Promise<boolean>;
    onMaximizedChange: (cb: (maximized: boolean) => void) => () => void;
    newWindow?: (opts?: { profile?: string; workspaceRoot?: string }) => Promise<{ created: boolean; id?: number; error?: string }>;
    setFullScreen?: (full?: boolean) => Promise<boolean>;
    setZoomLevel?: (level: number) => Promise<number>;
    exit?: () => Promise<{ exiting: boolean }>;
    openExternal?: (url: string) => Promise<{ opened: boolean }>;
    setMaterial?: (
      material: WindowMaterialMode
    ) => Promise<{ applied: string; className: 'mat-acrylic' | 'mat-vibrancy' | 'mat-css' | 'mat-solid' }>;
    getMaterialClass?: () => Promise<'mat-acrylic' | 'mat-vibrancy' | 'mat-css' | 'mat-solid'>;
  };
  workspace: {
    getInitial: () => Promise<WorkspaceInfo>;
    pickFolder: () => Promise<WorkspaceInfo | null>;
    pickFile?: () => Promise<{ path: string; relativePath: string; name: string; content: string; binary: boolean; tooLarge: boolean } | null>;
    saveFileDialog?: (defaultPath: string | undefined, content: string) => Promise<{ canceled: boolean; path?: string; relativePath?: string; name?: string }>;
    createProject: (
      projectName: string,
      template: 'node-ts' | 'python' | 'empty'
    ) => Promise<WorkspaceInfo | null>;
    getTree: (rootPath: string) => Promise<FileNode[]>;
    readFile: (
      rootPath: string,
      targetPath: string
    ) => Promise<{
      path: string;
      relativePath: string;
      content: string;
      tooLarge: boolean;
      binary: boolean;
      size: number;
    }>;
    writeFile: (
      rootPath: string,
      targetPath: string,
      content: string
    ) => Promise<{ ok: boolean; path: string; relativePath: string }>;
    createEntry: (
      rootPath: string,
      parentPath: string,
      name: string,
      kind: 'file' | 'directory'
    ) => Promise<{ ok: boolean; path: string; relativePath: string; type: string }>;
    renameEntry: (
      rootPath: string,
      oldPath: string,
      newName: string
    ) => Promise<{ ok: boolean; oldPath: string; newPath: string; relativePath: string }>;
    deleteEntry: (rootPath: string, targetPath: string) => Promise<{ ok: boolean; path: string }>;
    searchFiles: (rootPath: string, query: string) => Promise<SearchMatch[]>;
    getGitStatus: (rootPath: string) => Promise<GitStatus>;
    getGitDiff: (rootPath: string, relativeFilePath: string) => Promise<GitDiffResult>;
    detectConfig: (rootPath: string) => Promise<ProjectConfigReport>;
    getDiagnostics: (rootPath: string) => Promise<DiagnosticItem[]>;
    getIntelligence: (rootPath: string) => Promise<WorkspaceIntelligence>;
    runSecurityAudit: (rootPath: string) => Promise<SecurityAuditReport>;
    runCheck: (
      rootPath: string,
      command: string,
      args: string[]
    ) => Promise<{
      ok: boolean;
      exitCode: number;
      durationMs: number;
      stdout: string;
      stderr: string;
    }>;
  };
  lsp: {
    inspect: () => Promise<LspCapability[]>;
    start: (serverId: string, rootPath: string) => Promise<{ started: boolean; pid?: number; reason?: string }>;
    onNotification: (cb: (payload: { serverId: string; message: unknown }) => void) => () => void;
  };
  engine: {
    start: () => Promise<{ started: boolean; pid?: number; alreadyRunning?: boolean; error?: string }>;
    stop: () => Promise<{ stopped: boolean }>;
    status: () => Promise<{ running: boolean; pid: number | null; venvFound: boolean }>;
  };
  terminal: {
    create: (
      cwd: string,
      shell: string,
      opts?: Record<string, unknown>
    ) => Promise<{ id: string; cwd: string; shell: string; pid?: number | null; isTask?: boolean }>;
    write: (id: string, data: string) => Promise<boolean>;
    resize?: (id: string, cols: number, rows: number) => Promise<boolean>;
    kill: (id: string) => Promise<boolean>;
    listProfiles?: () => Promise<Array<{ id: string; label: string }>>;
    openWindow?: (cwd?: string) => Promise<{ created: boolean; id?: number }>;
    onData: (cb: (payload: { id: string; data: string }) => void) => () => void;
    onExit: (cb: (payload: { id: string; code?: number }) => void) => () => void;
    onTaskStatus?: (cb: (payload: { id: string; taskId: string | null; label: string; status: string; exitCode: number | null }) => void) => () => void;
    onTaskProblems?: (cb: (payload: { terminalId: string; taskId: string | null; problems: Array<{ filePath: string; relativePath: string; line: number; column: number; severity: 'error' | 'warning' | 'info'; code: string; message: string; source: string }> }) => void) => () => void;
  };
  tasks?: {
    list: (rootPath: string) => Promise<Array<{ id: string; label: string; type: string; command: string; args: string[]; cwd?: string; groupKind?: string | null; isDefaultBuild?: boolean; problemMatcher?: string; detail?: string; source: 'tasks.json' | 'package.json' | 'Makefile' | 'custom' }>>;
    ensureJson: (rootPath: string) => Promise<{ filePath: string }>;
    setDefaultBuild: (rootPath: string, task: Record<string, unknown>) => Promise<{ filePath: string }>;
  };
  help?: {
    readLicense: () => Promise<{ filePath: string; content: string }>;
    getRuntimeInfo: () => Promise<{ appName: string; version: string; electron: string; chrome: string; node: string; v8: string; os: string; packaged: boolean }>;
    downloadDiagnostics: (extra?: Record<string, unknown>) => Promise<{ canceled: boolean; filePath?: string }>;
    toggleDevTools: () => Promise<{ toggled: boolean }>;
    openProcessExplorer: () => Promise<{ opened: boolean; id?: number }>;
    getProcessMetrics: () => Promise<ProcessMetricEntry[]>;
    killChildProcess: (pid: number) => Promise<{ killed: boolean; reason?: string }>;
    checkForUpdates: () => Promise<{ status: string; message: string }>;
  };
  debug?: {
    getConfigurations: (rootPath: string) => Promise<{ exists: boolean; filePath: string; configurations: Array<{ name: string; type: string; request: string; program?: string; url?: string; port?: number; cwd?: string; args?: string[] }> }>;
    addConfiguration: (rootPath: string, presetId: string) => Promise<{ filePath: string; configurations: unknown[] }>;
    start: (opts: Record<string, unknown>) => Promise<{ active: boolean; paused: boolean; sessionId: string | null; name: string | null; noDebug: boolean }>;
    stop: () => Promise<boolean>;
    restart: (breakpoints: unknown[]) => Promise<unknown>;
    setBreakpoints: (breakpoints: unknown[]) => Promise<unknown>;
    continue: () => Promise<boolean>;
    stepOver: () => Promise<boolean>;
    stepInto: () => Promise<boolean>;
    stepOut: () => Promise<boolean>;
    selectFrame: (frameIdx: number) => Promise<Array<{ scopeName: string; variables: Array<{ name: string; value: string; type: string }> }>>;
    evaluate: (expr: string, frameIdx?: number) => Promise<{ result: string; isError: boolean }>;
    onEvent: (cb: (payload: { event: string; body: Record<string, unknown>; sessionId: string | null }) => void) => () => void;
  };
}

export interface ProcessMetricEntry {
  pid: number;
  name: string;
  type: string;
  cpuPercent: number;
  memoryMB: number;
  killable: boolean;
}

export interface AgentApprovalPayload {
  id: string;
  approvalId: string;
  kind: 'write_file' | 'run_command';
  relativePath?: string;
  summary?: string;
  previousContent?: string;
  proposedContent?: string;
  command?: string;
  args?: string[];
}

export interface AgentStepPayload {
  id: string;
  step: number;
  maxSteps: number;
  tool: string;
  args: Record<string, unknown>;
  status: 'running' | 'done' | 'error';
  preview?: string;
}

export interface HybridPlanStep {
  step_id: string;
  description: string;
  target_files?: string[];
  acceptance_check?: string;
}

export interface HybridCriticVerdict {
  step_id: string;
  approved: boolean;
  reason: string;
  issues?: Array<{ file?: string; issue: string; severity?: string }>;
  counterexamples?: string[];
}

export interface HybridEvidenceItem {
  tool: string;
  command: string;
  exit_code: number;
  passed: boolean;
  log_excerpt: string;
  parsed_failures?: string[];
}

export interface HybridAgentEvent {
  runId: string;
  type:
    | 'plan'
    | 'generate'
    | 'critic'
    | 'verify'
    | 'approval_required'
    | 'applied'
    | 'rejected'
    | 'blocked'
    | 'stopped'
    | 'log'
    | 'done';
  plan?: { goal: string; steps: HybridPlanStep[] };
  step_id?: string;
  summary?: string;
  approved?: boolean;
  reason?: string;
  issues?: Array<{ file?: string; issue: string; severity?: string }>;
  counterexamples?: string[];
  evidence?: HybridEvidenceItem[];
  passed?: boolean;
  files?: Record<string, string> | string[];
  diffs?: Record<string, string>;
  applied_files?: string[];
  status?: string;
  tokens_spent?: number;
  error?: string;
  message?: string;
}

export interface NativeAgentBridge {
  send: (req: {
    id: string;
    sessionId?: string;
    message: string;
    model?: string;
    mode?: 'single' | 'orchestrator' | 'swarm' | 'boost' | 'hybrid';
    workspaceRoot?: string;
    activeFile?: string;
    activeFileContent?: string;
    cursorLine?: number;
    selectionText?: string;
    selectionRange?: string;
    mentionedFiles?: string[];
    systemPrompt?: string;
    enableTools?: boolean;
  }) => Promise<{ ok: boolean; model?: string; error?: string }>;
  run: (req: {
    runId?: string;
    workspaceRoot: string;
    task: string;
    tools?: string[];
  }) => Promise<{ ok: boolean; runId: string; exitCode?: number; error?: string }>;
  approve: (
    runId: string,
    approved: boolean
  ) => Promise<{ ok: boolean; resolved: boolean; approved?: boolean; error?: string }>;
  stop: (requestId: string) => Promise<{ stopped: boolean }>;
  configure: (apiKey: string) => Promise<{ configured: boolean }>;
  status: () => Promise<{ configured: boolean; defaultModel: string }>;
  clearSession: (sessionId?: string) => Promise<{ cleared: boolean }>;
  getExtensions: (rootPath: string) => Promise<{
    rules: Array<{ name: string; relativePath: string; content: string }>;
    customAgents: Array<{ id: string; relativePath: string; summary: string }>;
    hooks: { PreToolUse: Array<{ matcher?: string; command: string }>; PostToolUse: Array<{ matcher?: string; command: string }> };
    mcpServers: Array<{ name: string; command: string; args: string[]; source: string }>;
  }>;
  resolveApproval: (
    approvalId: string,
    approved: boolean
  ) => Promise<{ resolved: boolean; approved?: boolean }>;
  onChunk: (cb: (payload: { id: string; text: string }) => void) => () => void;
  onEvent: (cb: (payload: HybridAgentEvent) => void) => () => void;
  onStep: (cb: (payload: AgentStepPayload) => void) => () => void;
  onPhase: (cb: (payload: { id: string; phase: string; label: string }) => void) => () => void;
  onSwarm: (
    cb: (payload: { id: string; worker: string; status: 'working' | 'done'; message: string }) => void
  ) => () => void;
  onScreenshot: (
    cb: (payload: { id: string; url: string; title: string; dataUrl: string }) => void
  ) => () => void;
  onProposedEdit: (
    cb: (payload: {
      id: string;
      approvalId: string;
      relativePath: string;
      summary: string;
      previousContent: string;
      content: string;
    }) => void
  ) => () => void;
  onApproval: (cb: (payload: AgentApprovalPayload) => void) => () => void;
  onDone: (cb: (payload: { id: string; model?: string }) => void) => () => void;
  onError: (cb: (payload: { id: string; message: string }) => void) => () => void;
}

export interface WorkspaceSearchQuery {
  searchId: string;
  workspaceRoot: string;
  query: string;
  matchCase?: boolean;
  wholeWord?: boolean;
  isRegex?: boolean;
  includeGlob?: string;
  excludeGlob?: string;
  maxMatches?: number;
}

export interface WorkspaceSearchLineMatch {
  line: number;
  column: number;
  matchLength: number;
  matchText: string;
  lineText: string;
}

export interface WorkspaceSearchFileGroup {
  path: string;
  relativePath: string;
  matches: WorkspaceSearchLineMatch[];
}

export interface WorkspaceReplaceTarget {
  path: string;
  matches?: WorkspaceSearchLineMatch[];
}

export interface WorkspaceReplaceResult {
  updatedFiles: Array<{ path: string; replacements: number }>;
  totalReplacements: number;
}

export interface GitHunkItem {
  kind: 'added' | 'modified' | 'deleted';
  startLine: number;
  endLine: number;
  oldStart: number;
  oldCount: number;
  newStart: number;
  newCount: number;
  originalText: string;
  modifiedText: string;
}

export interface WorkspaceSymbolEntry {
  name: string;
  kind: 'function' | 'class' | 'interface' | 'type' | 'enum' | 'variable' | 'tag';
  line: number;
  path: string;
  relativePath: string;
}

export interface WindowApiBridge {
  onMenuFile?: (cb: (payload: string | { actionId: string; path?: string; kind?: string; label?: string; profileId?: string }) => void) => () => void;
  onMenuEdit: (cb: (actionId: string) => void) => () => void;
  onMenuSelection: (cb: (actionId: string) => void) => () => void;
  onMenuGo: (cb: (payload: string | { actionId: string; path?: string }) => void) => () => void;
  onMenuRun?: (cb: (actionId: string) => void) => () => void;
  onMenuTerminal?: (cb: (actionId: string) => void) => () => void;
  onMenuHelp?: (cb: (actionId: string) => void) => () => void;
  sendFileState?: (state: {
    hasWorkspace: boolean;
    activeFileKind: 'none' | 'untitled' | 'saved';
    dirtyCount: number;
    activeDirty: boolean;
    autoSave: boolean;
    canReopenClosed: boolean;
    profiles: Array<{ id: string; name: string }>;
    recent: {
      files: Array<{ kind: string; path: string; label: string }>;
      folders: Array<{ kind: string; path: string; label: string }>;
      workspaces: Array<{ kind: string; path: string; label: string }>;
    };
  }) => void;
  sendEditorState: (state: {
    hasActiveEditor: boolean;
    focusZone: string;
    isTextInputFocused: boolean;
    multiCursorModifier?: 'alt' | 'ctrlCmd';
    columnSelection?: boolean;
  }) => void;
  sendGoState: (state: {
    canGoBack: boolean;
    canGoForward: boolean;
    hasLastEdit: boolean;
    hasGitChanges: boolean;
    inGitRepo: boolean;
    openTabs: Array<{ path: string; name: string; relativePath: string; active: boolean }>;
    groupCount: number;
    activeGroupIndex: number;
  }) => void;
  sendTerminalState?: (state: { terminalCount: number; runningTaskCount: number }) => void;
  sendRunState?: (state: {
    debugActive: boolean;
    debugPaused: boolean;
    hasLaunchJson: boolean;
    breakpointCount: number;
  }) => void;
  onFsChanged?: (cb: (events: Array<{ event: string; root: string; path: string; relativePath: string }>) => void) => () => void;
  onWindowRequestClose?: (cb: () => void) => () => void;
  confirmWindowClose?: () => Promise<boolean>;
  setWindowTitle?: (title: string) => Promise<boolean>;
  onOsOpenPath?: (cb: (payload: { path: string; isDirectory: boolean }) => void) => () => void;
  consumeOsOpenPaths?: () => Promise<Array<{ path: string; isDirectory: boolean }>>;
  fs?: {
    readFile: (rootPath: string, targetPath: string, opts?: { forceReadLarge?: boolean; forceReadBinary?: boolean }) => Promise<{
      path: string;
      relativePath: string;
      content: string;
      dataUrl?: string;
      isImage?: boolean;
      tooLarge: boolean;
      binary: boolean;
      size: number;
      mtimeMs?: number;
      encoding?: 'utf8' | 'utf8bom' | 'utf16le';
      eol?: 'LF' | 'CRLF';
    }>;
    writeFile: (
      rootPath: string,
      targetPath: string,
      content: string,
      opts?: { encoding?: 'utf8' | 'utf8bom' | 'utf16le'; eol?: 'LF' | 'CRLF'; expectedMtimeMs?: number }
    ) => Promise<{ ok: boolean; path: string; relativePath: string; mtimeMs: number; encoding: 'utf8' | 'utf8bom' | 'utf16le'; eol: 'LF' | 'CRLF'; size: number }>;
    stat: (targetPath: string) => Promise<{ path: string; isDirectory: boolean; isFile: boolean; size: number; mtimeMs: number }>;
    readDir: (rootPath: string, dirPath: string) => Promise<FileNode[]>;
    mkdir: (rootPath: string, parentPath: string, name: string) => Promise<{ ok: boolean; path: string; relativePath: string; type: string }>;
    rename: (rootPath: string, oldPath: string, newName: string) => Promise<{ ok: boolean; oldPath: string; newPath: string; relativePath: string }>;
    trash: (rootPath: string, targetPath: string) => Promise<{ ok: boolean; path: string; trashed?: boolean }>;
    moveOrCopy: (rootPath: string, sourcePath: string, destDirPath: string, mode: 'move' | 'copy') => Promise<{ ok: boolean; oldPath: string; newPath: string; relativePath: string }>;
    copyExternal: (sourcePaths: string[], destDirPath: string, roots?: string[]) => Promise<{ ok: boolean; copied: string[] }>;
    revealInExplorer: (targetPath: string) => Promise<{ ok: boolean }>;
    pathExists: (targetPath: string) => Promise<boolean>;
    grantRoot: (rootPath: string) => Promise<boolean>;
    unwatch: () => Promise<{ watching: boolean }>;
  };
  dialog?: {
    openFile: (opts?: { defaultPath?: string; multiSelections?: boolean; filters?: Array<{ name: string; extensions: string[] }> }) => Promise<{ canceled: boolean; filePaths: string[] }>;
    openFolder: (opts?: { defaultPath?: string }) => Promise<{ canceled: boolean; folderPath: string | null; name?: string }>;
    saveAs: (opts?: { defaultPath?: string; filters?: Array<{ name: string; extensions: string[] }> }) => Promise<{ canceled: boolean; filePath: string | null }>;
  };
  listWorkspaceFiles: (rootPath: string) => Promise<Array<{ path: string; relativePath: string; name: string }>>;
  searchWorkspaceSymbols: (rootPath: string, query: string) => Promise<WorkspaceSymbolEntry[]>;
  getWorkspaceTsLibs: (rootPath: string) => Promise<{
    tsconfig: string | null;
    files: Array<{ path: string; relativePath: string; content: string }>;
  }>;
  getGitHunks: (
    rootPath: string,
    filePath: string,
    currentContent?: string
  ) => Promise<{ inGitRepo: boolean; isUntracked: boolean; hasChanges: boolean; hunks: GitHunkItem[] }>;
  watchWorkspace: (rootPath: string | string[]) => Promise<{ watching: boolean; roots?: string[] }>;
  onWorkspaceFileChanged: (cb: (payload: { path: string; relativePath: string }) => void) => () => void;
  searchInFiles: (opts: WorkspaceSearchQuery) => Promise<{
    searchId: string;
    totalMatches: number;
    totalFiles: number;
    canceled: boolean;
    engine: string;
  }>;
  cancelSearch: (searchId: string) => Promise<{ canceled: boolean }>;
  onSearchMatch: (
    cb: (payload: { searchId: string; group: WorkspaceSearchFileGroup }) => void
  ) => () => void;
  onSearchDone: (
    cb: (payload: {
      searchId: string;
      totalMatches: number;
      totalFiles: number;
      canceled: boolean;
      engine: string;
    }) => void
  ) => () => void;
  replaceInFiles: (opts: {
    workspaceRoot: string;
    targets: WorkspaceReplaceTarget[];
    searchOptions: Omit<WorkspaceSearchQuery, 'searchId' | 'workspaceRoot'>;
    replacement: string;
  }) => Promise<WorkspaceReplaceResult>;
}

declare global {
  interface Window {
    forgemind?: ForgemindBridge;
    agent?: NativeAgentBridge;
    api?: WindowApiBridge;
  }
}
