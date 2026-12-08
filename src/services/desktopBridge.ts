import type {
  DiagnosticItem,
  FileNode,
  ForgemindBridge,
  GitDiffResult,
  GitStatus,
  LspCapability,
  ProjectConfigReport,
  SearchMatch,
  SecurityAuditReport,
  WorkspaceIntelligence,
} from '../types/forgemind';

const FALLBACK_TREE: FileNode[] = [
  { name: 'dist', path: '/preview/dist', relativePath: 'dist', type: 'directory', ignored: true, children: [] },
  {
    name: 'electron',
    path: '/preview/electron',
    relativePath: 'electron',
    type: 'directory',
    children: [
      { name: 'launch.cjs', path: '/preview/electron/launch.cjs', relativePath: 'electron/launch.cjs', type: 'file', ext: '.cjs' },
      { name: 'lspManager.cjs', path: '/preview/electron/lspManager.cjs', relativePath: 'electron/lspManager.cjs', type: 'file', ext: '.cjs' },
      { name: 'main.cjs', path: '/preview/electron/main.cjs', relativePath: 'electron/main.cjs', type: 'file', ext: '.cjs' },
      { name: 'preload.cjs', path: '/preview/electron/preload.cjs', relativePath: 'electron/preload.cjs', type: 'file', ext: '.cjs' },
      { name: 'workspaceService.cjs', path: '/preview/electron/workspaceService.cjs', relativePath: 'electron/workspaceService.cjs', type: 'file', ext: '.cjs' },
    ],
  },
  { name: 'node_modules', path: '/preview/node_modules', relativePath: 'node_modules', type: 'directory', ignored: true, children: [] },
  {
    name: 'src',
    path: '/preview/src',
    relativePath: 'src',
    type: 'directory',
    children: [
      {
        name: 'components',
        path: '/preview/src/components',
        relativePath: 'src/components',
        type: 'directory',
        children: [
          {
            name: 'workbench',
            path: '/preview/src/components/workbench',
            relativePath: 'src/components/workbench',
            type: 'directory',
            children: [
              { name: 'MonacoEditorPanel.tsx', path: '/preview/src/components/workbench/MonacoEditorPanel.tsx', relativePath: 'src/components/workbench/MonacoEditorPanel.tsx', type: 'file', ext: '.tsx' },
              { name: 'ProjectExplorerPanel.tsx', path: '/preview/src/components/workbench/ProjectExplorerPanel.tsx', relativePath: 'src/components/workbench/ProjectExplorerPanel.tsx', type: 'file', ext: '.tsx' },
              { name: 'TerminalPanel.tsx', path: '/preview/src/components/workbench/TerminalPanel.tsx', relativePath: 'src/components/workbench/TerminalPanel.tsx', type: 'file', ext: '.tsx' },
            ],
          },
        ],
      },
      {
        name: 'styles',
        path: '/preview/src/styles',
        relativePath: 'src/styles',
        type: 'directory',
        children: [
          { name: 'index.css', path: '/preview/src/styles/index.css', relativePath: 'src/styles/index.css', type: 'file', ext: '.css' },
        ],
      },
    ],
  },
  { name: 'tests', path: '/preview/tests', relativePath: 'tests', type: 'directory', children: [] },
  { name: '.gitignore', path: '/preview/.gitignore', relativePath: '.gitignore', type: 'file', ext: '' },
  { name: 'index.html', path: '/preview/index.html', relativePath: 'index.html', type: 'file', ext: '.html' },
  { name: 'package-lock.json', path: '/preview/package-lock.json', relativePath: 'package-lock.json', type: 'file', ext: '.json' },
  { name: 'package.json', path: '/preview/package.json', relativePath: 'package.json', type: 'file', ext: '.json' },
  { name: 'tsconfig.json', path: '/preview/tsconfig.json', relativePath: 'tsconfig.json', type: 'file', ext: '.json' },
  { name: 'vite.config.ts', path: '/preview/vite.config.ts', relativePath: 'vite.config.ts', type: 'file', ext: '.ts' },
];

