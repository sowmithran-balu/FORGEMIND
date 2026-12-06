import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import {
  clearClosedEditorsForTesting,
  clearRecentItems,
  getGroupedRecentItems,
  popClosedEditor,
  pushClosedEditor,
  recordRecentItem,
  canReopenClosedEditor,
} from '../src/core/services/RecentItemsService';
import {
  isWorkspaceTrusted,
  trustWorkspace,
  untrustWorkspace,
} from '../src/core/services/WorkspaceTrustService';
import {
  ORDERED_FILE_ACTION_SPECS,
  runFileAction,
  type FileActionDeps,
} from '../src/renderer/commands/fileActions';

const require = createRequire(import.meta.url);
const pathValidator = require('../electron/pathValidator.cjs');
const fileMenuTemplate = require('../electron/fileMenuTemplate.cjs');

function createMemoryStorage() {
  const store = new Map<string, string>();
  return {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k),
    clear: () => void store.clear(),
  };
}

describe('pathValidator (Electron security boundary & atomic write)', () => {
  let rootDir: string;
  let outsideDir: string;

  beforeEach(async () => {
    pathValidator.resetGrantedRoots();
    rootDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'fgm-root-'));
    outsideDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'fgm-out-'));
    pathValidator.addGrantedRoot(rootDir);
  });

  afterEach(async () => {
    pathValidator.resetGrantedRoots();
    await fsp.rm(rootDir, { recursive: true, force: true });
    await fsp.rm(outsideDir, { recursive: true, force: true });
  });

  it('allows valid files inside granted root and blocks traversal or ungranted paths', () => {
    const okPath = path.join(rootDir, 'src', 'app.ts');
    expect(pathValidator.resolveValidatedPath(okPath)).toBe(path.resolve(okPath));

    expect(() => pathValidator.resolveValidatedPath('relative/file.ts')).toThrow(/absolute/i);
    expect(() => pathValidator.resolveValidatedPath(`${rootDir}/../outside.txt`)).toThrow(
      /\.\./i
    );
    expect(() => pathValidator.resolveValidatedPath(path.join(outsideDir, 'secret.txt'))).toThrow(
      /outside granted workspace roots/i
    );
  });

  it('blocks symlink / junction escaping outside granted workspace root', async () => {
    const secretFile = path.join(outsideDir, 'secret.txt');
    await fsp.writeFile(secretFile, 'top-secret', 'utf8');
    const linkDir = path.join(rootDir, 'escape-link');
    let spy: ReturnType<typeof vi.spyOn> | null = null;
    try {
      await fsp.symlink(outsideDir, linkDir, process.platform === 'win32' ? 'junction' : 'dir');
    } catch {
      await fsp.mkdir(linkDir, { recursive: true });
      const origRealpath = fs.realpathSync;
      spy = vi.spyOn(fs, 'realpathSync').mockImplementation((p: fs.PathLike) => {
        const s = String(p);
        if (s.includes('escape-link')) return outsideDir;
        return origRealpath(p);
      });
    }

    try {
      const escapeTarget = path.join(linkDir, 'secret.txt');
      expect(() => pathValidator.resolveValidatedPath(escapeTarget)).toThrow(/symlink escape/i);
    } finally {
      spy?.mockRestore();
    }
  });

  it('validates entry names against illegal characters and Windows reserved device names', () => {
    expect(pathValidator.validateEntryName('valid-file.ts')).toEqual({ valid: true });
    expect(pathValidator.validateEntryName('CON').valid).toBe(false);
    expect(pathValidator.validateEntryName('CON').error).toMatch(/reserved/i);
    expect(pathValidator.validateEntryName('nul.txt').error).toMatch(/reserved/i);
    expect(pathValidator.validateEntryName('bad:name.ts').error).toMatch(/illegal/i);
    expect(pathValidator.validateEntryName('trailing.').error).toMatch(/dot or space/i);
    expect(pathValidator.validateEntryName('..').error).toMatch(/not a valid name/i);
  });

  it('preserves UTF-8 BOM & CRLF on atomicWriteFile and rejects stale mtime with ECONFLICT', async () => {
    const filePath = path.join(rootDir, 'bom-crlf.txt');
    const initialBuf = pathValidator.encodeContentForSave('line1\nline2', 'utf8bom', 'CRLF');
    await fsp.writeFile(filePath, initialBuf);

    const parsed = pathValidator.detectEncodingAndEol(await fsp.readFile(filePath));
    expect(parsed.encoding).toBe('utf8bom');
    expect(parsed.eol).toBe('CRLF');
    expect(parsed.text).toBe('line1\r\nline2');

    const stat1 = await fsp.stat(filePath);
    const write1 = await pathValidator.atomicWriteFile(filePath, 'line1\nline2\nline3', {
      encoding: 'utf8bom',
      eol: 'CRLF',
      expectedMtimeMs: stat1.mtimeMs,
    });
    expect(write1.ok).toBe(true);
    const savedRaw = await fsp.readFile(filePath);
    expect(savedRaw[0]).toBe(0xef);
    expect(savedRaw[1]).toBe(0xbb);
    expect(savedRaw[2]).toBe(0xbf);
    expect(savedRaw.toString('utf8').includes('\r\n')).toBe(true);

    // Passing stale mtime triggers ECONFLICT
    await expect(
      pathValidator.atomicWriteFile(filePath, 'overwrite attempt', {
        encoding: 'utf8bom',
        eol: 'CRLF',
        expectedMtimeMs: stat1.mtimeMs - 5000,
      })
    ).rejects.toThrow(/modified on disk/i);
  });
});

