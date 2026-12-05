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
      label: 'Search & Project Intelligence (Ctrl+K)',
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
      label: 'Source Control & Security',
      section: 'security-governance',
      matchSections: ['security-governance'],
      icon: GitBranch,
    },
    {
      id: 'run-debug',
      label: 'Run & Engineering Truth Engine',
      section: 'truth-engine',
      matchSections: ['truth-engine', 'integrated-terminal'],
      icon: Play,
    },
    {
      id: 'remote',
      label: 'Remote / Research & Domain Hub',
      section: 'research-studio',
      matchSections: ['research-studio', 'domain-hub'],
      icon: Monitor,
    },
    {
      id: 'extensions',
      label: 'Agent Command Center & Memory',
      section: 'agent-command-center',
      matchSections: ['agent-command-center', 'memory-center'],
      icon: Blocks,
    },
    {
      id: 'live-preview',
      label: 'Live App Preview, Projects & Artifacts',
      section: 'live-preview',
      matchSections: ['live-preview'],
      icon: Globe,
    },
    {
      id: 'package-hub',
      label: 'Project Home & Workspace Hub',
      section: 'project-home',
      matchSections: ['project-home'],
      icon: Box,
    },
  ];

  return (
    <aside className="flex w-12 shrink-0 flex-col justify-between border-r border-[#2B2B2B] bg-[#181818] select-none">
      <div className="flex flex-col py-1">
        {railItems.map((item) => {
          const Icon = item.icon;
          const isActive = item.matchSections.includes(activeSection);

          return (
            <button
              key={item.id}
              type="button"
              onClick={() => (item.onAction ? item.onAction() : onSelectSection(item.section))}
              title={item.label}
              className={`relative flex h-11 w-full items-center justify-center transition-colors ${
                isActive ? 'text-[#FFFFFF]' : 'text-[#868686] hover:text-[#CCCCCC]'
              }`}
            >
              {isActive && (
                <span className="absolute top-1.5 bottom-1.5 left-0 w-[2px] bg-[#0078D4]" />
              )}
              <Icon className="h-[19px] w-[19px] stroke-[1.5]" />
            </button>
          );
        })}
      </div>

      <div className="flex flex-col border-t border-[#2B2B2B] py-1">
        <button
          type="button"
          onClick={() => onSelectSection('settings')}
          title="Settings & Keyboard Shortcuts"
          className={`relative flex h-11 w-full items-center justify-center transition-colors ${
            activeSection === 'settings'
              ? 'text-[#FFFFFF]'
              : 'text-[#868686] hover:text-[#CCCCCC]'
          }`}
        >
          {activeSection === 'settings' && (
            <span className="absolute top-1.5 bottom-1.5 left-0 w-[2px] bg-[#0078D4]" />
          )}
          <Settings className="h-[19px] w-[19px] stroke-[1.5]" />
        </button>
      </div>
    </aside>
  );
};
