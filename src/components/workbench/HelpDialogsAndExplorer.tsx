import React, { useEffect, useState } from 'react';
import { Check, Copy, Cpu, ExternalLink, MessageSquarePlus, RefreshCw, Skull, X } from 'lucide-react';
import { getBridge } from '../../services/desktopBridge';
import type { ProcessMetricEntry } from '../../types/forgemind';

interface AboutModalProps {
  open: boolean;
  onClose: () => void;
  runtimeInfo?: {
    appName: string;
    version: string;
    electron?: string;
    chrome?: string;
    node?: string;
    v8?: string;
    os?: string;
    commit?: string;
    date?: string;
  };
}

export const AboutModal: React.FC<AboutModalProps> = ({ open, onClose, runtimeInfo }) => {
  const [copied, setCopied] = useState(false);
  if (!open) return null;

  const info = {
    appName: runtimeInfo?.appName || 'FORGEMIND IDE',
    version: runtimeInfo?.version || '0.1.0',
    commit: runtimeInfo?.commit || 'workspace-local',
    date: runtimeInfo?.date || new Date().toISOString().slice(0, 10),
    electron: runtimeInfo?.electron || (typeof process !== 'undefined' ? process.versions?.electron : '') || 'web',
    chrome: runtimeInfo?.chrome || (typeof navigator !== 'undefined' ? navigator.userAgent.match(/Chrome\/([\d.]+)/)?.[1] : '') || 'browser',
    node: runtimeInfo?.node || (typeof process !== 'undefined' ? process.versions?.node : '') || 'N/A',
    v8: runtimeInfo?.v8 || 'V8',
    os: runtimeInfo?.os || (typeof navigator !== 'undefined' ? navigator.platform : 'unknown'),
  };

  const summaryText = [
    `Version: ${info.version}`,
    `Commit: ${info.commit}`,
    `Date: ${info.date}`,
    `Electron: ${info.electron}`,
    `Chromium: ${info.chrome}`,
    `Node.js: ${info.node}`,
    `V8: ${info.v8}`,
    `OS: ${info.os}`,
  ].join('\n');

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(summaryText);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  return (
    <div
      data-focus-zone="dialog"
      className="fixed inset-0 z-[130] flex items-center justify-center bg-black/55"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="lg-glass-3 lg-overlay-enter w-full max-w-md rounded-[20px] p-5 text-[var(--text-1)] shadow-2xl">
        <div className="flex items-start justify-between border-b border-[rgba(255,255,255,0.1)] pb-3">
          <div>
            <h2 className="text-[15px] font-bold tracking-[-0.015em] text-[var(--text-1)]">{info.appName}</h2>
            <p className="text-[12px] text-[var(--text-2)]">Local-first AI &amp; systems development environment</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-full p-1.5 text-[var(--text-2)] transition-colors hover:bg-[rgba(255,255,255,0.1)] hover:text-[var(--text-1)]"
            aria-label="Close"
          >
            <X className="h-4 w-4" strokeWidth={1.7} />
          </button>
        </div>

        <pre className="mt-4 rounded-[14px] border border-[rgba(255,255,255,0.08)] bg-[var(--bg-deep-panel)] p-3 font-mono text-[11.5px] leading-relaxed text-[var(--text-2)]">
          {summaryText}
        </pre>

        <div className="mt-4 flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={() => void handleCopy()}
            className="inline-flex items-center gap-1.5 rounded-full border border-[rgba(255,255,255,0.12)] bg-[rgba(255,255,255,0.09)] px-3.5 py-1.5 text-[12px] font-medium text-[var(--text-1)] hover:bg-[rgba(255,255,255,0.14)]"
          >
            {copied ? <Check className="h-3.5 w-3.5 text-[var(--lime)]" strokeWidth={1.7} /> : <Copy className="h-3.5 w-3.5" strokeWidth={1.7} />}
            <span>{copied ? 'Copied' : 'Copy'}</span>
          </button>
          <button
            type="button"
            onClick={onClose}
            className="rounded-full bg-[var(--cobalt)] px-4 py-1.5 text-[12px] font-semibold text-white shadow-[var(--shadow-cobalt-glow)] hover:brightness-110"
          >
            OK
          </button>
        </div>
      </div>
    </div>
  );
};

interface FeedbackModalProps {
  open: boolean;
  onClose: () => void;
  onSubmitted: (summary: string) => void;
}

