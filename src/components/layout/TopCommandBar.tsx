import React, { useEffect, useState } from 'react';
import {
  Minus,
  PanelBottom,
  PanelLeft,
  PanelRight,
  Square,
  X,
} from 'lucide-react';
import { ForgeLogoMark } from '../common/StatusBadges';
import type { EditorTab, GitStatus, WorkspaceSectionId } from '../../types/forgemind';
import type { CommandRegistry } from '../../core/commands/CommandRegistry';
import type { CommandExecutor } from '../../core/commands/CommandExecutor';
import type { CommandExecutionContext } from '../../core/commands/CommandContext';
import type { TopMenuSpec } from '../../core/commands/MenuManager';
import { TopMenuBar } from '../../core/menus/TopMenuBar';

interface TopCommandBarProps {
  workspaceName: string;
  workspacePath: string;
  activeTab: EditorTab | null;
  activeSection: WorkspaceSectionId;
  gitStatus: GitStatus;
  showExplorer: boolean;
  showTerminal: boolean;
  showAssistant: boolean;
  isDesktop: boolean;
  taskStatusText: string;
  menus?: TopMenuSpec[];
  registry?: CommandRegistry;
  executor?: CommandExecutor;
  getContext?: () => CommandExecutionContext;
  onFpsSample?: (fps: number) => void;
  onToggleExplorer: () => void;
  onToggleTerminal: () => void;
  onToggleAssistant: () => void;
  onOpenCommandPalette: () => void;
  onPickFolder: () => void;
  onSelectSection: (id: WorkspaceSectionId) => void;
  onSaveFile: () => void;
  onMinimize: () => void;
  onMaximize: () => void;
  onClose: () => void;
}

