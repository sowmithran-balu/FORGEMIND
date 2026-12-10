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
    <div className="flex h-full flex-col bg-[#1F1F1F]">
      <SectionHeader
        title="Agent Command Center"
        subtitle={`LangGraph Multi-Agent Orchestrator & 8 Specialist Roles for ${workspaceName}.`}
        maturity="live"
        actions={
          <button
            type="button"
            onClick={probeEngine}
            className="inline-flex items-center gap-1.5 rounded border border-[#2B2B2B] bg-[#202022] px-3 py-1.5 text-xs text-[#CCCCCC] hover:bg-[#2A2D2E]"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Check Engine
          </button>
        }
      />

      <div className="flex-1 overflow-y-auto p-5 space-y-4">
        {/* Live Engine Connection Status */}
        <SurfaceCard title="Python + LangGraph Orchestrator Status">
          {health ? (
            <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
              <div className="space-y-1">
                <div className="flex items-center gap-2 text-emerald-400">
                  <CheckCircle2 className="h-4 w-4" />
                  <span>Connected to FastAPI + LangGraph Engine (127.0.0.1:8787)</span>
                </div>
                <div className="text-[#8A8F98]">
                  DB Backend: <span className="font-mono text-[#CCCCCC]">{health.database.backend}</span> ·
                  Providers configured:{' '}
                  <span className="font-mono text-[#CCCCCC]">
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
                className="rounded border border-rose-500/40 bg-rose-950/30 px-3 py-1.5 text-xs text-rose-300 hover:bg-rose-900/40"
              >
                {health.emergency_stop ? 'Reset Emergency Stop' : 'Emergency Stop'}
              </button>
            </div>
          ) : (
            <div className="flex items-start gap-2.5 text-xs text-[#B4B8C0]">
              <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-300" />
              <div>
                <div className="font-medium text-[#E4E4E7]">
                  Python LangGraph Engine Offline ({healthError || 'unreachable'})
                </div>
                <div className="mt-1 text-[#8A8F98]">
                  Start the backend with <code className="font-mono">npm run engine</code> (or{' '}
                  <code className="font-mono">backend\.venv\Scripts\uvicorn.exe forgemind_engine.api:app --port 8787</code>
                  ) to execute real LangGraph bug-fix runs. No execution is simulated offline.
                </div>
              </div>
            </div>
          )}
        </SurfaceCard>

        {/* 8 Specialist Agents */}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {SPECIALIST_AGENTS.map((a) => (
            <SurfaceCard key={a.id} title={a.name}>
              <div className="flex items-center gap-2 text-xs text-[#8A8F98]">
                <Bot className="h-3.5 w-3.5 text-[#3B82F6]" />
                <span className="font-mono text-[11px] text-[#CCCCCC]">{a.scope}</span>
              </div>
            </SurfaceCard>
          ))}
        </div>

        {/* End-to-End Bug-Fix Workflow Runner */}
        <SurfaceCard title="End-to-End Bug-Fix Workflow (LangGraph)">
          <form onSubmit={handleStartBugFix} className="space-y-3 text-xs">
            <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
              <div className="md:col-span-2">
                <label className="mb-1 block text-[#8A8F98]">Bug Description</label>
                <input
                  value={bugDescription}
                  onChange={(e) => setBugDescription(e.target.value)}
                  placeholder="Describe the failing behavior & expected invariant..."
                  className="w-full rounded border border-[#2E323B] bg-[#141518] px-2.5 py-1.5 text-[#E4E4E7] outline-none focus:border-[#3B82F6]"
                />
              </div>
              <div>
                <label className="mb-1 block text-[#8A8F98]">Target File (relative)</label>
                <input
                  value={targetFile}
                  onChange={(e) => setTargetFile(e.target.value)}
                  placeholder="e.g., src/calc.py"
                  className="w-full rounded border border-[#2E323B] bg-[#141518] px-2.5 py-1.5 text-[#E4E4E7] outline-none focus:border-[#3B82F6]"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <select
                  value={provider}
                  onChange={(e) => setProvider(e.target.value)}
                  className="rounded border border-[#2E323B] bg-[#141518] px-2 py-1 text-[#D4D4D8]"
                >
                  <option value="openai">Provider: OpenAI</option>
                  <option value="anthropic">Provider: Anthropic</option>
                  <option value="gemini">Provider: Gemini</option>
                  <option value="openai_compatible">Provider: Local OpenAI-Compatible</option>
                </select>
                <input
                  value={model}
                  onChange={(e) => setModel(e.target.value)}
                  className="w-40 rounded border border-[#2E323B] bg-[#141518] px-2 py-1 font-mono text-[#D4D4D8]"
                />
              </div>
              <button
                type="submit"
                disabled={running || !bugDescription.trim() || !health}
                className="inline-flex items-center gap-1.5 rounded bg-[#2563EB] px-3 py-1.5 text-xs text-white hover:bg-[#1D4ED8] disabled:opacity-40"
              >
                <Play className="h-3.5 w-3.5" />
                {running ? 'Running LangGraph...' : 'Start Bug-Fix Workflow'}
              </button>
            </div>
          </form>

          {runResult && (
            <div className="mt-4 rounded border border-[#2A2D34] bg-[#141518] p-3 text-xs">
              <div className="flex items-center justify-between">
                <span className="flex items-center gap-1.5 font-semibold text-[#E4E4E7]">
                  {runResult.status === 'completed' ? (
                    <CheckCircle2 className="h-4 w-4 text-emerald-400" />
                  ) : (
                    <XCircle className="h-4 w-4 text-amber-300" />
                  )}
                  Run Status: {String(runResult.status)}
                </span>
                {runResult.status === 'awaiting_approval' && typeof runResult.run_id === 'string' && (
                  <button
                    type="button"
                    onClick={async () => {
                      const updated = await engineClient.approveRun(String(runResult.run_id));
                      setRunResult(updated);
                    }}
                    className="rounded bg-[#2563EB] px-2.5 py-1 text-white hover:bg-[#1D4ED8]"
                  >
                    Approve &amp; Run Truth Verifier
                  </button>
                )}
              </div>
              {Boolean(runResult.error) && (
                <div className="mt-1.5 font-mono text-[11px] text-rose-300">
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
