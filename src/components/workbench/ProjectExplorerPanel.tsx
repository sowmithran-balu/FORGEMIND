import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  ChevronsDownUp,
  Clock,
  Eye,
  EyeOff,
  FileDiff,
  FilePlus2,
  FolderPlus,
  GitBranch,
  ListTree,
  Pencil,
  RefreshCw,
  Search,
  Trash2,
} from 'lucide-react';
import type {
  FileNode,
  GitStatus,
  SearchMatch,
  WorkspaceReplaceTarget,
  WorkspaceSearchFileGroup,
} from '../../types/forgemind';
import { runStreamingWorkspaceSearch } from '../../services/workspaceSearchService';
import { validateFsEntryName } from '../../utils/entryNameValidator';
import { FileTypeIcon } from '../common/FileTypeIcon';
import { extractDocumentSymbols } from '../../utils/symbols';

interface ProjectExplorerPanelProps {
  workspaceName: string;
  workspacePath: string;
  tree: FileNode[];
  activeFilePath: string | null;
  activeTabContent?: string;
  activeTabLanguage?: string;
  gitStatus: GitStatus;
  isDesktop: boolean;
  requestedSidebarMode?: {
    mode: 'files' | 'search';
    withReplace?: boolean;
    initialQuery?: string;
    seq: number;
  } | null;
  onOpenFile: (
    path: string,
    line?: number,
    column?: number,
    endLine?: number,
    endColumn?: number
  ) => void;
  onOpenDiff: (relativePath: string) => void;
  onSearchContent: (query: string) => Promise<SearchMatch[]>;
  onReplaceInFiles?: (
    targets: WorkspaceReplaceTarget[],
    searchOptions: {
      query: string;
      matchCase: boolean;
      wholeWord: boolean;
      isRegex: boolean;
      includeGlob: string;
      excludeGlob: string;
    },
    replacement: string
  ) => Promise<{ updatedFiles: number; totalReplacements: number }>;
  onRefresh: () => void;
  onCreateEntry: (parentPath: string, name: string, kind: 'file' | 'directory') => Promise<void>;
  onRenameEntry: (oldPath: string, newName: string) => Promise<void>;
  onDeleteEntry: (targetPath: string) => Promise<void>;
  extraRoots?: Array<{ rootPath: string; name: string; tree: FileNode[] }>;
  onLoadDirChildren?: (rootPath: string, dirPath: string) => Promise<void>;
  onMoveOrCopyEntry?: (sourcePath: string, destDirPath: string, mode: 'move' | 'copy') => Promise<void>;
  onDropExternalPaths?: (paths: string[], destDirPath: string) => Promise<void>;
  onRevealInExplorer?: (targetPath: string) => Promise<void>;
  onOpenInTerminal?: (dirPath: string) => void;
  onOpenFolder?: () => void;
  onOpenRecent?: () => void;
  onSelectedDirChange?: (dirPath: string) => void;
}