export const TopCommandBar: React.FC<TopCommandBarProps> = ({
  workspaceName,
  activeTab,
  showExplorer,
  showTerminal,
  showAssistant,
  menus,
  registry,
  executor,
  getContext,
  onFpsSample,
  onToggleExplorer,
  onToggleTerminal,
  onToggleAssistant,
  onOpenCommandPalette,
  onMinimize,
  onMaximize,
  onClose,
}) => {
  const [isMaximized, setIsMaximized] = useState(false);
  const [fps, setFps] = useState<number>(60);
  const isMac = typeof window !== 'undefined' && window.forgemind?.platform === 'darwin';

  useEffect(() => {
    if (!window.forgemind) return;
    window.forgemind.window.isMaximized().then(setIsMaximized).catch(() => {});
    return window.forgemind.window.onMaximizedChange(setIsMaximized);
  }, []);

  useEffect(() => {
    let frames = 0;
    let last = performance.now();
    let rafId = 0;

    const tick = (now: number) => {
      frames += 1;
      if (now - last >= 1000) {
        const measured = Math.round((frames * 1000) / (now - last));
        setFps(measured);
        onFpsSample?.(measured);
        frames = 0;
        last = now;
      }
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [onFpsSample]);

  const titleLabel = activeTab
    ? `${workspaceName} — ${activeTab.name}`
    : `${workspaceName} — Antigravity IDE`;

  return (
    <header className="fm-drag lg-glass-1 relative z-40 flex h-10 shrink-0 items-center justify-between rounded-[999px] px-3 text-[13px] text-[var(--text-1)] select-none">
      {/* Left: macOS Traffic Lights (darwin only) + Mark + Pill Menu Bar */}
      <div className="fm-no-drag flex items-center gap-1">
        {isMac && (
          <div className="mr-2 flex items-center gap-2 pl-1">
            <button
              type="button"
              onClick={onClose}
              aria-label="Close window"
              title="Close"
              className="h-3 w-3 rounded-full bg-[var(--traffic-red)] transition-opacity hover:opacity-85"
            />
            <button
              type="button"
              onClick={onMinimize}
              aria-label="Minimize window"
              title="Minimize"
              className="h-3 w-3 rounded-full bg-[var(--traffic-yellow)] transition-opacity hover:opacity-85"
            />
            <button
              type="button"
              onClick={onMaximize}
              aria-label={isMaximized ? 'Restore window' : 'Maximize window'}
              title={isMaximized ? 'Restore' : 'Zoom'}
              className="h-3 w-3 rounded-full bg-[var(--traffic-green)] transition-opacity hover:opacity-85"
            />
          </div>
        )}

        <div
          className="mr-1.5 flex h-7 w-7 items-center justify-center rounded-full bg-[var(--surface-tile)]"
          title="FORGEMIND"
        >
          <ForgeLogoMark size={15} />
        </div>

        {menus && registry && executor && getContext && (
          <TopMenuBar
            menus={menus}
            registry={registry}
            executor={executor}
            getContext={getContext}
          />
        )}
      </div>

      {/* Center: Project Title Pill */}
      <div className="fm-no-drag mx-3 flex min-w-0 flex-1 justify-center">
        <button
          type="button"
          onClick={onOpenCommandPalette}
          title="Open Command Palette (Ctrl+Shift+P)"
          aria-label="Open Command Palette"
          className="max-w-md truncate rounded-full px-3.5 py-1 text-[13px] font-medium text-[var(--text-2)] transition-colors hover:bg-[var(--surface-hover)] hover:text-[var(--text-1)]"
        >
          {titleLabel}
        </button>
      </div>

      {/* Right: Quiet Telemetry + Layout Pills + Windows/Linux Controls */}
      <div className="fm-no-drag flex items-center gap-2">
        <div
          title="Local renderer telemetry (GPU sensor N/A without native driver)"
          className="hidden items-center gap-2 font-mono text-[11px] text-[var(--text-2)] xl:flex"
        >
          <span>FPS {fps}</span>
          <span>GPU N/A</span>
          <span>CPU N/A</span>
        </div>

        <div className="flex items-center gap-1 rounded-full bg-[var(--surface-subtle)] p-0.5">
          <button
            type="button"
            onClick={onToggleExplorer}
            aria-label="Toggle Explorer sidebar"
            title="Toggle Explorer sidebar (Ctrl+B)"
            className={`rounded-full p-1.5 transition-colors ${
              showExplorer
                ? 'bg-[var(--cobalt-soft)] text-[var(--cobalt-text)]'
                : 'text-[var(--text-2)] hover:bg-[var(--surface-hover)] hover:text-[var(--text-1)]'
            }`}
          >
            <PanelLeft className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={onToggleTerminal}
            aria-label="Toggle Terminal panel"
            title="Toggle Terminal panel (Ctrl+`)"
            className={`rounded-full p-1.5 transition-colors ${
              showTerminal
                ? 'bg-[var(--cobalt-soft)] text-[var(--cobalt-text)]'
                : 'text-[var(--text-2)] hover:bg-[var(--surface-hover)] hover:text-[var(--text-1)]'
            }`}
          >
            <PanelBottom className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={onToggleAssistant}
            aria-label="Toggle Agent panel"
            title="Toggle Forgemind Engine panel (Ctrl+Shift+A)"
            className={`rounded-full p-1.5 transition-colors ${
              showAssistant
                ? 'bg-[var(--cobalt-soft)] text-[var(--cobalt-text)]'
                : 'text-[var(--text-2)] hover:bg-[var(--surface-hover)] hover:text-[var(--text-1)]'
            }`}
          >
            <PanelRight className="h-3.5 w-3.5" />
          </button>
        </div>

        {!isMac && (
          <div className="ml-0.5 flex items-center gap-1">
            <button
              type="button"
              onClick={onMinimize}
              aria-label="Minimize window"
              title="Minimize"
              className="flex h-7 w-7 items-center justify-center rounded-full text-[var(--text-2)] transition-colors hover:bg-[var(--surface-hover)] hover:text-[var(--text-1)]"
            >
              <Minus className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={onMaximize}
              aria-label={isMaximized ? 'Restore window' : 'Maximize window'}
              title={isMaximized ? 'Restore' : 'Maximize'}
              className="flex h-7 w-7 items-center justify-center rounded-full text-[var(--text-2)] transition-colors hover:bg-[var(--surface-hover)] hover:text-[var(--text-1)]"
            >
              <Square className="h-3 w-3" />
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close window"
              title="Close"
              className="flex h-7 w-7 items-center justify-center rounded-full text-[var(--text-2)] transition-colors hover:bg-[var(--surface-segment-active)] hover:text-[var(--text-1)]"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}
      </div>
    </header>
  );
};
