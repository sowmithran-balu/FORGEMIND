import React, { useState } from 'react';
import { CheckCircle2, Play, ShieldCheck, XCircle, Clock } from 'lucide-react';
import type { TruthCheckResult, WorkspaceIntelligence } from '../../types/forgemind';
import { getBridge } from '../../services/desktopBridge';
import { MaturityBadge, SectionHeader, SurfaceCard } from '../common/StatusBadges';

interface TruthEngineSectionProps {
  workspacePath: string;
  intelligence: WorkspaceIntelligence | null;
  isDesktop: boolean;
  results: TruthCheckResult[];
  onRecordResult: (result: TruthCheckResult) => void;
  onLog: (msg: string) => void;
}

interface CheckSpec {
  id: string;
  label: string;
  command: string;
  args: string[];
  description: string;
}

export const TruthEngineSection: React.FC<TruthEngineSectionProps> = ({
  workspacePath,
  intelligence,
  isDesktop: _isDesktop,
  results,
  onRecordResult,
  onLog,
}) => {
  const [runningId, setRunningId] = useState<string | null>(null);
  const bridge = getBridge();

  const availableChecks: CheckSpec[] = [
    {
      id: 'git-status',
      label: 'Git Working Tree Check',
      command: 'git',
      args: ['status', '-sb'],
      description: 'Verify current branch and uncommitted working tree deltas.',
    },
    {
      id: 'tsc-check',
      label: 'TypeScript Typecheck',
      command: 'npx',
      args: ['tsc', '--noEmit'],
      description: 'Run strict TypeScript compiler diagnostics across workspace.',
    },
    ...(intelligence?.packageManifest?.scripts.build
      ? [
        {
          id: 'npm-build',
          label: 'Production Build Verification',
          command: 'npm',
          args: ['run', 'build'],
          description: 'Execute workspace package.json build script.',
        },
      ]
      : []),
    ...(intelligence?.packageManifest?.scripts.test
      ? [
        {
          id: 'npm-test',
          label: 'Test Suite Execution',
          command: 'npm',
          args: ['test'],
          description: 'Execute workspace automated tests.',
        },
      ]
      : []),
  ];

  const runCheck = async (spec: CheckSpec) => {
    setRunningId(spec.id);
    onLog(`[Truth Engine] Running: ${spec.command} ${spec.args.join(' ')}`);
    try {
      const res = await bridge.workspace.runCheck(workspacePath, spec.command, spec.args);
      const record: TruthCheckResult = {
        id: `${spec.id}-${Date.now()}`,
        label: spec.label,
        command: spec.command,
        args: spec.args,
        ok: res.ok,
        exitCode: res.exitCode,
        durationMs: res.durationMs,
        stdout: res.stdout,
        stderr: res.stderr,
        ranAt: new Date().toLocaleTimeString(),
      };
      onRecordResult(record);
      onLog(
        `[Truth Engine] ${spec.label}: ${res.ok ? 'PASSED' : 'FAILED'} (exit ${res.exitCode}, ${res.durationMs}ms)`
      );
    } finally {
      setRunningId(null);
    }
  };

  return (
    <div className="flex h-full flex-col bg-[#1F1F1F]">
      <SectionHeader
        title="Engineering Truth Engine"
        subtitle="Execute real deterministic workspace checks with exit-code & output receipts."
        maturity="live"
      />

      <div className="flex-1 overflow-y-auto p-5 space-y-4">
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          {availableChecks.map((spec) => {
            const isRunning = runningId === spec.id;
            return (
              <SurfaceCard
                key={spec.id}
                title={spec.label}
                badge={<MaturityBadge level="live" compact />}
              >
                <p className="text-xs text-[#868686]">{spec.description}</p>
                <div className="mt-3 flex items-center justify-between gap-2">
                  <code className="rounded bg-[#141416] px-2 py-1 font-mono text-[11px] text-[#CCCCCC]">
                    {spec.command} {spec.args.join(' ')}
                  </code>
                  <button
                    type="button"
                    disabled={Boolean(runningId)}
                    onClick={() => runCheck(spec)}
                    className="inline-flex items-center gap-1.5 rounded border border-[#2B2B2B] bg-[#202022] px-3 py-1.5 text-xs font-medium text-[#CCCCCC] hover:border-[#0078D4] hover:bg-[#2A2D2E] disabled:opacity-45"
                  >
                    <Play className="h-3 w-3 text-[#89D185]" />
                    {isRunning ? 'Running...' : 'Verify'}
                  </button>
                </div>
              </SurfaceCard>
            );
          })}
        </div>

        {/* Verification Receipts */}
        <SurfaceCard
          title={`Verification Receipts (${results.length})`}
          badge={<ShieldCheck className="h-4 w-4 text-emerald-400" />}
        >
          {results.length === 0 ? (
            <div className="py-6 text-center text-xs text-[#6E7681]">
              Run any verification check above to generate an immutable execution receipt.
            </div>
          ) : (
            <div className="space-y-3">
              {results.map((r) => (
                <div
                  key={r.id}
                  className="rounded border border-[#2B2B2B] bg-[#141416] p-3 text-xs"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      {r.ok ? (
                        <CheckCircle2 className="h-4 w-4 text-emerald-400" />
                      ) : (
                        <XCircle className="h-4 w-4 text-rose-400" />
                      )}
                      <span className="font-semibold text-[#E5E5E5]">{r.label}</span>
                      <code className="font-mono text-[10px] text-[#868686]">
                        {r.command} {r.args.join(' ')}
                      </code>
                    </div>
                    <div className="flex items-center gap-3 font-mono text-[10px] text-[#868686]">
                      <span className="flex items-center gap-1">
                        <Clock className="h-3 w-3" />
                        {r.durationMs}ms
                      </span>
                      <span className={r.ok ? 'text-emerald-400' : 'text-rose-400'}>
                        exit {r.exitCode}
                      </span>
                      <span>{r.ranAt}</span>
                    </div>
                  </div>
                  {(r.stdout || r.stderr) && (
                    <pre className="mt-2 max-h-48 overflow-auto rounded border border-[#2B2B2B] bg-[#181818] p-2.5 font-mono text-[11px] text-[#CCCCCC]">
                      {[r.stdout, r.stderr].filter(Boolean).join('\n')}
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
