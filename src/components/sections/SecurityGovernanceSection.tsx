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
    <div className="flex h-full flex-col overflow-hidden rounded-[20px]">
      <SectionHeader
        title="Security & governance"
        subtitle="Workspace secret-pattern scanner, RBAC policy enforcement audit ledger & emergency kill-switch."
        maturity={backendOnline ? 'live' : 'hybrid'}
        actions={
          <div className="flex items-center gap-2">
            {backendOnline && (
              <button
                type="button"
                onClick={toggleEmergencyStop}
                className={`inline-flex items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-xs font-medium ${
                  emergencyStop
                    ? 'border-[var(--lime-border)] bg-[var(--lime-soft)] text-[var(--lime)]'
                    : 'border-[var(--glass-border)] bg-[var(--surface-secondary)] text-[var(--text-1)] hover:bg-[var(--surface-hover)]'
                }`}
              >
                <OctagonAlert className="h-3.5 w-3.5" />
                {emergencyStop ? 'Reset emergency stop' : 'Trigger emergency stop'}
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                onRunAudit();
                loadGovernance();
              }}
              disabled={loading}
              className="lg-btn-cobalt inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
              {loading ? 'Auditing...' : 'Run security scan'}
            </button>
          </div>
        }
      />

      <div className="flex-1 space-y-3 overflow-y-auto p-3">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <SurfaceCard glass title="Files scanned" badge={<MaturityBadge level="live" compact />}>
            <div className="lg-stat-number font-mono text-[var(--text-1)]">
              {report?.scannedFiles ?? '—'}
            </div>
            <div className="mt-1.5 text-xs text-[var(--text-2)]">Static regex &amp; hygiene inspection</div>
          </SurfaceCard>

          <SurfaceCard glass title=".gitignore coverage" badge={<MaturityBadge level="live" compact />}>
            <div className="lg-stat-number font-mono text-[var(--cobalt-text)]">
              {report ? (report.hasGitignore ? 'Present' : 'Missing') : '—'}
            </div>
            <div className="mt-1.5 text-xs text-[var(--text-2)]">
              {report ? `${report.envFiles.length} .env file(s) detected` : 'Pending audit'}
            </div>
          </SurfaceCard>

          <SurfaceCard glass title="Static findings" badge={<MaturityBadge level="live" compact />}>
            <div
              className={`lg-stat-number font-mono ${
                report && report.findings.length > 0 ? 'text-[var(--cobalt-text)]' : 'text-[var(--lime)]'
              }`}
            >
              {report ? report.findings.length : '—'}
            </div>
            <div className="mt-1.5 text-xs text-[var(--text-2)]">
              {report ? `Audited ${new Date(report.scannedAt).toLocaleTimeString()}` : 'Not run yet'}
            </div>
          </SurfaceCard>
        </div>

        <SurfaceCard
          glass
          title="Secret & environment findings"
          badge={<ShieldCheck className="h-4 w-4 text-[var(--cobalt-text)]" />}
        >
          {!report ? (
            <div className="py-6 text-center text-xs text-[var(--text-3)]">
              Click &ldquo;Run security scan&rdquo; to inspect the active workspace.
            </div>
          ) : report.findings.length === 0 ? (
            <div className="flex items-center gap-2 rounded-[16px] border border-[var(--lime-border)] bg-[var(--lime-soft)] p-3 text-xs text-[var(--lime)]">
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
                  className="flex w-full items-start justify-between gap-3 rounded-[16px] border border-[var(--glass-border-subtle)] bg-[var(--surface-subtle)] p-3.5 text-left transition hover:border-[var(--cobalt-border)] hover:bg-[var(--surface-hover)]"
                >
                  <div className="flex items-start gap-2.5">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[var(--cobalt-text)]" />
                    <div>
                      <div className="text-xs font-semibold text-[var(--text-1)]">{f.category}</div>
                      <div className="mt-0.5 font-mono text-[11px] text-[var(--cobalt-text)]">
                        {f.file}:{f.line}
                      </div>
                      <div className="mt-1 text-[11.5px] text-[var(--text-2)]">{f.detail}</div>
                    </div>
                  </div>
                  <span className="rounded-full border border-[var(--cobalt-border)] bg-[var(--cobalt-soft)] px-2.5 py-0.5 font-mono text-[10.5px] font-semibold text-[var(--cobalt-text)]">
                    {f.severity}
                  </span>
                </button>
              ))}
            </div>
          )}
        </SurfaceCard>

        <SurfaceCard
          glass
          title={`Live policy & RBAC audit trail (${auditEntries.length})`}
          badge={<MaturityBadge level={backendOnline ? 'live' : 'scaffold'} compact />}
        >
          {!backendOnline ? (
            <p className="text-xs text-[var(--text-2)]">
              Connect Python engine to stream live agent RBAC permission grants, denials, and sandbox checks.
            </p>
          ) : auditEntries.length === 0 ? (
            <p className="text-xs text-[var(--text-2)]">
              No policy decisions recorded yet in this session. Trigger an autonomous agent or research run to audit tool permissions.
            </p>
          ) : (
            <div className="max-h-64 space-y-1.5 overflow-y-auto">
              {auditEntries.slice(0, 30).map((entry) => (
                <div
                  key={entry.entry_id}
                  className="flex items-center justify-between gap-2 rounded-[14px] border border-[var(--glass-border-subtle)] bg-[var(--surface-subtle)] px-3 py-2 text-[11.5px]"
                >
                  <div className="min-w-0 truncate">
                    <span className="font-mono text-[var(--text-1)]">{entry.action}</span>{' '}
                    <span className="text-[var(--text-2)]">({entry.actor_id} · {entry.role})</span>{' '}
                    <span className="font-mono text-[var(--text-3)]">{entry.target}</span>
                  </div>
                  <span
                    className={`shrink-0 rounded-full px-2 py-0.5 font-mono text-[10.5px] font-medium ${
                      entry.allowed
                        ? 'border border-[var(--lime-border)] bg-[var(--lime-soft)] text-[var(--lime)]'
                        : 'border border-[var(--cobalt-border)] bg-[var(--cobalt-soft)] text-[var(--cobalt-text)]'
                    }`}
                  >
                    {entry.allowed ? 'Allow' : 'Deny'}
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