describe('fileMenuTemplate (enabled/disabled states, ~ shortening, missing-path pruning)', () => {
  let tmpDir: string;
  let realFile: string;

  beforeEach(async () => {
    tmpDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'fgm-menu-'));
    realFile = path.join(tmpDir, 'index.ts');
    await fsp.writeFile(realFile, 'export {};', 'utf8');
  });

  afterEach(async () => {
    await fsp.rm(tmpDir, { recursive: true, force: true });
  });

  it('disables editor/save items appropriately when no editor is open and enables when active', () => {
    const tplNone = fileMenuTemplate.buildFileMenuTemplate(
      { hasWorkspace: false, activeFileKind: 'none', dirtyCount: 0, activeDirty: false, canReopenClosed: false },
      () => {}
    ).submenu;
    const findById = (items: Array<{ id?: string; enabled?: boolean; submenu?: unknown[] }>, id: string): { enabled?: boolean; submenu?: unknown[] } | undefined => {
      for (const it of items) {
        if (it.id === id) return it;
        if (Array.isArray(it.submenu)) {
          const nested = findById(it.submenu as Array<{ id?: string; enabled?: boolean; submenu?: unknown[] }>, id);
          if (nested) return nested;
        }
      }
      return undefined;
    };

    expect(findById(tplNone, 'file.save')?.enabled).toBe(false);
    expect(findById(tplNone, 'file.saveAs')?.enabled).toBe(false);
    expect(findById(tplNone, 'file.saveAll')?.enabled).toBe(false);
    expect(findById(tplNone, 'file.revert')?.enabled).toBe(false);
    expect(findById(tplNone, 'file.closeFolder')?.enabled).toBe(false);
    expect(findById(tplNone, 'file.reopenClosedEditor')?.enabled).toBe(false);

    const tplSavedDirty = fileMenuTemplate.buildFileMenuTemplate(
      { hasWorkspace: true, activeFileKind: 'saved', dirtyCount: 2, activeDirty: true, canReopenClosed: true },
      () => {}
    ).submenu;
    expect(findById(tplSavedDirty, 'file.save')?.enabled).toBe(true);
    expect(findById(tplSavedDirty, 'file.saveAll')?.enabled).toBe(true);
    expect(findById(tplSavedDirty, 'file.revert')?.enabled).toBe(true);
    expect(findById(tplSavedDirty, 'file.copyPath')?.enabled).toBe(true);
    expect(findById(tplSavedDirty, 'file.closeFolder')?.enabled).toBe(true);
    expect(findById(tplSavedDirty, 'file.reopenClosedEditor')?.enabled).toBe(true);
  });

  it('filters out deleted files from Open Recent and shortens home directory with ~', () => {
    const missingFile = path.join(tmpDir, 'deleted.ts');
    const home = os.homedir();
    expect(fileMenuTemplate.shortenHomePath(path.join(home, 'projects', 'demo')).startsWith('~')).toBe(
      true
    );

    const tpl = fileMenuTemplate.buildFileMenuTemplate(
      {
        recent: {
          files: [
            { kind: 'file', path: realFile, label: 'index.ts' },
            { kind: 'file', path: missingFile, label: 'deleted.ts' },
          ],
          folders: [{ kind: 'folder', path: tmpDir, label: 'tmp' }],
          workspaces: [],
        },
      },
      () => {}
    ).submenu;
    const openRecent = tpl.find((i: { id?: string }) => i.id === 'file.openRecent');
    const subLabels = (openRecent?.submenu || []).map((s: { label?: string }) => s.label).filter(Boolean);
    expect(subLabels.some((l: string) => l.includes('index.ts'))).toBe(true);
    expect(subLabels.some((l: string) => l.includes('deleted.ts'))).toBe(false);
    expect(fs.existsSync(realFile)).toBe(true);
  });
});

