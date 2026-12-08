import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Braces,
  Box,
  Code2,
  FolderOpen,
  Hash,
  Play,
  Search,
  TerminalSquare,
} from 'lucide-react';
import { FORGEMIND_SECTIONS } from '../../utils/languages';
import { extractDocumentSymbols } from '../../utils/symbols';
import type {
  EditorTab,
  FileNode,
  WorkspaceSectionId,
  WorkspaceSymbolEntry,
} from '../../types/forgemind';
import type { CommandRegistry } from '../../core/commands/CommandRegistry';
import type { CommandExecutor } from '../../core/commands/CommandExecutor';
import type { CommandExecutionContext } from '../../core/commands/CommandContext';
import type { RecentEntry } from '../../core/services/RecentItemsService';
import { FileTypeIcon } from '../common/FileTypeIcon';
import { KeyCap } from '../common/StatusBadges';

interface CommandPaletteProps {
  open: boolean;
  mode?: 'commands' | 'files' | 'symbols';
  initialPrefix?: string;
  workspacePath?: string;
  activeTab?: EditorTab | null;
  recentFiles?: RecentEntry[];
  fileTree: FileNode[];
  cachedWorkspaceFiles?: Array<{ path: string; relativePath: string; name: string }>;
  registry?: CommandRegistry;
  executor?: CommandExecutor;
  getContext?: () => CommandExecutionContext;
  onClose: () => void;
  onSelectSection: (id: WorkspaceSectionId) => void;
  onOpenFile: (path: string, line?: number, column?: number) => void;
  onJumpToLine?: (line: number, column?: number) => void;
  onSearchWorkspaceSymbols?: (query: string) => Promise<WorkspaceSymbolEntry[]>;
  onPickFolder: () => void;
  onSaveFile: () => void;
  onToggleTerminal: () => void;
}

interface PaletteItem {
  id: string;
  label: string;
  detail: string;
  kind: 'section' | 'file' | 'command' | 'symbol' | 'gotoLine';
  symbolKind?: string;
  shortcut?: string;
  disabled?: boolean;
  recentRank?: number;
  run: () => void;
}

function flattenFiles(nodes: FileNode[], acc: FileNode[] = []): FileNode[] {
  for (const n of nodes) {
    if (n.type === 'file') acc.push(n);
    if (n.children && !n.ignored) flattenFiles(n.children, acc);
  }
  return acc;
}

function fuzzyScore(haystack: string, needle: string): number {
  const h = haystack.toLowerCase();
  const n = needle.toLowerCase();
  if (!n) return 1;
  if (h.includes(n)) return 100 - h.indexOf(n);
  let hi = 0;
  let score = 0;
  for (let ni = 0; ni < n.length; ni += 1) {
    const idx = h.indexOf(n[ni], hi);
    if (idx === -1) return -1;
    score += idx === hi ? 4 : 1;
    hi = idx + 1;
  }
  return score;
}

function SymbolKindIcon({ kind }: { kind?: string }) {
  if (kind === 'class') return <Box className="h-3.5 w-3.5 shrink-0 text-[var(--lime)]" />;
  if (kind === 'interface' || kind === 'type')
    return <Braces className="h-3.5 w-3.5 shrink-0 text-[var(--cobalt-text)]" />;
  if (kind === 'function') return <Code2 className="h-3.5 w-3.5 shrink-0 text-[var(--cobalt-text)]" />;
  return <Hash className="h-3.5 w-3.5 shrink-0 text-[var(--text-2)]" />;
}

