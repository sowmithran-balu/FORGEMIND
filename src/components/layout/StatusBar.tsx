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
    <footer className="flex h-[22px] shrink-0 items-center justify-between border-t border-[#2B2B2B] bg-[#181818] pr-2.5 text-[11px] text-[#868686] select-none">
      {/* Left: Remote corner badge + Git + Errors/Warnings + Chord Indicator */}
      <div className="flex h-full items-center gap-2.5 overflow-hidden">
        <button
          type="button"
          onClick={onOpenSettings}
          title="FORGEMIND Local Workspace Connection"
          className="flex h-full items-center justify-center bg-[#0078D4] px-2 text-white hover:bg-[#1084DD]"
        >
          <ChevronsLeftRight className="h-3.5 w-3.5" />
        </button>

        <span className="flex items-center gap-1 text-[#B4B8C0]">
          <GitBranch className="h-3 w-3 text-[#8A8F98]" />
          <span>{gitStatus.branch}</span>
          {gitStatus.files.length > 0 && (
            <span className="text-[#8A8F98]">*{gitStatus.files.length}</span>
          )}
        </span>

        <button
          type="button"
          onClick={onOpenTruthEngine}
          title="Errors & Warnings (Open Truth Engine)"
          className="flex items-center gap-2 hover:text-[#D4D4D8]"
        >
          <span className="flex items-center gap-0.5">
            <XCircle className="h-3 w-3" />
            <span>{errorCount}</span>
          </span>
          <span className="flex items-center gap-0.5">
            <AlertTriangle className="h-3 w-3" />
            <span>{warningCount}</span>
          </span>
        </button>

        {pendingChord ? (
          <span
            data-testid="chord-indicator"
            className="truncate rounded bg-[#0078D4]/25 px-1.5 py-0.5 font-mono text-[10.5px] text-[#93C5FD]"
          >
            {pendingChord}
          </span>
        ) : (
          <span className="hidden truncate text-[#7A808B] md:inline">{lastTruthSummary}</span>
        )}
      </div>

      {/* Right: Editor Metrics + Tab Settings + Panel Toggles + Bell */}
      <div className="flex items-center gap-3">
        {!workspaceTrusted && (
          <button
            type="button"
            onClick={onTrustWorkspace}
            title="Restricted Mode: click to trust workspace folder and enable tasks & debugging"
            className="hidden rounded bg-amber-900/50 px-1.5 text-[10px] text-amber-200 hover:bg-amber-800/60 sm:inline"
          >
            Restricted Mode
          </button>
        )}
        {settings.autoSave && (
          <span className="hidden rounded bg-[#14532D]/40 px-1.5 text-[10px] text-[#86EFAC] sm:inline">
            Auto Save
          </span>
        )}
        {columnSelection && (
          <button
            type="button"
            data-testid="column-selection-indicator"
            onClick={onToggleColumnSelection}
            title="Column Selection Mode is active (click to toggle)"
            className="rounded bg-[#0078D4]/30 px-1.5 text-[10px] text-[#93C5FD] hover:bg-[#0078D4]/45"
          >
            Column Selection
          </button>
        )}
        {zoomLevel !== 0 && (
          <span className="hidden font-mono text-[10px] text-[#9CA3AF] sm:inline">
            Zoom {Math.round(100 + zoomLevel * 10)}%
          </span>
        )}
        {activeTab && (
          <>
            <span>
              Ln {activeTab.cursorLine}, Col {activeTab.cursorColumn}
            </span>
            <span className="hidden sm:inline">Spaces: {settings.tabSize}</span>
            <button
              type="button"
              onClick={onChangeEncoding}
              title="Select Encoding"
              className="hidden hover:text-[#D4D4D8] sm:inline"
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
              title="Select End of Line Sequence"
              className="hidden hover:text-[#D4D4D8] sm:inline"
            >
              {activeTab.eol || 'LF'}
            </button>
            <button
              type="button"
              onClick={onChangeLanguage}
              title="Select Language Mode"
              className="capitalize text-[#B4B8C0] hover:text-white"
            >
              {activeTab.language}
            </button>
          </>
        )}

        <button
          type="button"
          onClick={onOpenSettings}
          title="Tab & Editor Settings"
          className="hidden items-center gap-1 hover:text-[#D4D4D8] md:flex"
        >
          <SlidersHorizontal className="h-3 w-3" />
          <span>Tab Settings</span>
        </button>

        <button
          type="button"
          onClick={onToggleTerminal}
          className={`hover:text-[#D4D4D8] ${showTerminal ? 'text-[#B4B8C0]' : 'text-[#6B7280]'}`}
        >
          Terminal
        </button>

        <button
          type="button"
          onClick={onToggleAssistant}
          className={`hover:text-[#D4D4D8] ${showAssistant ? 'text-[#B4B8C0]' : 'text-[#6B7280]'}`}
        >
          Forgemind
        </button>

        <button
          type="button"
          onClick={onOpenTruthEngine}
          title="Workspace Notifications"
          className="hover:text-[#D4D4D8]"
        >
          <Bell className="h-3 w-3" />
        </button>
      </div>
    </footer>
  );
};
