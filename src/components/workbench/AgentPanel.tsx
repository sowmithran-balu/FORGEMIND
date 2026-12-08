import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowUp,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Copy,
  FileDiff,
  KeyRound,
  Plus,
  Square,
  Terminal,
  X,
} from 'lucide-react';
import type {
  AgentApprovalPayload,
  AgentStepPayload,
  EditorTab,
  FileNode,
  HybridCriticVerdict,
  HybridEvidenceItem,
  HybridPlanStep,
} from '../../types/forgemind';
import { FileTypeIcon } from '../common/FileTypeIcon';

interface AgentPanelProps {
  workspacePath: string;
  workspaceName: string;
  fileTree: FileNode[];
  activeTab: EditorTab | null;
  selectionText?: string;
  selectionRange?: string;
  onOpenFile: (path: string, line?: number) => void;
  onOpenEditDiff: (relativePath: string, original: string, modified: string) => void;
  onRefreshWorkspace: () => void;
  onSwitchToPythonEngine?: () => void;
  onClose: () => void;
}

interface NativeChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  phaseLabel?: string;
  steps?: AgentStepPayload[];
  swarmBoard?: Array<{ worker: string; status: 'working' | 'done'; message: string }>;
  screenshots?: Array<{ url: string; title: string; dataUrl: string }>;
  approvals?: Array<
    AgentApprovalPayload & {
      decision?: 'accepted' | 'rejected';
    }
  >;
  hybridPlan?: HybridPlanStep[];
  hybridCritics?: HybridCriticVerdict[];
  hybridEvidence?: Array<HybridEvidenceItem & { step_id?: string }>;
  hybridApprovals?: Array<{
    runId: string;
    stepId: string;
    summary: string;
    files: Record<string, string>;
    diffs: Record<string, string>;
    decision?: 'accepted' | 'rejected';
  }>;
  isError?: boolean;
  model?: string;
}

type AgentPatternMode = 'single' | 'orchestrator' | 'swarm' | 'boost' | 'hybrid';

const GEMINI_MODELS = [
  { id: 'gemini-3-flash-preview', label: 'Gemini 3 Flash Preview' },
  { id: 'gemini-3.1-pro-preview', label: 'Gemini 3.1 Pro Preview' },
  { id: 'gemini-3.1-flash-lite-preview', label: 'Gemini 3.1 Flash Lite' },
  { id: 'gemini-2.5-flash', label: 'Gemini 2.5 Flash' },
];

function flattenFiles(nodes: FileNode[], out: FileNode[] = []): FileNode[] {
  for (const n of nodes) {
    if (n.type === 'file') out.push(n);
    if (n.children && !n.ignored) flattenFiles(n.children, out);
  }
  return out;
}

