import type { FileSystemProvider } from './FileSystemProvider';
import { createElectronFileSystemProvider } from './electronFs';
import { createBrowserFileSystemProvider } from './browserFs';

export function getFileSystemProvider(): FileSystemProvider {
  if (typeof window !== 'undefined' && window.api?.fs) {
    return createElectronFileSystemProvider();
  }
  return createBrowserFileSystemProvider();
}

export * from './FileSystemProvider';