export const FeedbackModal: React.FC<FeedbackModalProps> = ({ open, onClose, onSubmitted }) => {
  const [kind, setKind] = useState<'bug' | 'feature'>('bug');
  const [title, setTitle] = useState('');
  const [details, setDetails] = useState('');
  const bridge = getBridge();

  if (!open) return null;

  const submitLocal = (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    onSubmitted(`[${kind.toUpperCase()}] ${title.trim()}${details.trim() ? ` — ${details.trim()}` : ''}`);
    setTitle('');
    setDetails('');
    onClose();
  };

  return (
    <div
      data-focus-zone="dialog"
      className="fixed inset-0 z-[130] flex items-center justify-center bg-black/55 backdrop-blur-sm"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <form
        onSubmit={submitLocal}
        className="lg-glass-3 lg-overlay-enter w-full max-w-lg rounded-[20px] p-5 text-[var(--text-1)] shadow-2xl"
      >
        <div className="flex items-start justify-between border-b border-[rgba(255,255,255,0.1)] pb-3">
          <div className="flex items-center gap-2">
            <MessageSquarePlus className="h-4 w-4 text-[var(--cobalt-text)]" strokeWidth={1.7} />
            <h2 className="text-[15px] font-bold tracking-[-0.015em] text-[var(--text-1)]">Provide feedback</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="rounded-full p-1.5 text-[var(--text-2)] hover:bg-[rgba(255,255,255,0.1)] hover:text-[var(--text-1)]"
          >
            <X className="h-4 w-4" strokeWidth={1.7} />
          </button>
        </div>

        <div className="mt-4 space-y-3">
          <div className="inline-flex rounded-full bg-[rgba(255,255,255,0.07)] p-[3px]">
            <button
              type="button"
              onClick={() => setKind('bug')}
              className={`rounded-full px-3.5 py-1 text-[12px] font-medium transition ${
                kind === 'bug'
                  ? 'bg-[rgba(255,255,255,0.17)] text-[var(--text-1)] shadow-sm'
                  : 'text-[var(--text-2)] hover:text-[var(--text-1)]'
              }`}
            >
              Bug report
            </button>
            <button
              type="button"
              onClick={() => setKind('feature')}
              className={`rounded-full px-3.5 py-1 text-[12px] font-medium transition ${
                kind === 'feature'
                  ? 'bg-[rgba(255,255,255,0.17)] text-[var(--text-1)] shadow-sm'
                  : 'text-[var(--text-2)] hover:text-[var(--text-1)]'
              }`}
            >
              Feature request
            </button>
          </div>

          <input
            type="text"
            required
            placeholder="Short summary..."
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            className="w-full rounded-full border border-[rgba(255,255,255,0.12)] bg-[rgba(255,255,255,0.06)] px-3.5 py-2 text-[12.5px] text-[var(--text-1)] placeholder:text-[var(--text-3)] outline-none focus:border-[var(--cobalt)]"
          />

          <textarea
            rows={4}
            placeholder="Steps to reproduce or expected behavior (never paste API keys)..."
            value={details}
            onChange={(e) => setDetails(e.target.value)}
            className="w-full rounded-[16px] border border-[rgba(255,255,255,0.12)] bg-[rgba(255,255,255,0.06)] px-3.5 py-2.5 text-[12.5px] text-[var(--text-1)] placeholder:text-[var(--text-3)] outline-none focus:border-[var(--cobalt)]"
          />
        </div>

        <div className="mt-4 flex items-center justify-between">
          <button
            type="button"
            onClick={() => {
              void bridge.window?.openExternal?.('https://github.com/issues');
            }}
            className="inline-flex items-center gap-1.5 text-[12px] text-[var(--cobalt-text)] hover:underline"
          >
            <ExternalLink className="h-3.5 w-3.5" strokeWidth={1.7} />
            <span>Open external issue portal</span>
          </button>

          <div className="flex gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-full border border-[rgba(255,255,255,0.12)] bg-[rgba(255,255,255,0.09)] px-3.5 py-1.5 text-[12px] font-medium text-[var(--text-1)] hover:bg-[rgba(255,255,255,0.14)]"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="rounded-full bg-[var(--cobalt)] px-4 py-1.5 text-[12px] font-semibold text-white shadow-[var(--shadow-cobalt-glow)] hover:brightness-110"
            >
              Save to feedback log
            </button>
          </div>
        </div>
      </form>
    </div>
  );
};

