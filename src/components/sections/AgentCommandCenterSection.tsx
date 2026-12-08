import React, { useEffect, useState } from 'react';
import { Bot, CheckCircle2, Play, RefreshCw, ShieldAlert, XCircle } from 'lucide-react';
import { engineClient, type EngineHealth } from '../../services/engineClient';
import { SectionHeader, SurfaceCard } from '../common/StatusBadges';

const SPECIALIST_AGENTS = [
  { id: 'architect', name: 'Architect / Planner', scope: 'read' },
  { id: 'researcher', name: 'Researcher', scope: 'read, network (allowlisted)' },
  { id: 'developer', name: 'Developer', scope: 'read, write (sandbox)' },
  { id: 'debugger', name: 'Debugger', scope: 'read, execute' },
  { id: 'tester', name: 'Tester', scope: 'read, write, execute' },
  { id: 'security_reviewer', name: 'Security Reviewer', scope: 'read' },
  { id: 'critic', name: 'Critic / Discriminator', scope: 'read (independent)' },
  { id: 'verifier', name: 'Verifier', scope: 'read, execute (Truth Engine)' },
];

export const AgentCommandCenterSection: React.FC<{ workspaceName: string; workspacePath?: string }> = ({
  workspaceName,
  workspacePath = '',
}) => {
  const [health, setHealth] = useState<EngineHealth | null>(null);
  const [healthError, setHealthError] = useState<string | null>(null);
  const [bugDescription, setBugDescription] = useState('');
  const [targetFile, setTargetFile] = useState('');
  const [provider, setProvider] = useState('gemini');
  const [model, setModel] = useState('gemini-3-flash-preview');
  const [runResult, setRunResult] = useState<Record<string, unknown> | null>(null);
  const [running, setRunning] = useState(false);

  const probeEngine = async () => {
    setHealthError(null);
    try {
      const h = await engineClient.getHealth();
      setHealth(h);
    } catch (err) {
      setHealth(null);
      setHealthError(
        err instanceof Error
          ? err.message
          : 'Python LangGraph Engine not running at http://127.0.0.1:8787'
      );
    }
  };

  useEffect(() => {
    probeEngine();
  }, []);

  const handleStartBugFix = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!bugDescription.trim()) return;
    setRunning(true);
    setRunResult(null);
    try {
      const res = await engineClient.startBugFixRun({
        project_id: (workspaceName || 'forgemind').toLowerCase(),
        workspace_root: workspacePath || '.',
        bug_description: bugDescription.trim(),
        target_files: targetFile.trim() ? [targetFile.trim()] : [],
        provider,
        model,
        require_human_approval: true,
        verify_command: 'npm',
        verify_args: ['test'],
      });
      setRunResult(res);
    } catch (err) {
      setRunResult({
        status: 'failed',
        error: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setRunning(false);
    }
  };

  return (
    <div className="flex h-full flex-col overflow-hidden rounded-[20px]">
      <SectionHeader
        title="Agent command center"
        subtitle={`LangGraph multi-agent orchestrator & 8 specialist roles for ${workspaceName}.`}
        maturity="live"
        actions={
          <button
            type="button"
            onClick={probeEngine}
            className="lg-btn-secondary inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Check engine
          </button>
        }
      />

      <div className="flex-1 space-y-3 overflow-y-auto p-3">
        {/* Live Engine Connection Status */}
        <SurfaceCard glass title="Python + LangGraph orchestrator status">
          {health ? (
            <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
              <div className="space-y-1">
                <div className="flex items-center gap-2 text-[var(--lime)]">
                  <CheckCircle2 className="h-4 w-4" />
                  <span>Connected to FastAPI + LangGraph engine (127.0.0.1:8787)</span>
                </div>
                <div className="text-[var(--text-2)]">
                  DB backend: <span className="font-mono text-[var(--text-1)]">{health.database.backend}</span> ·
                  Providers configured:{' '}
                  <span className="font-mono text-[var(--text-1)]">
                    {Object.entries(health.model_providers)
                      .filter(([, ok]) => ok)
                      .map(([k]) => k)
                      .join(', ') || 'None (set OPENAI_API_KEY / ANTHROPIC_API_KEY / GEMINI_API_KEY)'}
                  </span>
                </div>
              </div>
              <button
                type="button"
                onClick={() => engineClient.triggerEmergencyStop(!health.emergency_stop).then(probeEngine)}
                className="lg-btn-secondary px-3.5 py-1.5 text-xs"
              >
                {health.emergency_stop ? 'Reset emergency stop' : 'Emergency stop'}
              </button>
            </div>
          ) : (
            <div className="flex items-start gap-2.5 text-xs text-[var(--text-2)]">
              <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-[var(--lime)]" />
              <div>
                <div className="font-semibold text-[var(--text-1)]">
                  Python LangGraph engine offline ({healthError || 'unreachable'})
                </div>
                <div className="mt-1 text-[var(--text-2)]">
                  Start the backend with <code className="font-mono text-[var(--cobalt-text)]">npm run engine</code> (or{' '}
                  <code className="font-mono text-[var(--cobalt-text)]">backend\.venv\Scripts\uvicorn.exe forgemind_engine.api:app --port 8787</code>
                  ) to execute real LangGraph bug-fix runs. No execution is simulated offline.
                </div>
              </div>
            </div>
          )}
        </SurfaceCard>

        {/* 8 Specialist Agents */}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {SPECIALIST_AGENTS.map((a) => (
            <SurfaceCard glass key={a.id} title={a.name}>
              <div className="flex items-center gap-2 text-xs text-[var(--text-2)]">
                <Bot className="h-3.5 w-3.5 text-[var(--cobalt-text)]" />
                <span className="font-mono text-[11px] text-[var(--text-1)]">{a.scope}</span>
              </div>
            </SurfaceCard>
          ))}
        </div>

        {/* End-to-End Bug-Fix Workflow Runner */}
        <SurfaceCard glass title="End-to-end bug-fix workflow (LangGraph)">
          <form onSubmit={handleStartBugFix} className="space-y-3 text-xs">
            <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
              <div className="md:col-span-2">
                <label className="lg-section-label mb-1 block">Bug description</label>
                <input
                  value={bugDescription}
                  onChange={(e) => setBugDescription(e.target.value)}
                  placeholder="Describe the failing behavior & expected invariant..."
                  className="w-full rounded-full border border-[var(--glass-border)] bg-[var(--bg-deep)] px-3.5 py-2 text-[var(--text-1)] placeholder:text-[var(--text-3)] outline-none focus:border-[var(--cobalt-text)]"
                />
              </div>
              <div>
                <label className="lg-section-label mb-1 block">Target file (relative)</label>
                <input
                  value={targetFile}
                  onChange={(e) => setTargetFile(e.target.value)}
                  placeholder="e.g., src/calc.py"
                  className="w-full rounded-full border border-[var(--glass-border)] bg-[var(--bg-deep)] px-3.5 py-2 text-[var(--text-1)] placeholder:text-[var(--text-3)] outline-none focus:border-[var(--cobalt-text)]"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <select
                  value={provider}
                  onChange={(e) => setProvider(e.target.value)}
                  className="rounded-full border border-[var(--glass-border)] bg-[var(--bg-deep)] px-3 py-1.5 text-[var(--text-1)] outline-none"
                >
                  <option value="openai">Provider: OpenAI</option>
                  <option value="anthropic">Provider: Anthropic</option>
                  <option value="gemini">Provider: Gemini</option>
                  <option value="openai_compatible">Provider: Local OpenAI-Compatible</option>
                </select>
                <input
                  value={model}
                  onChange={(e) => setModel(e.target.value)}
                  className="w-40 rounded-full border border-[var(--glass-border)] bg-[var(--bg-deep)] px-3 py-1.5 font-mono text-[var(--text-1)] outline-none focus:border-[var(--cobalt-text)]"
                />
              </div>
              <button
                type="submit"
                disabled={running || !bugDescription.trim() || !health}
                className="lg-btn-cobalt inline-flex items-center gap-1.5 px-4 py-1.5 text-xs disabled:opacity-40"
              >
                <Play className="h-3.5 w-3.5" />
                {running ? 'Running LangGraph...' : 'Start bug-fix workflow'}
              </button>
            </div>
          </form>

          {runResult && (
            <div className="mt-4 rounded-[16px] border border-[var(--glass-border-subtle)] bg-[var(--surface-subtle)] p-3.5 text-xs">
              <div className="flex items-center justify-between">
                <span className="flex items-center gap-1.5 font-semibold text-[var(--text-1)]">
                  {runResult.status === 'completed' ? (
                    <CheckCircle2 className="h-4 w-4 text-[var(--lime)]" />
                  ) : (
                    <XCircle className="h-4 w-4 text-[var(--cobalt-text)]" />
                  )}
                  Run status: {String(runResult.status)}
                </span>
                {runResult.status === 'awaiting_approval' && typeof runResult.run_id === 'string' && (
                  <button
                    type="button"
                    onClick={async () => {
                      const updated = await engineClient.approveRun(String(runResult.run_id));
                      setRunResult(updated);
                    }}
                    className="lg-btn-cobalt px-3 py-1 text-xs"
                  >
                    Approve &amp; run truth verifier
                  </button>
                )}
              </div>
              {Boolean(runResult.error) && (
                <div className="mt-2 font-mono text-[11px] text-[var(--lime)]">
                  {String(runResult.error)}
                </div>
              )}
            </div>
          )}
        </SurfaceCard>
      </div>
    </div>
  );
};