const MarkdownBlock: React.FC<{ content: string; isError?: boolean }> = ({ content, isError }) => {
  const [copiedIdx, setCopiedIdx] = useState<number | null>(null);
  const parts = useMemo(() => {
    const out: Array<{ type: 'text' | 'code'; lang?: string; body: string }> = [];
    const rx = /```([a-zA-Z0-9_-]*)\n([\s\S]*?)```/g;
    let last = 0;
    let m: RegExpExecArray | null;
    while ((m = rx.exec(content)) !== null) {
      if (m.index > last) out.push({ type: 'text', body: content.slice(last, m.index) });
      out.push({ type: 'code', lang: m[1], body: m[2].replace(/\n$/, '') });
      last = rx.lastIndex;
    }
    if (last < content.length) out.push({ type: 'text', body: content.slice(last) });
    return out;
  }, [content]);

  return (
    <div className={`space-y-1.5 text-[13px] leading-[1.6] ${isError ? 'text-[var(--lime)]' : 'text-[var(--text-1)]'}`}>
      {parts.map((part, idx) =>
        part.type === 'code' ? (
          <div key={idx} className="my-2 overflow-hidden rounded-[16px] border border-[var(--glass-border-subtle)] bg-[var(--bg-deep)]">
            <div className="flex items-center justify-between border-b border-[var(--glass-border-subtle)] px-3 py-1.5 text-[11px] text-[var(--text-2)]">
              <span className="font-mono">{part.lang || 'code'}</span>
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard?.writeText(part.body).catch(() => {});
                  setCopiedIdx(idx);
                  setTimeout(() => setCopiedIdx(null), 1500);
                }}
                className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 hover:bg-[var(--surface-hover)] hover:text-[var(--text-1)]"
              >
                {copiedIdx === idx ? <Check className="h-3 w-3 text-[var(--lime)]" /> : <Copy className="h-3 w-3" />}
                <span>{copiedIdx === idx ? 'Copied' : 'Copy'}</span>
              </button>
            </div>
            <pre className="overflow-x-auto p-3 font-mono text-[11.5px] text-[var(--text-1)]">
              <code>{part.body}</code>
            </pre>
          </div>
        ) : (
          <div key={idx} className="whitespace-pre-wrap">
            {part.body.split(/(`[^`]+`|\*\*[^*]+\*\*)/g).map((tok, i) => {
              if (tok.startsWith('`') && tok.endsWith('`') && tok.length >= 2) {
                return (
                  <code key={i} className="rounded-md bg-[var(--surface-secondary)] px-1.5 py-0.5 font-mono text-[11px] text-[var(--cobalt-text)]">
                    {tok.slice(1, -1)}
                  </code>
                );
              }
              if (tok.startsWith('**') && tok.endsWith('**') && tok.length >= 4) {
                return (
                  <strong key={i} className="font-semibold text-[var(--text-1)]">
                    {tok.slice(2, -2)}
                  </strong>
                );
              }
              return <React.Fragment key={i}>{tok}</React.Fragment>;
            })}
          </div>
        )
      )}
    </div>
  );
};

export const AgentPanel: React.FC<AgentPanelProps> = ({
  workspacePath,
  workspaceName,
  fileTree,
  activeTab,
  selectionText,
  selectionRange,
  onOpenFile,
  onOpenEditDiff,
  onRefreshWorkspace,
  onSwitchToPythonEngine,
  onClose,
}) => {
  const [messages, setMessages] = useState<NativeChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [model, setModel] = useState(GEMINI_MODELS[0].id);
  const [patternMode, setPatternMode] = useState<AgentPatternMode>('single');
  const [extCounts, setExtCounts] = useState<{ rules: number; hooks: number; mcp: number } | null>(null);
  const [sending, setSending] = useState(false);
  const [activeRequestId, setActiveRequestId] = useState<string | null>(null);
  const [configured, setConfigured] = useState<boolean>(false);
  const [showKeyModal, setShowKeyModal] = useState(false);
  const [apiKeyInput, setApiKeyInput] = useState('');
  const [mentionedFiles, setMentionedFiles] = useState<string[]>([]);
  const [showMentionPicker, setShowMentionPicker] = useState(false);
  const [expandedSteps, setExpandedSteps] = useState<Record<string, boolean>>({});

  const sessionId = useMemo(() => `session-${(workspaceName || 'forgemind').toLowerCase()}`, [workspaceName]);
  const scrollRef = useRef<HTMLDivElement>(null);
  const allFiles = useMemo(() => flattenFiles(fileTree), [fileTree]);

  const scrollToBottom = () => {
    setTimeout(() => {
      scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: 'smooth' });
    }, 25);
  };

  useEffect(() => {
    window.agent?.status().then((s) => setConfigured(Boolean(s.configured))).catch(() => {});
    if (workspacePath && window.agent?.getExtensions) {
      window.agent
        .getExtensions(workspacePath)
        .then((ext) =>
          setExtCounts({
            rules: ext.rules.length,
            hooks: (ext.hooks.PreToolUse?.length || 0) + (ext.hooks.PostToolUse?.length || 0),
            mcp: ext.mcpServers.length,
          })
        )
        .catch(() => {});
    }
  }, [workspacePath]);

  useEffect(() => {
    const api = window.agent;
    if (!api) return;

    const unsubChunk = api.onChunk(({ id, text }) => {
      setMessages((prev) =>
        prev.map((m) => (m.id === id ? { ...m, content: m.content + text } : m))
      );
      scrollToBottom();
    });

    const unsubStep = api.onStep((payload) => {
      setMessages((prev) =>
        prev.map((m) => {
          if (m.id !== payload.id) return m;
          const existing = m.steps ?? [];
          const idx = existing.findIndex(
            (s) => s.step === payload.step && s.tool === payload.tool && s.status === 'running'
          );
          const nextSteps =
            idx >= 0
              ? existing.map((s, i) => (i === idx ? payload : s))
              : [...existing, payload];
          return { ...m, steps: nextSteps };
        })
      );
      scrollToBottom();
    });

    const unsubApproval = api.onApproval((payload) => {
      setMessages((prev) =>
        prev.map((m) =>
          m.id === payload.id
            ? { ...m, approvals: [...(m.approvals ?? []), payload] }
            : m
        )
      );
      if (
        payload.kind === 'write_file' &&
        payload.relativePath &&
        payload.proposedContent !== undefined
      ) {
        onOpenEditDiff(
          payload.relativePath,
          payload.previousContent ?? '',
          payload.proposedContent
        );
      }
      scrollToBottom();
    });

    const unsubDone = api.onDone(({ id, model: usedModel }) => {
      setMessages((prev) =>
        prev.map((m) => (m.id === id ? { ...m, model: usedModel || m.model } : m))
      );
      setSending(false);
      setActiveRequestId(null);
      onRefreshWorkspace();
    });

    const unsubErr = api.onError(({ id, message }) => {
      setMessages((prev) =>
        prev.map((m) =>
          m.id === id ? { ...m, isError: true, content: message } : m
        )
      );
      if (message.includes('GEMINI_API_KEY')) setShowKeyModal(true);
      setSending(false);
      setActiveRequestId(null);
    });

    const unsubPhase = api.onPhase?.(({ id, label }) => {
      setMessages((prev) =>
        prev.map((m) => (m.id === id ? { ...m, phaseLabel: label } : m))
      );
    });

    const unsubSwarm = api.onSwarm?.(({ id, worker, status, message }) => {
      setMessages((prev) =>
        prev.map((m) => {
          if (m.id !== id) return m;
          const board = m.swarmBoard ?? [];
          const idx = board.findIndex((b) => b.worker === worker);
          const nextBoard =
            idx >= 0
              ? board.map((b, i) => (i === idx ? { worker, status, message } : b))
              : [...board, { worker, status, message }];
          return { ...m, swarmBoard: nextBoard };
        })
      );
      scrollToBottom();
    });

    const unsubShot = api.onScreenshot?.(({ id, url, title, dataUrl }) => {
      setMessages((prev) =>
        prev.map((m) =>
          m.id === id
            ? { ...m, screenshots: [...(m.screenshots ?? []), { url, title, dataUrl }] }
            : m
        )
      );
      scrollToBottom();
    });

    const unsubHybridEvent = api.onEvent?.((ev) => {
      setMessages((prev) =>
        prev.map((m) => {
          if (m.id !== ev.runId) return m;
          if (ev.type === 'plan') {
            return {
              ...m,
              phaseLabel: 'Planner: Step DAG ready',
              hybridPlan: ev.plan?.steps ?? [],
            };
          }
          if (ev.type === 'generate') {
            return {
              ...m,
              phaseLabel: `Generator: Step ${ev.step_id ?? ''} — ${ev.summary ?? 'drafting patch'}`,
            };
          }
          if (ev.type === 'critic') {
            const verdict: HybridCriticVerdict = {
              step_id: ev.step_id || 'step',
              approved: Boolean(ev.approved),
              reason: ev.reason || '',
              issues: ev.issues,
              counterexamples: ev.counterexamples,
            };
            return {
              ...m,
              phaseLabel: verdict.approved ? 'Critic: Approved' : 'Critic: Revisions requested',
              hybridCritics: [...(m.hybridCritics ?? []), verdict],
            };
          }
          if (ev.type === 'verify') {
            const nextEvidence = (ev.evidence ?? []).map((item) => ({
              ...item,
              step_id: ev.step_id,
            }));
            return {
              ...m,
              phaseLabel: ev.passed ? 'Verifier: Deterministic checks passed' : 'Verifier: Checks failed',
              hybridEvidence: [...(m.hybridEvidence ?? []), ...nextEvidence],
            };
          }
          if (ev.type === 'approval_required') {
            const filesMap = !Array.isArray(ev.files) && ev.files ? ev.files : {};
            const diffsMap = ev.diffs ?? {};
            const approvalItem = {
              runId: ev.runId,
              stepId: ev.step_id || 'step',
              summary: ev.summary || 'Verified patch ready for review',
              files: filesMap,
              diffs: diffsMap,
            };
            return {
              ...m,
              phaseLabel: 'Waiting for user diff approval',
              hybridApprovals: [...(m.hybridApprovals ?? []), approvalItem],
            };
          }
          if (ev.type === 'applied') {
            const appliedList = Array.isArray(ev.files) ? ev.files.join(', ') : '';
            const line = `\n- Applied step \`${ev.step_id ?? ''}\`${appliedList ? `: \`${appliedList}\`` : ''}`;
            return { ...m, content: (m.content + line).trimStart() };
          }
          if (ev.type === 'blocked' || ev.type === 'rejected' || ev.type === 'stopped') {
            const note = `\n- ${ev.type.toUpperCase()}: ${ev.reason || ev.message || ev.step_id || ''}`;
            return {
              ...m,
              phaseLabel: `Hybrid: ${ev.type}`,
              content: (m.content + note).trimStart(),
            };
          }
          if (ev.type === 'done') {
            return {
              ...m,
              phaseLabel: `Hybrid: ${ev.status || 'completed'}`,
              isError: ev.status === 'error' || m.isError,
              content: ev.error && !m.content ? ev.error : m.content,
            };
          }
          return m;
        })
      );

      if (ev.type === 'approval_required') {
        const filesMap = !Array.isArray(ev.files) && ev.files ? ev.files : {};
        const diffsMap = ev.diffs ?? {};
        const firstPath = Object.keys(filesMap)[0] || Object.keys(diffsMap)[0];
        if (firstPath) {
          onOpenEditDiff(firstPath, '', diffsMap[firstPath] || filesMap[firstPath] || '');
        }
      }

      if (ev.type === 'done') {
        setSending(false);
        setActiveRequestId(null);
        onRefreshWorkspace();
      }
      scrollToBottom();
    });

    return () => {
      unsubChunk();
      unsubStep();
      unsubApproval();
      unsubDone();
      unsubErr();
      unsubPhase?.();
      unsubSwarm?.();
      unsubShot?.();
      unsubHybridEvent?.();
    };
  }, [onOpenEditDiff, onRefreshWorkspace]);

  const handleSaveApiKey = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!window.agent || !apiKeyInput.trim()) return;
    const res = await window.agent.configure(apiKeyInput.trim());
    setConfigured(Boolean(res.configured));
    setApiKeyInput('');
    setShowKeyModal(false);
  };

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = input.trim();
    if (!trimmed || sending || !window.agent) return;

    const reqId = `req-${Date.now()}`;
    const userMsg: NativeChatMessage = { id: `u-${Date.now()}`, role: 'user', content: trimmed };
    const assistantMsg: NativeChatMessage = {
      id: reqId,
      role: 'assistant',
      content: '',
      steps: [],
      approvals: [],
    };
    setMessages((prev) => [...prev, userMsg, assistantMsg]);
    setExpandedSteps((prev) => ({ ...prev, [reqId]: true }));
    setInput('');
    setSending(true);
    setActiveRequestId(reqId);
    scrollToBottom();

    if (patternMode === 'hybrid' && window.agent.run) {
      const res = await window.agent.run({
        runId: reqId,
        workspaceRoot: workspacePath,
        task: trimmed,
      });
      if (!res.ok && res.error) {
        setMessages((prev) =>
          prev.map((m) =>
            m.id === reqId && !m.content ? { ...m, isError: true, content: res.error || 'Hybrid run failed' } : m
          )
        );
      }
      setSending(false);
      setActiveRequestId(null);
      return;
    }

    await window.agent.send({
      id: reqId,
      sessionId,
      message: trimmed,
      model,
      mode: patternMode,
      workspaceRoot: workspacePath,
      activeFile: activeTab && !activeTab.isDiff ? activeTab.relativePath : undefined,
      activeFileContent: activeTab && !activeTab.isDiff ? activeTab.content : undefined,
      cursorLine: activeTab?.cursorLine,
      selectionText,
      selectionRange,
      mentionedFiles,
      enableTools: true,
    });
  };

  const handleHybridDecision = async (
    msgId: string,
    runId: string,
    stepId: string,
    approved: boolean
  ) => {
    if (!window.agent?.approve) return;
    await window.agent.approve(runId, approved);
    setMessages((prev) =>
      prev.map((m) =>
        m.id === msgId
          ? {
              ...m,
              hybridApprovals: m.hybridApprovals?.map((ha) =>
                ha.stepId === stepId && !ha.decision
                  ? { ...ha, decision: approved ? 'accepted' : 'rejected' }
                  : ha
              ),
            }
          : m
      )
    );
    if (approved) onRefreshWorkspace();
  };

  const handleDecision = async (
    msgId: string,
    approvalId: string,
    approved: boolean
  ) => {
    if (!window.agent) return;
    await window.agent.resolveApproval(approvalId, approved);
    setMessages((prev) =>
      prev.map((m) =>
        m.id === msgId
          ? {
              ...m,
              approvals: m.approvals?.map((a) =>
                a.approvalId === approvalId
                  ? { ...a, decision: approved ? 'accepted' : 'rejected' }
                  : a
              ),
            }
          : m
      )
    );
    if (approved) onRefreshWorkspace();
  };

  return (
    <aside className="relative flex h-full flex-col bg-transparent">
      <div className="flex h-11 shrink-0 items-center justify-between border-b border-[var(--glass-border-subtle)] px-3.5">
        <span className="lg-panel-title truncate">
          Antigravity agent
        </span>
        <div className="flex items-center gap-1 text-[var(--text-2)]">
          {onSwitchToPythonEngine && (
            <button
              type="button"
              onClick={onSwitchToPythonEngine}
              className="rounded-full border border-[var(--glass-border)] bg-[var(--surface-secondary)] px-2 py-0.5 text-[10.5px] font-medium text-[var(--text-1)] hover:bg-[var(--surface-hover)]"
            >
              Python engine
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              setMessages([]);
              window.agent?.clearSession(sessionId);
            }}
            aria-label="New agent session"
            title="New session"
            className="rounded-full p-1.5 hover:bg-[var(--surface-hover)] hover:text-[var(--text-1)]"
          >
            <Plus className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setShowKeyModal((v) => !v)}
            aria-label="Configure Gemini API key"
            title="Configure GEMINI_API_KEY"
            className="rounded-full p-1.5 hover:bg-[var(--surface-hover)] hover:text-[var(--text-1)]"
          >
            <KeyRound className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close agent panel"
            title="Close panel"
            className="rounded-full p-1.5 hover:bg-[var(--surface-hover)] hover:text-[var(--text-1)]"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      <div className="flex items-center justify-between border-b border-[var(--glass-border-subtle)] px-3.5 py-2 text-[11.5px]">
        <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--lime-border)] bg-[var(--lime-soft)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--lime)]">
          <span className={`h-1.5 w-1.5 rounded-full ${configured ? 'bg-[var(--lime)] shadow-[0_0_8px_var(--lime)]' : 'bg-[var(--cobalt-text)]'}`} />
          <span>{configured ? 'Gemini SDK ready' : 'engine offline (set key)'}</span>
        </span>
        {!configured && (
          <button
            type="button"
            onClick={() => setShowKeyModal(true)}
            className="rounded-full px-2 py-0.5 text-[11px] font-medium text-[var(--cobalt-text)] hover:bg-[var(--surface-hover)]"
          >
            Add API key
          </button>
        )}
      </div>

      {showKeyModal && (
        <form onSubmit={handleSaveApiKey} className="space-y-2.5 border-b border-[var(--glass-border-subtle)] bg-[var(--surface-subtle)] p-3.5 text-xs">
          <div className="font-semibold text-[var(--text-1)]">Gemini API key (.env or RAM)</div>
          <input
            type="password"
            value={apiKeyInput}
            onChange={(e) => setApiKeyInput(e.target.value)}
            placeholder="AIza..."
            className="w-full rounded-full border border-[var(--glass-border)] bg-[var(--bg-deep)] px-3.5 py-1.5 text-[var(--text-1)] outline-none focus:border-[var(--cobalt-text)]"
          />
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowKeyModal(false)}
              className="lg-btn-secondary px-3 py-1 text-[11px]"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={!apiKeyInput.trim()}
              className="lg-btn-cobalt px-3 py-1 text-[11px] disabled:opacity-40"
            >
              Save
            </button>
          </div>
        </form>
      )}

      <div ref={scrollRef} className="flex-1 overflow-y-auto px-3.5 py-3">
        {messages.length === 0 ? (
          <div className="space-y-2 text-[12.5px] text-[var(--text-2)]">
            <p className="text-[var(--text-1)]">
              Native <span className="font-mono text-[var(--cobalt-text)]">@google/genai</span> coding agent in{' '}
              <span className="font-semibold text-[var(--text-1)]">{workspaceName}</span>.
            </p>
            <div>• Sends active file, Monaco selection &amp; <span className="font-mono">@</span> files</div>
            <div>• Runs workspace-sandboxed tools with diff accept / reject confirmation</div>
          </div>
        ) : (
          <div className="space-y-3.5">
            {messages.map((msg) => {
              if (msg.role === 'user') {
                return (
                  <div
                    key={msg.id}
                    className="rounded-[16px] border border-[var(--glass-border-subtle)] bg-[var(--surface-secondary)] px-3 py-2 text-[12.5px] text-[var(--text-1)]"
                  >
                    {msg.content}
                  </div>
                );
              }
              const isOpen = Boolean(expandedSteps[msg.id]);
              return (
                <div key={msg.id} className="space-y-2 border-b border-[var(--glass-border-subtle)] pb-3 last:border-0">
                  {msg.steps && msg.steps.length > 0 && (
                    <div className="rounded-[16px] border border-[var(--glass-border-subtle)] bg-[var(--surface-subtle)] px-3 py-2">
                      <button
                        type="button"
                        onClick={() => setExpandedSteps((p) => ({ ...p, [msg.id]: !p[msg.id] }))}
                        className="flex w-full items-center justify-between text-[11.5px] text-[var(--text-1)]"
                      >
                        <span className="flex items-center gap-1">
                          {isOpen ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
                          <span>
                            {msg.steps.filter((s) => s.status === 'done').length}/{msg.steps.length} steps
                          </span>
                        </span>
                        {msg.model && <span className="font-mono text-[10.5px] text-[var(--text-3)]">{msg.model}</span>}
                      </button>
                      {isOpen && (
                        <div className="mt-1.5 space-y-1">
                          {msg.steps.map((st, idx) => (
                            <div
                              key={idx}
                              className="flex items-center justify-between rounded-[12px] bg-[var(--bg-deep)] px-2.5 py-1 font-mono text-[11px]"
                            >
                              <span className="truncate text-[var(--text-1)]">
                                {st.step}/{st.maxSteps} · {st.tool}
                              </span>
                              <span
                                className={
                                  st.status === 'done'
                                    ? 'text-[var(--lime)]'
                                    : st.status === 'error'
                                      ? 'text-[var(--text-2)]'
                                      : 'text-[var(--cobalt-text)]'
                                }
                              >
                                {st.status}
                              </span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}

                  {msg.approvals &&
                    msg.approvals.map((ap) => (
                      <div
                        key={ap.approvalId}
                        className="rounded-[16px] border border-[var(--glass-border-subtle)] bg-[var(--surface-subtle)] p-3 text-xs"
                      >
                        {ap.kind === 'write_file' ? (
                          <div className="space-y-2">
                            <div className="flex items-center justify-between gap-2">
                              <button
                                type="button"
                                onClick={() =>
                                  onOpenEditDiff(
                                    ap.relativePath || '',
                                    ap.previousContent || '',
                                    ap.proposedContent || ''
                                  )
                                }
                                className="flex min-w-0 items-center gap-1.5 text-left text-[var(--cobalt-text)] hover:underline"
                              >
                                <FileDiff className="h-3.5 w-3.5 shrink-0" />
                                <span className="truncate font-mono">{ap.relativePath}</span>
                              </button>
                              <span className="text-[11px] text-[var(--text-2)]">
                                {ap.decision ?? 'awaiting diff review'}
                              </span>
                            </div>
                            {!ap.decision && (
                              <div className="flex items-center gap-2">
                                <button
                                  type="button"
                                  onClick={() => handleDecision(msg.id, ap.approvalId, true)}
                                  className="lg-btn-cobalt inline-flex items-center gap-1 px-3 py-1 text-[11px]"
                                >
                                  <CheckCircle2 className="h-3 w-3" />
                                  Accept
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleDecision(msg.id, ap.approvalId, false)}
                                  className="lg-btn-secondary px-3 py-1 text-[11px]"
                                >
                                  Reject
                                </button>
                              </div>
                            )}
                          </div>
                        ) : (
                          <div className="space-y-2">
                            <div className="flex items-center justify-between font-mono text-[11px]">
                              <span className="flex items-center gap-1.5 text-[var(--text-1)]">
                                <Terminal className="h-3.5 w-3.5 text-[var(--cobalt-text)]" />
                                {ap.command} {(ap.args || []).join(' ')}
                              </span>
                              <span className="text-[var(--text-2)]">{ap.decision ?? 'confirm run'}</span>
                            </div>
                            {!ap.decision && (
                              <div className="flex items-center gap-2">
                                <button
                                  type="button"
                                  onClick={() => handleDecision(msg.id, ap.approvalId, true)}
                                  className="lg-btn-cobalt px-3 py-1 text-[11px]"
                                >
                                  Run command
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleDecision(msg.id, ap.approvalId, false)}
                                  className="lg-btn-secondary px-3 py-1 text-[11px]"
                                >
                                  Reject
                                </button>
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    ))}

                  {msg.hybridPlan && msg.hybridPlan.length > 0 && (
                    <div className="space-y-1.5 rounded-[16px] border border-[var(--glass-border-subtle)] bg-[var(--surface-subtle)] p-2.5">
                      <div className="lg-section-label">
                        Hybrid plan ({msg.hybridPlan.length} steps)
                      </div>
                      {msg.hybridPlan.map((ps) => (
                        <div key={ps.step_id} className="rounded-[12px] bg-[var(--bg-deep)] px-2.5 py-1 text-[11px] text-[var(--text-1)]">
                          <span className="font-mono text-[var(--cobalt-text)]">{ps.step_id}</span> · {ps.description}
                        </div>
                      ))}
                    </div>
                  )}

                  {msg.hybridCritics && msg.hybridCritics.length > 0 && (
                    <div className="space-y-1 rounded-[16px] border border-[var(--glass-border-subtle)] bg-[var(--surface-subtle)] p-2.5">
                      <div className="lg-section-label">
                        Critic verdicts
                      </div>
                      {msg.hybridCritics.map((cv, cIdx) => (
                        <div key={cIdx} className="rounded-[12px] bg-[var(--bg-deep)] px-2.5 py-1 text-[11px]">
                          <div className="flex items-center justify-between font-mono">
                            <span className="text-[var(--text-1)]">{cv.step_id}</span>
                            <span className={cv.approved ? 'text-[var(--lime)]' : 'text-[var(--cobalt-text)]'}>
                              {cv.approved ? 'Approved' : 'Rejected'}
                            </span>
                          </div>
                          <div className="text-[var(--text-2)]">{cv.reason}</div>
                        </div>
                      ))}
                    </div>
                  )}

                  {msg.hybridEvidence && msg.hybridEvidence.length > 0 && (
                    <div className="space-y-1 rounded-[16px] border border-[var(--glass-border-subtle)] bg-[var(--surface-subtle)] p-2.5">
                      <div className="lg-section-label">
                        Verifier evidence
                      </div>
                      {msg.hybridEvidence.map((evItem, eIdx) => (
                        <div key={eIdx} className="rounded-[12px] bg-[var(--bg-deep)] px-2.5 py-1 font-mono text-[10.5px]">
                          <div className="flex items-center justify-between gap-2">
                            <span className="truncate text-[var(--text-1)]">{evItem.command}</span>
                            <span className={evItem.passed ? 'text-[var(--lime)]' : 'text-[var(--text-2)]'}>
                              {evItem.passed ? 'Pass' : `Fail (${evItem.exit_code})`}
                            </span>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  {msg.hybridApprovals &&
                    msg.hybridApprovals.map((ha, hIdx) => {
                      const firstPath = Object.keys(ha.files)[0] || Object.keys(ha.diffs)[0] || '';
                      return (
                        <div
                          key={`${ha.stepId}-${hIdx}`}
                          className="space-y-2 rounded-[16px] border border-[var(--glass-border-subtle)] bg-[var(--surface-subtle)] p-3 text-xs"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <button
                              type="button"
                              onClick={() => {
                                if (firstPath) {
                                  onOpenEditDiff(
                                    firstPath,
                                    '',
                                    ha.diffs[firstPath] || ha.files[firstPath] || ''
                                  );
                                }
                              }}
                              className="flex min-w-0 items-center gap-1.5 text-left text-[var(--cobalt-text)] hover:underline"
                            >
                              <FileDiff className="h-3.5 w-3.5 shrink-0" />
                              <span className="truncate font-mono">
                                {Object.keys(ha.files).join(', ') || ha.stepId}
                              </span>
                            </button>
                            <span className="text-[11px] text-[var(--text-2)]">
                              {ha.decision ?? 'awaiting diff review'}
                            </span>
                          </div>
                          <div className="text-[11.5px] text-[var(--text-1)]">{ha.summary}</div>
                          {!ha.decision && (
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() => handleHybridDecision(msg.id, ha.runId, ha.stepId, true)}
                                className="lg-btn-cobalt inline-flex items-center gap-1 px-3 py-1 text-[11px]"
                              >
                                <CheckCircle2 className="h-3 w-3" />
                                Accept diff
                              </button>
                              <button
                                type="button"
                                onClick={() => handleHybridDecision(msg.id, ha.runId, ha.stepId, false)}
                                className="lg-btn-secondary px-3 py-1 text-[11px]"
                              >
                                Reject
                              </button>
                            </div>
                          )}
                        </div>
                      );
                    })}

                  {msg.phaseLabel && (
                    <div className="font-mono text-[11px] text-[var(--cobalt-text)]">
                      Loop: {msg.phaseLabel}
                    </div>
                  )}

                  {msg.swarmBoard && msg.swarmBoard.length > 0 && (
                    <div className="space-y-1.5 rounded-[16px] border border-[var(--glass-border-subtle)] bg-[var(--surface-subtle)] p-2.5">
                      <div className="lg-section-label">
                        Swarm / multi-agent board
                      </div>
                      {msg.swarmBoard.map((item) => (
                        <div key={item.worker} className="rounded-[12px] bg-[var(--bg-deep)] px-2.5 py-1.5 text-[11px]">
                          <div className="flex items-center justify-between font-mono">
                            <span className="text-[var(--cobalt-text)]">@{item.worker}</span>
                            <span className={item.status === 'done' ? 'text-[var(--lime)]' : 'text-[var(--cobalt-text)]'}>
                              {item.status}
                            </span>
                          </div>
                          <div className="mt-0.5 text-[var(--text-1)]">{item.message}</div>
                        </div>
                      ))}
                    </div>
                  )}

                  {msg.screenshots && msg.screenshots.length > 0 && (
                    <div className="space-y-2">
                      {msg.screenshots.map((shot, sIdx) => (
                        <div key={sIdx} className="overflow-hidden rounded-[16px] border border-[var(--glass-border-subtle)] bg-[var(--bg-deep)]">
                          <div className="border-b border-[var(--glass-border-subtle)] px-2.5 py-1 font-mono text-[10.5px] text-[var(--text-2)]">
                            Browser capture: {shot.title || shot.url}
                          </div>
                          <img src={shot.dataUrl} alt={shot.title || shot.url} className="w-full" />
                        </div>
                      ))}
                    </div>
                  )}

                  {msg.content && <MarkdownBlock content={msg.content} isError={msg.isError} />}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {showMentionPicker && allFiles.length > 0 && (
        <div className="lg-glass-3 lg-overlay-enter mx-2.5 mb-1.5 max-h-36 overflow-y-auto rounded-[16px] p-1.5 text-xs">
          {allFiles.slice(0, 14).map((f) => (
            <button
              key={f.path}
              type="button"
              onClick={() => {
                if (!mentionedFiles.includes(f.relativePath)) {
                  setMentionedFiles((p) => [...p, f.relativePath]);
                }
                setInput((p) => p.replace(/@$/, `@${f.name} `));
                setShowMentionPicker(false);
              }}
              className="flex w-full items-center gap-2 rounded-full px-3 py-1 text-left text-[var(--text-1)] hover:bg-[var(--surface-hover)]"
            >
              <FileTypeIcon name={f.name} />
              <span className="truncate font-mono text-[11px]">{f.relativePath}</span>
            </button>
          ))}
        </div>
      )}

      {(activeTab || mentionedFiles.length > 0) && (
        <div className="flex flex-wrap items-center gap-1.5 px-3 pt-1.5 text-[11px]">
          {activeTab && !activeTab.isDiff && (
            <button
              type="button"
              onClick={() => onOpenFile(activeTab.path)}
              className="inline-flex items-center gap-1 rounded-full border border-[var(--glass-border-subtle)] bg-[var(--surface-subtle)] px-2.5 py-0.5 text-[var(--text-1)]"
            >
              <FileTypeIcon name={activeTab.name} />
              <span>{activeTab.name}</span>
              {selectionText && selectionRange && (
                <span className="text-[var(--cobalt-text)]">({selectionRange})</span>
              )}
            </button>
          )}
          {mentionedFiles.map((rel) => (
            <span
              key={rel}
              className="inline-flex items-center gap-1 rounded-full border border-[var(--glass-border-subtle)] bg-[var(--surface-subtle)] px-2.5 py-0.5 text-[var(--text-1)]"
            >
              <span>@{rel.split('/').pop()}</span>
              <button
                type="button"
                aria-label={`Remove ${rel}`}
                onClick={() => setMentionedFiles((p) => p.filter((x) => x !== rel))}
                className="text-[var(--text-3)] hover:text-[var(--text-1)]"
              >
                ×
              </button>
            </span>
          ))}
        </div>
      )}

      <form onSubmit={handleSend} className="p-2.5">
        <div className="lg-glass-3 rounded-[22px] p-3">
          <textarea
            rows={2}
            value={input}
            onChange={(e) => {
              setInput(e.target.value);
              setShowMentionPicker(e.target.value.endsWith('@'));
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                handleSend(e);
              }
            }}
            placeholder="Ask Antigravity agent, @ to attach files..."
            className="w-full resize-none bg-transparent text-[13px] text-[var(--text-1)] placeholder:text-[var(--text-3)] outline-none"
          />
          <div className="mt-2 flex items-center justify-between gap-2">
            <div className="flex min-w-0 flex-1 items-center gap-1.5">
              <span className="shrink-0 rounded-full bg-[var(--cobalt)] px-2.5 py-0.5 text-[11px] font-semibold text-[var(--on-cobalt)] shadow-[var(--cobalt-glow)]">
                Agent
              </span>
              <select
                value={patternMode}
                onChange={(e) => setPatternMode(e.target.value as AgentPatternMode)}
                aria-label="Select agent pattern"
                title="Agent pattern: Single / Orchestrator / Swarm / Boost"
                className="shrink-0 rounded-full border border-[var(--glass-border-subtle)] bg-[var(--surface-subtle)] px-2 py-0.5 text-[11px] text-[var(--text-1)] outline-none"
              >
                <option value="single" className="bg-[var(--bg-deep)]">Single</option>
                <option value="orchestrator" className="bg-[var(--bg-deep)]">Orchestrator</option>
                <option value="swarm" className="bg-[var(--bg-deep)]">Swarm</option>
                <option value="boost" className="bg-[var(--bg-deep)]">Boost</option>
                <option value="hybrid" className="bg-[var(--bg-deep)]">Hybrid</option>
              </select>
              <select
                value={model}
                onChange={(e) => setModel(e.target.value)}
                aria-label="Select Gemini model"
                className="min-w-0 flex-1 truncate bg-transparent text-[11.5px] text-[var(--text-2)] outline-none hover:text-[var(--text-1)]"
              >
                {GEMINI_MODELS.map((m) => (
                  <option key={m.id} value={m.id} className="bg-[var(--bg-deep)] text-[var(--text-1)]">
                    {m.label}
                  </option>
                ))}
              </select>
              {extCounts && (extCounts.rules > 0 || extCounts.hooks > 0 || extCounts.mcp > 0) && (
                <span
                  title="Loaded .agents workspace rules, hooks, and MCP servers"
                  className="hidden shrink-0 font-mono text-[10.5px] text-[var(--text-3)] sm:inline"
                >
                  {extCounts.rules}R/{extCounts.hooks}H/{extCounts.mcp}M
                </span>
              )}
            </div>
            {sending && activeRequestId ? (
              <button
                type="button"
                aria-label="Stop active agent run"
                onClick={() => window.agent?.stop(activeRequestId)}
                title="Stop (AbortController)"
                className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-[var(--cobalt-border)] bg-[var(--surface-secondary)] text-[var(--text-1)] hover:bg-[var(--surface-hover)]"
              >
                <Square className="h-3 w-3" />
              </button>
            ) : (
              <button
                type="submit"
                aria-label="Send message"
                disabled={!input.trim()}
                title="Send"
                className="lg-btn-cobalt flex h-7 w-7 shrink-0 items-center justify-center disabled:opacity-40"
              >
                <ArrowUp className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </div>
      </form>
    </aside>
  );
};