export const ProcessExplorerView: React.FC<{ onClose?: () => void; standalone?: boolean }> = ({
  onClose,
  standalone = false,
}) => {
  const [processes, setProcesses] = useState<ProcessMetricEntry[]>([]);
  const bridge = getBridge();

  const refresh = async () => {
    try {
      const list = await bridge.help?.getProcessMetrics?.();
      if (Array.isArray(list)) setProcesses(list);
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    void refresh();
    const timer = setInterval(() => void refresh(), 2000);
    return () => clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleKill = async (pid: number) => {
    await bridge.help?.killChildProcess?.(pid);
    void refresh();
  };

  return (
    <div
      className={`lg-glass-3 flex flex-col text-[var(--text-1)] ${
        standalone ? 'h-screen w-screen' : 'lg-overlay-enter max-h-[75vh] w-full max-w-3xl rounded-[20px] shadow-2xl'
      }`}
    >
      <div className="flex items-center justify-between border-b border-[rgba(255,255,255,0.1)] px-5 py-3">
        <div className="flex items-center gap-2.5">
          <Cpu className="h-4 w-4 text-[var(--cobalt-text)]" strokeWidth={1.7} />
          <span className="text-[15px] font-bold tracking-[-0.015em] text-[var(--text-1)]">Process explorer</span>
          <span className="rounded-full border border-[rgba(255,255,255,0.1)] bg-[rgba(255,255,255,0.06)] px-2.5 py-0.5 font-mono text-[11px] text-[var(--text-2)]">
            {processes.length} processes
          </span>
        </div>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => void refresh()}
            title="Refresh now"
            aria-label="Refresh process list"
            className="rounded-full p-1.5 text-[var(--text-2)] hover:bg-[rgba(255,255,255,0.1)] hover:text-[var(--text-1)]"
          >
            <RefreshCw className="h-3.5 w-3.5" strokeWidth={1.7} />
          </button>
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Close process explorer"
              className="rounded-full p-1.5 text-[var(--text-2)] hover:bg-[rgba(255,255,255,0.1)] hover:text-[var(--text-1)]"
            >
              <X className="h-4 w-4" strokeWidth={1.7} />
            </button>
          )}
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto p-4">
        <table className="w-full border-collapse text-left font-mono text-[11.5px]">
          <thead>
            <tr className="border-b border-[rgba(255,255,255,0.1)] text-[12px] font-semibold text-[var(--text-2)]">
              <th className="py-1.5 pr-3">Process name</th>
              <th className="py-1.5 pr-3">Type</th>
              <th className="py-1.5 pr-3">PID</th>
              <th className="py-1.5 pr-3">CPU %</th>
              <th className="py-1.5 pr-3">Memory</th>
              <th className="py-1.5 text-right">Action</th>
            </tr>
          </thead>
          <tbody>
            {processes.map((proc) => (
              <tr key={`${proc.type}-${proc.pid}`} className="border-b border-[rgba(255,255,255,0.06)] hover:bg-[rgba(255,255,255,0.06)]">
                <td className="py-2 pr-3 font-sans text-[12.5px] font-medium text-[var(--text-1)]">{proc.name}</td>
                <td className="py-2 pr-3 text-[var(--cobalt-text)]">{proc.type}</td>
                <td className="py-2 pr-3 text-[var(--text-2)]">{proc.pid}</td>
                <td className="py-2 pr-3 text-[var(--text-2)]">{proc.cpuPercent.toFixed(1)}%</td>
                <td className="py-2 pr-3 text-[var(--text-2)]">{proc.memoryMB.toFixed(1)} MB</td>
                <td className="py-2 text-right">
                  {proc.killable ? (
                    <button
                      type="button"
                      onClick={() => void handleKill(proc.pid)}
                      className="inline-flex items-center gap-1 rounded-full border border-[rgba(255,255,255,0.14)] bg-[rgba(255,255,255,0.08)] px-2.5 py-0.5 text-[11px] text-[var(--text-1)] hover:bg-[rgba(255,255,255,0.15)]"
                    >
                      <Skull className="h-3 w-3" strokeWidth={1.7} />
                      <span>Kill process</span>
                    </button>
                  ) : (
                    <span className="text-[11px] text-[var(--text-3)]">protected</span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
};
