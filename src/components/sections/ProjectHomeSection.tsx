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
    <div className="h-full space-y-4 overflow-y-auto rounded-[20px] p-5 text-[var(--text-1)]">
      {/* Liquid Glass Workspace Header */}
      <div className="lg-glass-2 flex flex-wrap items-center justify-between gap-4 rounded-[20px] p-5">
        <div>
          <div className="flex items-center gap-2.5">
            <h1 className="lg-panel-title text-[17px]">{workspaceName}</h1>
            <span className="rounded-full border border-[var(--glass-border-subtle)] bg-[var(--surface-subtle)] px-2.5 py-0.5 text-[11px] text-[var(--text-2)]">
              Engineering workspace
            </span>
          </div>
          <div className="mt-1 font-mono text-[12px] text-[var(--text-2)]">{workspacePath}</div>
          {!isDesktop && (
            <div className="mt-2 text-[11.5px] text-[var(--cobalt-text)]">
              Browser preview mode — run <code className="font-mono">npm run dev</code> for native
              Electron filesystem &amp; terminal.
            </div>
          )}
        </div>

        <div className="flex items-center gap-2">
          {isDesktop && (
            <button
              type="button"
              onClick={() => setShowNewProject((v) => !v)}
              className="lg-btn-secondary inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs"
            >
              <FolderPlus className="h-3.5 w-3.5 text-[var(--cobalt-text)]" />
              New project
            </button>
          )}
          <button
            type="button"
            onClick={onPickFolder}
            className="lg-btn-cobalt inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs"
          >
            <FolderOpen className="h-3.5 w-3.5" />
            Open folder
          </button>
          <button
            type="button"
            onClick={() => onNavigate('editor-workspace')}
            className="lg-btn-secondary inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs"
          >
            <Code2 className="h-3.5 w-3.5 text-[var(--cobalt-text)]" />
            Editor
          </button>
        </div>
      </div>

      {showNewProject && (
        <form
          onSubmit={handleCreateSubmit}
          className="lg-glass-2 rounded-[20px] p-4"
        >
          <div className="mb-2.5 text-[13px] font-semibold text-[var(--text-1)]">Create new project</div>
          <div className="flex flex-wrap items-center gap-2">
            <input
              autoFocus
              value={newProjectName}
              onChange={(e) => setNewProjectName(e.target.value)}
              placeholder="Project folder name (e.g. my-service)"
              className="min-w-[220px] flex-1 rounded-full border border-[var(--glass-border)] bg-[var(--bg-deep)] px-3.5 py-1.5 text-xs text-[var(--text-1)] placeholder:text-[var(--text-3)] outline-none focus:border-[var(--cobalt-text)]"
            />
            <select
              value={newProjectTemplate}
              onChange={(e) =>
                setNewProjectTemplate(e.target.value as 'node-ts' | 'python' | 'empty')
              }
              className="rounded-full border border-[var(--glass-border)] bg-[var(--bg-deep)] px-3 py-1.5 text-xs text-[var(--text-1)] outline-none"
            >
              <option value="node-ts">Node.js + TypeScript</option>
              <option value="python">Python (pyproject.toml)</option>
              <option value="empty">Empty project</option>
            </select>
            <button
              type="submit"
              className="lg-btn-cobalt px-3.5 py-1.5 text-xs"
            >
              Choose parent &amp; create
            </button>
            <button
              type="button"
              onClick={() => setShowNewProject(false)}
              className="lg-btn-secondary px-3 py-1.5 text-xs"
            >
              Cancel
            </button>
          </div>
          {createError && <div className="mt-2 text-xs text-[var(--lime)]">{createError}</div>}
        </form>
      )}

      {/* Compact Metrics Row */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div className="lg-glass-2 rounded-[20px] px-4 py-3">
          <div className="lg-section-label">Files</div>
          <div className="lg-stat-number mt-1 font-mono text-[26px] text-[var(--text-1)]">
            {intelligence ? intelligence.totalFiles : '—'}
          </div>
        </div>
        <div className="lg-glass-2 rounded-[20px] px-4 py-3">
          <div className="lg-section-label">Lines of code</div>
          <div className="lg-stat-number mt-1 font-mono text-[26px] text-[var(--cobalt-text)]">
            {intelligence ? intelligence.totalLines.toLocaleString() : '—'}
          </div>
        </div>
        <div className="lg-glass-2 rounded-[20px] px-4 py-3">
          <div className="lg-section-label">Git branch</div>
          <div className="mt-2 flex items-center gap-1.5 font-mono text-sm font-semibold text-[var(--lime)]">
            <GitBranch className="h-4 w-4 text-[var(--lime)]" />
            <span className="truncate">{gitStatus.branch}</span>
          </div>
        </div>
        <div className="lg-glass-2 rounded-[20px] px-4 py-3">
          <div className="lg-section-label">Detected stack</div>
          <div className="mt-2 truncate text-xs font-medium text-[var(--text-1)]">
            {projectConfig && projectConfig.frameworks.length > 0
              ? projectConfig.frameworks.join(', ')
              : projectConfig?.projectTypes.join(', ') || 'Detecting...'}
          </div>
        </div>
      </div>

      {/* Three-Column Workspace Grid */}
      <div className="grid grid-cols-1 gap-3 lg:grid-cols-3">
        <SurfaceCard glass title="Sections" badge={<MaturityBadge level="live" compact />}>
          <div className="space-y-1">
            {[
              { id: 'editor-workspace' as const, label: 'Editor workspace', icon: Code2 },
              { id: 'integrated-terminal' as const, label: 'Integrated terminal', icon: TerminalSquare },
              { id: 'project-intelligence' as const, label: 'Project intelligence', icon: Brain },
              { id: 'truth-engine' as const, label: 'Engineering truth engine', icon: CheckCircle2 },
              { id: 'security-governance' as const, label: 'Security & governance', icon: ShieldCheck },
            ].map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onNavigate(item.id)}
                  className="flex w-full items-center gap-2.5 rounded-full px-3 py-1.5 text-left text-xs text-[var(--text-1)] transition-colors hover:bg-[var(--surface-hover)]"
                >
                  <Icon className="h-3.5 w-3.5 text-[var(--cobalt-text)]" />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </div>
        </SurfaceCard>

        <SurfaceCard
          glass
          title="Configuration & LSP"
          badge={<MaturityBadge level="live" compact />}
        >
          <div className="space-y-3 text-xs">
            <div>
              <div className="lg-section-label mb-1.5">Detected config files</div>
              <div className="flex flex-wrap gap-1.5">
                {projectConfig?.configFiles.length ? (
                  projectConfig.configFiles.map((cfg) => (
                    <span
                      key={cfg}
                      className="rounded-full border border-[var(--glass-border-subtle)] bg-[var(--surface-subtle)] px-2.5 py-0.5 font-mono text-[10.5px] text-[var(--text-1)]"
                    >
                      {cfg}
                    </span>
                  ))
                ) : (
                  <span className="text-[var(--text-3)]">None detected</span>
                )}
              </div>
            </div>

            <div className="border-t border-[var(--glass-border-subtle)] pt-2.5">
              <div className="lg-section-label mb-1.5">Language server protocol (LSP)</div>
              <div className="space-y-1.5">
                {lspCapabilities.map((srv) => (
                  <div
                    key={srv.id}
                    className="flex items-center justify-between rounded-[14px] border border-[var(--glass-border-subtle)] bg-[var(--surface-subtle)] px-3 py-2"
                  >
                    <div className="min-w-0">
                      <div className="font-mono text-[11px] text-[var(--text-1)]">{srv.command}</div>
                      <div className="text-[10.5px] text-[var(--text-2)]">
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
                        className="shrink-0 rounded-full px-2.5 py-0.5 text-[11px] font-medium text-[var(--cobalt-text)] hover:bg-[var(--cobalt-soft)]"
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

        <div className="space-y-3">
          <SurfaceCard
            glass
            title="Files"
            badge={
              <button
                type="button"
                onClick={onRefreshIntelligence}
                className="rounded-full px-2 py-0.5 text-[11px] font-medium text-[var(--cobalt-text)] hover:bg-[var(--cobalt-soft)]"
              >
                Rescan
              </button>
            }
          >
            <div className="space-y-1.5">
              <div className="lg-section-label">Open tabs ({openTabs.length})</div>
              {openTabs.slice(0, 4).map((t) => (
                <button
                  key={t.path}
                  type="button"
                  onClick={() => {
                    onOpenFile(t.path);
                    onNavigate('editor-workspace');
                  }}
                  className="flex w-full items-center justify-between rounded-full px-2.5 py-1 text-left font-mono text-[11.5px] text-[var(--text-1)] hover:bg-[var(--surface-hover)]"
                >
                  <span className="truncate">{t.relativePath}</span>
                  {t.isDirty && <span className="h-1.5 w-1.5 rounded-full bg-[var(--lime)]" />}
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
                    className="flex w-full items-center justify-between rounded-full px-2.5 py-1 text-left text-[11px] text-[var(--text-2)] hover:bg-[var(--surface-hover)] hover:text-[var(--text-1)]"
                  >
                    <span className="truncate font-mono">{rel}</span>
                    <span className="font-mono text-[10.5px] text-[var(--text-3)]">
                      {formatBytes(f.size ?? 0)}
                    </span>
                  </button>
                );
              })}
            </div>
          </SurfaceCard>

          <SurfaceCard glass title="Recent Git commits">
            {!gitStatus.isRepo ? (
              <div className="text-xs text-[var(--text-3)]">Not a Git repository.</div>
            ) : gitStatus.recentCommits.length === 0 ? (
              <div className="text-xs text-[var(--text-3)]">No commits yet.</div>
            ) : (
              <div className="divide-y divide-[var(--glass-border-subtle)]">
                {gitStatus.recentCommits.slice(0, 4).map((c) => (
                  <div key={c.hash} className="flex items-start gap-2 py-2">
                    <GitCommitHorizontal className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--cobalt-text)]" />
                    <div className="min-w-0">
                      <div className="truncate text-xs text-[var(--text-1)]">{c.subject}</div>
                      <div className="font-mono text-[10.5px] text-[var(--text-3)]">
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