export const ProjectExplorerPanel: React.FC<ProjectExplorerPanelProps> = ({
  workspaceName,
  workspacePath,
  tree,
  activeFilePath,
  activeTabContent = '',
  activeTabLanguage = 'plaintext',
  gitStatus,
  isDesktop: _isDesktop,
  requestedSidebarMode,
  onOpenFile,
  onOpenDiff,
  onSearchContent: _onSearchContent,
  onReplaceInFiles,
  onRefresh,
  onCreateEntry,
  onRenameEntry,
  onDeleteEntry,
  extraRoots = [],
  onLoadDirChildren,
  onMoveOrCopyEntry,
  onDropExternalPaths,
  onRevealInExplorer,
  onOpenInTerminal,
  onOpenFolder,
  onOpenRecent,
  onSelectedDirChange,
}) => {
  const [sidebarMode, setSidebarMode] = useState<'files' | 'search'>('files');
  const searchInputRef = useRef<HTMLInputElement>(null);
  const searchAbortRef = useRef<AbortController | null>(null);
  const [expandedDirs, setExpandedDirs] = useState<Record<string, boolean>>({});
  const [filter, setFilter] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [replaceQuery, setReplaceQuery] = useState('');
  const [showReplace, setShowReplace] = useState(false);
  const [matchCase, setMatchCase] = useState(false);
  const [wholeWord, setWholeWord] = useState(false);
  const [isRegex, setIsRegex] = useState(false);
  const [showGlobs, setShowGlobs] = useState(false);
  const [includeGlob, setIncludeGlob] = useState('');
  const [excludeGlob, setExcludeGlob] = useState('node_modules, .git, dist, build');
  const [groupedResults, setGroupedResults] = useState<WorkspaceSearchFileGroup[]>([]);
  const [searching, setSearching] = useState(false);
  const [searchSummary, setSearchSummary] = useState('');
  const [collapsedSearchFiles, setCollapsedSearchFiles] = useState<Record<string, boolean>>({});
  const [confirmReplaceAll, setConfirmReplaceAll] = useState(false);
  const [searchNonce, setSearchNonce] = useState(0);

  useEffect(() => {
    if (!requestedSidebarMode) return;
    setSidebarMode(requestedSidebarMode.mode);
    if (requestedSidebarMode.withReplace !== undefined) {
      setShowReplace(requestedSidebarMode.withReplace);
    }
    if (requestedSidebarMode.initialQuery !== undefined) {
      setSearchQuery(requestedSidebarMode.initialQuery);
    }
    if (requestedSidebarMode.mode === 'search') {
      setTimeout(() => {
        searchInputRef.current?.focus();
        searchInputRef.current?.select();
      }, 20);
    }
  }, [requestedSidebarMode]);

  useEffect(() => {
    if (sidebarMode !== 'search' || !workspacePath) return;
    if (!searchQuery.trim()) {
      searchAbortRef.current?.abort();
      setGroupedResults([]);
      setSearching(false);
      setSearchSummary('');
      return;
    }

    const timer = setTimeout(() => {
      searchAbortRef.current?.abort();
      const ac = new AbortController();
      searchAbortRef.current = ac;
      const searchId = `search-${Date.now()}`;
      setGroupedResults([]);
      setSearching(true);
      setSearchSummary('');

      void runStreamingWorkspaceSearch(
        {
          searchId,
          workspaceRoot: workspacePath,
          query: searchQuery,
          matchCase,
          wholeWord,
          isRegex,
          includeGlob,
          excludeGlob,
        },
        {
          onGroup: (group) => {
            if (ac.signal.aborted) return;
            setGroupedResults((prev) => {
              const existing = prev.findIndex((g) => g.path === group.path);
              if (existing >= 0) {
                const clone = [...prev];
                clone[existing] = {
                  ...clone[existing],
                  matches: [...clone[existing].matches, ...group.matches],
                };
                return clone;
              }
              return [...prev, group];
            });
          },
          onDone: (summary) => {
            if (ac.signal.aborted) return;
            setSearching(false);
            setSearchSummary(
              summary.canceled
                ? 'Search canceled'
                : `${summary.totalMatches} result(s) in ${summary.totalFiles} file(s)`
            );
          },
        },
        ac.signal
      );
    }, 300);

    return () => {
      clearTimeout(timer);
    };
  }, [
    excludeGlob,
    includeGlob,
    isRegex,
    matchCase,
    searchNonce,
    searchQuery,
    sidebarMode,
    wholeWord,
    workspacePath,
  ]);

  const [creating, setCreating] = useState<{ parentPath: string; kind: 'file' | 'directory' } | null>(
    null
  );
  const [createName, setCreateName] = useState('');
  const [renamingPath, setRenamingPath] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const [confirmDeleteNode, setConfirmDeleteNode] = useState<FileNode | null>(null);
  const [showOutline, setShowOutline] = useState(true);
  const [showTimeline, setShowTimeline] = useState(false);
  const [showIgnoredDirs, setShowIgnoredDirs] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [selectedNode, setSelectedNode] = useState<FileNode | null>(null);
  const [clipboardNode, setClipboardNode] = useState<FileNode | null>(null);
  const [draggedPath, setDraggedPath] = useState<string | null>(null);
  const [contextMenu, setContextMenu] = useState<{ x: number; y: number; node: FileNode } | null>(null);

  useEffect(() => {
    if (!contextMenu) return;
    const close = () => setContextMenu(null);
    window.addEventListener('click', close);
    return () => window.removeEventListener('click', close);
  }, [contextMenu]);

  const symbols = useMemo(
    () => extractDocumentSymbols(activeTabContent, activeTabLanguage),
    [activeTabContent, activeTabLanguage]
  );

  const gitChangeMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const f of gitStatus.files) {
      map.set(f.path, f.code.trim() || 'M');
    }
    return map;
  }, [gitStatus.files]);

  const toggleDir = (dirPath: string, rootOwner = workspacePath, node?: FileNode) => {
    const nextOpen = !expandedDirs[dirPath];
    setExpandedDirs((prev) => ({ ...prev, [dirPath]: nextOpen }));
    onSelectedDirChange?.(dirPath);
    if (nextOpen && node && node.loaded === false && onLoadDirChildren) {
      void onLoadDirChildren(rootOwner, dirPath);
    }
  };

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setSearchNonce((n) => n + 1);
  };

  const handleCancelSearch = () => {
    searchAbortRef.current?.abort();
    setSearching(false);
    setSearchSummary('Search canceled');
  };

  const totalMatchCount = groupedResults.reduce((sum, g) => sum + g.matches.length, 0);

  const runReplaceTargets = async (targets: WorkspaceReplaceTarget[]) => {
    if (!onReplaceInFiles || !searchQuery) return;
    await onReplaceInFiles(
      targets,
      {
        query: searchQuery,
        matchCase,
        wholeWord,
        isRegex,
        includeGlob,
        excludeGlob,
      },
      replaceQuery
    );
    setSearchNonce((n) => n + 1);
  };

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!creating) return;
    const trimmed = createName.trim();
    const check = validateFsEntryName(trimmed);
    if (!check.valid) {
      setErrorMsg(check.error || 'Invalid file or folder name');
      return;
    }
    setErrorMsg(null);
    try {
      await onCreateEntry(creating.parentPath, trimmed, creating.kind);
      setCreating(null);
      setCreateName('');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to create entry');
    }
  };

  const handleRenameSubmit = async (e: React.FormEvent, oldPath: string) => {
    e.preventDefault();
    const trimmed = renameValue.trim();
    if (!trimmed) {
      setRenamingPath(null);
      return;
    }
    const check = validateFsEntryName(trimmed);
    if (!check.valid) {
      setErrorMsg(check.error || 'Invalid name');
      return;
    }
    setErrorMsg(null);
    try {
      await onRenameEntry(oldPath, trimmed);
      setRenamingPath(null);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to rename entry');
    }
  };

  const handleConfirmDelete = async () => {
    if (!confirmDeleteNode) return;
    setErrorMsg(null);
    try {
      await onDeleteEntry(confirmDeleteNode.path);
      setConfirmDeleteNode(null);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to delete entry');
      setConfirmDeleteNode(null);
    }
  };

  const filterLower = filter.trim().toLowerCase();

  const matchesFilter = (node: FileNode): boolean => {
    if (!showIgnoredDirs && node.ignored) return false;
    if (!filterLower) return true;
    if (node.name.toLowerCase().includes(filterLower)) return true;
    if (node.children) return node.children.some(matchesFilter);
    return false;
  };

  const renderNode = (node: FileNode, depth: number, rootOwner = workspacePath): React.ReactNode => {
    if (!matchesFilter(node)) return null;

    const isDir = node.type === 'directory';
    const isExpanded = filterLower ? true : Boolean(expandedDirs[node.path]);
    const isActive = activeFilePath === node.path;
    const isSelected = selectedNode?.path === node.path;
    const gitBadge = gitChangeMap.get(node.relativePath);

    if (renamingPath === node.path) {
      return (
        <form
          key={node.path}
          onSubmit={(e) => handleRenameSubmit(e, node.path)}
          style={{ paddingLeft: `${depth * 12 + 8}px` }}
          className="pr-2 py-0.5"
        >
          <input
            autoFocus
            value={renameValue}
            onChange={(e) => setRenameValue(e.target.value)}
            onBlur={() => setRenamingPath(null)}
            className="w-full rounded border border-[#3B82F6] bg-[#141518] px-1.5 py-0.5 text-[12px] text-[#E4E4E7] outline-none"
          />
        </form>
      );
    }

    if (isDir) {
      return (
        <div key={node.path}>
          <div
            draggable={!node.ignored}
            onDragStart={(e) => {
              e.stopPropagation();
              setDraggedPath(node.path);
              e.dataTransfer?.setData('text/plain', node.path);
            }}
            onDragOver={(e) => {
              e.preventDefault();
              e.stopPropagation();
            }}
            onDrop={(e) => {
              e.preventDefault();
              e.stopPropagation();
              const extFiles = Array.from(e.dataTransfer?.files || [])
                .map((f) => (f as File & { path?: string }).path)
                .filter(Boolean) as string[];
              if (extFiles.length > 0 && onDropExternalPaths) {
                void onDropExternalPaths(extFiles, node.path);
                return;
              }
              const src = draggedPath || e.dataTransfer?.getData('text/plain');
              setDraggedPath(null);
              if (src && src !== node.path && onMoveOrCopyEntry) {
                void onMoveOrCopyEntry(src, node.path, e.ctrlKey || e.metaKey ? 'copy' : 'move');
              }
            }}
            onContextMenu={(e) => {
              e.preventDefault();
              e.stopPropagation();
              setSelectedNode(node);
              onSelectedDirChange?.(node.path);
              setContextMenu({ x: e.clientX, y: e.clientY, node });
            }}
            style={{ paddingLeft: `${depth * 12 + 6}px` }}
            className={`group flex h-[22px] items-center justify-between pr-2 text-[12.5px] ${
              isSelected
                ? 'bg-[#094771]/70 text-white'
                : 'text-[#CCCCCC] hover:bg-[#23252C]'
            }`}
          >
            <button
              type="button"
              onClick={() => {
                setSelectedNode(node);
                toggleDir(node.path, rootOwner, node);
              }}
              className="flex min-w-0 flex-1 items-center gap-1 text-left"
            >
              {isExpanded ? (
                <ChevronDown className="h-3.5 w-3.5 shrink-0 text-[#868686]" />
              ) : (
                <ChevronRight className="h-3.5 w-3.5 shrink-0 text-[#868686]" />
              )}
              <FileTypeIcon name={node.name} type="directory" expanded={isExpanded} />
              <span className={`truncate ${node.ignored ? 'text-[#6E7681]' : ''}`}>
                {node.name}
              </span>
            </button>
            {!node.ignored && (
              <div className="hidden items-center gap-1 group-hover:flex">
                <button
                  type="button"
                  title="New File"
                  onClick={() => {
                    setExpandedDirs((p) => ({ ...p, [node.path]: true }));
                    setCreating({ parentPath: node.path, kind: 'file' });
                    setCreateName('');
                  }}
                  className="p-0.5 text-[#8A8F98] hover:text-[#E4E4E7]"
                >
                  <FilePlus2 className="h-3 w-3" />
                </button>
                <button
                  type="button"
                  title="Rename"
                  onClick={() => {
                    setRenamingPath(node.path);
                    setRenameValue(node.name);
                  }}
                  className="p-0.5 text-[#8A8F98] hover:text-[#E4E4E7]"
                >
                  <Pencil className="h-3 w-3" />
                </button>
                <button
                  type="button"
                  title="Delete Folder"
                  onClick={() => setConfirmDeleteNode(node)}
                  className="p-0.5 text-[#8A8F98] hover:text-rose-400"
                >
                  <Trash2 className="h-3 w-3" />
                </button>
              </div>
            )}
          </div>

          {isExpanded && node.children && (
            <div>{node.children.map((child) => renderNode(child, depth + 1, rootOwner))}</div>
          )}
        </div>
      );
    }

    return (
      <div
        key={node.path}
        draggable
        onDragStart={(e) => {
          e.stopPropagation();
          setDraggedPath(node.path);
          e.dataTransfer?.setData('text/plain', node.path);
        }}
        onContextMenu={(e) => {
          e.preventDefault();
          e.stopPropagation();
          setSelectedNode(node);
          setContextMenu({ x: e.clientX, y: e.clientY, node });
        }}
        style={{ paddingLeft: `${depth * 12 + 22}px` }}
        className={`group flex h-[22px] items-center justify-between pr-2 text-[12.5px] ${
          isActive
            ? 'bg-[#04395E]/70 text-white'
            : isSelected
              ? 'bg-[#094771]/50 text-white'
              : 'text-[#CCCCCC] hover:bg-[#2A2D2E]'
        }`}
      >
        <button
          type="button"
          onClick={() => {
            setSelectedNode(node);
            const dir = node.path.replace(/[\\/][^\\/]+$/, '');
            if (dir) onSelectedDirChange?.(dir);
            onOpenFile(node.path);
          }}
          className="flex min-w-0 flex-1 items-center gap-1.5 text-left"
        >
          <FileTypeIcon name={node.name} type="file" />
          <span className="truncate">{node.name}</span>
        </button>

        <div className="flex shrink-0 items-center gap-1">
          {gitBadge && (
            <button
              type="button"
              title="Open Git Diff"
              onClick={() => onOpenDiff(node.relativePath)}
              className="font-mono text-[10px] text-[#3794FF] hover:underline"
            >
              {gitBadge === '??' ? 'U' : gitBadge}
            </button>
          )}
          <div className="hidden items-center gap-0.5 group-hover:flex">
              <button
                type="button"
                title="Rename"
                onClick={() => {
                  setRenamingPath(node.path);
                  setRenameValue(node.name);
                }}
                className="p-0.5 text-[#8A8F98] hover:text-[#E4E4E7]"
              >
                <Pencil className="h-3 w-3" />
              </button>
              <button
                type="button"
                title="Delete"
                onClick={() => setConfirmDeleteNode(node)}
                className="p-0.5 text-[#8A8F98] hover:text-rose-400"
              >
                <Trash2 className="h-3 w-3" />
              </button>
            </div>
        </div>
      </div>
    );
  };

  return (
    <div data-focus-zone="explorer" className="relative flex h-full flex-col bg-[#181818] select-none">
      {/* Top Explorer / Search Title */}
      <div className="flex h-[35px] shrink-0 items-center justify-between px-3 text-[11px] font-medium tracking-wider text-[#BBBBBB] uppercase">
        <span>{sidebarMode === 'files' ? 'Explorer' : 'Search'}</span>
        <div className="flex items-center gap-1">
          <button
            type="button"
            title="Search File Contents"
            onClick={() => setSidebarMode((m) => (m === 'files' ? 'search' : 'files'))}
            className={`rounded p-1 hover:bg-[#2A2D34] ${sidebarMode === 'search' ? 'text-[#3B82F6]' : 'text-[#8A8F98]'
              }`}
          >
            <Search className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {sidebarMode === 'search' ? (
        <div className="flex min-h-0 flex-1 flex-col border-t border-[#2A2D34]">
          <form onSubmit={handleSearchSubmit} className="space-y-1.5 border-b border-[#2A2D34] p-2">
            <div className="flex items-start gap-1">
              <button
                type="button"
                title={showReplace ? 'Hide Replace' : 'Show Replace'}
                onClick={() => setShowReplace((v) => !v)}
                className="mt-1 rounded p-0.5 text-[#8A8F98] hover:bg-[#2A2D34] hover:text-white"
              >
                {showReplace ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
              </button>
              <div className="min-w-0 flex-1 space-y-1.5">
                <div className="flex items-center rounded border border-[#2E323B] bg-[#141518] pr-1 focus-within:border-[#3B82F6]">
                  <input
                    ref={searchInputRef}
                    autoFocus
                    aria-label="Search in Files"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search"
                    className="min-w-0 flex-1 bg-transparent px-2 py-1 text-[12px] text-[#E4E4E7] placeholder-[#6B7280] outline-none"
                  />
                  <button
                    type="button"
                    title="Match Case"
                    aria-pressed={matchCase}
                    onClick={() => setMatchCase((v) => !v)}
                    className={`rounded px-1 font-mono text-[10.5px] ${matchCase ? 'bg-[#04395E] text-white' : 'text-[#8A8F98] hover:text-white'}`}
                  >
                    Aa
                  </button>
                  <button
                    type="button"
                    title="Match Whole Word"
                    aria-pressed={wholeWord}
                    onClick={() => setWholeWord((v) => !v)}
                    className={`rounded px-1 font-mono text-[10.5px] ${wholeWord ? 'bg-[#04395E] text-white' : 'text-[#8A8F98] hover:text-white'}`}
                  >
                    ab
                  </button>
                  <button
                    type="button"
                    title="Use Regular Expression"
                    aria-pressed={isRegex}
                    onClick={() => setIsRegex((v) => !v)}
                    className={`rounded px-1 font-mono text-[10.5px] ${isRegex ? 'bg-[#04395E] text-white' : 'text-[#8A8F98] hover:text-white'}`}
                  >
                    .*
                  </button>
                </div>

                {showReplace && (
                  <div className="flex items-center gap-1">
                    <input
                      aria-label="Replace in Files"
                      value={replaceQuery}
                      onChange={(e) => setReplaceQuery(e.target.value)}
                      placeholder="Replace"
                      className="min-w-0 flex-1 rounded border border-[#2E323B] bg-[#141518] px-2 py-1 text-[12px] text-[#E4E4E7] placeholder-[#6B7280] outline-none focus:border-[#3B82F6]"
                    />
                    <button
                      type="button"
                      disabled={groupedResults.length === 0 || !onReplaceInFiles}
                      onClick={() => setConfirmReplaceAll(true)}
                      title="Replace All"
                      className="shrink-0 rounded border border-[#2E323B] bg-[#252526] px-1.5 py-1 text-[10.5px] text-[#E4E4E7] hover:bg-[#04395E] disabled:opacity-40"
                    >
                      All
                    </button>
                  </div>
                )}

                <div className="flex items-center justify-between text-[10.5px] text-[#8A8F98]">
                  <button
                    type="button"
                    onClick={() => setShowGlobs((v) => !v)}
                    className="hover:text-[#D4D4D8]"
                  >
                    {showGlobs ? 'Hide include/exclude' : 'Files to include/exclude...'}
                  </button>
                  {searching && (
                    <button type="button" onClick={handleCancelSearch} className="text-rose-400 hover:underline">
                      Cancel
                    </button>
                  )}
                </div>

                {showGlobs && (
                  <div className="space-y-1 pt-0.5">
                    <input
                      aria-label="Files to include"
                      value={includeGlob}
                      onChange={(e) => setIncludeGlob(e.target.value)}
                      placeholder="files to include (e.g. *.ts, src/**)"
                      className="w-full rounded border border-[#2E323B] bg-[#141518] px-2 py-0.5 text-[11px] text-[#E4E4E7] placeholder-[#6B7280] outline-none"
                    />
                    <input
                      aria-label="Files to exclude"
                      value={excludeGlob}
                      onChange={(e) => setExcludeGlob(e.target.value)}
                      placeholder="files to exclude (node_modules, .git, dist, build)"
                      className="w-full rounded border border-[#2E323B] bg-[#141518] px-2 py-0.5 text-[11px] text-[#E4E4E7] placeholder-[#6B7280] outline-none"
                    />
                  </div>
                )}
              </div>
            </div>
          </form>

          {searchSummary && (
            <div className="border-b border-[#25272D] px-2.5 py-1 text-[10.5px] text-[#8A8F98]">
              {searchSummary}
            </div>
          )}

          <div className="flex-1 overflow-y-auto py-1">
            {searching && groupedResults.length === 0 ? (
              <div className="px-3 py-2 text-xs text-[#8A8F98]">Searching workspace...</div>
            ) : groupedResults.length === 0 ? (
              <div className="px-3 py-2 text-xs text-[#6B7280]">
                {searchQuery ? 'No matches found.' : 'Type to search across workspace files.'}
              </div>
            ) : (
              groupedResults.map((group) => {
                const isCollapsed = Boolean(collapsedSearchFiles[group.path]);
                return (
                  <div key={group.path} className="border-b border-[#23252C]">
                    <div className="group flex items-center justify-between px-2 py-1 text-[11.5px] text-[#D4D4D8] hover:bg-[#23252C]">
                      <button
                        type="button"
                        onClick={() =>
                          setCollapsedSearchFiles((prev) => ({ ...prev, [group.path]: !prev[group.path] }))
                        }
                        className="flex min-w-0 flex-1 items-center gap-1 text-left"
                      >
                        {isCollapsed ? (
                          <ChevronRight className="h-3 w-3 shrink-0 text-[#8A8F98]" />
                        ) : (
                          <ChevronDown className="h-3 w-3 shrink-0 text-[#8A8F98]" />
                        )}
                        <FileTypeIcon name={group.relativePath} />
                        <span className="truncate font-mono">{group.relativePath}</span>
                      </button>
                      <div className="flex shrink-0 items-center gap-1">
                        {showReplace && onReplaceInFiles && (
                          <button
                            type="button"
                            title="Replace all in this file"
                            onClick={() =>
                              void runReplaceTargets([{ path: group.path, matches: group.matches }])
                            }
                            className="hidden rounded px-1 text-[10px] text-[#93C5FD] hover:bg-[#04395E] group-hover:inline-block"
                          >
                            Replace
                          </button>
                        )}
                        <span className="rounded-full bg-[#2A2D34] px-1.5 text-[10px] text-[#9CA3AF]">
                          {group.matches.length}
                        </span>
                      </div>
                    </div>

                    {!isCollapsed &&
                      group.matches.map((match, idx) => {
                        const before = match.lineText.slice(0, Math.max(0, match.column - 1));
                        const hit = match.lineText.slice(
                          Math.max(0, match.column - 1),
                          Math.max(0, match.column - 1 + match.matchLength)
                        );
                        const after = match.lineText.slice(
                          Math.max(0, match.column - 1 + match.matchLength)
                        );

                        return (
                          <div
                            key={`${group.path}-${match.line}-${match.column}-${idx}`}
                            className="group flex items-center justify-between gap-1 pl-6 pr-2 py-0.5 hover:bg-[#2A2D34]"
                          >
                            <button
                              type="button"
                              onClick={() =>
                                onOpenFile(
                                  group.path,
                                  match.line,
                                  match.column,
                                  match.line,
                                  match.column + match.matchLength
                                )
                              }
                              className="min-w-0 flex-1 truncate text-left font-mono text-[11px] text-[#A1A1AA]"
                            >
                              <span className="mr-1.5 text-[#6E7681]">{match.line}:</span>
                              <span>{before.trimStart()}</span>
                              <mark className="rounded bg-[#623315] px-0.5 text-[#FDE68A]">
                                {hit}
                              </mark>
                              <span>{after}</span>
                            </button>
                            {showReplace && onReplaceInFiles && (
                              <button
                                type="button"
                                title="Replace this match"
                                onClick={() =>
                                  void runReplaceTargets([{ path: group.path, matches: [match] }])
                                }
                                className="hidden shrink-0 rounded px-1 text-[10px] text-[#93C5FD] hover:bg-[#04395E] group-hover:inline-block"
                              >
                                ↵
                              </button>
                            )}
                          </div>
                        );
                      })}
                  </div>
                );
              })
            )}
          </div>

          {confirmReplaceAll && (
            <div
              data-focus-zone="dialog"
              className="fixed inset-0 z-50 flex items-center justify-center bg-black/60"
              onMouseDown={() => setConfirmReplaceAll(false)}
            >
              <div
                role="dialog"
                aria-label="Confirm Replace All"
                onMouseDown={(e) => e.stopPropagation()}
                className="w-full max-w-md rounded-md border border-[#3C3C3C] bg-[#202022] p-4 shadow-2xl"
              >
                <h3 className="text-sm font-medium text-[#E5E5E5]">
                  Replace {totalMatchCount} occurrence(s) across {groupedResults.length} file(s)?
                </h3>
                <p className="mt-1 text-xs text-[#868686]">
                  Replacing <span className="font-mono text-[#E4E4E7]">{searchQuery}</span> with{' '}
                  <span className="font-mono text-[#E4E4E7]">{replaceQuery || '(empty)'}</span>. Open
                  editor buffers preserve full Ctrl+Z undo history.
                </p>
                <div className="mt-4 flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setConfirmReplaceAll(false)}
                    className="rounded border border-[#2B2B2B] px-3 py-1 text-xs text-[#CCCCCC] hover:bg-[#2A2D34]"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      setConfirmReplaceAll(false);
                      await runReplaceTargets(
                        groupedResults.map((g) => ({ path: g.path, matches: g.matches }))
                      );
                    }}
                    className="rounded bg-[#0078D4] px-3 py-1 text-xs font-medium text-white hover:bg-[#1084DD]"
                  >
                    Replace All
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      ) : (
        <>
          {/* Workspace Root Header */}
          <div className="flex h-6 shrink-0 items-center justify-between border-t border-b border-[#2A2D34] bg-[#1D1E22] px-2">
            <span className="truncate text-[11px] font-bold tracking-wide text-[#D4D4D8] uppercase">
              {workspaceName}
            </span>
            <div className="flex items-center gap-0.5">
              <button
                type="button"
                title="Quick Filter Tree"
                onClick={() => setFilter((f) => (f ? '' : ' '))}
                className="rounded p-0.5 text-[#8A8F98] hover:bg-[#2A2D34] hover:text-[#E4E4E7]"
              >
                <Search className="h-3 w-3" />
              </button>
              <button
                type="button"
                title="New File"
                onClick={() => {
                  setCreating({ parentPath: workspacePath, kind: 'file' });
                  setCreateName('');
                }}
                className="rounded p-0.5 text-[#868686] hover:bg-[#2A2D2E] hover:text-[#CCCCCC]"
              >
                <FilePlus2 className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                title="New Folder"
                onClick={() => {
                  setCreating({ parentPath: workspacePath, kind: 'directory' });
                  setCreateName('');
                }}
                className="rounded p-0.5 text-[#868686] hover:bg-[#2A2D2E] hover:text-[#CCCCCC]"
              >
                <FolderPlus className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                title={showIgnoredDirs ? 'Hide Build & Cache Folders' : 'Show Build & Cache Folders'}
                onClick={() => setShowIgnoredDirs((v) => !v)}
                className={`rounded p-0.5 hover:bg-[#2A2D34] ${
                  showIgnoredDirs ? 'text-[#3B82F6]' : 'text-[#8A8F98] hover:text-[#E4E4E7]'
                }`}
              >
                {showIgnoredDirs ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}
              </button>
              <button
                type="button"
                title="Collapse All Folders"
                onClick={() => setExpandedDirs({})}
                className="rounded p-0.5 text-[#8A8F98] hover:bg-[#2A2D34] hover:text-[#E4E4E7]"
              >
                <ChevronsDownUp className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                title="Refresh Explorer"
                onClick={onRefresh}
                className="rounded p-0.5 text-[#8A8F98] hover:bg-[#2A2D34] hover:text-[#E4E4E7]"
              >
                <RefreshCw className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          {filter !== '' && (
            <div className="border-b border-[#2A2D34] px-2 py-1.5">
              <input
                value={filter.trimStart()}
                onChange={(e) => setFilter(e.target.value)}
                placeholder="Filter tree..."
                className="w-full rounded border border-[#2E323B] bg-[#141518] px-2 py-1 text-[11.5px] text-[#E4E4E7] placeholder-[#6B7280] outline-none focus:border-[#3B82F6]"
              />
            </div>
          )}

          {creating && (
            <form onSubmit={handleCreateSubmit} className="border-b border-[#2A2D34] bg-[#1F2126] px-2 py-1.5">
              <div className="flex gap-1">
                <input
                  autoFocus
                  value={createName}
                  onChange={(e) => {
                    setCreateName(e.target.value);
                    const chk = validateFsEntryName(e.target.value);
                    setErrorMsg(chk.valid || !e.target.value ? null : chk.error || null);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Escape') {
                      setCreating(null);
                      setErrorMsg(null);
                    }
                  }}
                  placeholder={creating.kind === 'directory' ? 'folder-name' : 'filename.ts'}
                  className="min-w-0 flex-1 rounded border border-[#3B82F6] bg-[#141518] px-2 py-0.5 text-[12px] text-[#E4E4E7] outline-none"
                />
                <button
                  type="submit"
                  className="rounded bg-[#2A2D34] px-2 py-0.5 text-[11px] text-[#E4E4E7] hover:bg-[#353942]"
                >
                  OK
                </button>
                <button
                  type="button"
                  onClick={() => setCreating(null)}
                  className="px-1 text-[11px] text-[#8A8F98] hover:text-[#E4E4E7]"
                >
                  ×
                </button>
              </div>
            </form>
          )}

          {errorMsg && (
            <div className="border-b border-rose-500/30 bg-rose-950/30 px-2.5 py-1 text-[11px] text-rose-300">
              {errorMsg}
            </div>
          )}

          {/* File Tree */}
          <div
            tabIndex={0}
            onKeyDown={(e) => {
              if (!selectedNode) return;
              if (e.key === 'F2') {
                e.preventDefault();
                setRenamingPath(selectedNode.path);
                setRenameValue(selectedNode.name);
              } else if (e.key === 'Delete') {
                e.preventDefault();
                setConfirmDeleteNode(selectedNode);
              }
            }}
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              const extFiles = Array.from(e.dataTransfer?.files || [])
                .map((f) => (f as File & { path?: string }).path)
                .filter(Boolean) as string[];
              if (extFiles.length > 0 && onDropExternalPaths) {
                void onDropExternalPaths(extFiles, workspacePath);
              }
            }}
            className="flex-1 overflow-y-auto py-1 outline-none"
          >
            {!workspacePath ? (
              <div className="space-y-3 px-4 py-6 text-center text-xs text-[#9CA3AF]">
                <p>No folder opened yet.</p>
                <div className="flex flex-col gap-2">
                  {onOpenFolder && (
                    <button
                      type="button"
                      onClick={onOpenFolder}
                      className="rounded bg-[#0078D4] px-3 py-1.5 font-medium text-white hover:bg-[#1084DD]"
                    >
                      Open Folder
                    </button>
                  )}
                  {onOpenRecent && (
                    <button
                      type="button"
                      onClick={onOpenRecent}
                      className="rounded border border-[#3C3C3C] bg-[#252526] px-3 py-1.5 text-[#CCCCCC] hover:bg-[#2F323B]"
                    >
                      Open Recent
                    </button>
                  )}
                </div>
              </div>
            ) : tree.length === 0 ? (
              <div className="px-4 py-6 text-center text-xs text-[#6B7280]">Empty workspace folder.</div>
            ) : (
              tree.map((node) => renderNode(node, 0, workspacePath))
            )}

            {extraRoots.map((root) => (
              <div key={root.rootPath} className="mt-2 border-t border-[#2A2D34] pt-1">
                <div className="flex h-6 items-center justify-between bg-[#1D1E22] px-2 text-[11px] font-bold tracking-wide text-[#D4D4D8] uppercase">
                  <span className="truncate">{root.name}</span>
                  <div className="flex items-center gap-0.5">
                    <button
                      type="button"
                      title="New File in Root"
                      onClick={() => {
                        setCreating({ parentPath: root.rootPath, kind: 'file' });
                        setCreateName('');
                      }}
                      className="rounded p-0.5 text-[#868686] hover:bg-[#2A2D2E] hover:text-white"
                    >
                      <FilePlus2 className="h-3 w-3" />
                    </button>
                    <button
                      type="button"
                      title="New Folder in Root"
                      onClick={() => {
                        setCreating({ parentPath: root.rootPath, kind: 'directory' });
                        setCreateName('');
                      }}
                      className="rounded p-0.5 text-[#868686] hover:bg-[#2A2D2E] hover:text-white"
                    >
                      <FolderPlus className="h-3 w-3" />
                    </button>
                  </div>
                </div>
                {root.tree.map((n) => renderNode(n, 0, root.rootPath))}
              </div>
            ))}
          </div>
        </>
      )}

      {/* Delete / Move to Trash Confirmation Dialog */}
      {confirmDeleteNode && (
        <div className="absolute inset-0 z-30 flex items-center justify-center bg-black/60 p-3">
          <div className="w-full rounded border border-[#343842] bg-[#1F2126] p-3 text-xs shadow-xl">
            <div className="font-semibold text-[#E4E4E7]">Move to Trash</div>
            <p className="mt-1 text-[#B4B8C0]">
              Move <span className="font-mono text-[#E4E4E7]">{confirmDeleteNode.name}</span> to the Recycle Bin / Trash?
            </p>
            <div className="mt-3 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmDeleteNode(null)}
                className="rounded border border-[#2E323B] px-2.5 py-1 text-[#B4B8C0] hover:bg-[#2A2D34]"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmDelete}
                className="rounded bg-rose-600 px-2.5 py-1 text-white hover:bg-rose-500"
              >
                Move to Trash
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Explorer Right-Click Context Menu */}
      {contextMenu && (
        <div
          style={{ left: Math.min(contextMenu.x, 220), top: Math.min(contextMenu.y, 520) }}
          onClick={(e) => e.stopPropagation()}
          className="fixed z-[110] min-w-[205px] rounded-[6px] border border-[#3C3C3C] bg-[#252526] py-1 text-[12px] text-[#CCCCCC] shadow-2xl"
        >
          <button
            type="button"
            onClick={() => {
              const dir =
                contextMenu.node.type === 'directory'
                  ? contextMenu.node.path
                  : contextMenu.node.path.split(/[\\/]/).slice(0, -1).join('/') || workspacePath;
              setExpandedDirs((p) => ({ ...p, [dir]: true }));
              setCreating({ parentPath: dir, kind: 'file' });
              setCreateName('');
              setContextMenu(null);
            }}
            className="block w-full px-3 py-1 text-left hover:bg-[#04395E] hover:text-white"
          >
            New File...
          </button>
          <button
            type="button"
            onClick={() => {
              const dir =
                contextMenu.node.type === 'directory'
                  ? contextMenu.node.path
                  : contextMenu.node.path.split(/[\\/]/).slice(0, -1).join('/') || workspacePath;
              setExpandedDirs((p) => ({ ...p, [dir]: true }));
              setCreating({ parentPath: dir, kind: 'directory' });
              setCreateName('');
              setContextMenu(null);
            }}
            className="block w-full px-3 py-1 text-left hover:bg-[#04395E] hover:text-white"
          >
            New Folder...
          </button>
          <div className="my-1 border-t border-[#383838]" />
          <button
            type="button"
            onClick={() => {
              setClipboardNode(contextMenu.node);
              setContextMenu(null);
            }}
            className="block w-full px-3 py-1 text-left hover:bg-[#04395E] hover:text-white"
          >
            Copy
          </button>
          {clipboardNode && (
            <button
              type="button"
              onClick={() => {
                const destDir =
                  contextMenu.node.type === 'directory'
                    ? contextMenu.node.path
                    : contextMenu.node.path.split(/[\\/]/).slice(0, -1).join('/') || workspacePath;
                void onMoveOrCopyEntry?.(clipboardNode.path, destDir, 'copy');
                setContextMenu(null);
              }}
              className="block w-full px-3 py-1 text-left hover:bg-[#04395E] hover:text-white"
            >
              Paste
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              const destDir =
                contextMenu.node.path.split(/[\\/]/).slice(0, -1).join('/') || workspacePath;
              void onMoveOrCopyEntry?.(contextMenu.node.path, destDir, 'copy');
              setContextMenu(null);
            }}
            className="block w-full px-3 py-1 text-left hover:bg-[#04395E] hover:text-white"
          >
            Duplicate
          </button>
          <div className="my-1 border-t border-[#383838]" />
          <button
            type="button"
            onClick={() => {
              setRenamingPath(contextMenu.node.path);
              setRenameValue(contextMenu.node.name);
              setContextMenu(null);
            }}
            className="block w-full px-3 py-1 text-left hover:bg-[#04395E] hover:text-white"
          >
            Rename (F2)
          </button>
          <button
            type="button"
            onClick={() => {
              setConfirmDeleteNode(contextMenu.node);
              setContextMenu(null);
            }}
            className="block w-full px-3 py-1 text-left text-rose-300 hover:bg-[#04395E] hover:text-white"
          >
            Delete / Move to Trash
          </button>
          <div className="my-1 border-t border-[#383838]" />
          <button
            type="button"
            onClick={() => {
              void navigator.clipboard?.writeText(contextMenu.node.path).catch(() => {});
              setContextMenu(null);
            }}
            className="block w-full px-3 py-1 text-left hover:bg-[#04395E] hover:text-white"
          >
            Copy Path
          </button>
          <button
            type="button"
            onClick={() => {
              void navigator.clipboard?.writeText(contextMenu.node.relativePath).catch(() => {});
              setContextMenu(null);
            }}
            className="block w-full px-3 py-1 text-left hover:bg-[#04395E] hover:text-white"
          >
            Copy Relative Path
          </button>
          {onRevealInExplorer && (
            <button
              type="button"
              onClick={() => {
                void onRevealInExplorer(contextMenu.node.path);
                setContextMenu(null);
              }}
              className="block w-full px-3 py-1 text-left hover:bg-[#04395E] hover:text-white"
            >
              Reveal in File Explorer
            </button>
          )}
          {onOpenInTerminal && (
            <button
              type="button"
              onClick={() => {
                const dir =
                  contextMenu.node.type === 'directory'
                    ? contextMenu.node.path
                    : contextMenu.node.path.split(/[\\/]/).slice(0, -1).join('/') || workspacePath;
                onOpenInTerminal(dir);
                setContextMenu(null);
              }}
              className="block w-full px-3 py-1 text-left hover:bg-[#04395E] hover:text-white"
            >
              Open in Integrated Terminal
            </button>
          )}
        </div>
      )}

      {/* Collapsible Outline (Symbols) Drawer */}
      <div className="border-t border-[#2B2B2B]">
        <button
          type="button"
          onClick={() => setShowOutline((v) => !v)}
          className="flex h-6 w-full items-center justify-between px-2 text-[11px] font-semibold tracking-wide text-[#BBBBBB] uppercase hover:bg-[#2A2D2E]"
        >
          <span className="flex items-center gap-1">
            {showOutline ? (
              <ChevronDown className="h-3.5 w-3.5" />
            ) : (
              <ChevronRight className="h-3.5 w-3.5" />
            )}
            <span>Outline</span>
            {symbols.length > 0 && (
              <span className="font-mono text-[10px] font-normal text-[#868686]">
                ({symbols.length})
              </span>
            )}
          </span>
          <ListTree className="h-3 w-3 text-[#868686]" />
        </button>

        {showOutline && (
          <div className="max-h-40 overflow-y-auto border-t border-[#2B2B2B] py-1">
            {!activeFilePath || symbols.length === 0 ? (
              <div className="px-3 py-1.5 text-[11px] text-[#6E7681]">
                {activeFilePath ? 'No document symbols found.' : 'Open a file to inspect symbols.'}
              </div>
            ) : (
              symbols.map((sym, idx) => {
                const glyph =
                  sym.kind === 'function'
                    ? { ch: 'ƒ', cls: 'text-[#B180D7]' }
                    : sym.kind === 'class'
                      ? { ch: 'C', cls: 'text-[#EE9D28]' }
                      : sym.kind === 'interface'
                        ? { ch: 'I', cls: 'text-[#75BEFF]' }
                        : sym.kind === 'variable'
                          ? { ch: 'V', cls: 'text-[#4FC1FF]' }
                          : { ch: '#', cls: 'text-[#E37933]' };
                return (
                  <button
                    key={`${sym.kind}-${sym.name}-${sym.line}-${idx}`}
                    type="button"
                    onClick={() => onOpenFile(activeFilePath, sym.line)}
                    className="flex w-full items-center justify-between gap-2 px-3 py-1 text-left text-[11.5px] text-[#CCCCCC] hover:bg-[#2A2D2E]"
                  >
                    <span className="flex min-w-0 items-center gap-1.5">
                      <span className={`w-3 shrink-0 font-mono text-[11px] font-bold ${glyph.cls}`}>
                        {glyph.ch}
                      </span>
                      <span className="truncate font-mono text-[11px]">{sym.name}</span>
                    </span>
                    <span className="shrink-0 font-mono text-[10px] text-[#6E7681]">
                      :{sym.line}
                    </span>
                  </button>
                );
              })
            )}
          </div>
        )}
      </div>

      {/* Collapsible Timeline Section pinned at bottom */}
      <div className="border-t border-[#2B2B2B]">
        <button
          type="button"
          onClick={() => setShowTimeline((v) => !v)}
          className="flex h-6 w-full items-center justify-between px-2 text-[11px] font-semibold tracking-wide text-[#B4B8C0] uppercase hover:bg-[#23252C]"
        >
          <span className="flex items-center gap-1">
            {showTimeline ? (
              <ChevronDown className="h-3.5 w-3.5" />
            ) : (
              <ChevronRight className="h-3.5 w-3.5" />
            )}
            <span>Timeline</span>
          </span>
          <Clock className="h-3 w-3 text-[#8A8F98]" />
        </button>

        {showTimeline && (
          <div className="max-h-44 overflow-y-auto border-t border-[#2A2D34] py-1">
            {!gitStatus.isRepo ? (
              <div className="px-3 py-1.5 text-[11px] text-[#6B7280]">
                No timeline events (not a Git repository).
              </div>
            ) : (
              <>
                {gitStatus.files.map((chg) => (
                  <button
                    key={`${chg.code}-${chg.path}`}
                    type="button"
                    onClick={() => onOpenDiff(chg.path)}
                    className="flex w-full items-center justify-between gap-2 px-3 py-1 text-left text-[11px] text-[#CCCCCC] hover:bg-[#23252C]"
                  >
                    <span className="flex min-w-0 items-center gap-1.5">
                      <FileDiff className="h-3 w-3 shrink-0 text-[#3B82F6]" />
                      <span className="truncate">{chg.path}</span>
                    </span>
                    <span className="shrink-0 font-mono text-[10px] text-[#8A8F98]">
                      {chg.untracked ? 'U' : chg.code.trim()}
                    </span>
                  </button>
                ))}
                {gitStatus.recentCommits.slice(0, 6).map((c) => (
                  <div
                    key={c.hash}
                    className="flex items-center justify-between gap-2 px-3 py-1 text-[11px] text-[#9CA3AF]"
                  >
                    <span className="flex min-w-0 items-center gap-1.5">
                      <GitBranch className="h-3 w-3 shrink-0 text-[#6B7280]" />
                      <span className="truncate">{c.subject}</span>
                    </span>
                    <span className="shrink-0 font-mono text-[10px] text-[#6B7280]">
                      {c.relativeTime}
                    </span>
                  </div>
                ))}
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
