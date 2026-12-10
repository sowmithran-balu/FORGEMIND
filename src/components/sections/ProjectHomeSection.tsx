import React, { useState } from 'react';
import {
  Brain,
  CheckCircle2,
  Code2,
  FolderOpen,
  FolderPlus,
  GitBranch,
  GitCommitHorizontal,
  ShieldCheck,
  TerminalSquare,
} from 'lucide-react';
import type {
  EditorTab,
  GitStatus,
  LspCapability,
  ProjectConfigReport,
  WorkspaceIntelligence,
  WorkspaceSectionId,
} from '../../types/forgemind';
import { MaturityBadge, SurfaceCard } from '../common/StatusBadges';
import { formatBytes } from '../../utils/languages';

interface ProjectHomeSectionProps {
  workspaceName: string;
  workspacePath: string;
  gitStatus: GitStatus;
  intelligence: WorkspaceIntelligence | null;
  projectConfig: ProjectConfigReport | null;
  lspCapabilities: LspCapability[];
  openTabs: EditorTab[];
  isDesktop: boolean;
  onPickFolder: () => void;
  onCreateProject: (projectName: string, template: 'node-ts' | 'python' | 'empty') => Promise<void>;
  onStartLsp: (serverId: string) => Promise<void>;
  onNavigate: (id: WorkspaceSectionId) => void;
  onOpenFile: (path: string) => void;
  onRefreshIntelligence: () => void;
}