const FALLBACK_FILES: Record<string, string> = {
  '/preview/electron/main.cjs': `const { app, BrowserWindow, dialog, ipcMain } = require('electron');\nconst path = require('node:path');\nconst fs = require('node:fs');\nconst { spawn } = require('node:child_process');\nconst ws = require('./workspaceService.cjs');\n\nlet mainWindow = null;\nconst terminalSessions = new Map();\n\nconst isProd = process.argv.includes('--prod') || app.isPackaged;\nconst isSmokeTest = process.argv.includes('--smoke-test');\n\nfunction sendToRenderer(channel, payload) {\n  if (mainWindow && !mainWindow.isDestroyed()) {\n    mainWindow.webContents.send(channel, payload);\n  }\n}\n`,
  '/preview/src/components/workbench/MonacoEditorPanel.tsx': `// Browser Preview Buffer — run "npm run dev" for live Electron disk editing.\nexport const MonacoEditorPanel = () => null;\n`,
  '/preview/src/components/workbench/ProjectExplorerPanel.tsx': `// Browser Preview Buffer — run "npm run dev" for live Electron Explorer.\nexport const ProjectExplorerPanel = () => null;\n`,
  '/preview/src/components/workbench/TerminalPanel.tsx': `// Browser Preview Buffer — run "npm run dev" for live PowerShell/CMD terminal.\nexport const TerminalPanel = () => null;\n`,
  '/preview/src/styles/index.css': `/* Preview stylesheet uses central Liquid Glass tokens from src/styles/tokens.css */\n`,
  '/preview/package.json': `{\n  "name": "forgemind",\n  "version": "0.1.0",\n  "main": "electron/main.cjs"\n}\n`,
};

function upsertPreviewFileInTree(tree: FileNode[], relativePath: string): void {
  const cleanRel = relativePath.replace(/^\/+/, '').replace(/\\/g, '/');
  const parts = cleanRel.split('/').filter(Boolean);
  if (parts.length === 0) return;

  let currentList = tree;
  let builtRel = '';
  for (let i = 0; i < parts.length; i++) {
    const part = parts[i];
    builtRel = builtRel ? `${builtRel}/${part}` : part;
    const isLast = i === parts.length - 1;
    const fullPath = `/preview/${builtRel}`;

    let existing = currentList.find((n) => n.name === part);
    if (!existing) {
      if (isLast) {
        const dotIdx = part.lastIndexOf('.');
        currentList.push({
          name: part,
          path: fullPath,
          relativePath: builtRel,
          type: 'file',
          ext: dotIdx >= 0 ? part.slice(dotIdx).toLowerCase() : '',
        });
      } else {
        existing = {
          name: part,
          path: fullPath,
          relativePath: builtRel,
          type: 'directory',
          children: [],
        };
        currentList.push(existing);
      }
      currentList.sort((a, b) => {
        if (a.type === 'directory' && b.type !== 'directory') return -1;
        if (a.type !== 'directory' && b.type === 'directory') return 1;
        return a.name.localeCompare(b.name);
      });
    }
    if (!isLast && existing) {
      existing.children = existing.children || [];
      existing.ignored = false;
      currentList = existing.children;
    }
  }
}

async function tryBackendJson<T>(path: string, init?: RequestInit): Promise<T | null> {
  try {
    const resp = await fetch(path, {
      ...init,
      headers: { 'Content-Type': 'application/json', ...(init?.headers || {}) },
    });
    if (!resp.ok) return null;
    return (await resp.json()) as T;
  } catch {
    return null;
  }
}

let previewTerminalSeq = 0;