describe('RecentItemsService & WorkspaceTrustService & fileActions', () => {
  beforeEach(() => {
    vi.stubGlobal('localStorage', createMemoryStorage());
    clearRecentItems();
    clearClosedEditorsForTesting();
  });

  it('caps recent entries at 10 per kind and manages closed editor stack for Ctrl+Shift+T', () => {
    for (let i = 0; i < 14; i += 1) {
      recordRecentItem({ kind: 'file', path: `/repo/file-${i}.ts`, label: `file-${i}.ts` });
    }
    const grouped = getGroupedRecentItems();
    expect(grouped.files).toHaveLength(10);
    expect(grouped.files[0].label).toBe('file-13.ts');

    recordRecentItem({ kind: 'file', path: '/repo/file-5.ts', label: 'file-5.ts' });
    expect(getGroupedRecentItems().files[0].label).toBe('file-5.ts');

    expect(canReopenClosedEditor()).toBe(false);
    pushClosedEditor({ path: '/repo/a.ts', line: 12, column: 3 });
    expect(canReopenClosedEditor()).toBe(true);
    expect(popClosedEditor()).toEqual({ path: '/repo/a.ts', line: 12, column: 3 });
    expect(canReopenClosedEditor()).toBe(false);
  });

  it('tracks Workspace Trust persistently with normalized path matching', () => {
    expect(isWorkspaceTrusted('C:\\Users\\Dev\\ProjectA\\')).toBe(false);
    trustWorkspace('c:/users/dev/projecta');
    expect(isWorkspaceTrusted('C:\\Users\\Dev\\ProjectA')).toBe(true);
    untrustWorkspace('C:/Users/Dev/ProjectA');
    expect(isWorkspaceTrusted('C:/Users/Dev/ProjectA')).toBe(false);
  });

  it('dispatches every FileActionId through runFileAction', async () => {
    const deps: FileActionDeps = {
      newTextFile: vi.fn(),
      openNewFilePrompt: vi.fn(),
      newWindow: vi.fn(),
      openProfileDialog: vi.fn(),
      openFileDialog: vi.fn(),
      openFolderDialog: vi.fn(),
      openWorkspaceFromFile: vi.fn(),
      reopenClosedEditor: vi.fn(),
      openRecentQuickPick: vi.fn(),
      clearRecent: vi.fn(),
      addFolderToWorkspace: vi.fn(),
      saveWorkspaceAs: vi.fn(),
      duplicateWorkspace: vi.fn(),
      saveActiveFile: vi.fn(),
      saveAsActiveFile: vi.fn(),
      saveAllFiles: vi.fn(),
      copyActiveFilePath: vi.fn(),
      copyActiveRelativePath: vi.fn(),
      revealActiveFileInExplorer: vi.fn(),
      shareWorkspacePath: vi.fn(),
      shareWorkspaceSummary: vi.fn(),
      toggleAutoSave: vi.fn(),
      openColorThemePicker: vi.fn(),
      openSettingsJson: vi.fn(),
      revertActiveFile: vi.fn(),
      closeActiveEditor: vi.fn(),
      closeFolder: vi.fn(),
      closeWindow: vi.fn(),
      exitApp: vi.fn(),
    };

    for (const spec of ORDERED_FILE_ACTION_SPECS) {
      const ok = await runFileAction(spec.actionId, deps);
      expect(ok).toBe(true);
    }
    expect(deps.newTextFile).toHaveBeenCalledTimes(1);
    expect(deps.openFolderDialog).toHaveBeenCalledTimes(1);
    expect(deps.saveAllFiles).toHaveBeenCalledTimes(1);
    expect(deps.reopenClosedEditor).toHaveBeenCalledTimes(1);
    expect(deps.closeFolder).toHaveBeenCalledTimes(1);
  });
});
