import React, { useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, OctagonAlert, RefreshCw, ShieldCheck } from 'lucide-react';
import type { SecurityAuditReport } from '../../types/forgemind';
import { MaturityBadge, SectionHeader, SurfaceCard } from '../common/StatusBadges';
import { engineClient, type SecurityAuditEntry } from '../../services/engineClient';

interface SecurityGovernanceSectionProps {
  workspacePath: string;
  report: SecurityAuditReport | null;
  loading: boolean;
  onRunAudit: () => void;
  onOpenFile: (path: string) => void;
}

export const SecurityGovernanceSection: React.FC<SecurityGovernanceSectionProps> = ({
  workspacePath,
  report,
  loading,
  onRunAudit,
  onOpenFile,
}) => {
  const [auditEntries, setAuditEntries] = useState<SecurityAuditEntry[]>([]);
  const [emergencyStop, setEmergencyStop] = useState(false);
  const [backendOnline, setBackendOnline] = useState(false);

  const loadGovernance = async () => {
    try {
      const [health, entries] = await Promise.all([
        engineClient.getHealth(),
        engineClient.getSecurityAudit(40),
      ]);
      setEmergencyStop(Boolean(health.emergency_stop));
      setAuditEntries(entries);
      setBackendOnline(true);
    } catch {
      setBackendOnline(false);
    }
  };

  useEffect(() => {
    loadGovernance();
  }, [workspacePath]);

  const toggleEmergencyStop = async () => {
    try {
      const res = await engineClient.triggerEmergencyStop(emergencyStop);
      setEmergencyStop(res.emergency_stop);
      await loadGovernance();
    } catch {
      // ignore if offline
    }
  };

  return (
    <div className="flex h-full flex-col bg-[#1E1F23]">
      <SectionHeader
        title="Security & Governance"
        subtitle="Workspace secret-pattern scanner, RBAC policy enforcement audit ledger & emergency kill-switch."
        maturity={backendOnline ? 'live' : 'hybrid'}
        actions={
          <div className="flex items-center gap-2">
            {backendOnline && (
              <button
                type="button"
                onClick={toggleEmergencyStop}
                className={`inline-flex items-center gap-1.5 rounded border px-3 py-1.5 text-xs font-medium ${
                  emergencyStop
                    ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                    : 'border-rose-500/40 bg-rose-500/15 text-rose-300'
                }`}
              >
                <OctagonAlert className="h-3.5 w-3.5" />
                {emergencyStop ? 'Reset Emergency Stop' : 'Trigger Emergency Stop'}
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                onRunAudit();
                loadGovernance();
              }}
              disabled={loading}
              className="inline-flex items-center gap-1.5 rounded border border-[#2E323B] bg-[#212328] px-3 py-1.5 text-xs font-medium text-[#D4D4D8] hover:border-[#3B82F6] hover:bg-[#2A2D34] disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
              {loading ? 'Auditing...' : 'Run Security Scan'}
            </button>
          </div>
        }
      />

      <div className="flex-1 space-y-4 overflow-y-auto p-5">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <SurfaceCard title="Files Scanned" badge={<MaturityBadge level="live" compact />}>
            <div className="font-mono text-2xl font-bold text-[#F4F4F5]">
              {report?.scannedFiles ?? '—'}
            </div>
            <div className="mt-1 text-xs text-[#8A8F98]">Static regex &amp; hygiene inspection</div>
          </SurfaceCard>

          <SurfaceCard title=".gitignore Coverage" badge={<MaturityBadge level="live" compact />}>
            <div className="font-mono text-lg font-bold text-[#F4F4F5]">
              {report ? (report.hasGitignore ? 'PRESENT' : 'MISSING') : '—'}
            </div>
            <div className="mt-1 text-xs text-[#8A8F98]">
              {report ? `${report.envFiles.length} .env file(s) detected` : 'Pending audit'}
            </div>
          </SurfaceCard>

          <SurfaceCard title="Static Findings" badge={<MaturityBadge level="live" compact />}>
            <div
              className={`font-mono text-2xl font-bold ${
                report && report.findings.length > 0 ? 'text-amber-300' : 'text-emerald-400'
              }`}
            >
              {report ? report.findings.length : '—'}
            </div>
            <div className="mt-1 text-xs text-[#8A8F98]">
              {report ? `Audited ${new Date(report.scannedAt).toLocaleTimeString()}` : 'Not run yet'}
            </div>
          </SurfaceCard>
        </div>

        <SurfaceCard
          title="Secret & Environment Findings"
          badge={<ShieldCheck className="h-4 w-4 text-[#3B82F6]" />}
        >
          {!report ? (
            <div className="py-6 text-center text-xs text-[#6B7280]">
              Click &ldquo;Run Security Scan&rdquo; to inspect the active workspace.
            </div>
          ) : report.findings.length === 0 ? (
            <div className="flex items-center gap-2 rounded border border-emerald-500/30 bg-emerald-500/10 p-3 text-xs text-emerald-300">
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              No hardcoded key patterns or unprotected .env files detected across{' '}
              {report.scannedFiles} scanned files.
            </div>
          ) : (
            <div className="space-y-2">
              {report.findings.map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => onOpenFile(`${workspacePath}/${f.file}`)}
                  className="flex w-full items-start justify-between gap-3 rounded border border-amber-400/25 bg-[#18191C] p-3 text-left transition hover:border-amber-400/60"
                >
                  <div className="flex items-start gap-2.5">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-300" />
                    <div>
                      <div className="text-xs font-semibold text-[#E4E4E7]">{f.category}</div>
                      <div className="mt-0.5 font-mono text-[11px] text-[#93C5FD]">
                        {f.file}:{f.line}
                      </div>
                      <div className="mt-1 text-[11px] text-[#8A8F98]">{f.detail}</div>
                    </div>
                  </div>
                  <span className="rounded bg-amber-400/15 px-2 py-0.5 font-mono text-[10px] font-bold text-amber-300 uppercase">
                    {f.severity}
                  </span>
                </button>
              ))}
            </div>
          )}
        </SurfaceCard>

        <SurfaceCard
          title={`Live Policy & RBAC Audit Trail (${auditEntries.length})`}
          badge={<MaturityBadge level={backendOnline ? 'live' : 'scaffold'} compact />}
        >
          {!backendOnline ? (
            <p className="text-xs text-[#8A8F98]">
              Connect Python Engine to stream live agent RBAC permission grants, denials, and sandbox checks.
            </p>
          ) : auditEntries.length === 0 ? (
            <p className="text-xs text-[#8A8F98]">
              No policy decisions recorded yet in this session. Trigger an Autonomous Agent or Research run to audit tool permissions.
            </p>
          ) : (
            <div className="max-h-64 space-y-1.5 overflow-y-auto">
              {auditEntries.slice(0, 30).map((entry) => (
                <div
                  key={entry.entry_id}
                  className="flex items-center justify-between gap-2 rounded border border-[#25272D] bg-[#18191C] px-2.5 py-1.5 text-[11px]"
                >
                  <div className="min-w-0 truncate">
                    <span className="font-mono text-[#E4E4E7]">{entry.action}</span>{' '}
                    <span className="text-[#8A8F98]">({entry.actor_id} · {entry.role})</span>{' '}
                    <span className="font-mono text-[#6B7280]">{entry.target}</span>
                  </div>
                  <span
                    className={`shrink-0 rounded px-1.5 py-0.5 font-mono text-[10px] uppercase ${
                      entry.allowed
                        ? 'bg-emerald-500/15 text-emerald-300'
                        : 'bg-rose-500/15 text-rose-300'
                    }`}
                  >
                    {entry.allowed ? 'ALLOW' : 'DENY'}
                  </span>
                </div>
              ))}
            </div>
          )}
        </SurfaceCard>
      </div>
    </div>
  );
};
