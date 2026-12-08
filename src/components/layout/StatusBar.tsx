import React from 'react';
import {
  AlertTriangle,
  Bell,
  ChevronsLeftRight,
  GitBranch,
  SlidersHorizontal,
  XCircle,
} from 'lucide-react';
import type { EditorTab, ForgeSettings, GitStatus, WorkspaceSectionId } from '../../types/forgemind';

interface StatusBarProps {
  workspacePath: string;
  gitStatus: GitStatus;
  activeTab: EditorTab | null;
  activeSection: WorkspaceSectionId;
  settings: ForgeSettings;
  showTerminal: boolean;
  showAssistant: boolean;
  lastTruthSummary: string;
  errorCount: number;
  warningCount: number;
  pendingChord?: string | null;
  zoomLevel?: number;
  columnSelection?: boolean;
  workspaceTrusted?: boolean;
  onTrustWorkspace?: () => void;
  onChangeEol?: () => void;
  onChangeEncoding?: () => void;
  onChangeLanguage?: () => void;
  onToggleColumnSelection?: () => void;
  onToggleTerminal: () => void;
  onToggleAssistant: () => void;
  onOpenTruthEngine: () => void;
  onOpenSettings: () => void;
}

export const StatusBar: React.FC<StatusBarProps> = ({
  gitStatus,
  activeTab,
  settings,
  showTerminal,
  showAssistant,
  lastTruthSummary,
  errorCount,
  warningCount,
  pendingChord,
  zoomLevel = 0,
  columnSelection = false,
  workspaceTrusted = true,
  onTrustWorkspace,
  onChangeEol,
  onChangeEncoding,
  onChangeLanguage,
  onToggleColumnSelection,
  onToggleTerminal,
  onToggleAssistant,
  onOpenTruthEngine,
  onOpenSettings,
}) => {
  return (
    <footer className="lg-glass-1 flex h-7 shrink-0 items-center justify-between rounded-[999px] px-2 text-[11.5px] text-[var(--text-2)] select-none">
      {/* Left: Live indicator dot + Workspace button + Git + Errors/Warnings */}
      <div className="flex h-full items-center gap-2.5 overflow-hidden">
        <button
          type="button"
          onClick={onOpenSettings}
          aria-label="Workspace connection and appearance settings"
          title="FORGEMIND workspace settings"
          className="flex h-5 items-center gap-1.5 rounded-full bg-[var(--cobalt)] px-2.5 text-[11px] font-medium text-[var(--on-cobalt)] shadow-[var(--cobalt-glow)] transition-opacity hover:opacity-90"
        >
          <ChevronsLeftRight className="h-3 w-3" />
          <span
            className="h-1.5 w-1.5 rounded-full bg-[var(--lime)] shadow-[0_0_8px_var(--lime)]"
            aria-hidden="true"
          />
        </button>

        <span className="flex items-center gap-1 text-[var(--text-1)]">
          <GitBranch className="h-3 w-3 text-[var(--cobalt-text)]" />
          <span>{gitStatus.branch}</span>
          {gitStatus.files.length > 0 && (
            <span className="text-[var(--cobalt-text)]">*{gitStatus.files.length}</span>
          )}
        </span>

        <button
          type="button"
          onClick={onOpenTruthEngine}
          aria-label="Errors and warnings"
          title="Errors and warnings (Open Truth engine)"
          className="flex items-center gap-2 rounded-full px-1.5 py-0.5 hover:bg-[var(--surface-hover)] hover:text-[var(--text-1)]"
        >
          <span className="flex items-center gap-1">
            <XCircle className="h-3 w-3" />
            <span>{errorCount}</span>
          </span>
          <span className="flex items-center gap-1">
            <AlertTriangle className="h-3 w-3" />
            <span>{warningCount}</span>
          </span>
        </button>

        {pendingChord ? (
          <span
            data-testid="chord-indicator"
            className="truncate rounded-full border border-[var(--cobalt-border)] bg-[var(--cobalt-soft)] px-2 py-0.5 font-mono text-[11px] text-[var(--cobalt-text)]"
          >
            {pendingChord}
          </span>
        ) : (
          <span className="hidden items-center gap-1.5 truncate text-[var(--text-2)] md:inline-flex">
            <span
              className="h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--lime)] shadow-[0_0_8px_var(--lime)]"
              aria-hidden="true"
            />
            <span className="truncate">{lastTruthSummary || 'Ready'}</span>
          </span>
        )}
      </div>

      {/* Right: Editor Metrics + Tab Settings + Panel Toggles + Bell */}
      <div className="flex items-center gap-2.5 pr-1">
        {!workspaceTrusted && (
          <button
            type="button"
            onClick={onTrustWorkspace}
            title="Restricted mode: click to trust workspace folder"
            className="hidden rounded-full border border-[var(--glass-border)] bg-[var(--surface-secondary)] px-2 py-0.5 text-[11px] text-[var(--text-1)] hover:bg-[var(--surface-hover)] sm:inline"
          >
            Restricted mode
          </button>
        )}
        {settings.autoSave && (
          <span className="hidden rounded-full border border-[var(--lime-border)] bg-[var(--lime-soft)] px-2 py-0.5 text-[11px] font-medium text-[var(--lime)] sm:inline">
            Auto save
          </span>
        )}
        {columnSelection && (
          <button
            type="button"
            data-testid="column-selection-indicator"
            onClick={onToggleColumnSelection}
            title="Column selection mode active (click to toggle)"
            className="rounded-full border border-[var(--cobalt-border)] bg-[var(--cobalt-soft)] px-2 py-0.5 text-[11px] text-[var(--cobalt-text)]"
          >
            Column selection
          </button>
        )}
        {zoomLevel !== 0 && (
          <span className="hidden font-mono text-[11px] text-[var(--text-2)] sm:inline">
            Zoom {Math.round(100 + zoomLevel * 10)}%
          </span>
        )}
        {activeTab && (
          <>
            <span className="font-mono text-[11px] text-[var(--text-2)]">
              Ln {activeTab.cursorLine}, Col {activeTab.cursorColumn}
            </span>
            <span className="hidden text-[var(--text-3)] sm:inline">
              Spaces: {settings.tabSize}
            </span>
            <button
              type="button"
              onClick={onChangeEncoding}
              title="Select encoding"
              className="hidden rounded-full px-1.5 py-0.5 hover:bg-[var(--surface-hover)] hover:text-[var(--text-1)] sm:inline"
            >
              {activeTab.encoding === 'utf8bom'
                ? 'UTF-8 with BOM'
                : activeTab.encoding === 'utf16le'
                  ? 'UTF-16 LE'
                  : 'UTF-8'}
            </button>
            <button
              type="button"
              onClick={onChangeEol}
              title="Select end of line sequence"
              className="hidden rounded-full px-1.5 py-0.5 hover:bg-[var(--surface-hover)] hover:text-[var(--text-1)] sm:inline"
            >
              {activeTab.eol || 'LF'}
            </button>
            <button
              type="button"
              onClick={onChangeLanguage}
              title="Select language mode"
              className="rounded-full px-1.5 py-0.5 capitalize text-[var(--text-1)] hover:bg-[var(--surface-hover)]"
            >
              {activeTab.language}
            </button>
          </>
        )}

        <button
          type="button"
          onClick={onOpenSettings}
          title="Tab & editor settings"
          className="hidden items-center gap-1 rounded-full px-2 py-0.5 hover:bg-[var(--surface-hover)] hover:text-[var(--text-1)] md:flex"
        >
          <SlidersHorizontal className="h-3 w-3" />
          <span>Settings</span>
        </button>

        <button
          type="button"
          onClick={onToggleTerminal}
          className={`rounded-full px-2 py-0.5 transition-colors hover:bg-[var(--surface-hover)] ${
            showTerminal ? 'text-[var(--text-1)]' : 'text-[var(--text-3)]'
          }`}
        >
          Terminal
        </button>

        <button
          type="button"
          onClick={onToggleAssistant}
          className={`rounded-full px-2 py-0.5 transition-colors hover:bg-[var(--surface-hover)] ${
            showAssistant ? 'text-[var(--text-1)]' : 'text-[var(--text-3)]'
          }`}
        >
          Forgemind
        </button>

        <button
          type="button"
          onClick={onOpenTruthEngine}
          aria-label="Workspace notifications"
          title="Workspace notifications"
          className="rounded-full p-1 hover:bg-[var(--surface-hover)] hover:text-[var(--text-1)]"
        >
          <Bell className="h-3 w-3" />
        </button>
      </div>
    </footer>
  );
};
