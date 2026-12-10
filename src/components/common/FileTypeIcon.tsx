import React from 'react';
import { Folder, FolderOpen, KeyRound, Lock } from 'lucide-react';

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
      lowerDir === 'src'
        ? 'text-[#4EC9B0]'
        : lowerDir === 'backend' || lowerDir === 'electron'
          ? 'text-[#75BEFF]'
          : lowerDir === 'tests'
            ? 'text-[#B180D7]'
            : 'text-[#C09553]';
    return expanded ? (
      <FolderOpen className={`${className} ${color}`} />
    ) : (
      <Folder className={`${className} ${color}`} />
    );
  }

  const lower = name.toLowerCase();

  if (lower.startsWith('.env')) {
    return <KeyRound className={`${className} text-[#ECD53F]`} />;
  }
  if (lower.endsWith('-lock.json') || lower.endsWith('.lock')) {
    return <Lock className={`${className} text-[#868686]`} />;
  }
  if (lower === 'package.json') {
    return (
      <span
        aria-hidden
        className="inline-flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-[2px] bg-[#CB3837]/20 font-mono text-[8px] font-bold text-[#F14C4C]"
      >
        n
      </span>
    );
  }
  if (lower.endsWith('.tsx') || lower.endsWith('.jsx')) {
    return (
      <svg viewBox="0 0 16 16" className={className} fill="none" aria-hidden>
        <circle cx="8" cy="8" r="1.4" fill="#61DAFB" />
        <ellipse cx="8" cy="8" rx="6.2" ry="2.4" stroke="#61DAFB" strokeWidth="1" />
        <ellipse
          cx="8"
          cy="8"
          rx="6.2"
          ry="2.4"
          stroke="#61DAFB"
          strokeWidth="1"
          transform="rotate(60 8 8)"
        />
        <ellipse
          cx="8"
          cy="8"
          rx="6.2"
          ry="2.4"
          stroke="#61DAFB"
          strokeWidth="1"
          transform="rotate(120 8 8)"
        />
      </svg>
    );
  }
  if (lower.endsWith('.ts') || lower === 'tsconfig.json') {
    return (
      <span
        aria-hidden
        className="inline-flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-[2px] bg-[#3178C6] font-mono text-[7.5px] font-bold leading-none text-white"
      >
        TS
      </span>
    );
  }
  if (lower.endsWith('.js') || lower.endsWith('.cjs') || lower.endsWith('.mjs')) {
    return (
      <span
        aria-hidden
        className="inline-flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-[2px] bg-[#F7DF1E] font-mono text-[7.5px] font-bold leading-none text-[#181818]"
      >
        JS
      </span>
    );
  }
  if (lower.endsWith('.py')) {
    return (
      <svg viewBox="0 0 16 16" className={className} fill="none" aria-hidden>
        <path
          d="M7.9 2C5.5 2 5.7 3.1 5.7 3.1V4.5H8.1V5H4.4C4.4 5 2.8 4.8 2.8 7.3C2.8 9.8 4.2 9.7 4.2 9.7H5.1V8.5C5.1 8.5 5 7.1 6.5 7.1H9.1C9.1 7.1 10.4 7.1 10.4 5.8V3.4C10.4 3.4 10.6 2 7.9 2ZM6.6 2.9C6.9 2.9 7.1 3.1 7.1 3.4C7.1 3.7 6.9 3.9 6.6 3.9C6.3 3.9 6.1 3.7 6.1 3.4C6.1 3.1 6.3 2.9 6.6 2.9Z"
          fill="#3776AB"
        />
        <path
          d="M8.1 14C10.5 14 10.3 12.9 10.3 12.9V11.5H7.9V11H11.6C11.6 11 13.2 11.2 13.2 8.7C13.2 6.2 11.8 6.3 11.8 6.3H10.9V7.5C10.9 7.5 11 8.9 9.5 8.9H6.9C6.9 8.9 5.6 8.9 5.6 10.2V12.6C5.6 12.6 5.4 14 8.1 14ZM9.4 13.1C9.1 13.1 8.9 12.9 8.9 12.6C8.9 12.3 9.1 12.1 9.4 12.1C9.7 12.1 9.9 12.3 9.9 12.6C9.9 12.9 9.7 13.1 9.4 13.1Z"
          fill="#FFD43B"
        />
      </svg>
    );
  }
  if (lower.endsWith('.html') || lower.endsWith('.htm')) {
    return (
      <span
        aria-hidden
        className="inline-flex h-3.5 w-3.5 shrink-0 items-center justify-center font-mono text-[9.5px] font-bold text-[#E34F26]"
      >
        &lt;&gt;
      </span>
    );
  }
  if (lower.endsWith('.css') || lower.endsWith('.scss')) {
    return (
      <span
        aria-hidden
        className="inline-flex h-3.5 w-3.5 shrink-0 items-center justify-center font-mono text-[10.5px] font-bold text-[#42A5F5]"
      >
        #
      </span>
    );
  }
  if (lower.endsWith('.json')) {
    return (
      <span
        aria-hidden
        className="inline-flex h-3.5 w-3.5 shrink-0 items-center justify-center font-mono text-[9.5px] font-bold text-[#CBCB41]"
      >
        {'{}'}
      </span>
    );
  }
  if (lower.endsWith('.md')) {
    return (
      <span
        aria-hidden
        className="inline-flex h-3.5 w-3.5 shrink-0 items-center justify-center font-mono text-[8.5px] font-bold text-[#519ABA]"
      >
        M↓
      </span>
    );
  }
  if (lower.endsWith('.yml') || lower.endsWith('.yaml') || lower.endsWith('.toml')) {
    return (
      <span
        aria-hidden
        className="inline-flex h-3.5 w-3.5 shrink-0 items-center justify-center font-mono text-[9px] font-bold text-[#A074C4]"
      >
        ⚙
      </span>
    );
  }
  if (lower.endsWith('.sql')) {
    return (
      <span
        aria-hidden
        className="inline-flex h-3.5 w-3.5 shrink-0 items-center justify-center font-mono text-[8px] font-bold text-[#E38C00]"
      >
        DB
      </span>
    );
  }
  if (lower === '.gitignore' || lower.startsWith('.git')) {
    return (
      <span
        aria-hidden
        className="inline-flex h-3.5 w-3.5 shrink-0 items-center justify-center font-mono text-[9px] font-bold text-[#F05032]"
      >
        git
      </span>
    );
  }
  if (lower.endsWith('.sh') || lower.endsWith('.ps1') || lower.endsWith('.bat')) {
    return (
      <span
        aria-hidden
        className="inline-flex h-3.5 w-3.5 shrink-0 items-center justify-center font-mono text-[8.5px] font-bold text-[#89E051]"
      >
        &gt;_
      </span>
    );
  }

  return (
    <span
      aria-hidden
      className="inline-flex h-3.5 w-3.5 shrink-0 items-center justify-center font-mono text-[8.5px] text-[#868686]"
    >
      ≡
    </span>
  );
};
