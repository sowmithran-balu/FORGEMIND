import React, { useCallback, useEffect, useState } from 'react';
import {
  Camera,
  CheckCircle2,
  ExternalLink,
  FolderPlus,
  Globe,
  Play,
  RefreshCw,
  Square,
  XCircle,
} from 'lucide-react';
import { engineClient } from '../../services/engineClient';
import { SectionHeader, SurfaceCard } from '../common/StatusBadges';

interface LivePreviewSectionProps {
  workspaceName: string;
  workspacePath: string;
  onSwitchWorkspace: (rootPath: string, name?: string) => void;
  onRefreshWorkspace: () => void;
}

export const LivePreviewSection: React.FC<LivePreviewSectionProps> = ({
  workspaceName,
  workspacePath,
  onSwitchWorkspace,
  onRefreshWorkspace,
}) => {
  const [projects, setProjects] = useState<
    Array<{ id: string; name: string; root_path: string; framework: string; is_active: number }>
  >([]);
  const [servers, setServers] = useState<
    Array<{ server_id: string; workspace_root: string; url: string; port: number; status: string }>
  >([]);
  const [sessions, setSessions] = useState<
    Array<{
      id: string;
      state: string;
      goal: string;
      provider: string;
      model: string;
      result_summary: string | null;
      error: string | null;
    }>
  >([]);
  const [artifacts, setArtifacts] = useState<
    Array<{
      id: string;
      artifact_type: string;
      title: string;
      file_path: string | null;
      content: string;
      created_at: string;
    }>
  >([]);
  const [previewUrl, setPreviewUrl] = useState<string>('');
  const [browserCheck, setBrowserCheck] = useState<{
    url: string;
    passed: boolean;
    title: string;
    root_html_len: number;
    visible_text_len: number;
    console_errors: string[];
    page_errors: string[];
    screenshot_path: string | null;
    error: string | null;
  } | null>(null);
  const [newProjectName, setNewProjectName] = useState<string>('');
  const [selectedSessionDetail, setSelectedSessionDetail] = useState<Record<string, unknown> | null>(null);
  const [statusMessage, setStatusMessage] = useState<string>('');
  const [busy, setBusy] = useState<boolean>(false);

  const loadAll = useCallback(async () => {
    try {
      const [projRes, srvRes, sessRes, artRes] = await Promise.all([
        engineClient.listProjects(),
        engineClient.listServers(),
        engineClient.listHarnessSessions(),
        engineClient.listArtifacts(),
      ]);
      setProjects(projRes.projects || []);
      setServers(srvRes || []);
      setSessions(sessRes || []);
      setArtifacts(artRes || []);
      if (!previewUrl && srvRes?.length) {
        setPreviewUrl(srvRes[0].url);
      }
    } catch (err) {
      setStatusMessage(err instanceof Error ? err.message : 'Failed to load runtime state');
    }
  }, [previewUrl]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const handleCreateProject = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newProjectName.trim() || !workspacePath) return;
    setBusy(true);
    setStatusMessage('');
    try {
      const parent = `${workspacePath.replace(/[/\\]+$/, '')}/projects`;
      const res = await engineClient.createProject({
        parent_dir: parent,
        name: newProjectName.trim(),
        template: 'react-ts-tailwind',
      });
      setNewProjectName('');
      onSwitchWorkspace(res.root_path, res.name);
      onRefreshWorkspace();
      setStatusMessage(`Created React+TS+Tailwind project at ${res.root_path}`);
      await loadAll();
    } catch (err) {
      setStatusMessage(err instanceof Error ? err.message : 'Create project failed');
    } finally {
      setBusy(false);
    }
  };

  const handleStartServer = async () => {
    if (!workspacePath) return;
    setBusy(true);
    setStatusMessage('');
    try {
      const res = await engineClient.startServer({ workspace_root: workspacePath, command: 'npm' });
      setPreviewUrl(res.url);
      setStatusMessage(`Dev server ${res.status} at ${res.url}`);
      await loadAll();
    } catch (err) {
      setStatusMessage(err instanceof Error ? err.message : 'Failed starting dev server');
    } finally {
      setBusy(false);
    }
  };

  const handleVerifyBrowser = async () => {
    if (!previewUrl.trim()) return;
    setBusy(true);
    setStatusMessage('');
    try {
      const res = await engineClient.inspectBrowser({
        url: previewUrl.trim(),
        workspace_root: workspacePath,
        screenshot_rel_path: '.forgemind/screenshots/manual-verify.png',
      });
      setBrowserCheck(res);
      setStatusMessage(
        res.passed
          ? `Playwright verified ${res.url} (DOM=${res.root_html_len} chars, 0 errors)`
          : `Verification issues found at ${res.url}`
      );
      await loadAll();
    } catch (err) {
      setStatusMessage(err instanceof Error ? err.message : 'Browser verification failed');
    } finally {
      setBusy(false);
    }
  };

  const handleOpenSession = async (sessionId: string) => {
    try {
      const detail = await engineClient.getHarnessSession(sessionId);
      setSelectedSessionDetail(detail as unknown as Record<string, unknown>);
    } catch (err) {
      setStatusMessage(err instanceof Error ? err.message : 'Failed loading session');
    }
  };

  const handleApproval = async (sessionId: string, approvalId: string, approved: boolean) => {
    setBusy(true);
    try {
      const updated = await engineClient.approveHarnessSession(sessionId, approvalId, approved);
      setSelectedSessionDetail(updated);
      await loadAll();
    } catch (err) {
      setStatusMessage(err instanceof Error ? err.message : 'Approval action failed');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex h-full flex-col space-y-3 overflow-y-auto rounded-[20px] p-3 text-[var(--text-1)]">
      <SectionHeader
        title="Live app preview, projects & artifacts"
        subtitle={`Active workspace: ${workspaceName} (${workspacePath || '/preview'})`}
        maturity="live"
      />

      {statusMessage && (
        <div className="lg-glass-2 rounded-[16px] px-4 py-2 text-xs text-[var(--text-1)]">
          {statusMessage}
        </div>
      )}

      <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
        {/* Project Switcher & Scaffolder */}
        <SurfaceCard glass title="Projects & scaffolding" badge={<span className="text-[11px] text-[var(--text-2)]">SQLite / Postgres</span>}>
          <form onSubmit={handleCreateProject} className="mb-3 flex gap-2">
            <input
              value={newProjectName}
              onChange={(e) => setNewProjectName(e.target.value)}
              placeholder="New project name (e.g. portfolio-site)..."
              className="flex-1 rounded-full border border-[var(--glass-border)] bg-[var(--bg-deep)] px-3.5 py-1.5 text-xs text-[var(--text-1)] placeholder:text-[var(--text-3)] outline-none focus:border-[var(--cobalt-text)]"
            />
            <button
              type="submit"
              disabled={busy || !newProjectName.trim()}
              className="lg-btn-cobalt inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs disabled:opacity-50"
            >
              <FolderPlus className="h-3.5 w-3.5" />
              Scaffold React+TW
            </button>
          </form>

          <div className="space-y-1.5">
            {projects.map((p) => (
              <div
                key={p.id}
                className="flex items-center justify-between rounded-[16px] border border-[var(--glass-border-subtle)] bg-[var(--surface-subtle)] px-3 py-2 text-xs"
              >
                <div className="min-w-0">
                  <div className="font-semibold text-[var(--text-1)]">
                    {p.name}{' '}
                    <span className="ml-1 rounded-full bg-[var(--surface-secondary)] px-2 py-0.5 font-mono text-[10.5px] text-[var(--cobalt-text)]">
                      {p.framework}
                    </span>
                  </div>
                  <div className="truncate font-mono text-[10.5px] text-[var(--text-2)]">{p.root_path}</div>
                </div>
                <button
                  type="button"
                  onClick={async () => {
                    const res = await engineClient.activateProject(p.id);
                    onSwitchWorkspace(res.project.root_path, res.project.name);
                    await loadAll();
                  }}
                  className={`ml-2 shrink-0 rounded-full px-3 py-1 text-[11px] font-medium ${
                    p.is_active
                      ? 'border border-[var(--lime-border)] bg-[var(--lime-soft)] text-[var(--lime)]'
                      : 'lg-btn-secondary'
                  }`}
                >
                  {p.is_active ? 'Active' : 'Activate'}
                </button>
              </div>
            ))}
          </div>
        </SurfaceCard>

        {/* Managed Dev Servers & Playwright Verify */}
        <SurfaceCard glass title="Dev server & Playwright verification" badge={<span className="text-[11px] text-[var(--lime)]">Chromium</span>}>
          <div className="mb-3 flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={handleStartServer}
              className="lg-btn-lime inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs disabled:opacity-50"
            >
              <Play className="h-3.5 w-3.5" />
              Start dev server
            </button>
            <button
              type="button"
              disabled={busy || !previewUrl}
              onClick={handleVerifyBrowser}
              className="lg-btn-cobalt inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs disabled:opacity-50"
            >
              <Camera className="h-3.5 w-3.5" />
              Verify in Chromium
            </button>
            <button
              type="button"
              onClick={loadAll}
              className="lg-btn-secondary inline-flex items-center gap-1.5 px-3 py-1.5 text-xs"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Refresh
            </button>
          </div>

          <div className="mb-2 flex gap-2">
            <input
              value={previewUrl}
              onChange={(e) => setPreviewUrl(e.target.value)}
              placeholder="http://127.0.0.1:5180"
              className="flex-1 rounded-full border border-[var(--glass-border)] bg-[var(--bg-deep)] px-3.5 py-1.5 font-mono text-xs text-[var(--text-1)] outline-none focus:border-[var(--cobalt-text)]"
            />
            {previewUrl && (
              <a
                href={previewUrl}
                target="_blank"
                rel="noreferrer"
                className="lg-btn-secondary inline-flex items-center gap-1.5 px-3 py-1.5 text-xs text-[var(--cobalt-text)]"
              >
                <ExternalLink className="h-3.5 w-3.5" />
                Open
              </a>
            )}
          </div>

          {servers.length > 0 && (
            <div className="mb-2 space-y-1.5">
              {servers.map((s) => (
                <div
                  key={s.server_id}
                  className="flex items-center justify-between rounded-[14px] border border-[var(--glass-border-subtle)] bg-[var(--surface-subtle)] px-3 py-1.5 text-[11px]"
                >
                  <span className="font-mono text-[var(--text-1)]">
                    {s.url} ({s.status})
                  </span>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => setPreviewUrl(s.url)}
                      className="text-[var(--cobalt-text)] hover:underline"
                    >
                      Preview
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        await engineClient.stopServer(s.server_id);
                        await loadAll();
                      }}
                      className="inline-flex items-center gap-0.5 text-[var(--text-2)] hover:text-[var(--text-1)]"
                    >
                      <Square className="h-3 w-3" /> Stop
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}

          {browserCheck && (
            <div className="space-y-1 rounded-[16px] border border-[var(--glass-border-subtle)] bg-[var(--surface-subtle)] p-3 text-xs">
              <div className="flex items-center gap-1.5 font-semibold">
                {browserCheck.passed ? (
                  <CheckCircle2 className="h-4 w-4 text-[var(--lime)]" />
                ) : (
                  <XCircle className="h-4 w-4 text-[var(--cobalt-text)]" />
                )}
                <span>
                  {browserCheck.passed ? 'Render verified' : 'Render failed'} — {browserCheck.title || browserCheck.url}
                </span>
              </div>
              <div className="text-[11px] text-[var(--text-2)]">
                Root DOM: {browserCheck.root_html_len} chars | Visible text: {browserCheck.visible_text_len} chars | Console errors: {browserCheck.console_errors.length}
              </div>
              {browserCheck.error && <div className="text-[var(--lime)]">{browserCheck.error}</div>}
            </div>
          )}
        </SurfaceCard>
      </div>

      {/* Live Preview Iframe */}
      {previewUrl && (
        <div className="lg-glass-2 overflow-hidden rounded-[20px]">
          <div className="flex items-center justify-between border-b border-[var(--glass-border-subtle)] px-4 py-2 text-xs text-[var(--text-2)]">
            <span className="inline-flex items-center gap-1.5">
              <Globe className="h-3.5 w-3.5 text-[var(--cobalt-text)]" />
              Live preview: <span className="font-mono text-[var(--text-1)]">{previewUrl}</span>
            </span>
          </div>
          <iframe
            src={previewUrl}
            title="FORGEMIND Live App Preview"
            className="h-[360px] w-full bg-white"
          />
        </div>
      )}

      {/* Agent Sessions & Artifacts */}
      <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
        <SurfaceCard glass title="Persisted agent sessions" badge={<span className="text-[11px] text-[var(--text-2)]">12-state LangGraph</span>}>
          {sessions.length === 0 ? (
            <div className="text-xs text-[var(--text-3)]">No persisted harness sessions yet.</div>
          ) : (
            <div className="max-h-64 space-y-1.5 overflow-y-auto">
              {sessions.map((s) => (
                <div
                  key={s.id}
                  onClick={() => handleOpenSession(s.id)}
                  className="cursor-pointer rounded-[16px] border border-[var(--glass-border-subtle)] bg-[var(--surface-subtle)] p-2.5 text-xs transition-colors hover:border-[var(--cobalt-border)] hover:bg-[var(--surface-hover)]"
                >
                  <div className="flex items-center justify-between">
                    <span className="font-mono text-[11px] text-[var(--cobalt-text)]">{s.id}</span>
                    <span className="rounded-full bg-[var(--surface-secondary)] px-2 py-0.5 font-mono text-[10.5px] text-[var(--text-1)]">
                      {s.state}
                    </span>
                  </div>
                  <div className="mt-1 truncate text-[var(--text-1)]">{s.goal}</div>
                  {s.error && <div className="mt-1 text-[11px] text-[var(--lime)]">{s.error}</div>}
                </div>
              ))}
            </div>
          )}

          {selectedSessionDetail && (
            <div className="mt-3 space-y-2 rounded-[16px] border border-[var(--glass-border-subtle)] bg-[var(--surface-subtle)] p-3 text-xs">
              <div className="font-semibold text-[var(--text-1)]">Session detail</div>
              {((selectedSessionDetail.approvals as Array<Record<string, unknown>>) || [])
                .filter((a) => a.status === 'pending')
                .map((a) => (
                  <div key={String(a.id)} className="rounded-[14px] border border-[var(--lime-border)] bg-[var(--lime-soft)] p-2.5">
                    <div className="text-[var(--lime)]">{String(a.summary)}</div>
                    <div className="mt-2 flex gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          handleApproval(
                            String((selectedSessionDetail.session as Record<string, unknown>).id),
                            String(a.id),
                            true
                          )
                        }
                        className="lg-btn-cobalt px-3 py-1 text-[11px]"
                      >
                        Approve &amp; execute
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          handleApproval(
                            String((selectedSessionDetail.session as Record<string, unknown>).id),
                            String(a.id),
                            false
                          )
                        }
                        className="lg-btn-secondary px-3 py-1 text-[11px]"
                      >
                        Reject
                      </button>
                    </div>
                  </div>
                ))}
              <div className="text-[11px] text-[var(--text-2)]">
                Steps: {((selectedSessionDetail.steps as unknown[]) || []).length} | Tool calls:{' '}
                {((selectedSessionDetail.tool_executions as unknown[]) || []).length} | Handoffs:{' '}
                {((selectedSessionDetail.handoffs as unknown[]) || []).length}
              </div>
            </div>
          )}
        </SurfaceCard>

        <SurfaceCard glass title="Generated artifacts" badge={<span className="text-[11px] text-[var(--text-2)]">Plans, diffs &amp; PNGs</span>}>
          {artifacts.length === 0 ? (
            <div className="text-xs text-[var(--text-3)]">No artifacts saved yet.</div>
          ) : (
            <div className="max-h-80 space-y-2 overflow-y-auto">
              {artifacts.map((a) => (
                <div key={a.id} className="rounded-[16px] border border-[var(--glass-border-subtle)] bg-[var(--surface-subtle)] p-3 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-[var(--text-1)]">{a.title}</span>
                    <span className="rounded-full bg-[var(--surface-secondary)] px-2 py-0.5 font-mono text-[10.5px] text-[var(--text-2)]">
                      {a.artifact_type}
                    </span>
                  </div>
                  {a.artifact_type === 'screenshot' ? (
                    <img
                      src={engineClient.artifactFileUrl(a.id)}
                      alt={a.title}
                      className="mt-2 max-h-40 rounded-[14px] border border-[var(--glass-border)] object-contain"
                    />
                  ) : (
                    <pre className="mt-2 max-h-28 overflow-auto rounded-[14px] bg-[var(--bg-deep)] p-2.5 font-mono text-[10.5px] text-[var(--text-1)]">
                      {a.content.slice(0, 600)}
                    </pre>
                  )}
                </div>
              ))}
            </div>
          )}
        </SurfaceCard>
      </div>
    </div>
  );
};
