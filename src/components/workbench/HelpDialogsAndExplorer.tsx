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
      <div className="w-full max-w-md rounded-lg border border-[#3C3C3C] bg-[#252526] p-5 text-[#E4E4E7] shadow-2xl">
        <div className="flex items-start justify-between border-b border-[#323232] pb-3">
          <div>
            <h2 className="text-[15px] font-semibold text-white">{info.appName}</h2>
            <p className="text-[11.5px] text-[#9CA3AF]">Local-First AI & Systems Development Environment</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded p-1 text-[#9CA3AF] hover:bg-[#33363E] hover:text-white"
            aria-label="Close"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <pre className="mt-4 rounded border border-[#303238] bg-[#1A1B1F] p-3 font-mono text-[11.5px] leading-relaxed text-[#CCCCCC]">
          {summaryText}
        </pre>

        <div className="mt-4 flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={() => void handleCopy()}
            className="inline-flex items-center gap-1.5 rounded border border-[#3C3C3C] bg-[#2C2F36] px-3 py-1.5 text-[12px] text-[#E4E4E7] hover:bg-[#383C45]"
          >
            {copied ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
            <span>{copied ? 'Copied' : 'Copy'}</span>
          </button>
          <button
            type="button"
            onClick={onClose}
            className="rounded bg-[#0078D4] px-3.5 py-1.5 text-[12px] text-white hover:bg-[#1084DD]"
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
      className="fixed inset-0 z-[130] flex items-center justify-center bg-black/55"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <form
        onSubmit={submitLocal}
        className="w-full max-w-lg rounded-lg border border-[#3C3C3C] bg-[#252526] p-5 text-[#E4E4E7] shadow-2xl"
      >
        <div className="flex items-start justify-between border-b border-[#323232] pb-3">
          <div className="flex items-center gap-2">
            <MessageSquarePlus className="h-4 w-4 text-[#60A5FA]" />
            <h2 className="text-[14.5px] font-semibold text-white">Provide Feedback</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded p-1 text-[#9CA3AF] hover:bg-[#33363E] hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-4 space-y-3">
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => setKind('bug')}
              className={`rounded border px-3 py-1 text-[12px] ${
                kind === 'bug'
                  ? 'border-[#0078D4] bg-[#04395E] text-white'
                  : 'border-[#3C3C3C] bg-[#1E1F23] text-[#9CA3AF]'
              }`}
            >
              Bug Report
            </button>
            <button
              type="button"
              onClick={() => setKind('feature')}
              className={`rounded border px-3 py-1 text-[12px] ${
                kind === 'feature'
                  ? 'border-[#0078D4] bg-[#04395E] text-white'
                  : 'border-[#3C3C3C] bg-[#1E1F23] text-[#9CA3AF]'
              }`}
            >
              Feature Request
            </button>
          </div>

          <input
            type="text"
            required
            placeholder="Short summary..."
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            className="w-full rounded border border-[#3C3C3C] bg-[#18181A] px-3 py-1.5 text-[12.5px] text-white outline-none focus:border-[#0078D4]"
          />

          <textarea
            rows={4}
            placeholder="Steps to reproduce or expected behavior (never paste API keys)..."
            value={details}
            onChange={(e) => setDetails(e.target.value)}
            className="w-full rounded border border-[#3C3C3C] bg-[#18181A] px-3 py-2 text-[12.5px] text-white outline-none focus:border-[#0078D4]"
          />
        </div>

        <div className="mt-4 flex items-center justify-between">
          <button
            type="button"
            onClick={() => {
              void bridge.window?.openExternal?.('https://github.com/issues');
            }}
            className="inline-flex items-center gap-1.5 text-[12px] text-[#60A5FA] hover:underline"
          >
            <ExternalLink className="h-3.5 w-3.5" />
            <span>Open External Issue Portal</span>
          </button>

          <div className="flex gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded border border-[#3C3C3C] px-3 py-1.5 text-[12px] text-[#CCCCCC] hover:bg-[#31343C]"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="rounded bg-[#0078D4] px-3.5 py-1.5 text-[12px] text-white hover:bg-[#1084DD]"
            >
              Save to Feedback Log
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
      className={`flex flex-col bg-[#181818] text-[#E4E4E7] ${
        standalone ? 'h-screen w-screen' : 'max-h-[75vh] w-full max-w-3xl rounded-lg border border-[#3C3C3C] shadow-2xl'
      }`}
    >
      <div className="flex items-center justify-between border-b border-[#2D2D30] bg-[#252526] px-4 py-2.5">
        <div className="flex items-center gap-2">
          <Cpu className="h-4 w-4 text-[#4EC9B0]" />
          <span className="text-[13px] font-semibold text-white">Process Explorer</span>
          <span className="rounded bg-[#181A1F] px-2 py-0.5 font-mono text-[10.5px] text-[#9CA3AF]">
            {processes.length} processes
          </span>
        </div>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => void refresh()}
            title="Refresh now"
            className="rounded p-1 text-[#9CA3AF] hover:bg-[#33363E] hover:text-white"
          >
            <RefreshCw className="h-3.5 w-3.5" />
          </button>
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              className="rounded p-1 text-[#9CA3AF] hover:bg-[#33363E] hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto p-3">
        <table className="w-full border-collapse text-left font-mono text-[11.5px]">
          <thead>
            <tr className="border-b border-[#2D2D30] text-[10.5px] uppercase text-[#8B929E]">
              <th className="py-1.5 pr-3">Process Name</th>
              <th className="py-1.5 pr-3">Type</th>
              <th className="py-1.5 pr-3">PID</th>
              <th className="py-1.5 pr-3">CPU %</th>
              <th className="py-1.5 pr-3">Memory</th>
              <th className="py-1.5 text-right">Action</th>
            </tr>
          </thead>
          <tbody>
            {processes.map((proc) => (
              <tr key={`${proc.type}-${proc.pid}`} className="border-b border-[#222429] hover:bg-[#22252D]">
                <td className="py-1.5 pr-3 font-sans text-[12px] text-white">{proc.name}</td>
                <td className="py-1.5 pr-3 text-[#9CDCFE]">{proc.type}</td>
                <td className="py-1.5 pr-3 text-[#CCCCCC]">{proc.pid}</td>
                <td className="py-1.5 pr-3 text-[#CCCCCC]">{proc.cpuPercent.toFixed(1)}%</td>
                <td className="py-1.5 pr-3 text-[#CCCCCC]">{proc.memoryMB.toFixed(1)} MB</td>
                <td className="py-1.5 text-right">
                  {proc.killable ? (
                    <button
                      type="button"
                      onClick={() => void handleKill(proc.pid)}
                      className="inline-flex items-center gap-1 rounded border border-rose-700/60 bg-rose-950/50 px-2 py-0.5 text-[10.5px] text-rose-300 hover:bg-rose-900/60"
                    >
                      <Skull className="h-3 w-3" />
                      <span>Kill process</span>
                    </button>
                  ) : (
                    <span className="text-[10.5px] text-[#6B7280]">protected</span>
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
