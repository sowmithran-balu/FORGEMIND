import type { FileNode } from '../../types/forgemind';
import { getBridge } from '../../services/desktopBridge';
import type {
  FileSystemProvider,
  FsWatchEvent,
  PickedFolderResult,
  ReadFilePayload,
  WriteFileResult,
} from './FileSystemProvider';

export function createElectronFileSystemProvider(): FileSystemProvider {
  const api = window.api!;
  const bridge = getBridge();

  return {
    mode: 'electron',
    isLimitedBrowser: false,

    async pickFiles(opts) {
      if (!api.dialog?.openFile || !api.fs) return [];
      const res = await api.dialog.openFile(opts);
      if (res.canceled || res.filePaths.length === 0) return [];
      const out: ReadFilePayload[] = [];
      for (const filePath of res.filePaths) {
        const name = filePath.split(/[\\/]/).pop() || filePath;
        const parent = filePath.slice(0, Math.max(0, filePath.length - name.length - 1)) || filePath;
        const loaded = await api.fs.readFile(parent, filePath);
        out.push({
          ...loaded,
          name,
          relativePath: loaded.relativePath || name,
        });
      }
      return out;
    },

    async pickFolder(opts): Promise<PickedFolderResult | null> {
      if (api.dialog?.openFolder) {
        const res = await api.dialog.openFolder(opts);
        if (res.canceled || !res.folderPath) return null;
        return {
          rootPath: res.folderPath,
          name: res.name || res.folderPath.split(/[\\/]/).pop() || res.folderPath,
        };
      }
      return bridge.workspace.pickFolder();
    },

    async saveAs(opts) {
      if (api.dialog?.saveAs && api.fs) {
        const dlg = await api.dialog.saveAs({
          defaultPath: opts.defaultName,
          filters: opts.filters,
        });
        if (dlg.canceled || !dlg.filePath) return { canceled: true };
        const name = dlg.filePath.split(/[\\/]/).pop() || dlg.filePath;
        const parent = dlg.filePath.slice(0, Math.max(0, dlg.filePath.length - name.length - 1)) || dlg.filePath;
        const written = await api.fs.writeFile(parent, dlg.filePath, opts.content, {
          encoding: opts.encoding,
          eol: opts.eol,
        });
        return {
          canceled: false,
          path: written.path,
          relativePath: written.relativePath || name,
          name,
          mtimeMs: written.mtimeMs,
        };
      }
      return { canceled: true };
    },

    async readFile(rootPath, targetPath, opts) {
      const name = targetPath.split(/[\\/]/).pop() || targetPath;
      const res = api.fs
        ? await api.fs.readFile(rootPath, targetPath, opts)
        : await bridge.workspace.readFile(rootPath, targetPath);
      return {
        ...res,
        name,
      };
    },

    async writeFile(rootPath, targetPath, content, opts): Promise<WriteFileResult> {
      if (api.fs) {
        return api.fs.writeFile(rootPath, targetPath, content, opts);
      }
      return bridge.workspace.writeFile(rootPath, targetPath, content);
    },

    async readDir(rootPath, dirPath): Promise<FileNode[]> {
      if (api.fs) {
        return api.fs.readDir(rootPath, dirPath);
      }
      return bridge.workspace.getTree(rootPath);
    },

    async createFile(rootPath, parentPath, name, failIfExists = true) {
      return (bridge.workspace.createEntry as (
        r: string,
        p: string,
        n: string,
        k: 'file' | 'directory',
        o?: { failIfExists?: boolean }
      ) => Promise<{ ok: boolean; path: string; relativePath: string; type: string }>)(
        rootPath,
        parentPath,
        name,
        'file',
        { failIfExists }
      );
    },

    async createFolder(rootPath, parentPath, name) {
      if (api.fs) {
        return api.fs.mkdir(rootPath, parentPath, name);
      }
      return bridge.workspace.createEntry(rootPath, parentPath, name, 'directory');
    },

    async renameEntry(rootPath, oldPath, newName) {
      if (api.fs) {
        return api.fs.rename(rootPath, oldPath, newName);
      }
      return bridge.workspace.renameEntry(rootPath, oldPath, newName);
    },

    async trashEntry(rootPath, targetPath) {
      if (api.fs) {
        return api.fs.trash(rootPath, targetPath);
      }
      return bridge.workspace.deleteEntry(rootPath, targetPath);
    },

    async moveOrCopy(rootPath, sourcePath, destDirPath, mode) {
      if (!api.fs) {
        throw new Error('Move/Copy requires Electron desktop runtime');
      }
      return api.fs.moveOrCopy(rootPath, sourcePath, destDirPath, mode);
    },

    async revealInExplorer(targetPath) {
      await api.fs?.revealInExplorer(targetPath);
    },

    async pathExists(targetPath) {
      if (!api.fs) return true;
      return api.fs.pathExists(targetPath);
    },

    async watch(roots, onChange: (events: FsWatchEvent[]) => void) {
      await api.watchWorkspace(roots);
      const unsub = api.onFsChanged?.(onChange);
      return () => {
        unsub?.();
        void api.fs?.unwatch();
      };
    },
  };
}
