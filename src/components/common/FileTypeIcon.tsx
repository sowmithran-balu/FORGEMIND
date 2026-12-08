import React from 'react';
import {
  Database,
  File,
  FileCode2,
  FileJson2,
  FileText,
  Folder,
  FolderOpen,
  GitBranch,
  KeyRound,
  Lock,
  Settings,
  Terminal,
} from 'lucide-react';

interface FileTypeIconProps {
  name: string;
  type?: 'file' | 'directory';
  expanded?: boolean;
  className?: string;
}

export const FileTypeIcon: React.FC<FileTypeIconProps> = ({
  name,
  type = 'file',
  expanded = false,
  className = 'h-3.5 w-3.5 shrink-0',
}) => {
  if (type === 'directory') {
    const lowerDir = name.toLowerCase();
    const color =
      lowerDir === 'src' || lowerDir === 'backend' || lowerDir === 'electron'
        ? 'text-[var(--cobalt-text)]'
        : 'text-[var(--text-2)]';
    return expanded ? (
      <FolderOpen className={`${className} ${color}`} />
    ) : (
      <Folder className={`${className} ${color}`} />
    );
  }

  const lower = name.toLowerCase();

  if (lower.startsWith('.env')) {
    return <KeyRound className={`${className} text-[var(--cobalt-text)]`} />;
  }
  if (lower.endsWith('-lock.json') || lower.endsWith('.lock')) {
    return <Lock className={`${className} text-[var(--text-3)]`} />;
  }
  if (lower === 'package.json' || lower.endsWith('.json')) {
    return <FileJson2 className={`${className} text-[var(--cobalt-text)]`} />;
  }
  if (
    lower.endsWith('.tsx') ||
    lower.endsWith('.jsx') ||
    lower.endsWith('.ts') ||
    lower.endsWith('.js') ||
    lower.endsWith('.cjs') ||
    lower.endsWith('.mjs') ||
    lower.endsWith('.py') ||
    lower.endsWith('.html') ||
    lower.endsWith('.htm') ||
    lower.endsWith('.css') ||
    lower.endsWith('.scss')
  ) {
    return <FileCode2 className={`${className} text-[var(--cobalt-text)]`} />;
  }
  if (lower.endsWith('.md')) {
    return <FileText className={`${className} text-[var(--text-2)]`} />;
  }
  if (
    lower.endsWith('.yml') ||
    lower.endsWith('.yaml') ||
    lower.endsWith('.toml') ||
    lower === 'tsconfig.json'
  ) {
    return <Settings className={`${className} text-[var(--text-2)]`} />;
  }
  if (lower.endsWith('.sql')) {
    return <Database className={`${className} text-[var(--cobalt-text)]`} />;
  }
  if (lower === '.gitignore' || lower.startsWith('.git')) {
    return <GitBranch className={`${className} text-[var(--text-2)]`} />;
  }
  if (lower.endsWith('.sh') || lower.endsWith('.ps1') || lower.endsWith('.bat')) {
    return <Terminal className={`${className} text-[var(--cobalt-text)]`} />;
  }

  return <File className={`${className} text-[var(--text-3)]`} />;
};
