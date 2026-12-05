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
    <div className="flex h-full flex-col overflow-y-auto bg-[#1F1F1F] p-5 text-[#CCCCCC]">
      <SectionHeader
        title="Live App Preview, Projects & Artifacts"
        subtitle={`Active workspace: ${workspaceName} (${workspacePath || '/preview'})`}
        maturity="live"
      />

      {statusMessage && (
        <div className="mt-3 rounded border border-[#2E323B] bg-[#16171A] px-3 py-2 text-xs text-[#E4E4E7]">
          {statusMessage}
        </div>
      )}

      <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-2">
        {/* Project Switcher & Scaffolder */}
        <SurfaceCard title="Projects & Scaffolding" badge={<span className="text-[10px] text-[#8A8F98]">SQLite / Postgres</span>}>
          <form onSubmit={handleCreateProject} className="mb-3 flex gap-2">
            <input
              value={newProjectName}
              onChange={(e) => setNewProjectName(e.target.value)}
              placeholder="New project name (e.g. portfolio-site)..."
              className="flex-1 rounded border border-[#2E323B] bg-[#141518] px-2.5 py-1.5 text-xs text-[#E4E4E7] outline-none focus:border-[#3B82F6]"
            />
            <button
              type="submit"
              disabled={busy || !newProjectName.trim()}
              className="inline-flex items-center gap-1 rounded bg-[#2563EB] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#1D4ED8] disabled:opacity-50"
            >
              <FolderPlus className="h-3.5 w-3.5" />
              Scaffold React+TW
            </button>
          </form>

          <div className="space-y-1.5">
            {projects.map((p) => (
              <div
                key={p.id}
                className="flex items-center justify-between rounded border border-[#2A2D34] bg-[#16171A] px-2.5 py-1.5 text-xs"
              >
                <div className="min-w-0">
                  <div className="font-medium text-[#E4E4E7]">
                    {p.name}{' '}
                    <span className="ml-1 rounded bg-[#25272D] px-1.5 py-0.5 font-mono text-[10px] text-[#9CA3AF]">
                      {p.framework}
                    </span>
                  </div>
                  <div className="truncate font-mono text-[10.5px] text-[#8A8F98]">{p.root_path}</div>
                </div>
                <button
                  type="button"
                  onClick={async () => {
                    const res = await engineClient.activateProject(p.id);
                    onSwitchWorkspace(res.project.root_path, res.project.name);
                    await loadAll();
                  }}
                  className={`ml-2 shrink-0 rounded px-2 py-1 text-[11px] ${
                    p.is_active
                      ? 'bg-emerald-950/60 text-emerald-300 border border-emerald-700/40'
                      : 'border border-[#2E323B] text-[#D4D4D8] hover:bg-[#23252C]'
                  }`}
                >
                  {p.is_active ? 'Active' : 'Activate'}
                </button>
              </div>
            ))}
          </div>
        </SurfaceCard>

        {/* Managed Dev Servers & Playwright Verify */}
        <SurfaceCard title="Dev Server & Playwright Verification" badge={<span className="text-[10px] text-emerald-400">Chromium</span>}>
          <div className="flex flex-wrap items-center gap-2 mb-3">
            <button
              type="button"
              disabled={busy}
              onClick={handleStartServer}
              className="inline-flex items-center gap-1 rounded bg-emerald-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-emerald-600 disabled:opacity-50"
            >
              <Play className="h-3.5 w-3.5" />
              Start Dev Server
            </button>
            <button
              type="button"
              disabled={busy || !previewUrl}
              onClick={handleVerifyBrowser}
              className="inline-flex items-center gap-1 rounded border border-[#2E323B] bg-[#18191C] px-3 py-1.5 text-xs text-[#E4E4E7] hover:bg-[#23252C] disabled:opacity-50"
            >
              <Camera className="h-3.5 w-3.5" />
              Verify in Chromium
            </button>
            <button
              type="button"
              onClick={loadAll}
              className="inline-flex items-center gap-1 rounded border border-[#2E323B] px-2.5 py-1.5 text-xs text-[#9CA3AF] hover:text-white"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Refresh
            </button>
          </div>

          <div className="flex gap-2 mb-2">
            <input
              value={previewUrl}
              onChange={(e) => setPreviewUrl(e.target.value)}
              placeholder="http://127.0.0.1:5180"
              className="flex-1 rounded border border-[#2E323B] bg-[#141518] px-2.5 py-1 font-mono text-xs text-[#E4E4E7] outline-none"
            />
            {previewUrl && (
              <a
                href={previewUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 rounded border border-[#2E323B] px-2.5 py-1 text-xs text-[#3B82F6] hover:bg-[#23252C]"
              >
                <ExternalLink className="h-3.5 w-3.5" />
                Open
              </a>
            )}
          </div>

          {servers.length > 0 && (
            <div className="space-y-1 mb-2">
              {servers.map((s) => (
                <div
                  key={s.server_id}
                  className="flex items-center justify-between rounded border border-[#2A2D34] bg-[#141518] px-2.5 py-1 text-[11px]"
                >
                  <span className="font-mono text-[#D4D4D8]">
                    {s.url} ({s.status})
                  </span>
                  <div className="flex gap-1.5">
                    <button
                      type="button"
                      onClick={() => setPreviewUrl(s.url)}
                      className="text-[#3B82F6] hover:underline"
                    >
                      Preview
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        await engineClient.stopServer(s.server_id);
                        await loadAll();
                      }}
                      className="inline-flex items-center gap-0.5 text-rose-400 hover:underline"
                    >
                      <Square className="h-3 w-3" /> Stop
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}

          {browserCheck && (
            <div className="rounded border border-[#2A2D34] bg-[#141518] p-2.5 text-xs space-y-1">
              <div className="flex items-center gap-1.5 font-medium">
                {browserCheck.passed ? (
                  <CheckCircle2 className="h-4 w-4 text-emerald-400" />
                ) : (
                  <XCircle className="h-4 w-4 text-rose-400" />
                )}
                <span>
                  {browserCheck.passed ? 'Render Verified' : 'Render Failed'} — {browserCheck.title || browserCheck.url}
                </span>
              </div>
              <div className="text-[11px] text-[#8A8F98]">
                Root DOM: {browserCheck.root_html_len} chars | Visible text: {browserCheck.visible_text_len} chars | Console errors: {browserCheck.console_errors.length}
              </div>
              {browserCheck.error && <div className="text-rose-300">{browserCheck.error}</div>}
            </div>
          )}
        </SurfaceCard>
      </div>

      {/* Live Preview Iframe */}
      {previewUrl && (
        <div className="mt-4 overflow-hidden rounded border border-[#2B2B2B] bg-[#111215]">
          <div className="flex items-center justify-between border-b border-[#2B2B2B] px-3 py-1.5 text-xs text-[#9CA3AF]">
            <span className="inline-flex items-center gap-1.5">
              <Globe className="h-3.5 w-3.5 text-[#3B82F6]" />
              Live Preview: <span className="font-mono text-[#E4E4E7]">{previewUrl}</span>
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
      <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-2">
        <SurfaceCard title="Persisted Agent Sessions" badge={<span className="text-[10px] text-[#8A8F98]">12-State LangGraph</span>}>
          {sessions.length === 0 ? (
            <div className="text-xs text-[#8A8F98]">No persisted harness sessions yet.</div>
          ) : (
            <div className="space-y-1.5 max-h-64 overflow-y-auto">
              {sessions.map((s) => (
                <div
                  key={s.id}
                  onClick={() => handleOpenSession(s.id)}
                  className="cursor-pointer rounded border border-[#2A2D34] bg-[#16171A] p-2 text-xs hover:border-[#3B82F6]"
                >
                  <div className="flex items-center justify-between">
                    <span className="font-mono text-[11px] text-[#3B82F6]">{s.id}</span>
                    <span className="rounded bg-[#25272D] px-1.5 py-0.5 font-mono text-[10px] text-[#E4E4E7]">
                      {s.state}
                    </span>
                  </div>
                  <div className="mt-1 truncate text-[#E4E4E7]">{s.goal}</div>
                  {s.error && <div className="mt-1 text-[11px] text-rose-300">{s.error}</div>}
                </div>
              ))}
            </div>
          )}

          {selectedSessionDetail && (
            <div className="mt-3 rounded border border-[#2E323B] bg-[#141518] p-2.5 text-xs space-y-2">
              <div className="font-medium text-[#E4E4E7]">Session Detail</div>
              {((selectedSessionDetail.approvals as Array<Record<string, unknown>>) || [])
                .filter((a) => a.status === 'pending')
                .map((a) => (
                  <div key={String(a.id)} className="rounded border border-amber-700/40 bg-amber-950/30 p-2">
                    <div className="text-amber-200">{String(a.summary)}</div>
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
                        className="rounded bg-emerald-700 px-2.5 py-1 text-[11px] text-white"
                      >
                        Approve & Execute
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
                        className="rounded bg-rose-800 px-2.5 py-1 text-[11px] text-white"
                      >
                        Reject
                      </button>
                    </div>
                  </div>
                ))}
              <div className="text-[11px] text-[#9CA3AF]">
                Steps: {((selectedSessionDetail.steps as unknown[]) || []).length} | Tool calls:{' '}
                {((selectedSessionDetail.tool_executions as unknown[]) || []).length} | Handoffs:{' '}
                {((selectedSessionDetail.handoffs as unknown[]) || []).length}
              </div>
            </div>
          )}
        </SurfaceCard>

        <SurfaceCard title="Generated Artifacts" badge={<span className="text-[10px] text-[#8A8F98]">Plans, Diffs & PNGs</span>}>
          {artifacts.length === 0 ? (
            <div className="text-xs text-[#8A8F98]">No artifacts saved yet.</div>
          ) : (
            <div className="space-y-2 max-h-80 overflow-y-auto">
              {artifacts.map((a) => (
                <div key={a.id} className="rounded border border-[#2A2D34] bg-[#16171A] p-2.5 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="font-medium text-[#E4E4E7]">{a.title}</span>
                    <span className="rounded bg-[#25272D] px-1.5 py-0.5 font-mono text-[10px] text-[#9CA3AF]">
                      {a.artifact_type}
                    </span>
                  </div>
                  {a.artifact_type === 'screenshot' ? (
                    <img
                      src={engineClient.artifactFileUrl(a.id)}
                      alt={a.title}
                      className="mt-2 max-h-40 rounded border border-[#2B2B2B] object-contain"
                    />
                  ) : (
                    <pre className="mt-1.5 max-h-28 overflow-auto rounded bg-[#111215] p-2 font-mono text-[10.5px] text-[#B4B9C3]">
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
