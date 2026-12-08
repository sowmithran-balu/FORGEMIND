import React from 'react';
import {
  Blocks,
  Box,
  Files,
  GitBranch,
  Globe,
  Monitor,
  Play,
  Search,
  Settings,
} from 'lucide-react';
import type { WorkspaceSectionId } from '../../types/forgemind';

interface RailItem {
  id: string;
  label: string;
  section: WorkspaceSectionId;
  matchSections: WorkspaceSectionId[];
  icon: React.ComponentType<{ className?: string }>;
  onAction?: () => void;
}

interface LeftNavSidebarProps {
  activeSection: WorkspaceSectionId;
  showExplorer: boolean;
  onSelectSection: (id: WorkspaceSectionId) => void;
  onToggleExplorer: () => void;
  onOpenSearch: () => void;
}

export const LeftNavSidebar: React.FC<LeftNavSidebarProps> = ({
  activeSection,
  showExplorer,
  onSelectSection,
  onToggleExplorer,
  onOpenSearch,
}) => {
  const railItems: RailItem[] = [
    {
      id: 'explorer',
      label: 'Explorer (Ctrl+B)',
      section: 'editor-workspace',
      matchSections: ['editor-workspace', 'file-explorer'],
      icon: Files,
      onAction: () => {
        if (activeSection === 'editor-workspace' || activeSection === 'file-explorer') {
          onToggleExplorer();
        } else {
          onSelectSection('editor-workspace');
          if (!showExplorer) onToggleExplorer();
        }
      },
    },
    {
      id: 'search',
      label: 'Search & Project intelligence (Ctrl+K)',
      section: 'project-intelligence',
      matchSections: ['project-intelligence'],
      icon: Search,
      onAction: () => {
        onSelectSection('project-intelligence');
        onOpenSearch();
      },
    },
    {
      id: 'source-control',
      label: 'Source control & security',
      section: 'security-governance',
      matchSections: ['security-governance'],
      icon: GitBranch,
    },
    {
      id: 'run-debug',
      label: 'Run & Truth engine',
      section: 'truth-engine',
      matchSections: ['truth-engine', 'integrated-terminal'],
      icon: Play,
    },
    {
      id: 'remote',
      label: 'Research & Domain hub',
      section: 'research-studio',
      matchSections: ['research-studio', 'domain-hub'],
      icon: Monitor,
    },
    {
      id: 'extensions',
      label: 'Agent command center & Memory',
      section: 'agent-command-center',
      matchSections: ['agent-command-center', 'memory-center'],
      icon: Blocks,
    },
    {
      id: 'live-preview',
      label: 'Live preview & artifacts',
      section: 'live-preview',
      matchSections: ['live-preview'],
      icon: Globe,
    },
    {
      id: 'package-hub',
      label: 'Project home',
      section: 'project-home',
      matchSections: ['project-home'],
      icon: Box,
    },
  ];

  return (
    <aside
      aria-label="Activity bar"
      className="lg-glass-1 flex w-14 shrink-0 flex-col items-center justify-between rounded-[28px] py-2.5 select-none"
    >
      <div className="flex flex-col items-center gap-2">
        {railItems.map((item) => {
          const Icon = item.icon;
          const isActive = item.matchSections.includes(activeSection);

          return (
            <button
              key={item.id}
              type="button"
              onClick={() => (item.onAction ? item.onAction() : onSelectSection(item.section))}
              aria-label={item.label}
              title={item.label}
              className={`flex h-10 w-10 items-center justify-center rounded-[13px] transition-colors ${
                isActive
                  ? 'bg-[var(--cobalt-tile)] text-[var(--cobalt-text)] shadow-[var(--cobalt-glow)]'
                  : 'bg-[var(--surface-tile)] text-[var(--text-2)] hover:bg-[var(--surface-hover)] hover:text-[var(--text-1)]'
              }`}
            >
              <Icon className="h-[18px] w-[18px]" />
            </button>
          );
        })}
      </div>

      <div className="flex flex-col items-center border-t border-[var(--glass-border-subtle)] pt-2.5">
        <button
          type="button"
          onClick={() => onSelectSection('settings')}
          aria-label="Settings and keyboard shortcuts"
          title="Settings & keyboard shortcuts"
          className={`flex h-10 w-10 items-center justify-center rounded-[13px] transition-colors ${
            activeSection === 'settings'
              ? 'bg-[var(--cobalt-tile)] text-[var(--cobalt-text)] shadow-[var(--cobalt-glow)]'
              : 'bg-[var(--surface-tile)] text-[var(--text-2)] hover:bg-[var(--surface-hover)] hover:text-[var(--text-1)]'
          }`}
        >
          <Settings className="h-[18px] w-[18px]" />
        </button>
      </div>
    </aside>
  );
};
