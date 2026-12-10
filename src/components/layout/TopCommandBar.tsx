import React, { useEffect, useState } from 'react';
import {
  Minus,
  PanelBottom,
  PanelLeft,
  PanelRight,
  Square,
  X,
} from 'lucide-react';
import { LogoMark } from '../intro/LogoMark';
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
        setFps(Math.round((frames * 1000) / (now - last)));
        frames = 0;
        last = now;
      }
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, []);

  const displayWorkspace = /^forgemind$/i.test(workspaceName) ? 'ForgeX' : workspaceName;
  const titleLabel = activeTab
    ? `${displayWorkspace} — Antigravity IDE — ${activeTab.name}`
    : `${displayWorkspace} — Antigravity IDE`;

  return (
    <header className="fm-drag relative z-40 flex h-8 shrink-0 items-center justify-between border-b border-[#2B2B2B] bg-[#181818] px-2 text-[12px] text-[#CCCCCC] select-none">
      {/* Left: Mark + Central IDE Menu Bar */}
      <div className="fm-no-drag flex items-center gap-0.5">
        <div
          data-app-header-logo="true"
          className="mr-1.5 flex h-[18px] w-[16px] shrink-0 items-center justify-center"
          title="ForgeX MultiAgent — BUILD. CHALLENGE. LEARN. EVOLVE."
        >
          <LogoMark settled />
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

      {/* Center: Project Title */}
      <div className="fm-no-drag mx-3 flex min-w-0 flex-1 justify-center">
        <button
          type="button"
          onClick={onOpenCommandPalette}
          title="Open Command Palette (Ctrl+Shift+P)"
          className="truncate rounded px-3 py-0.5 text-[12px] text-[#B4B8C0] hover:bg-[#23252C] hover:text-[#E4E4E7]"
        >
          {titleLabel}
        </button>
      </div>

      {/* Right: Quiet System Telemetry + Layout Toggles + Window Controls */}
      <div className="fm-no-drag flex items-center gap-2">
        <div
          title="Local renderer telemetry (GPU sensor N/A without native driver)"
          className="hidden items-center gap-2 font-mono text-[10.5px] text-[#7D838D] xl:flex"
        >
          <span>FPS {fps}</span>
          <span>GPU N/A</span>
          <span>TEMP N/A</span>
          <span>CPU N/A</span>
          <span>LAT N/A</span>
        </div>

        <div className="flex items-center gap-0.5 pl-1">
          <button
            type="button"
            onClick={onToggleExplorer}
            title="Toggle Explorer Sidebar (Ctrl+B)"
            className={`rounded p-1 hover:bg-[#2A2D34] ${
              showExplorer ? 'text-[#D4D4D8]' : 'text-[#6B7280]'
            }`}
          >
            <PanelLeft className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={onToggleTerminal}
            title="Toggle Terminal Panel (Ctrl+`)"
            className={`rounded p-1 hover:bg-[#2A2D34] ${
              showTerminal ? 'text-[#D4D4D8]' : 'text-[#6B7280]'
            }`}
          >
            <PanelBottom className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={onToggleAssistant}
            title="Toggle ForgeX Engine Panel (Ctrl+Shift+A)"
            className={`rounded p-1 hover:bg-[#2A2D34] ${
              showAssistant ? 'text-[#D4D4D8]' : 'text-[#6B7280]'
            }`}
          >
            <PanelRight className="h-3.5 w-3.5" />
          </button>
        </div>

        <div className="ml-1 flex items-center">
          <button
            type="button"
            onClick={onMinimize}
            title="Minimize"
            className="px-2 py-1.5 text-[#8A8F98] hover:bg-[#2A2D34] hover:text-[#E4E4E7]"
          >
            <Minus className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={onMaximize}
            title={isMaximized ? 'Restore' : 'Maximize'}
            className="px-2 py-1.5 text-[#8A8F98] hover:bg-[#2A2D34] hover:text-[#E4E4E7]"
          >
            <Square className="h-3 w-3" />
          </button>
          <button
            type="button"
            onClick={onClose}
            title="Close"
            className="px-2 py-1.5 text-[#8A8F98] hover:bg-[#E81123] hover:text-white"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    </header>
  );
};