const fallbackBridge: ForgemindBridge = {
  isDesktop: false,
  platform: 'browser',
  window: {
    minimize: async () => {},
    maximize: async () => false,
    close: async () => {},
    isMaximized: async () => false,
    onMaximizedChange: () => () => {},
    setMaterial: async (mat) => ({
      applied: mat === 'solid' ? 'solid' : 'css',
      className: mat === 'solid' ? 'mat-solid' : 'mat-css',
    }),
    getMaterialClass: async () => 'mat-css',
    newWindow: async (opts) => {
      if (typeof window === 'undefined') return { created: false, error: 'Window unavailable' };
      const params = new URLSearchParams();
      if (opts?.profile) params.set('profile', opts.profile);
      if (opts?.workspaceRoot) params.set('workspace', opts.workspaceRoot);
      const url = params.toString() ? `${window.location.pathname}?${params.toString()}` : window.location.href;
      const win = window.open(url, '_blank', 'noopener');
      return win ? { created: true } : { created: false, error: 'Browser blocked popup window.' };
    },
    setFullScreen: async (full) => {
      if (typeof document === 'undefined') return false;
      if (document.fullscreenElement && full !== true) {
        await document.exitFullscreen().catch(() => {});
        return false;
      }
      if (!document.fullscreenElement && full !== false) {
        await document.documentElement.requestFullscreen().catch(() => {});
        return Boolean(document.fullscreenElement);
      }
      return Boolean(document.fullscreenElement);
    },
    setZoomLevel: async (level) => level,
    exit: async () => ({ exiting: false }),
    openExternal: async (url) => {
      if (typeof window !== 'undefined') window.open(url, '_blank', 'noopener,noreferrer');
      return { opened: true };
    },
  },
  workspace: {
    getInitial: async () => ({ rootPath: '/preview', name: 'FORGEMIND' }),
    pickFolder: async () => null,
    pickFile: async () =>
      new Promise((resolve) => {
        if (typeof document === 'undefined') return resolve(null);
        const inp = document.createElement('input');
        inp.type = 'file';
        inp.onchange = async () => {
          const f = inp.files?.[0];
          if (!f) return resolve(null);
          const text = await f.text();
          resolve({
            path: `/local/${f.name}`,
            relativePath: f.name,
            name: f.name,
            content: text,
            binary: false,
            tooLarge: f.size > 2 * 1024 * 1024,
          });
        };
        inp.click();
      }),
    saveFileDialog: async (defaultPath, content) => {
      if (typeof document === 'undefined') return { canceled: true };
      const name = (defaultPath || 'untitled.txt').split(/[/\\]/).pop() || 'untitled.txt';
      const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = name;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 500);
      return { canceled: false, path: `/download/${name}`, relativePath: name, name };
    },
    createProject: async () => null,
    getTree: async (root) => {
      const live = await tryBackendJson<FileNode[]>(
        `/api/workspace/tree?workspace_root=${encodeURIComponent(root || '/preview')}`
      );
      return live ?? structuredClone(FALLBACK_TREE);
    },
    readFile: async (root, targetPath) => {
      const live = await tryBackendJson<{
        path: string;
        relativePath: string;
        content: string;
        tooLarge: boolean;
        binary: boolean;
      }>(
        `/api/workspace/file?workspace_root=${encodeURIComponent(root || '/preview')}&path=${encodeURIComponent(targetPath)}`
      );
      if (live) {
        return { ...live, size: live.content.length };
      }
      const normalized = targetPath.startsWith('/preview/')
        ? targetPath
        : `/preview/${targetPath.replace(/^\/+/, '')}`;
      return {
        path: normalized,
        relativePath: normalized.replace('/preview/', ''),
        content: FALLBACK_FILES[normalized] ?? `// Browser Preview Buffer: ${normalized}\n`,
        tooLarge: false,
        binary: false,
        size: (FALLBACK_FILES[normalized] ?? '').length,
      };
    },
    writeFile: async (root, targetPath, content) => {
      const live = await tryBackendJson<{ ok: boolean; path: string; relativePath: string }>(
        '/api/workspace/file',
        {
          method: 'POST',
          body: JSON.stringify({
            workspace_root: root || '/preview',
            path: targetPath,
            content,
          }),
        }
      );
      if (live) return live;
      const normalized = targetPath.startsWith('/preview/')
        ? targetPath
        : `/preview/${targetPath.replace(/^\/+/, '')}`;
      const rel = normalized.replace('/preview/', '');
      FALLBACK_FILES[normalized] = content;
      upsertPreviewFileInTree(FALLBACK_TREE, rel);
      return { ok: true, path: normalized, relativePath: rel };
    },
    createEntry: async (root, parentPath, name, kind) => {
      const live = await tryBackendJson<{
        ok: boolean;
        path: string;
        relativePath: string;
        type: 'file' | 'directory';
      }>('/api/workspace/entry', {
        method: 'POST',
        body: JSON.stringify({
          workspace_root: root || '/preview',
          parent_path: parentPath,
          name,
          kind,
        }),
      });
      if (live) return live;
      const base = parentPath.replace(/^\/preview\/?/, '').replace(/\/+$/, '');
      const rel = base ? `${base}/${name}` : name;
      const full = `/preview/${rel}`;
      if (kind === 'file') {
        FALLBACK_FILES[full] = '';
      }
      upsertPreviewFileInTree(FALLBACK_TREE, rel);
      return { ok: true, path: full, relativePath: rel, type: kind };
    },
    renameEntry: async (root, oldPath, newName) => {
      const live = await tryBackendJson<{
        ok: boolean;
        oldPath: string;
        newPath: string;
        relativePath: string;
      }>('/api/workspace/rename', {
        method: 'POST',
        body: JSON.stringify({
          workspace_root: root || '/preview',
          old_path: oldPath,
          new_name: newName,
        }),
      });
      return live ?? { ok: false, oldPath: '', newPath: '', relativePath: '' };
    },
    deleteEntry: async (root, targetPath) => {
      const live = await tryBackendJson<{ ok: boolean; path: string }>(
        `/api/workspace/entry?workspace_root=${encodeURIComponent(root || '/preview')}&path=${encodeURIComponent(targetPath)}`,
        { method: 'DELETE' }
      );
      if (live) return live;
      delete FALLBACK_FILES[targetPath];
      return { ok: true, path: targetPath };
    },
    searchFiles: async (root, query): Promise<SearchMatch[]> => {
      const live = await tryBackendJson<SearchMatch[]>(
        `/api/workspace/search?workspace_root=${encodeURIComponent(root || '/preview')}&query=${encodeURIComponent(query)}`
      );
      if (live) return live;
      const q = query.trim().toLowerCase();
      if (!q) return [];
      return Object.entries(FALLBACK_FILES)
        .filter(([p, c]) => p.toLowerCase().includes(q) || c.toLowerCase().includes(q))
        .map(([p, c]) => ({
          path: p,
          relativePath: p.replace('/preview/', ''),
          line: 1,
          column: 1,
          preview: c.split('\n')[0] || p,
          kind: 'content' as const,
        }));
    },
    getGitStatus: async (root): Promise<GitStatus> => {
      const live = await tryBackendJson<GitStatus>(
        `/api/workspace/git-status?workspace_root=${encodeURIComponent(root || '/preview')}`
      );
      if (live) return live;
      return {
        isRepo: false,
        branch: 'main',
        ahead: 0,
        behind: 0,
        files: [],
        recentCommits: [],
        error: 'Python Engine offline; start backend for live Git status in browser.',
      };
    },
    getGitDiff: async (root, rel): Promise<GitDiffResult> => {
      const live = await tryBackendJson<GitDiffResult>(
        `/api/workspace/git-diff?workspace_root=${encodeURIComponent(root || '/preview')}&relative_path=${encodeURIComponent(rel)}`
      );
      if (live) return live;
      return {
        relativePath: rel,
        original: '',
        modified: FALLBACK_FILES[`/preview/${rel}`] ?? '',
        unifiedDiff: '',
        isNew: false,
      };
    },
    detectConfig: async (): Promise<ProjectConfigReport> => ({
      projectTypes: ['Node.js', 'TypeScript'],
      frameworks: ['React', 'Electron', 'Vite'],
      packageManager: 'npm',
      scripts: { dev: 'vite', build: 'tsc --noEmit && vite build' },
      configFiles: ['package.json', 'tsconfig.json', 'vite.config.ts'],
      hasTypeScript: true,
      hasPython: false,
      hasDocker: false,
    }),
    getDiagnostics: async (): Promise<DiagnosticItem[]> => [],
    getIntelligence: async (): Promise<WorkspaceIntelligence> => ({
      totalFiles: 12,
      totalBytes: 4096,
      totalLines: 140,
      languages: [
        { language: 'TypeScript JSX', files: 6, lines: 80, bytes: 2048 },
        { language: 'CommonJS', files: 4, lines: 45, bytes: 1536 },
        { language: 'CSS', files: 1, lines: 15, bytes: 512 },
      ],
      largestFiles: [],
      packageManifest: null,
      scannedAt: new Date().toISOString(),
    }),
    runSecurityAudit: async (): Promise<SecurityAuditReport> => ({
      scannedFiles: 12,
      envFiles: [],
      hasGitignore: true,
      findings: [],
      scannedAt: new Date().toISOString(),
    }),
    runCheck: async (root, command, args) => {
      const live = await tryBackendJson<{
        ok: boolean;
        exitCode: number;
        durationMs: number;
        stdout: string;
        stderr: string;
      }>('/api/workspace/run', {
        method: 'POST',
        body: JSON.stringify({
          workspace_root: root || '/preview',
          command,
          args,
        }),
      });
      if (live) return live;
      return {
        ok: false,
        exitCode: 1,
        durationMs: 0,
        stdout: '',
        stderr: 'Start Python Engine (port 8787) or Electron desktop runtime to run verification checks.',
      };
    },
  },
  lsp: {
    inspect: async (): Promise<LspCapability[]> => [
      {
        id: 'typescript',
        languageIds: ['typescript', 'javascript'],
        command: 'typescript-language-server',
        available: false,
        resolvedPath: null,
        installHint: 'npm install -g typescript-language-server typescript',
        running: false,
        pid: null,
      },
    ],
    start: async () => ({ started: false, reason: 'LSP requires Electron desktop runtime.' }),
    onNotification: () => () => {},
  },
  engine: {
    start: async () => ({ started: false, error: 'Run "npm run engine" in terminal when in Browser Preview.' }),
    stop: async () => ({ stopped: true }),
    status: async () => ({ running: false, pid: null, venvFound: false }),
  },
  terminal: {
    create: async (_cwd, shell) => ({ id: `preview-term-${++previewTerminalSeq}`, cwd: '/preview', shell: shell || 'powershell' }),
    write: async () => false,
    resize: async () => false,
    kill: async () => true,
    listProfiles: async () => [
      { id: 'powershell', label: 'PowerShell' },
      { id: 'cmd', label: 'Command Prompt (cmd)' },
    ],
    openWindow: async () => {
      if (typeof window !== 'undefined') {
        window.open(`${window.location.origin}/?detachedTerminal=1`, '_blank', 'width=980,height=580');
      }
      return { created: true };
    },
    onData: () => () => {},
    onExit: () => () => {},
    onTaskStatus: () => () => {},
    onTaskProblems: () => () => {},
  },
  tasks: {
    list: async () => [
      { id: 'npm:build', label: 'npm: build', type: 'npm', command: 'npm', args: ['run', 'build'], groupKind: 'build', isDefaultBuild: true, detail: 'tsc --noEmit && vite build', source: 'package.json' },
      { id: 'npm:test', label: 'npm: test', type: 'npm', command: 'npm', args: ['test'], groupKind: 'test', detail: 'vitest run', source: 'package.json' },
    ],
    ensureJson: async () => ({ filePath: '/preview/.forgemind/tasks.json' }),
    setDefaultBuild: async () => ({ filePath: '/preview/.forgemind/tasks.json' }),
  },
  help: {
    readLicense: async () => ({ filePath: '/preview/LICENSE.txt', content: 'MIT License\n\nCopyright (c) 2026 FORGEMIND Contributors' }),
    getRuntimeInfo: async () => ({ appName: 'FORGEMIND IDE', version: '0.1.0', electron: 'browser-preview', chrome: 'Chromium', node: 'browser', v8: 'V8', os: typeof navigator !== 'undefined' ? navigator.platform : 'web', packaged: false }),
    downloadDiagnostics: async () => ({ canceled: true }),
    toggleDevTools: async () => ({ toggled: false }),
    openProcessExplorer: async () => ({ opened: true }),
    getProcessMetrics: async () => [{ pid: 1, name: 'Browser Renderer', type: 'Tab', cpuPercent: 1.2, memoryMB: 96, killable: false }],
    killChildProcess: async () => ({ killed: false }),
    checkForUpdates: async () => ({ status: 'disabled-dev', message: 'Updates are disabled in development.' }),
  },
  debug: {
    getConfigurations: async () => ({ exists: false, filePath: '/preview/.forgemind/launch.json', configurations: [] }),
    addConfiguration: async () => ({ filePath: '/preview/.forgemind/launch.json', configurations: [] }),
    start: async () => ({ active: false, paused: false, sessionId: null, name: null, noDebug: false }),
    stop: async () => true,
    restart: async () => false,
    setBreakpoints: async () => [],
    continue: async () => false,
    stepOver: async () => false,
    stepInto: async () => false,
    stepOut: async () => false,
    selectFrame: async () => [],
    evaluate: async () => ({ result: 'Debugger requires Electron desktop runtime', isError: true }),
    onEvent: () => () => {},
  },
};

export function getBridge(): ForgemindBridge {
  return window.forgemind ?? fallbackBridge;
}