export const ProjectHomeSection: React.FC<ProjectHomeSectionProps> = ({
  workspaceName,
  workspacePath,
  gitStatus,
  intelligence,
  projectConfig,
  lspCapabilities,
  openTabs,
  isDesktop,
  onPickFolder,
  onCreateProject,
  onStartLsp,
  onNavigate,
  onOpenFile,
  onRefreshIntelligence,
}) => {
  const [showNewProject, setShowNewProject] = useState(false);
  const [newProjectName, setNewProjectName] = useState('');
  const [newProjectTemplate, setNewProjectTemplate] = useState<'node-ts' | 'python' | 'empty'>('node-ts');
  const [createError, setCreateError] = useState<string | null>(null);

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newProjectName.trim()) return;
    setCreateError(null);
    try {
      await onCreateProject(newProjectName.trim(), newProjectTemplate);
      setShowNewProject(false);
      setNewProjectName('');
    } catch (err) {
      setCreateError(err instanceof Error ? err.message : 'Failed to create project');
    }
  };

  return (
    <div className="h-full overflow-y-auto bg-[#1F1F1F] p-5 text-[#CCCCCC]">
      {/* Clean Flat Workspace Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#2B2B2B] pb-4">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-base font-semibold text-[#E5E5E5]">{workspaceName}</h1>
            <span className="text-[11px] text-[#868686]">
              ForgeX — BUILD. CHALLENGE. LEARN. EVOLVE.
            </span>
          </div>
          <div className="mt-1 font-mono text-[11.5px] text-[#868686]">{workspacePath}</div>
          {!isDesktop && (
            <div className="mt-2 text-[11.5px] text-amber-300/90">
              Browser Preview Mode — run <code className="font-mono">npm run dev</code> for native
              Electron filesystem & terminal.
            </div>
          )}
        </div>

        <div className="flex items-center gap-2">
          {isDesktop && (
            <button
              type="button"
              onClick={() => setShowNewProject((v) => !v)}
              className="inline-flex items-center gap-1.5 rounded border border-[#2E323B] bg-[#18191C] px-3 py-1.5 text-xs text-[#D4D4D8] hover:bg-[#23252C]"
            >
              <FolderPlus className="h-3.5 w-3.5 text-[#3B82F6]" />
              New Project
            </button>
          )}
          <button
            type="button"
            onClick={onPickFolder}
            className="inline-flex items-center gap-1.5 rounded border border-[#2E323B] bg-[#25272D] px-3 py-1.5 text-xs text-[#E4E4E7] hover:bg-[#2E3138]"
          >
            <FolderOpen className="h-3.5 w-3.5 text-[#3B82F6]" />
            Open Folder
          </button>
          <button
            type="button"
            onClick={() => onNavigate('editor-workspace')}
            className="inline-flex items-center gap-1.5 rounded border border-[#2E323B] bg-[#18191C] px-3 py-1.5 text-xs text-[#D4D4D8] hover:bg-[#23252C]"
          >
            <Code2 className="h-3.5 w-3.5 text-[#3B82F6]" />
            Editor
          </button>
        </div>
      </div>

      {showNewProject && (
        <form
          onSubmit={handleCreateSubmit}
          className="mt-4 rounded border border-[#2A2D34] bg-[#18191C] p-3.5"
        >
          <div className="mb-2 text-xs font-semibold text-[#E4E4E7]">Create New Project</div>
          <div className="flex flex-wrap items-center gap-2">
            <input
              autoFocus
              value={newProjectName}
              onChange={(e) => setNewProjectName(e.target.value)}
              placeholder="Project folder name (e.g. my-service)"
              className="min-w-[220px] flex-1 rounded border border-[#2E323B] bg-[#141518] px-2.5 py-1.5 text-xs text-[#E4E4E7] outline-none focus:border-[#3B82F6]"
            />
            <select
              value={newProjectTemplate}
              onChange={(e) =>
                setNewProjectTemplate(e.target.value as 'node-ts' | 'python' | 'empty')
              }
              className="rounded border border-[#2E323B] bg-[#141518] px-2.5 py-1.5 text-xs text-[#D4D4D8]"
            >
              <option value="node-ts">Node.js + TypeScript</option>
              <option value="python">Python (pyproject.toml)</option>
              <option value="empty">Empty Project</option>
            </select>
            <button
              type="submit"
              className="rounded bg-[#2563EB] px-3 py-1.5 text-xs text-white hover:bg-[#1D4ED8]"
            >
              Choose Parent &amp; Create
            </button>
            <button
              type="button"
              onClick={() => setShowNewProject(false)}
              className="px-2 py-1.5 text-xs text-[#8A8F98] hover:text-[#E4E4E7]"
            >
              Cancel
            </button>
          </div>
          {createError && <div className="mt-2 text-xs text-rose-400">{createError}</div>}
        </form>
      )}

      {/* Compact Metrics Row */}
      <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div className="rounded border border-[#2A2D34] bg-[#18191C] px-3.5 py-2.5">
          <div className="text-[11px] text-[#8A8F98]">Files</div>
          <div className="mt-0.5 font-mono text-base font-semibold text-[#F4F4F5]">
            {intelligence ? intelligence.totalFiles : '—'}
          </div>
        </div>
        <div className="rounded border border-[#2A2D34] bg-[#18191C] px-3.5 py-2.5">
          <div className="text-[11px] text-[#8A8F98]">Lines of Code</div>
          <div className="mt-0.5 font-mono text-base font-semibold text-[#F4F4F5]">
            {intelligence ? intelligence.totalLines.toLocaleString() : '—'}
          </div>
        </div>
        <div className="rounded border border-[#2A2D34] bg-[#18191C] px-3.5 py-2.5">
          <div className="text-[11px] text-[#8A8F98]">Git Branch</div>
          <div className="mt-0.5 flex items-center gap-1.5 font-mono text-sm font-medium text-[#F4F4F5]">
            <GitBranch className="h-3.5 w-3.5 text-[#3B82F6]" />
            <span className="truncate">{gitStatus.branch}</span>
          </div>
        </div>
        <div className="rounded border border-[#2A2D34] bg-[#18191C] px-3.5 py-2.5">
          <div className="text-[11px] text-[#8A8F98]">Detected Stack</div>
          <div className="mt-0.5 truncate text-xs font-medium text-[#D4D4D8]">
            {projectConfig && projectConfig.frameworks.length > 0
              ? projectConfig.frameworks.join(', ')
              : projectConfig?.projectTypes.join(', ') || 'Detecting...'}
          </div>
        </div>
      </div>

      {/* Flat Three-Column Workspace Grid */}
      <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-3">
        <SurfaceCard title="Sections" badge={<MaturityBadge level="live" compact />}>
          <div className="divide-y divide-[#25272D]">
            {[
              { id: 'editor-workspace' as const, label: 'Editor Workspace', icon: Code2 },
              { id: 'integrated-terminal' as const, label: 'Integrated Terminal', icon: TerminalSquare },
              { id: 'project-intelligence' as const, label: 'Project Intelligence', icon: Brain },
              { id: 'truth-engine' as const, label: 'Engineering Truth Engine', icon: CheckCircle2 },
              { id: 'security-governance' as const, label: 'Security & Governance', icon: ShieldCheck },
            ].map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onNavigate(item.id)}
                  className="flex w-full items-center gap-2.5 py-2 text-left text-xs text-[#CCCCCC] hover:text-white"
                >
                  <Icon className="h-3.5 w-3.5 text-[#8A8F98]" />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </div>
        </SurfaceCard>

        <SurfaceCard
          title="Configuration & LSP"
          badge={<MaturityBadge level="live" compact />}
        >
          <div className="space-y-3 text-xs">
            <div>
              <div className="mb-1 text-[11px] text-[#8A8F98]">Detected Config Files</div>
              <div className="flex flex-wrap gap-1">
                {projectConfig?.configFiles.length ? (
                  projectConfig.configFiles.map((cfg) => (
                    <span
                      key={cfg}
                      className="rounded border border-[#2A2D34] bg-[#141518] px-1.5 py-0.5 font-mono text-[10.5px] text-[#CCCCCC]"
                    >
                      {cfg}
                    </span>
                  ))
                ) : (
                  <span className="text-[#6B7280]">None detected</span>
                )}
              </div>
            </div>

            <div className="border-t border-[#25272D] pt-2.5">
              <div className="mb-1.5 text-[11px] text-[#8A8F98]">Language Server Protocol (LSP)</div>
              <div className="space-y-1.5">
                {lspCapabilities.map((srv) => (
                  <div
                    key={srv.id}
                    className="flex items-center justify-between rounded border border-[#25272D] bg-[#141518] px-2.5 py-1.5"
                  >
                    <div className="min-w-0">
                      <div className="font-mono text-[11px] text-[#D4D4D8]">{srv.command}</div>
                      <div className="text-[10.5px] text-[#7D838D]">
                        {srv.running
                          ? `Running (PID ${srv.pid})`
                          : srv.available
                            ? 'Available on PATH'
                            : `Not on PATH (${srv.installHint})`}
                      </div>
                    </div>
                    {srv.available && !srv.running && (
                      <button
                        type="button"
                        onClick={() => onStartLsp(srv.id)}
                        className="shrink-0 text-[11px] text-[#3B82F6] hover:underline"
                      >
                        Start
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </div>
          </div>
        </SurfaceCard>

        <div className="space-y-4">
          <SurfaceCard
            title="Files"
            badge={
              <button
                type="button"
                onClick={onRefreshIntelligence}
                className="text-[11px] text-[#3B82F6] hover:underline"
              >
                Rescan
              </button>
            }
          >
            <div className="space-y-2">
              <div className="text-[11px] text-[#8A8F98]">Open Tabs ({openTabs.length})</div>
              {openTabs.slice(0, 4).map((t) => (
                <button
                  key={t.path}
                  type="button"
                  onClick={() => {
                    onOpenFile(t.path);
                    onNavigate('editor-workspace');
                  }}
                  className="flex w-full items-center justify-between py-0.5 text-left font-mono text-[11.5px] text-[#CCCCCC] hover:text-white"
                >
                  <span className="truncate">{t.relativePath}</span>
                  {t.isDirty && <span className="text-[#3B82F6]">*</span>}
                </button>
              ))}
              {(intelligence?.largestFiles ?? []).slice(0, 3).map((raw, idx) => {
                const f = raw as { relativePath?: string; path?: string; size?: number };
                const rel = f.relativePath || f.path || '';
                return (
                  <button
                    key={rel || `home-largest-${idx}`}
                    type="button"
                    onClick={() => {
                      if (!rel) return;
                      onOpenFile(`${workspacePath}/${rel}`);
                      onNavigate('editor-workspace');
                    }}
                    className="flex w-full items-center justify-between py-0.5 text-left text-[11px] text-[#9CA3AF] hover:text-white"
                  >
                    <span className="truncate font-mono">{rel}</span>
                    <span className="font-mono text-[10px] text-[#7D838D]">
                      {formatBytes(f.size ?? 0)}
                    </span>
                  </button>
                );
              })}
            </div>
          </SurfaceCard>

          <SurfaceCard title="Recent Git Commits">
            {!gitStatus.isRepo ? (
              <div className="text-xs text-[#6B7280]">Not a Git repository.</div>
            ) : gitStatus.recentCommits.length === 0 ? (
              <div className="text-xs text-[#6B7280]">No commits yet.</div>
            ) : (
              <div className="divide-y divide-[#25272D]">
                {gitStatus.recentCommits.slice(0, 4).map((c) => (
                  <div key={c.hash} className="flex items-start gap-2 py-1.5">
                    <GitCommitHorizontal className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#8A8F98]" />
                    <div className="min-w-0">
                      <div className="truncate text-xs text-[#D4D4D8]">{c.subject}</div>
                      <div className="font-mono text-[10px] text-[#7D838D]">
                        {c.hash} • {c.relativeTime}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </SurfaceCard>
        </div>
      </div>
    </div>
  );
};
