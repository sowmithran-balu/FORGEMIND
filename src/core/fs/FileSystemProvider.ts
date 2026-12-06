import type { FileNode } from '../../types/forgemind';

export type FileEncoding = 'utf8' | 'utf8bom' | 'utf16le';
export type FileEol = 'LF' | 'CRLF';

export interface ReadFilePayload {
  path: string;
  relativePath: string;
  name: string;
  content: string;
  dataUrl?: string;
  isImage?: boolean;
  tooLarge: boolean;
  binary: boolean;
  size: number;
  mtimeMs?: number;
  encoding?: FileEncoding;
  eol?: FileEol;
}

export interface WriteFileResult {
  ok: boolean;
  path: string;
  relativePath: string;
  mtimeMs?: number;
  encoding?: FileEncoding;
  eol?: FileEol;
  size?: number;
}

export interface PickedFolderResult {
  rootPath: string;
  name: string;
}

export interface FsWatchEvent {
  event: string;
  root: string;
  path: string;
  relativePath: string;
}

export interface FileSystemProvider {
  readonly mode: 'electron' | 'browser-fsa' | 'browser-limited';
  readonly isLimitedBrowser: boolean;

  pickFiles(opts?: {
    defaultPath?: string;
    multiSelections?: boolean;
    filters?: Array<{ name: string; extensions: string[] }>;
  }): Promise<ReadFilePayload[]>;

  pickFolder(opts?: { defaultPath?: string }): Promise<PickedFolderResult | null>;

  saveAs(opts: {
    defaultName: string;
    content: string;
    encoding?: FileEncoding;
    eol?: FileEol;
    filters?: Array<{ name: string; extensions: string[] }>;
  }): Promise<{ canceled: boolean; path?: string; relativePath?: string; name?: string; mtimeMs?: number }>;

  readFile(
    rootPath: string,
    targetPath: string,
    opts?: { forceReadLarge?: boolean; forceReadBinary?: boolean }
  ): Promise<ReadFilePayload>;

  writeFile(
    rootPath: string,
    targetPath: string,
    content: string,
    opts?: { encoding?: FileEncoding; eol?: FileEol; expectedMtimeMs?: number }
  ): Promise<WriteFileResult>;

  readDir(rootPath: string, dirPath: string): Promise<FileNode[]>;
  createFile(rootPath: string, parentPath: string, name: string, failIfExists?: boolean): Promise<{ ok: boolean; path: string; relativePath: string }>;
  createFolder(rootPath: string, parentPath: string, name: string): Promise<{ ok: boolean; path: string; relativePath: string }>;
  renameEntry(rootPath: string, oldPath: string, newName: string): Promise<{ ok: boolean; oldPath: string; newPath: string; relativePath: string }>;
  trashEntry(rootPath: string, targetPath: string): Promise<{ ok: boolean; path: string }>;
  moveOrCopy(rootPath: string, sourcePath: string, destDirPath: string, mode: 'move' | 'copy'): Promise<{ ok: boolean; oldPath: string; newPath: string; relativePath: string }>;
  revealInExplorer(targetPath: string): Promise<void>;
  pathExists(targetPath: string): Promise<boolean>;
  reopenRecentBrowserHandle?(virtualPath: string): Promise<{ ok: boolean; rootPath?: string; file?: ReadFilePayload }>;
  watch(roots: string[], onChange: (events: FsWatchEvent[]) => void): Promise<() => void>;
}
