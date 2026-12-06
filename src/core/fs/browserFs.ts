import type { FileNode } from '../../types/forgemind';
import { getBridge } from '../../services/desktopBridge';
import type {
  FileEncoding,
  FileEol,
  FileSystemProvider,
  PickedFolderResult,
  ReadFilePayload,
  WriteFileResult,
} from './FileSystemProvider';

type FsaWindow = Window & {
  showOpenFilePicker?: (opts?: Record<string, unknown>) => Promise<FileSystemFileHandle[]>;
  showDirectoryPicker?: (opts?: Record<string, unknown>) => Promise<FileSystemDirectoryHandle>;
  showSaveFilePicker?: (opts?: Record<string, unknown>) => Promise<FileSystemFileHandle>;
};

const IDB_NAME = 'forgemind-browser-fs-v1';
const IDB_STORE = 'handles';
const IGNORED_DIRS = new Set(['node_modules', '.git', 'dist', 'build', '.venv', '__pycache__']);
const LARGE_FILE_BYTES = 50 * 1024 * 1024;
const IMAGE_MIME: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
};

const handleRegistry = new Map<string, FileSystemFileHandle | FileSystemDirectoryHandle>();

function openHandleDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(IDB_NAME, 1);
      req.onupgradeneeded = () => {
        if (!req.result.objectStoreNames.contains(IDB_STORE)) {
          req.result.createObjectStore(IDB_STORE);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function persistHandle(key: string, handle: FileSystemFileHandle | FileSystemDirectoryHandle): Promise<void> {
  handleRegistry.set(key, handle);
  const db = await openHandleDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).put(handle, key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

async function getStoredHandle(key: string): Promise<FileSystemFileHandle | FileSystemDirectoryHandle | null> {
  const mem = handleRegistry.get(key);
  if (mem) return mem;
  const db = await openHandleDb();
  if (!db) return null;
  const loaded = await new Promise<FileSystemFileHandle | FileSystemDirectoryHandle | null>((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, 'readonly');
      const req = tx.objectStore(IDB_STORE).get(key);
      req.onsuccess = () => resolve((req.result as FileSystemFileHandle | FileSystemDirectoryHandle) || null);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
  if (loaded) handleRegistry.set(key, loaded);
  return loaded;
}

async function ensureHandlePermission(
  handle: FileSystemFileHandle | FileSystemDirectoryHandle,
  mode: 'read' | 'readwrite'
): Promise<boolean> {
  const h = handle as unknown as {
    queryPermission?: (desc: { mode: string }) => Promise<string>;
    requestPermission?: (desc: { mode: string }) => Promise<string>;
  };
  if (typeof h.queryPermission === 'function') {
    const cur = await h.queryPermission({ mode });
    if (cur === 'granted') return true;
  }
  if (typeof h.requestPermission === 'function') {
    const req = await h.requestPermission({ mode });
    return req === 'granted';
  }
  return true;
}

async function decodeFileHandle(
  handle: FileSystemFileHandle,
  fullPath: string,
  relativePath: string,
  opts?: { forceReadLarge?: boolean; forceReadBinary?: boolean }
): Promise<ReadFilePayload> {
  const file = await handle.getFile();
  const extIdx = file.name.lastIndexOf('.');
  const ext = extIdx >= 0 ? file.name.slice(extIdx).toLowerCase() : '';
  const imgMime = IMAGE_MIME[ext];

  if (file.size > LARGE_FILE_BYTES && !opts?.forceReadLarge) {
    return {
      path: fullPath,
      relativePath,
      name: file.name,
      content: '',
      isImage: Boolean(imgMime),
      tooLarge: true,
      binary: false,
      size: file.size,
      mtimeMs: file.lastModified,
      encoding: 'utf8',
      eol: 'LF',
    };
  }

  const buf = new Uint8Array(await file.arrayBuffer());
  if (imgMime && ext !== '.svg') {
    let bin = '';
    for (let i = 0; i < buf.length; i += 1) bin += String.fromCharCode(buf[i]);
    return {
      path: fullPath,
      relativePath,
      name: file.name,
      content: '',
      dataUrl: `data:${imgMime};base64,${btoa(bin)}`,
      isImage: true,
      tooLarge: false,
      binary: true,
      size: file.size,
      mtimeMs: file.lastModified,
      encoding: 'utf8',
      eol: 'LF',
    };
  }

  const sliceLen = Math.min(buf.length, 8192);
  let hasNul = false;
  for (let i = 0; i < sliceLen; i += 1) {
    if (buf[i] === 0) {
      hasNul = true;
      break;
    }
  }
  if (hasNul && !opts?.forceReadBinary) {
    return {
      path: fullPath,
      relativePath,
      name: file.name,
      content: '',
      isImage: Boolean(imgMime),
      tooLarge: false,
      binary: true,
      size: file.size,
      mtimeMs: file.lastModified,
      encoding: 'utf8',
      eol: 'LF',
    };
  }

  let encoding: FileEncoding = 'utf8';
  let contentSlice = buf;
  if (buf.length >= 3 && buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf) {
    encoding = 'utf8bom';
    contentSlice = buf.subarray(3);
  } else if (buf.length >= 2 && buf[0] === 0xff && buf[1] === 0xfe) {
    encoding = 'utf16le';
    contentSlice = buf.subarray(2);
  }
  const text = new TextDecoder(encoding === 'utf16le' ? 'utf-16le' : 'utf-8').decode(contentSlice);
  const eol: FileEol = text.includes('\r\n') ? 'CRLF' : 'LF';
  return {
    path: fullPath,
    relativePath,
    name: file.name,
    content: text,
    isImage: Boolean(imgMime),
    tooLarge: false,
    binary: false,
    size: file.size,
    mtimeMs: file.lastModified,
    encoding,
    eol,
  };
}

async function resolveDirAndName(
  virtualPath: string,
  createMissing = false
): Promise<{ rootKey: string; dir: FileSystemDirectoryHandle; name: string } | null> {
  const parts = virtualPath.replace(/^browser:\/\/[^/]+\//, '').split('/').filter(Boolean);
  const rootMatch = virtualPath.match(/^(browser:\/\/[^/]+)/);
  if (!rootMatch || parts.length === 0) return null;
  const rootKey = rootMatch[1];
  const rootHandle = await getStoredHandle(rootKey);
  if (!rootHandle || rootHandle.kind !== 'directory') return null;

  let curDir = rootHandle as FileSystemDirectoryHandle;
  for (let i = 0; i < parts.length - 1; i += 1) {
    curDir = await curDir.getDirectoryHandle(parts[i], { create: createMissing });
  }
  return { rootKey, dir: curDir, name: parts[parts.length - 1] };
}

export function createBrowserFileSystemProvider(): FileSystemProvider {
  const fsaWin: Partial<FsaWindow> = typeof window !== 'undefined' ? (window as unknown as FsaWindow) : {};
  const hasFsa = typeof fsaWin.showOpenFilePicker === 'function' && typeof fsaWin.showDirectoryPicker === 'function';
  const bridge = getBridge();

  return {
    mode: hasFsa ? 'browser-fsa' : 'browser-limited',
    isLimitedBrowser: true,

    async pickFiles(opts) {
      if (hasFsa && fsaWin.showOpenFilePicker) {
        const handles = await fsaWin.showOpenFilePicker({
          multiple: opts?.multiSelections !== false,
        });
        const out: ReadFilePayload[] = [];
        for (const h of handles) {
          const virtualPath = `browser://file/${encodeURIComponent(h.name)}`;
          await persistHandle(virtualPath, h);
          out.push(await decodeFileHandle(h, virtualPath, h.name));
        }
        return out;
      }
      const picked = await bridge.workspace.pickFile?.();
      if (!picked) return [];
      return [
        {
          path: picked.path,
          relativePath: picked.relativePath,
          name: picked.name,
          content: picked.content,
          tooLarge: picked.tooLarge,
          binary: picked.binary,
          size: picked.content.length,
        },
      ];
    },

    async pickFolder(): Promise<PickedFolderResult | null> {
      if (hasFsa && fsaWin.showDirectoryPicker) {
        const dirHandle = await fsaWin.showDirectoryPicker({ mode: 'readwrite' });
        const key = `browser://dir-${encodeURIComponent(dirHandle.name)}`;
        await persistHandle(key, dirHandle);
        return { rootPath: key, name: dirHandle.name };
      }
      return bridge.workspace.pickFolder();
    },

    async saveAs(opts) {
      if (hasFsa && fsaWin.showSaveFilePicker) {
        const handle = await fsaWin.showSaveFilePicker({ suggestedName: opts.defaultName });
        const writable = await handle.createWritable();
        const text = opts.eol === 'CRLF' ? opts.content.replace(/\r?\n/g, '\r\n') : opts.content.replace(/\r\n/g, '\n');
        await writable.write(text);
        await writable.close();
        const file = await handle.getFile();
        const vPath = `browser://file/${encodeURIComponent(handle.name)}`;
        await persistHandle(vPath, handle);
        return { canceled: false, path: vPath, relativePath: handle.name, name: handle.name, mtimeMs: file.lastModified };
      }
      const fallback = await bridge.workspace.saveFileDialog?.(opts.defaultName, opts.content);
      return fallback || { canceled: true };
    },

    async readFile(rootPath, targetPath, opts) {
      if (targetPath.startsWith('browser://')) {
        let handle = await getStoredHandle(targetPath);
        if (!handle && targetPath.startsWith('browser://dir-')) {
          const resolved = await resolveDirAndName(targetPath, false);
          if (resolved) {
            handle = await resolved.dir.getFileHandle(resolved.name);
            await persistHandle(targetPath, handle);
          }
        }
        if (handle && handle.kind === 'file') {
          await ensureHandlePermission(handle, 'read');
          const rel = rootPath && targetPath.startsWith(`${rootPath}/`)
            ? targetPath.slice(rootPath.length + 1)
            : handle.name;
          return decodeFileHandle(handle as FileSystemFileHandle, targetPath, rel, opts);
        }
      }
      const res = await bridge.workspace.readFile(rootPath, targetPath);
      return { ...res, name: targetPath.split(/[\\/]/).pop() || targetPath };
    },

    async writeFile(rootPath, targetPath, content, opts): Promise<WriteFileResult> {
      if (targetPath.startsWith('browser://')) {
        let handle = await getStoredHandle(targetPath);
        if (!handle) {
          const resolved = await resolveDirAndName(targetPath, true);
          if (resolved) {
            handle = await resolved.dir.getFileHandle(resolved.name, { create: true });
            await persistHandle(targetPath, handle);
          }
        }
        if (handle && handle.kind === 'file') {
          const fh = handle as FileSystemFileHandle;
          await ensureHandlePermission(fh, 'readwrite');
          const writable = await fh.createWritable();
          const normalized = opts?.eol === 'CRLF' ? content.replace(/\r?\n/g, '\r\n') : content.replace(/\r\n/g, '\n');
          await writable.write(normalized);
          await writable.close();
          const st = await fh.getFile();
          const rel = rootPath && targetPath.startsWith(`${rootPath}/`) ? targetPath.slice(rootPath.length + 1) : fh.name;
          return { ok: true, path: targetPath, relativePath: rel, mtimeMs: st.lastModified, encoding: opts?.encoding || 'utf8', eol: opts?.eol || 'LF', size: st.size };
        }
      }
      return bridge.workspace.writeFile(rootPath, targetPath, content);
    },

    async readDir(rootPath, dirPath): Promise<FileNode[]> {
      if (dirPath.startsWith('browser://dir-')) {
        let dirHandle: FileSystemDirectoryHandle | null = null;
        if (dirPath === rootPath) {
          const rootH = await getStoredHandle(rootPath);
          if (rootH?.kind === 'directory') dirHandle = rootH as FileSystemDirectoryHandle;
        } else {
          const resolved = await resolveDirAndName(dirPath, false);
          if (resolved) {
            dirHandle = await resolved.dir.getDirectoryHandle(resolved.name);
          }
        }
        if (dirHandle) {
          await ensureHandlePermission(dirHandle, 'read');
          const nodes: FileNode[] = [];
          const iter = (dirHandle as unknown as { entries: () => AsyncIterable<[string, FileSystemFileHandle | FileSystemDirectoryHandle]> }).entries();
          for await (const [name, entry] of iter) {
            const fullPath = `${dirPath}/${name}`;
            const rel = fullPath.replace(/^browser:\/\/[^/]+\//, '');
            if (entry.kind === 'directory') {
              nodes.push({
                name,
                path: fullPath,
                relativePath: rel,
                type: 'directory',
                ignored: IGNORED_DIRS.has(name),
                loaded: false,
                children: [],
              });
            } else {
              await persistHandle(fullPath, entry);
              const dot = name.lastIndexOf('.');
              nodes.push({
                name,
                path: fullPath,
                relativePath: rel,
                type: 'file',
                ext: dot >= 0 ? name.slice(dot).toLowerCase() : '',
              });
            }
          }
          nodes.sort((a, b) => {
            if (a.type !== b.type) return a.type === 'directory' ? -1 : 1;
            return a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' });
          });
          return nodes;
        }
      }
      return bridge.workspace.getTree(rootPath);
    },

    async createFile(rootPath, parentPath, name, failIfExists = true) {
      if (parentPath.startsWith('browser://dir-')) {
        const cleanSegs = name.split(/[\\/]+/).filter(Boolean);
        const dirH = (parentPath === rootPath
          ? await getStoredHandle(rootPath)
          : (await resolveDirAndName(parentPath, false))?.dir) as FileSystemDirectoryHandle | null;
        if (dirH) {
          let cur = dirH;
          for (let i = 0; i < cleanSegs.length - 1; i += 1) {
            cur = await cur.getDirectoryHandle(cleanSegs[i], { create: true });
          }
          const leaf = cleanSegs[cleanSegs.length - 1];
          if (failIfExists) {
            try {
              await cur.getFileHandle(leaf, { create: false });
              throw new Error(`File "${name}" already exists.`);
            } catch (err) {
              if ((err as Error)?.message?.includes('already exists')) throw err;
            }
          }
          const fh = await cur.getFileHandle(leaf, { create: true });
          const full = `${parentPath}/${cleanSegs.join('/')}`;
          await persistHandle(full, fh);
          return { ok: true, path: full, relativePath: full.replace(/^browser:\/\/[^/]+\//, '') };
        }
      }
      return bridge.workspace.createEntry(rootPath, parentPath, name, 'file');
    },

    async createFolder(rootPath, parentPath, name) {
      if (parentPath.startsWith('browser://dir-')) {
        const resolved = parentPath === rootPath
          ? { dir: (await getStoredHandle(rootPath)) as FileSystemDirectoryHandle, name: '' }
          : await resolveDirAndName(parentPath, false);
        const targetParent = parentPath === rootPath
          ? (resolved?.dir || null)
          : resolved ? await resolved.dir.getDirectoryHandle(resolved.name) : null;
        if (targetParent) {
          await targetParent.getDirectoryHandle(name, { create: true });
          const full = `${parentPath}/${name}`;
          return { ok: true, path: full, relativePath: full.replace(/^browser:\/\/[^/]+\//, '') };
        }
      }
      return bridge.workspace.createEntry(rootPath, parentPath, name, 'directory');
    },

    async renameEntry(rootPath, oldPath, newName) {
      if (oldPath.startsWith('browser://')) {
        throw new Error('Rename requires Electron desktop runtime or manual Save As in browser mode.');
      }
      return bridge.workspace.renameEntry(rootPath, oldPath, newName);
    },

    async trashEntry(rootPath, targetPath) {
      if (targetPath.startsWith('browser://dir-')) {
        const resolved = await resolveDirAndName(targetPath, false);
        if (resolved) {
          await resolved.dir.removeEntry(resolved.name, { recursive: true });
          return { ok: true, path: targetPath };
        }
      }
      return bridge.workspace.deleteEntry(rootPath, targetPath);
    },

    async moveOrCopy() {
      throw new Error('Drag/move requires the Electron desktop app.');
    },

    async revealInExplorer() {
      // Browser sandbox cannot open native OS Explorer windows
    },

    async pathExists(targetPath) {
      if (targetPath.startsWith('browser://')) {
        const h = await getStoredHandle(targetPath);
        return Boolean(h);
      }
      return true;
    },

    async reopenRecentBrowserHandle(virtualPath: string) {
      const h = await getStoredHandle(virtualPath);
      if (!h) return { ok: false };
      const granted = await ensureHandlePermission(h, h.kind === 'directory' ? 'readwrite' : 'read');
      if (!granted) return { ok: false };
      if (h.kind === 'directory') {
        return { ok: true, rootPath: virtualPath };
      }
      const file = await decodeFileHandle(h as FileSystemFileHandle, virtualPath, h.name);
      return { ok: true, file };
    },

    async watch() {
      return () => {};
    },
  };
}