export const CommandPalette: React.FC<CommandPaletteProps> = ({
  open,
  mode = 'commands',
  initialPrefix,
  activeTab,
  recentFiles = [],
  fileTree,
  cachedWorkspaceFiles,
  registry,
  executor,
  getContext,
  onClose,
  onSelectSection,
  onOpenFile,
  onJumpToLine,
  onSearchWorkspaceSymbols,
}) => {
  const [query, setQuery] = useState('');
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [wsSymbols, setWsSymbols] = useState<WorkspaceSymbolEntry[]>([]);
  const [loadingSymbols, setLoadingSymbols] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open) {
      const startVal =
        initialPrefix !== undefined ? initialPrefix : mode === 'commands' ? '>' : '';
      setQuery(startVal);
      setSelectedIndex(0);
      setTimeout(() => {
        const el = inputRef.current;
        if (el) {
          el.focus();
          const len = el.value.length;
          el.setSelectionRange(len, len);
        }
      }, 15);
    }
  }, [open, mode, initialPrefix]);

  // Fetch workspace symbols dynamically when in `symbols` (Ctrl+T) or `#` prefix mode
  useEffect(() => {
    if (!open || !onSearchWorkspaceSymbols) return;
    const trimmed = query.trim();
    const isWorkspaceSym = mode === 'symbols' || trimmed.startsWith('#');
    if (!isWorkspaceSym) return;
    const symQuery = trimmed.startsWith('#') ? trimmed.slice(1).trim() : trimmed;
    let canceled = false;
    setLoadingSymbols(true);
    const t = setTimeout(() => {
      void onSearchWorkspaceSymbols(symQuery)
        .then((res) => {
          if (!canceled) setWsSymbols(res);
        })
        .catch(() => {
          if (!canceled) setWsSymbols([]);
        })
        .finally(() => {
          if (!canceled) setLoadingSymbols(false);
        });
    }, 120);
    return () => {
      canceled = true;
      clearTimeout(t);
    };
  }, [mode, onSearchWorkspaceSymbols, open, query]);

  const items = useMemo<PaletteItem[]>(() => {
    const trimmed = query.trim();

    // 1. Go to Line mode (`:42` or `:42:10`)
    if (trimmed.startsWith(':')) {
      const rest = trimmed.slice(1).trim();
      const totalLines = activeTab ? activeTab.content.split(/\r?\n/).length : 1;
      const m = rest.match(/^(\d+)(?::(\d+))?$/);
      const parsedLine = m ? Math.min(totalLines, Math.max(1, Number(m[1]))) : activeTab?.cursorLine ?? 1;
      const parsedCol = m && m[2] ? Math.max(1, Number(m[2])) : 1;
      return [
        {
          id: 'goto-line-action',
          label: m
            ? `Go to Line ${parsedLine}, Column ${parsedCol}`
            : `Current Line: ${activeTab?.cursorLine ?? 1}, Column: ${activeTab?.cursorColumn ?? 1}. Type a line number between 1 and ${totalLines}`,
          detail: activeTab ? activeTab.relativePath : 'No active editor',
          kind: 'gotoLine',
          disabled: !activeTab,
          run: () => {
            if (!activeTab) return;
            onClose();
            onJumpToLine?.(parsedLine, parsedCol);
          },
        },
      ];
    }

    // 2. Go to Symbol in Editor (`@` or `@:`)
    if (trimmed.startsWith('@')) {
      const groupByKind = trimmed.startsWith('@:');
      const search = (groupByKind ? trimmed.slice(2) : trimmed.slice(1)).trim().toLowerCase();
      if (!activeTab) {
        return [
          {
            id: 'no-active-tab-sym',
            label: 'Open an editor to list symbols',
            detail: '',
            kind: 'symbol',
            disabled: true,
            run: () => {},
          },
        ];
      }
      const syms = extractDocumentSymbols(activeTab.content, activeTab.language);
      const filtered = syms.filter((s) => !search || fuzzyScore(s.name, search) > 0);
      if (groupByKind) {
        filtered.sort((a, b) => a.kind.localeCompare(b.kind) || a.line - b.line);
      }
      return filtered.slice(0, 40).map((s, idx) => ({
        id: `ed-sym-${s.kind}-${s.name}-${idx}`,
        label: s.name,
        detail: `${s.kind} · line ${s.line}`,
        kind: 'symbol' as const,
        symbolKind: s.kind,
        run: () => {
          onClose();
          onJumpToLine?.(s.line, 1);
        },
      }));
    }

    // 3. Go to Symbol in Workspace (`Ctrl+T` or `#`)
    if (mode === 'symbols' || trimmed.startsWith('#')) {
      if (loadingSymbols && wsSymbols.length === 0) {
        return [
          {
            id: 'loading-ws-syms',
            label: 'Indexing workspace symbols...',
            detail: '',
            kind: 'symbol',
            disabled: true,
            run: () => {},
          },
        ];
      }
      return wsSymbols.slice(0, 45).map((s, idx) => ({
        id: `ws-sym-${s.path}-${s.line}-${idx}`,
        label: s.name,
        detail: `${s.kind} · ${s.relativePath}:${s.line}`,
        kind: 'symbol' as const,
        symbolKind: s.kind,
        run: () => {
          onClose();
          onOpenFile(s.path, s.line, 1);
        },
      }));
    }

    // 4. Command Palette (`>` or commands mode)
    const isCommandMode = trimmed.startsWith('>') || mode === 'commands';
    if (isCommandMode) {
      const rawSearch = (trimmed.startsWith('>') ? trimmed.slice(1) : trimmed).trim().toLowerCase();
      const commandItems: PaletteItem[] = [];
      if (registry && executor && getContext) {
        const ctx = getContext();
        const recents = registry.getRecentCommandIds();
        for (const def of registry.listAll()) {
          if (!executor.isVisible(def.id, ctx)) continue;
          const enabled = executor.isEnabled(def.id, ctx);
          const recentIdx = recents.indexOf(def.id);
          const titleText = def.getTitle ? def.getTitle() : def.title;
          commandItems.push({
            id: `cmd-${def.id}`,
            label: `${def.category}: ${titleText}`,
            detail: def.description || def.id,
            kind: 'command',
            shortcut: registry.getDisplayShortcut(def.id) || undefined,
            disabled: !enabled,
            recentRank: recentIdx >= 0 ? recentIdx : 999,
            run: () => {
              if (!enabled) return;
              onClose();
              void executor.execute(def.id, ctx);
            },
          });
        }
        commandItems.sort((a, b) => (a.recentRank ?? 999) - (b.recentRank ?? 999));
      }
      const sectionItems: PaletteItem[] = FORGEMIND_SECTIONS.map((sec) => ({
        id: `sec-${sec.id}`,
        label: `View: ${sec.label}`,
        detail: sec.description,
        kind: 'section',
        shortcut: `Ctrl+${sec.shortcut}`,
        recentRank: 1000,
        run: () => {
          onClose();
          onSelectSection(sec.id);
        },
      }));
      const pool = [...commandItems, ...sectionItems];
      if (!rawSearch) return pool.slice(0, 35);
      return pool
        .filter(
          (item) =>
            fuzzyScore(`${item.label} ${item.detail} ${item.shortcut ?? ''}`, rawSearch) > 0
        )
        .slice(0, 40);
    }

    // 5. Quick Open (`Ctrl+P`): fuzzy file search with `file:line:col` suffix & recents first
    const suffixMatch = trimmed.match(/^(.+?):(\d+)(?::(\d+))?$/);
    const fileSearchRaw = suffixMatch ? suffixMatch[1].trim() : trimmed;
    const targetLine = suffixMatch ? Math.max(1, Number(suffixMatch[2])) : 1;
    const targetCol = suffixMatch && suffixMatch[3] ? Math.max(1, Number(suffixMatch[3])) : 1;

    const allSourceFiles =
      cachedWorkspaceFiles && cachedWorkspaceFiles.length > 0
        ? cachedWorkspaceFiles
        : flattenFiles(fileTree).map((f) => ({
            path: f.path,
            relativePath: f.relativePath,
            name: f.name,
          }));

    const recentFilePaths = recentFiles
      .filter((r) => r.kind === 'file')
      .map((r) => r.path);

    const fileItems: PaletteItem[] = allSourceFiles.map((f) => {
      const recIdx = recentFilePaths.indexOf(f.path);
      return {
        id: `file-${f.path}`,
        label: f.name,
        detail: targetLine > 1 ? `${f.relativePath}:${targetLine}:${targetCol}` : f.relativePath,
        kind: 'file',
        recentRank: recIdx >= 0 ? recIdx : 999,
        run: () => {
          onClose();
          onOpenFile(f.path, targetLine, targetCol);
        },
      };
    });

    if (!fileSearchRaw) {
      fileItems.sort((a, b) => (a.recentRank ?? 999) - (b.recentRank ?? 999));
      return fileItems.slice(0, 35);
    }

    return fileItems
      .map((item) => ({
        item,
        score: fuzzyScore(`${item.label} ${item.detail}`, fileSearchRaw),
      }))
      .filter((entry) => entry.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, 35)
      .map((entry) => entry.item);
  }, [
    activeTab,
    cachedWorkspaceFiles,
    executor,
    fileTree,
    getContext,
    loadingSymbols,
    mode,
    onClose,
    onJumpToLine,
    onOpenFile,
    onSelectSection,
    query,
    recentFiles,
    registry,
    wsSymbols,
  ]);

  useEffect(() => {
    if (selectedIndex >= items.length) {
      setSelectedIndex(Math.max(0, items.length - 1));
    }
  }, [items.length, selectedIndex]);

  if (!open) return null;

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      onClose();
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      setSelectedIndex((prev) => (items.length ? (prev + 1) % items.length : 0));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setSelectedIndex((prev) => (items.length ? (prev - 1 + items.length) % items.length : 0));
    } else if (e.key === 'Enter' && items[selectedIndex] && !items[selectedIndex].disabled) {
      e.preventDefault();
      items[selectedIndex].run();
    }
  };

  return (
    <div
      data-focus-zone="palette"
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/45 pt-14"
      onMouseDown={onClose}
    >
      <div
        role="dialog"
        aria-label="Command Palette"
        className="lg-glass-3 lg-overlay-enter w-full max-w-2xl overflow-hidden rounded-[20px]"
        onMouseDown={(e) => e.stopPropagation()}
        onKeyDown={handleKeyDown}
      >
        <div className="flex items-center gap-2.5 border-b border-[var(--glass-border-subtle)] px-4 py-3">
          <Search className="h-4 w-4 text-[var(--cobalt-text)]" />
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setSelectedIndex(0);
            }}
            placeholder={
              mode === 'symbols'
                ? 'Type to search symbols across workspace...'
                : 'Search files by name (append :line, or type > commands, @ symbol, # workspace symbol)...'
            }
            className="flex-1 bg-transparent text-[13px] text-[var(--text-1)] placeholder:text-[var(--text-3)] outline-none"
          />
          <KeyCap>ESC</KeyCap>
        </div>

        <div className="max-h-96 overflow-y-auto p-1.5">
          {items.length === 0 ? (
            <div className="px-4 py-6 text-center text-xs text-[var(--text-3)]">No matches found.</div>
          ) : (
            items.map((item, idx) => {
              const active = idx === selectedIndex;
              return (
                <button
                  key={item.id}
                  type="button"
                  disabled={item.disabled}
                  onMouseEnter={() => setSelectedIndex(idx)}
                  onClick={item.run}
                  className={`flex w-full items-center justify-between gap-3 rounded-full px-3.5 py-2 text-left transition-colors ${
                    item.disabled
                      ? 'cursor-default text-[var(--text-3)] opacity-60'
                      : active
                        ? 'bg-[var(--cobalt-soft)] text-[var(--text-1)]'
                        : 'text-[var(--text-1)] hover:bg-[var(--surface-hover)]'
                  }`}
                >
                  <div className="flex min-w-0 items-center gap-2">
                    {item.kind === 'file' ? (
                      <FileTypeIcon name={item.label} />
                    ) : item.kind === 'symbol' ? (
                      <SymbolKindIcon kind={item.symbolKind} />
                    ) : item.kind === 'command' ? (
                      item.id.includes('folder') ? (
                        <FolderOpen className="h-3.5 w-3.5 shrink-0 text-[var(--cobalt-text)]" />
                      ) : (
                        <TerminalSquare className="h-3.5 w-3.5 shrink-0 text-[var(--cobalt-text)]" />
                      )
                    ) : (
                      <Play className="h-3 w-3 shrink-0 text-[var(--cobalt-text)]" />
                    )}
                    <span className="truncate text-[13px] font-medium">{item.label}</span>
                    <span className="truncate text-[11.5px] text-[var(--text-2)]">{item.detail}</span>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    {item.recentRank !== undefined && item.recentRank < 999 && (
                      <span className="rounded-full bg-[var(--surface-secondary)] px-2 py-0.5 text-[10px] text-[var(--cobalt-text)]">
                        recent
                      </span>
                    )}
                    {item.shortcut && <KeyCap>{item.shortcut}</KeyCap>}
                  </div>
                </button>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};
