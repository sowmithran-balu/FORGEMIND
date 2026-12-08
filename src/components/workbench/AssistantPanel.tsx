import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  Copy,
  FileCode2,
  FileDiff,
  Globe,
  ImagePlus,
  KeyRound,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldCheck,
  Sparkles,
  Square,
  Terminal,
  X,
} from 'lucide-react';
import type { EditorTab, FileNode, GitStatus, WorkspaceSectionId } from '../../types/forgemind';
import { FileTypeIcon } from '../common/FileTypeIcon';
import {
  engineClient,
  type AgentChecklistStep,
  type AgentEditSnapshot,
  type EngineHealth,
  type ProposedEdit,
} from '../../services/engineClient';
import { getBridge } from '../../services/desktopBridge';
import { OpenAIConnectionCard } from './OpenAIConnectionCard';

interface AssistantPanelProps {
  workspacePath: string;
  fileTree: FileNode[];
  openTabs: EditorTab[];
  activeTab: EditorTab | null;
  gitStatus: GitStatus;
  workspaceName: string;
  isDesktop: boolean;
  onOpenFile: (path: string, line?: number) => void;
  onOpenEditDiff: (relativePath: string, original: string, modified: string) => void;
  onApplyEdits: (
    edits: ProposedEdit[]
  ) => Promise<Array<{ relativePath: string; previousContent: string | null }>>;
  onRevertEdit: (relativePath: string, previousContent: string | null) => Promise<void>;
  onSwitchToNativeSdk?: () => void;
  onClose: () => void;
  onNavigateSection: (id: WorkspaceSectionId) => void;
  queuedPrompt?: { text: string; seq: number } | null;
}

interface ModelChoice {
  id: string;
  label: string;
  provider: 'gemini' | 'openai' | 'anthropic' | 'openai_compatible' | 'ollama' | 'local_instruct';
  model: string;
}

const MODEL_CHOICES: ModelChoice[] = [
  { id: 'gemini-3-flash', label: 'Gemini 3 Flash Preview', provider: 'gemini', model: 'gemini-3-flash-preview' },
  { id: 'gemini-3.1-pro', label: 'Gemini 3.1 Pro Preview', provider: 'gemini', model: 'gemini-3.1-pro-preview' },
  { id: 'gemini-3.1-flash-lite', label: 'Gemini 3.1 Flash Lite', provider: 'gemini', model: 'gemini-3.1-flash-lite-preview' },
  { id: 'ollama-qwen3', label: 'Ollama Local (qwen3:4b)', provider: 'ollama', model: 'qwen3:4b' },
  { id: 'local-instruct-lora', label: 'FORGEMIND Local LoRA (Qwen2.5-0.5B)', provider: 'local_instruct', model: 'Qwen/Qwen2.5-Coder-0.5B-Instruct' },
  { id: 'gpt-4o-mini', label: 'OpenAI · GPT-4o Mini (RAM)', provider: 'openai', model: 'gpt-4o-mini' },
  { id: 'claude-sonnet', label: 'Claude 3.7 Sonnet', provider: 'anthropic', model: 'claude-3-7-sonnet-20250219' },
  { id: 'local-ollama', label: 'OpenAI-Compatible Endpoint', provider: 'openai_compatible', model: 'qwen2.5-coder:7b' },
];

const SLASH_COMMANDS = [
  { cmd: '/plan ', desc: 'Create structured implementation plan before execution (Planning Mode)' },
  { cmd: '/grill-me ', desc: 'Interactive design interview to clarify ambiguities' },
  { cmd: '/teamwork ', desc: 'Multi-agent parallel specialist execution workflow' },
  { cmd: '/boost ', desc: 'Deep planning, verification & rigorous self-critique pass' },
  { cmd: '/goal ', desc: 'Autonomous multi-step goal loop until verified complete' },
  { cmd: '/compact', desc: 'Summarize & compact conversation context window' },
  { cmd: '/schedule ', desc: 'Open/create recurring cron schedule or timer' },
  { cmd: '/browser ', desc: 'Inspect live localhost URL in Chromium (Playwright)' },
  { cmd: '/learn ', desc: 'Persist verified engineering lesson into Memory' },
  { cmd: '/plugin', desc: 'Open Customizations, Skills, Rules, Hooks & MCP Hub' },
  { cmd: '/optimize', desc: 'Alter & optimize active file directly in workspace' },
  { cmd: '/verify', desc: 'Run workspace diagnostics & checks via Truth Engine' },
  { cmd: '/search ', desc: 'Search workspace files and code' },
  { cmd: '/fix ', desc: 'Run LangGraph Multi-Agent bug-fix workflow' },
  { cmd: '/clear', desc: 'Reset current assistant thread' },
];

interface AppliedEditState {
  relativePath: string;
  summary: string;
  content: string;
  applied: boolean;
  reverted?: boolean;
  previousContent?: string | null;
}

interface AgentToolTrace {
  step: number;
  tool: string;
  args: Record<string, unknown>;
  thought?: string;
  ok?: boolean;
  preview?: string;
}

interface ChatTurn {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  steps?: string[];
  checklist?: AgentChecklistStep[];
  toolEvents?: AgentToolTrace[];
  criticVerdict?: 'approve' | 'needs_repair';
  criticIssues?: string[];
  verificationStatus?: 'Verified' | 'Not verified';
  citedFiles?: string[];
  edits?: AppliedEditState[];
  meta?: string;
  runId?: string;
  awaitingApproval?: boolean;
  streaming?: boolean;
  isError?: boolean;
}

function flattenWorkspaceFiles(nodes: FileNode[], acc: FileNode[] = []): FileNode[] {
  for (const n of nodes) {
    if (n.type === 'file') acc.push(n);
    if (n.children && !n.ignored) flattenWorkspaceFiles(n.children, acc);
  }
  return acc;
}

const CodeBlock: React.FC<{ language: string; code: string }> = ({ language, code }) => {
  const [copied, setCopied] = useState(false);

  const handleCopy = () => {
    navigator.clipboard?.writeText(code).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  return (
    <div className="my-2 overflow-hidden rounded-[16px] border border-[var(--glass-border-subtle)] bg-[var(--bg-deep)]">
      <div className="flex items-center justify-between border-b border-[var(--glass-border-subtle)] px-3 py-1.5 text-[11px] text-[var(--text-2)]">
        <span className="font-mono">{language || 'text'}</span>
        <button
          type="button"
          onClick={handleCopy}
          className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 hover:bg-[var(--surface-hover)] hover:text-[var(--text-1)]"
        >
          {copied ? <Check className="h-3 w-3 text-[var(--lime)]" /> : <Copy className="h-3 w-3" />}
          <span>{copied ? 'Copied' : 'Copy'}</span>
        </button>
      </div>
      <pre className="overflow-x-auto p-3 font-mono text-[11.5px] leading-relaxed text-[var(--text-1)]">
        <code>{code}</code>
      </pre>
    </div>
  );
};

const MarkdownMessage: React.FC<{ content?: string; isError?: boolean }> = ({
  content,
  isError,
}) => {
  const safeContent = typeof content === 'string' ? content : String(content ?? '');
  const segments = useMemo(() => {
    const parts: Array<{ type: 'text' | 'code'; lang?: string; body: string }> = [];
    const fenceRegex = /```([a-zA-Z0-9_-]*)\n([\s\S]*?)```/g;
    let lastIndex = 0;
    let match: RegExpExecArray | null;
    while ((match = fenceRegex.exec(safeContent)) !== null) {
      if (match.index > lastIndex) {
        parts.push({ type: 'text', body: safeContent.slice(lastIndex, match.index) });
      }
      parts.push({ type: 'code', lang: match[1], body: match[2].replace(/\n$/, '') });
      lastIndex = fenceRegex.lastIndex;
    }
    if (lastIndex < safeContent.length) {
      parts.push({ type: 'text', body: safeContent.slice(lastIndex) });
    }
    return parts;
  }, [safeContent]);

  const renderInline = (text: string) => {
    const tokens = text.split(/(`[^`]+`|\*\*[^*]+\*\*)/g);
    return tokens.map((tok, i) => {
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
    });
  };

  return (
    <div className={`space-y-1.5 text-[13px] leading-[1.6] ${isError ? 'text-[var(--lime)]' : 'text-[var(--text-1)]'}`}>
      {segments.map((seg, idx) =>
        seg.type === 'code' ? (
          <CodeBlock key={idx} language={seg.lang || ''} code={seg.body} />
        ) : (
          <div key={idx} className="whitespace-pre-wrap">
            {renderInline(seg.body)}
          </div>
        )
      )}
    </div>
  );
};

export const AssistantPanel: React.FC<AssistantPanelProps> = ({
  workspacePath,
  fileTree,
  openTabs,
  activeTab,
  gitStatus,
  workspaceName,
  isDesktop,
  onOpenFile,
  onOpenEditDiff,
  onApplyEdits,
  onRevertEdit,
  onSwitchToNativeSdk,
  onClose,
  onNavigateSection,
  queuedPrompt,
}) => {
  const bridge = getBridge();
  const [input, setInput] = useState('');
  const [modelChoices, setModelChoices] = useState<ModelChoice[]>(MODEL_CHOICES);
  const [selectedModelId, setSelectedModelId] = useState<string>(MODEL_CHOICES[0].id);
  const [agentMode, setAgentMode] = useState<'agent' | 'planning' | 'chat'>('agent');
  const [autoApplyEdits, setAutoApplyEdits] = useState<boolean>(true);
  const [mentionedFiles, setMentionedFiles] = useState<string[]>([]);
  const [attachedImages, setAttachedImages] = useState<Array<{ name: string; dataUrl: string }>>([]);
  const [extOverview, setExtOverview] = useState<{
    rules: Array<{ name: string; relativePath: string }>;
    skills: Array<{ name: string; relativePath: string }>;
    workflows: Array<{ name: string; relativePath: string; content: string }>;
  }>({ rules: [], skills: [], workflows: [] });
  const [showMentionPicker, setShowMentionPicker] = useState(false);
  const [showSlashPicker, setShowSlashPicker] = useState(false);
  const mediaInputRef = useRef<HTMLInputElement>(null);

  const [health, setHealth] = useState<EngineHealth | null>(null);
  const [startingEngine, setStartingEngine] = useState(false);
  const [showKeyConfig, setShowKeyConfig] = useState(false);
  const [keyInput, setKeyInput] = useState('');
  const [localUrlInput, setLocalUrlInput] = useState('http://localhost:11434/v1');
  const [sending, setSending] = useState(false);

  const [turns, setTurns] = useState<ChatTurn[]>([]);
  const [expandedSteps, setExpandedSteps] = useState<Record<string, boolean>>({});
  const scrollRef = useRef<HTMLDivElement>(null);
  const abortRef = useRef<AbortController | null>(null);

  const selectedChoice = useMemo(
    () => modelChoices.find((m) => m.id === selectedModelId) ?? modelChoices[0],
    [modelChoices, selectedModelId]
  );

  const allFiles = useMemo(() => flattenWorkspaceFiles(fileTree), [fileTree]);

  const refreshHealth = async () => {
    try {
      const h = await engineClient.getHealth();
      setHealth(h);
    } catch {
      setHealth(null);
    }
  };

  useEffect(() => {
    refreshHealth();
    const timer = setInterval(refreshHealth, 8000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!workspacePath) return;
    engineClient
      .getExtensionsOverview(workspacePath)
      .then((ov) =>
        setExtOverview({
          rules: ov.rules || [],
          skills: ov.skills || [],
          workflows: ov.workflows || [],
        })
      )
      .catch(() => {});
  }, [workspacePath]);

  useEffect(() => {
    if (queuedPrompt?.text) {
      setInput(queuedPrompt.text);
    }
  }, [queuedPrompt]);

  const scrollToBottom = () => {
    setTimeout(() => {
      scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: 'smooth' });
    }, 30);
  };

  const handleStartEngine = async () => {
    setStartingEngine(true);
    try {
      const res = await bridge.engine.start();
      const errMsg = res.error;
      if (!res.started && errMsg) {
        setTurns((prev) => [
          ...prev,
          {
            id: `${Date.now()}`,
            role: 'assistant',
            isError: true,
            content: errMsg,
          },
        ]);
      } else {
        setTimeout(refreshHealth, 1200);
      }
    } finally {
      setStartingEngine(false);
    }
  };

  const handleSaveProviderConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const payload =
        selectedChoice.provider === 'openai_compatible' || selectedChoice.provider === 'ollama'
          ? { provider: selectedChoice.provider, base_url: localUrlInput || 'http://localhost:11434' }
          : { provider: selectedChoice.provider, api_key: keyInput };
      const res = await engineClient.configureProvider(payload);
      setHealth((prev) =>
        prev ? { ...prev, model_providers: res.model_providers } : prev
      );
      const discovered = res.discovered_models ?? [];
      if (discovered.length > 0 && selectedChoice.provider === 'gemini') {
        const dynamicGemini: ModelChoice[] = discovered.slice(0, 18).map((m) => ({
          id: `gemini-dyn-${m}`,
          label: m,
          provider: 'gemini',
          model: m,
        }));
        setModelChoices((prev) => [
          ...dynamicGemini,
          ...prev.filter((c) => c.provider !== 'gemini'),
        ]);
        const preferred =
          dynamicGemini.find((d) => d.model === 'gemini-3-flash-preview') ??
          dynamicGemini.find((d) => d.model === 'gemini-3.1-pro-preview') ??
          dynamicGemini.find((d) => d.model === selectedChoice.model) ??
          dynamicGemini[0];
        if (preferred) setSelectedModelId(preferred.id);
      }
      setKeyInput('');
      setShowKeyConfig(false);
      setTurns((prev) => [
        ...prev,
        {
          id: `${Date.now()}`,
          role: 'assistant',
          content:
            discovered.length > 0
              ? `Configured **${selectedChoice.provider}** (${discovered.length} available model(s) discovered: \`${discovered.slice(0, 4).join('`, `')}\`). You can now ask questions or modify workspace files.`
              : `Configured **${selectedChoice.label}** (${selectedChoice.provider}) in backend RAM.`,
        },
      ]);
      scrollToBottom();
    } catch (err) {
      setTurns((prev) => [
        ...prev,
        {
          id: `${Date.now()}`,
          role: 'assistant',
          isError: true,
          content: err instanceof Error ? err.message : 'Failed to configure provider',
        },
      ]);
    }
  };

  const handleInputChange = (val: string) => {
    setInput(val);
    setShowMentionPicker(val.endsWith('@'));
    setShowSlashPicker(val.startsWith('/') && !val.includes(' '));
  };

  const sendChatRequest = async (promptText: string, displayLabel?: string) => {
    const userTurn: ChatTurn = {
      id: `u-${Date.now()}`,
      role: 'user',
      content: displayLabel || promptText,
      citedFiles: mentionedFiles.length ? [...mentionedFiles] : undefined,
    };
    const nextHistory = [...turns, { ...userTurn, content: promptText }];
    setTurns([...turns, userTurn]);
    scrollToBottom();

    setSending(true);
    try {
      if (selectedChoice.provider === 'openai' && engineClient.openAiHasSessionToken()) {
        const streamTurnId = `a-stream-${Date.now()}`;
        setTurns((prev) => [
          ...prev,
          {
            id: streamTurnId,
            role: 'assistant',
            content: '',
            streaming: true,
            steps: ['Streaming live GPT-4o Mini response from RAM-only OpenAI session...'],
            meta: 'OpenAI · gpt-4o-mini (RAM)',
          },
        ]);
        const ctrl = new AbortController();
        abortRef.current = ctrl;
        let accumulated = '';
        await engineClient.openAiStream(
          {
            messages: nextHistory.map((t) => ({ role: t.role, content: t.content })),
            system_prompt: `You are Forgemind Assistant in project ${workspaceName}.`,
          },
          (ev) => {
            if (ev.type === 'delta' && ev.delta) {
              accumulated += ev.delta;
              setTurns((prev) =>
                prev.map((t) => (t.id === streamTurnId ? { ...t, content: accumulated } : t))
              );
            } else if (ev.type === 'error' && ev.message) {
              setTurns((prev) =>
                prev.map((t) =>
                  t.id === streamTurnId
                    ? { ...t, isError: true, streaming: false, content: ev.message || 'Stream error' }
                    : t
                )
              );
            } else if (ev.type === 'done') {
              setTurns((prev) =>
                prev.map((t) =>
                  t.id === streamTurnId
                    ? { ...t, streaming: false, content: ev.content || accumulated }
                    : t
                )
              );
            }
          },
          ctrl.signal
        );
        scrollToBottom();
        return;
      }

      const openFilesPayload = openTabs
        .filter((t) => !t.isDiff && !t.binary && !t.tooLarge)
        .slice(0, 4)
        .map((t) => ({ relativePath: t.relativePath, content: t.content }));

      const res = await engineClient.chat({
        project_id: (workspaceName || 'forgemind').toLowerCase(),
        workspace_root: workspacePath,
        provider: selectedChoice.provider,
        model: selectedChoice.model,
        messages: nextHistory.map((t) => ({ role: t.role, content: t.content })),
        active_file: activeTab && !activeTab.isDiff ? activeTab.relativePath : undefined,
        active_file_content: activeTab && !activeTab.isDiff ? activeTab.content : undefined,
        cursor_line: activeTab?.cursorLine,
        git_branch: gitStatus.branch,
        mentioned_files: mentionedFiles,
        workspace_files: allFiles.map((f) => f.relativePath),
        open_files: openFilesPayload,
      });

      let appliedEdits: AppliedEditState[] = (res.proposed_edits ?? []).map((e) => ({
        relativePath: e.relative_path,
        summary: e.summary,
        content: e.content,
        applied: false,
      }));

      if (autoApplyEdits && res.proposed_edits && res.proposed_edits.length > 0) {
        const snapshots = await onApplyEdits(res.proposed_edits);
        appliedEdits = res.proposed_edits.map((e, i) => ({
          relativePath: e.relative_path,
          summary: e.summary,
          content: e.content,
          applied: true,
          reverted: false,
          previousContent: snapshots[i]?.previousContent ?? null,
        }));
      }

      setTurns((prev) => [
        ...prev,
        {
          id: `a-${Date.now()}`,
          role: 'assistant',
          content: res.reply,
          edits: appliedEdits.length ? appliedEdits : undefined,
          steps: [
            `Inspected ${res.cited_files.length} workspace file(s) inside untrusted-data boundary`,
            `Retrieved ${res.related_lessons.length} accepted Experience Memory lesson(s)`,
            ...(appliedEdits.length
              ? [
                  `${autoApplyEdits ? 'Applied' : 'Proposed'} ${appliedEdits.length} workspace file edit(s)`,
                ]
              : []),
            `Completed via ${res.provider} (${res.model})`,
          ],
          citedFiles: res.cited_files,
          meta: `${res.input_tokens} in / ${res.output_tokens} out · $${res.estimated_cost_usd.toFixed(4)}`,
        },
      ]);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Assistant request failed';
      setTurns((prev) => [
        ...prev,
        {
          id: `a-${Date.now()}`,
          role: 'assistant',
          isError: true,
          content: msg,
        },
      ]);
      if (msg.toLowerCase().includes('not set') || msg.toLowerCase().includes('configure')) {
        setShowKeyConfig(true);
      }
    } finally {
      setSending(false);
      scrollToBottom();
    }
  };

  const stopActiveRun = () => {
    abortRef.current?.abort();
    abortRef.current = null;
    setSending(false);
  };

  const syncAgentSnapshots = async (snapshots: AgentEditSnapshot[]) => {
    if (!snapshots.length || !autoApplyEdits) return;
    await onApplyEdits(
      snapshots.map((s) => ({
        relative_path: s.relativePath,
        summary: s.summary,
        content: s.content,
      }))
    );
  };

  const sendAgentRequest = async (goalText: string, displayLabel?: string) => {
    const userTurn: ChatTurn = {
      id: `u-${Date.now()}`,
      role: 'user',
      content: displayLabel || goalText,
      citedFiles: mentionedFiles.length ? [...mentionedFiles] : undefined,
    };
    const streamId = `a-${Date.now() + 1}`;
    const placeholderTurn: ChatTurn = {
      id: streamId,
      role: 'assistant',
      content: '',
      checklist: [],
      toolEvents: [],
      streaming: true,
    };
    setTurns((prev) => [...prev, userTurn, placeholderTurn]);
    setExpandedSteps((prev) => ({ ...prev, [streamId]: true }));
    scrollToBottom();

    const controller = new AbortController();
    abortRef.current = controller;
    setSending(true);
    const collectedSnapshots: AgentEditSnapshot[] = [];

    try {
      await engineClient.streamAgentRun(
        {
          project_id: (workspaceName || 'forgemind').toLowerCase(),
          workspace_root: workspacePath,
          goal: goalText,
          provider: selectedChoice.provider,
          model: selectedChoice.model,
          active_file: activeTab && !activeTab.isDiff ? activeTab.relativePath : undefined,
          mentioned_files: mentionedFiles,
          auto_apply: autoApplyEdits,
          max_steps: 8,
        },
        (ev) => {
          if (ev.type === 'checklist') {
            setTurns((prev) =>
              prev.map((t) => (t.id === streamId ? { ...t, checklist: ev.steps, runId: ev.run_id } : t))
            );
          } else if (ev.type === 'tool_call') {
            setTurns((prev) =>
              prev.map((t) =>
                t.id === streamId
                  ? {
                      ...t,
                      toolEvents: [
                        ...(t.toolEvents ?? []),
                        { step: ev.step, tool: ev.tool, args: ev.args, thought: ev.thought },
                      ],
                    }
                  : t
              )
            );
            scrollToBottom();
          } else if (ev.type === 'tool_result') {
            if (ev.snapshot) collectedSnapshots.push(ev.snapshot);
            setTurns((prev) =>
              prev.map((t) => {
                if (t.id !== streamId) return t;
                const updated = (t.toolEvents ?? []).map((item) =>
                  item.step === ev.step && item.tool === ev.tool && item.ok === undefined
                    ? { ...item, ok: ev.ok, preview: ev.preview }
                    : item
                );
                return { ...t, toolEvents: updated };
              })
            );
          } else if (ev.type === 'critic_review') {
            setTurns((prev) =>
              prev.map((t) =>
                t.id === streamId
                  ? { ...t, criticVerdict: ev.verdict, criticIssues: ev.issues }
                  : t
              )
            );
          } else if (ev.type === 'error') {
            const errText = ev.detail || ev.message || 'Agent run failed without error details.';
            setTurns((prev) =>
              prev.map((t) =>
                t.id === streamId
                  ? { ...t, isError: true, streaming: false, content: errText }
                  : t
              )
            );
            if (ev.status_code === 428 || errText.toLowerCase().includes('api_key') || errText.toLowerCase().includes('not configured')) {
              setShowKeyConfig(true);
            }
          } else if (ev.type === 'done') {
            const snapList = Array.isArray(ev.snapshots) ? ev.snapshots : [];
            const finalSnaps = snapList.length ? snapList : collectedSnapshots;
            const editsState: AppliedEditState[] = finalSnaps.map((s) => ({
              relativePath: s.relativePath,
              summary: s.summary,
              content: s.content,
              applied: autoApplyEdits,
              reverted: false,
              previousContent: s.previousContent,
            }));
            setTurns((prev) =>
              prev.map((t) =>
                t.id === streamId
                  ? {
                      ...t,
                      streaming: false,
                      content: ev.final_answer || 'Completed.',
                      criticVerdict: ev.critic_verdict,
                      verificationStatus: ev.verification_status,
                      citedFiles: ev.modified_files ?? [],
                      edits: editsState.length ? editsState : undefined,
                      meta: `${ev.input_tokens ?? 0} in / ${ev.output_tokens ?? 0} out · $${(ev.estimated_cost_usd ?? 0).toFixed(4)}`,
                    }
                  : t
              )
            );
          }
        },
        controller.signal
      );
      if (collectedSnapshots.length > 0 && autoApplyEdits) {
        await syncAgentSnapshots(collectedSnapshots);
      }
    } catch (err) {
      if ((err as Error).name === 'AbortError') {
        setTurns((prev) =>
          prev.map((t) =>
            t.id === streamId
              ? { ...t, streaming: false, content: t.content || 'Agent run cancelled by operator.' }
              : t
          )
        );
      } else {
        const msg = err instanceof Error ? err.message : 'Autonomous agent run failed';
        setTurns((prev) =>
          prev.map((t) =>
            t.id === streamId ? { ...t, streaming: false, isError: true, content: msg } : t
          )
        );
      }
    } finally {
      abortRef.current = null;
      setSending(false);
      scrollToBottom();
    }
  };

  const runSlashAction = async (raw: string): Promise<boolean> => {
    const trimmed = raw.trim();
    if (trimmed === '/clear') {
      setTurns([]);
      setMentionedFiles([]);
      return true;
    }

    if (trimmed === '/optimize' || trimmed.startsWith('/optimize ')) {
      const extra = trimmed.slice(9).trim();
      const target =
        activeTab && !activeTab.isDiff
          ? activeTab.relativePath
          : mentionedFiles[0] || 'the current workspace files';
      const prompt = `Alter and optimize ${target} for clarity, safety, and performance${
        extra ? ` (${extra})` : ''
      }. Return complete updated code inside <forgemind_edit> tags.`;
      await sendChatRequest(prompt, trimmed);
      return true;
    }

    if (trimmed === '/verify') {
      const userTurn: ChatTurn = { id: `u-${Date.now()}`, role: 'user', content: trimmed };
      setTurns((prev) => [...prev, userTurn]);
      setSending(true);
      try {
        const diags = await bridge.workspace.getDiagnostics(workspacePath);
        const summary =
          diags.length === 0
            ? 'Workspace diagnostics passed with 0 errors.'
            : `Found ${diags.length} diagnostic(s):\n` +
              diags
                .slice(0, 8)
                .map((d) => `- \`${d.relativePath}:${d.line}\` [${d.code}] ${d.message}`)
                .join('\n');
        setTurns((prev) => [
          ...prev,
          {
            id: `a-${Date.now()}`,
            role: 'assistant',
            content: summary,
            steps: ['Ran TypeScript & JSON diagnostics on active workspace'],
            citedFiles: Array.from(new Set(diags.slice(0, 5).map((d) => d.relativePath))),
            meta: 'Local Truth Check',
          },
        ]);
      } finally {
        setSending(false);
        scrollToBottom();
      }
      return true;
    }

    if (trimmed.startsWith('/search ')) {
      const query = trimmed.slice(8).trim();
      const userTurn: ChatTurn = { id: `u-${Date.now()}`, role: 'user', content: trimmed };
      setTurns((prev) => [...prev, userTurn]);
      setSending(true);
      try {
        const matches = await bridge.workspace.searchFiles(workspacePath, query);
        const cited = Array.from(new Set(matches.slice(0, 6).map((m) => m.relativePath)));
        const summary =
          matches.length === 0
            ? `No workspace matches found for "${query}".`
            : `Found ${matches.length} match(es) for "${query}":\n` +
              matches
                .slice(0, 8)
                .map((m) => `- \`${m.relativePath}:${m.line}\` — ${m.preview}`)
                .join('\n');
        setTurns((prev) => [
          ...prev,
          {
            id: `a-${Date.now()}`,
            role: 'assistant',
            content: summary,
            steps: [`Searched workspace files for "${query}"`],
            citedFiles: cited,
            meta: `${matches.length} matches`,
          },
        ]);
      } finally {
        setSending(false);
        scrollToBottom();
      }
      return true;
    }

    if (trimmed === '/plugin' || trimmed === '/skills') {
      onNavigateSection('domain-hub');
      return true;
    }

    if (trimmed.startsWith('/schedule')) {
      onNavigateSection('domain-hub');
      return true;
    }

    if (trimmed === '/compact') {
      setTurns((prev) => [
        {
          id: `compact-${Date.now()}`,
          role: 'assistant',
          content: `Compacted ${prev.length} prior turn(s) into active session memory.`,
        },
      ]);
      return true;
    }

    if (trimmed.startsWith('/browser ')) {
      const targetUrl = trimmed.slice(9).trim();
      setTurns((prev) => [...prev, { id: `u-${Date.now()}`, role: 'user', content: trimmed }]);
      setSending(true);
      try {
        const res = await engineClient.inspectBrowser({
          url: targetUrl,
          workspace_root: workspacePath,
          screenshot_rel_path: '.forgemind/screenshots/slash-browser.png',
        });
        setTurns((prev) => [
          ...prev,
          {
            id: `a-${Date.now()}`,
            role: 'assistant',
            content: res.passed
              ? `Browser verified **${res.url}** (Title: ${res.title}, DOM: ${res.root_html_len} chars, 0 errors).`
              : `Browser check issues at **${res.url}**: ${[...res.page_errors, ...res.console_errors, res.error || ''].filter(Boolean).join('; ')}`,
            verificationStatus: res.passed ? 'Verified' : 'Not verified',
          },
        ]);
      } catch (err) {
        setTurns((prev) => [
          ...prev,
          {
            id: `a-${Date.now()}`,
            role: 'assistant',
            isError: true,
            content: err instanceof Error ? err.message : 'Browser check failed',
          },
        ]);
      } finally {
        setSending(false);
        scrollToBottom();
      }
      return true;
    }

    if (trimmed.startsWith('/plan ')) {
      const planGoal = trimmed.slice(6).trim();
      setTurns((prev) => [...prev, { id: `u-${Date.now()}`, role: 'user', content: trimmed }]);
      setSending(true);
      try {
        const detail = await engineClient.startHarnessSession({
          project_id: (workspaceName || 'forgemind').toLowerCase(),
          workspace_root: workspacePath,
          goal: planGoal,
          provider: selectedChoice.provider,
          model: selectedChoice.model,
          require_approval: true,
          verify_in_browser: false,
        });
        const sess = (detail.session || {}) as Record<string, unknown>;
        const apprs = (detail.approvals || []) as Array<Record<string, unknown>>;
        setTurns((prev) => [
          ...prev,
          {
            id: `a-${Date.now()}`,
            role: 'assistant',
            content: `Planning Mode paused at **${String(sess.state || 'WAITING_FOR_APPROVAL')}**: ${String(sess.result_summary || sess.error || 'Review planned edits in Live Preview & Artifacts.')}`,
            steps: ((detail.steps || []) as Array<Record<string, unknown>>).map((s) => String(s.title)),
            runId: String(sess.id || ''),
            isError: String(sess.state) === 'FAILED',
          },
        ]);
        if (apprs.length > 0) onNavigateSection('live-preview');
      } catch (err) {
        setTurns((prev) => [
          ...prev,
          {
            id: `a-${Date.now()}`,
            role: 'assistant',
            isError: true,
            content: err instanceof Error ? err.message : 'Planning failed',
          },
        ]);
      } finally {
        setSending(false);
        scrollToBottom();
      }
      return true;
    }

    if (trimmed.startsWith('/fix ')) {
      const bugDesc = trimmed.slice(5).trim();
      const userTurn: ChatTurn = { id: `u-${Date.now()}`, role: 'user', content: trimmed };
      setTurns((prev) => [...prev, userTurn]);
      setSending(true);
      try {
        const targetFiles =
          mentionedFiles.length > 0
            ? mentionedFiles
            : activeTab && !activeTab.isDiff
              ? [activeTab.relativePath]
              : [];
        const res = await engineClient.startBugFixRun({
          project_id: (workspaceName || 'forgemind').toLowerCase(),
          workspace_root: workspacePath,
          bug_description: bugDesc,
          target_files: targetFiles,
          provider: selectedChoice.provider,
          model: selectedChoice.model,
          require_human_approval: true,
          verify_command: 'npm',
          verify_args: ['test'],
        });
        const history = Array.isArray(res.history) ? res.history.map(String) : [];
        const status = String(res.status || 'unknown');
        const errText = res.error ? `\n\nError: ${String(res.error)}` : '';
        setTurns((prev) => [
          ...prev,
          {
            id: `a-${Date.now()}`,
            role: 'assistant',
            content: `LangGraph bug-fix workflow status: **${status}**${errText}`,
            steps: history.map((h, i) => `${i + 1}. Executed ${h}`),
            citedFiles: targetFiles,
            runId: typeof res.run_id === 'string' ? res.run_id : undefined,
            awaitingApproval: status === 'awaiting_approval',
            isError: status === 'failed',
            meta: `LangGraph · ${selectedChoice.model}`,
          },
        ]);
      } catch (err) {
        setTurns((prev) => [
          ...prev,
          {
            id: `a-${Date.now()}`,
            role: 'assistant',
            isError: true,
            content: err instanceof Error ? err.message : 'Bug-fix workflow failed',
          },
        ]);
      } finally {
        setSending(false);
        scrollToBottom();
      }
      return true;
    }

    return false;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = input.trim();
    if (!trimmed || sending) return;
    setInput('');
    setShowMentionPicker(false);
    setShowSlashPicker(false);

    if (trimmed.startsWith('/')) {
      const handled = await runSlashAction(trimmed);
      if (handled) return;
    }

    if (agentMode === 'planning') {
      await runSlashAction(`/plan ${trimmed}`);
      return;
    }

    if (agentMode === 'agent') {
      await sendAgentRequest(
        attachedImages.length
          ? `${trimmed}\n\n[Attached media: ${attachedImages.map((img) => img.name).join(', ')}]`
          : trimmed
      );
      setAttachedImages([]);
    } else {
      await sendChatRequest(trimmed);
      setAttachedImages([]);
    }
  };

  const handleManualApplyEdit = async (turnId: string, editIndex: number) => {
    const turn = turns.find((t) => t.id === turnId);
    const edit = turn?.edits?.[editIndex];
    if (!edit) return;
    const snapshots = await onApplyEdits([
      {
        relative_path: edit.relativePath,
        summary: edit.summary,
        content: edit.content,
      },
    ]);
    setTurns((prev) =>
      prev.map((t) =>
        t.id === turnId
          ? {
              ...t,
              edits: t.edits?.map((item, idx) =>
                idx === editIndex
                  ? {
                      ...item,
                      applied: true,
                      reverted: false,
                      previousContent: snapshots[0]?.previousContent ?? null,
                    }
                  : item
              ),
            }
          : t
      )
    );
  };

  const handleManualRevertEdit = async (turnId: string, editIndex: number) => {
    const turn = turns.find((t) => t.id === turnId);
    const edit = turn?.edits?.[editIndex];
    if (!edit || !edit.applied) return;
    await onRevertEdit(edit.relativePath, edit.previousContent ?? null);
    setTurns((prev) =>
      prev.map((t) =>
        t.id === turnId
          ? {
              ...t,
              edits: t.edits?.map((item, idx) =>
                idx === editIndex ? { ...item, applied: false, reverted: true } : item
              ),
            }
          : t
      )
    );
  };

  const providerConfigured = Boolean(health?.model_providers?.[selectedChoice.provider]);

  return (
    <aside className="relative flex h-full flex-col bg-transparent">
      {/* Header */}
      <div className="flex h-11 shrink-0 items-center justify-between border-b border-[var(--glass-border-subtle)] px-3.5">
        <span className="lg-panel-title truncate">
          Forgemind engine
        </span>
        <div className="flex items-center gap-1 text-[var(--text-2)]">
          {onSwitchToNativeSdk && (
            <button
              type="button"
              onClick={onSwitchToNativeSdk}
              className="mr-1 rounded-full border border-[var(--glass-border)] bg-[var(--surface-secondary)] px-2 py-0.5 text-[10.5px] font-medium text-[var(--text-1)] hover:bg-[var(--surface-hover)]"
            >
              Gemini SDK
            </button>
          )}
          <button
            type="button"
            onClick={() => setTurns([])}
            aria-label="New chat"
            title="New chat (/clear)"
            className="rounded-full p-1.5 hover:bg-[var(--surface-hover)] hover:text-[var(--text-1)]"
          >
            <Plus className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setShowKeyConfig((v) => !v)}
            aria-label="Configure AI provider"
            title="Configure AI provider key or local endpoint"
            className={`rounded-full p-1.5 hover:bg-[var(--surface-hover)] ${
              showKeyConfig ? 'bg-[var(--cobalt-soft)] text-[var(--cobalt-text)]' : 'hover:text-[var(--text-1)]'
            }`}
          >
            <KeyRound className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => onNavigateSection('live-preview')}
            aria-label="Open Live preview and artifacts"
            title="Live app preview & artifacts"
            className="rounded-full p-1.5 hover:bg-[var(--surface-hover)] hover:text-[var(--text-1)]"
          >
            <Globe className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => onNavigateSection('agent-command-center')}
            aria-label="Open Agent command center"
            title="Agent command center"
            className="rounded-full p-1.5 hover:bg-[var(--surface-hover)] hover:text-[var(--text-1)]"
          >
            <Clock className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Forgemind panel"
            title="Close panel (Ctrl+Shift+A)"
            className="rounded-full p-1.5 hover:bg-[var(--surface-hover)] hover:text-[var(--text-1)]"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Subtle Connection & Auto-Apply Strip */}
      <div className="flex items-center justify-between border-b border-[var(--glass-border-subtle)] px-3.5 py-2 text-[11.5px] text-[var(--text-2)]">
        {!health ? (
          <>
            <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--lime-border)] bg-[var(--lime-soft)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--lime)]">
              <span className="h-1.5 w-1.5 rounded-full bg-[var(--lime)]" aria-hidden="true" />
              engine offline
            </span>
            <div className="flex items-center gap-2">
              {isDesktop && (
                <button
                  type="button"
                  disabled={startingEngine}
                  onClick={handleStartEngine}
                  className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-medium text-[var(--cobalt-text)] hover:bg-[var(--surface-hover)] disabled:opacity-50"
                >
                  <Play className="h-3 w-3" />
                  {startingEngine ? 'Starting...' : 'Start engine'}
                </button>
              )}
              <button
                type="button"
                aria-label="Retry engine connection"
                onClick={refreshHealth}
                title="Retry connection"
                className="rounded-full p-1 hover:bg-[var(--surface-hover)] hover:text-[var(--text-1)]"
              >
                <RefreshCw className="h-3 w-3" />
              </button>
            </div>
          </>
        ) : (
          <>
            <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--lime-border)] bg-[var(--lime-soft)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--lime)]">
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  providerConfigured ? 'bg-[var(--lime)] shadow-[0_0_8px_var(--lime)]' : 'bg-[var(--cobalt-text)]'
                }`}
              />
              <span>
                {providerConfigured
                  ? `${selectedChoice.provider} ready`
                  : `${selectedChoice.provider} key needed`}
              </span>
            </span>
            <div className="flex items-center gap-2.5">
              <label
                title="Automatically write proposed code edits to workspace files & Monaco"
                className="flex cursor-pointer items-center gap-1.5 text-[11px] text-[var(--text-2)]"
              >
                <input
                  type="checkbox"
                  checked={autoApplyEdits}
                  onChange={(e) => setAutoApplyEdits(e.target.checked)}
                  className="h-3.5 w-3.5 accent-[var(--cobalt)]"
                />
                <span>Auto-apply</span>
              </label>
              <button
                type="button"
                onClick={() => setShowKeyConfig((v) => !v)}
                className="rounded-full px-2 py-0.5 text-[11px] font-medium text-[var(--cobalt-text)] hover:bg-[var(--surface-hover)]"
              >
                {providerConfigured ? 'Provider' : 'Configure key'}
              </button>
            </div>
          </>
        )}
      </div>

      {/* Inline Provider Key / Local Endpoint Configurator */}
      {showKeyConfig &&
        (selectedChoice.provider === 'openai' ? (
          <div className="border-b border-[var(--glass-border-subtle)] bg-[var(--surface-subtle)] p-3">
            <OpenAIConnectionCard
              compact
              onStatusChange={() => refreshHealth()}
              onClose={() => setShowKeyConfig(false)}
            />
          </div>
        ) : (
        <form
          onSubmit={handleSaveProviderConfig}
          className="space-y-2.5 border-b border-[var(--glass-border-subtle)] bg-[var(--surface-subtle)] p-3.5 text-xs"
        >
          <div className="font-semibold text-[var(--text-1)]">
            Connect {selectedChoice.label} (in-memory only)
          </div>
          {selectedChoice.provider === 'openai_compatible' || selectedChoice.provider === 'ollama' ? (
            <input
              value={localUrlInput}
              onChange={(e) => setLocalUrlInput(e.target.value)}
              placeholder={
                selectedChoice.provider === 'ollama'
                  ? 'http://localhost:11434'
                  : 'http://localhost:11434/v1'
              }
              className="w-full rounded-full border border-[var(--glass-border)] bg-[var(--bg-deep)] px-3 py-1.5 font-mono text-[11.5px] text-[var(--text-1)] outline-none focus:border-[var(--cobalt-text)]"
            />
          ) : selectedChoice.provider === 'local_instruct' ? (
            <div className="text-[11.5px] text-[var(--text-2)]">
              Uses FORGEMIND fine-tuned LoRA adapter at <code className="font-mono">lm-from-scratch/models/lora_antigravity</code>.
            </div>
          ) : (
            <input
              type="password"
              value={keyInput}
              onChange={(e) => setKeyInput(e.target.value)}
              placeholder={`Paste your ${selectedChoice.provider.toUpperCase()} API key...`}
              className="w-full rounded-full border border-[var(--glass-border)] bg-[var(--bg-deep)] px-3 py-1.5 font-mono text-[11.5px] text-[var(--text-1)] outline-none focus:border-[var(--cobalt-text)]"
            />
          )}
          <div className="text-[11px] text-[var(--text-3)]">
            Keys stay strictly in Python backend RAM for live model calls.
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowKeyConfig(false)}
              className="lg-btn-secondary px-3 py-1 text-[11px]"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={!health}
              className="lg-btn-cobalt px-3 py-1 text-[11px] disabled:opacity-40"
            >
              Connect
            </button>
          </div>
        </form>
        ))}

      {/* Chat Thread */}
      <div
        ref={scrollRef}
        className="flex-1 overflow-y-auto px-3.5 py-3 text-[13px] leading-relaxed text-[var(--text-1)]"
      >
        {turns.length === 0 ? (
          <div className="space-y-2.5 text-[12.5px] text-[var(--text-2)]">
            <p className="text-[var(--text-1)]">
              Ready in <span className="font-semibold text-[var(--cobalt-text)]">{workspaceName}</span> ({gitStatus.branch}).
              {activeTab && !activeTab.isDiff
                ? ` Active buffer: ${activeTab.relativePath}.`
                : ''}
            </p>
            <div className="space-y-1.5 text-[12px] text-[var(--text-2)]">
              <div>• Ask to create, alter, or optimize files — changes reflect directly in Explorer &amp; Monaco</div>
              <div>• Type <span className="font-mono text-[var(--cobalt-text)]">@</span> to attach workspace files</div>
              <div>• Run <span className="font-mono text-[var(--cobalt-text)]">/optimize</span>, <span className="font-mono text-[var(--cobalt-text)]">/verify</span>, <span className="font-mono text-[var(--cobalt-text)]">/search</span>, or <span className="font-mono text-[var(--cobalt-text)]">/fix</span></div>
            </div>
          </div>
        ) : (
          <div className="space-y-3.5">
            {turns.map((turn) => {
              if (turn.role === 'user') {
                return (
                  <div key={turn.id} className="space-y-1">
                    <div className="rounded-[16px] border border-[var(--glass-border-subtle)] bg-[var(--surface-secondary)] px-3 py-2 text-[12.5px] text-[var(--text-1)]">
                      {turn.content}
                    </div>
                  </div>
                );
              }

              const isExpanded = Boolean(expandedSteps[turn.id]);
              return (
                <div key={turn.id} className="space-y-2 border-b border-[var(--glass-border-subtle)] pb-3 last:border-0">
                  {turn.checklist && turn.checklist.length > 0 && (
                    <div className="rounded-[16px] border border-[var(--glass-border-subtle)] bg-[var(--surface-subtle)] px-3 py-2">
                      <button
                        type="button"
                        onClick={() =>
                          setExpandedSteps((p) => ({ ...p, [turn.id]: !p[turn.id] }))
                        }
                        className="flex w-full items-center justify-between text-[11.5px] text-[var(--text-2)] hover:text-[var(--text-1)]"
                      >
                        <span className="flex items-center gap-1.5">
                          {isExpanded ? (
                            <ChevronDown className="h-3.5 w-3.5" />
                          ) : (
                            <ChevronRight className="h-3.5 w-3.5" />
                          )}
                          <span>
                            Agent workflow ({turn.checklist.filter((c) => c.status === 'done').length}/
                            {turn.checklist.length})
                          </span>
                        </span>
                        {turn.verificationStatus && (
                          <span
                            className={`rounded-full px-2 py-0.5 text-[10.5px] font-medium ${
                              turn.verificationStatus === 'Verified'
                                ? 'border border-[var(--lime-border)] bg-[var(--lime-soft)] text-[var(--lime)]'
                                : 'bg-[var(--surface-secondary)] text-[var(--text-2)]'
                            }`}
                          >
                            {turn.verificationStatus}
                          </span>
                        )}
                      </button>

                      {isExpanded && (
                        <div className="mt-2 space-y-1.5">
                          <div className="space-y-1 border-l border-[var(--glass-border-subtle)] pl-2.5">
                            {turn.checklist.map((step, i) => (
                              <div key={i} className="flex items-center gap-1.5 text-[11.5px]">
                                <span
                                  className={`h-1.5 w-1.5 rounded-full ${
                                    step.status === 'done'
                                      ? 'bg-[var(--lime)]'
                                      : step.status === 'in_progress'
                                        ? 'animate-pulse bg-[var(--cobalt-text)]'
                                        : 'bg-[var(--text-3)]'
                                  }`}
                                />
                                <span
                                  className={
                                    step.status === 'in_progress'
                                      ? 'text-[var(--text-1)]'
                                      : step.status === 'done'
                                        ? 'text-[var(--text-2)]'
                                        : 'text-[var(--text-3)]'
                                  }
                                >
                                  {step.title}
                                </span>
                              </div>
                            ))}
                          </div>

                          {turn.toolEvents && turn.toolEvents.length > 0 && (
                            <div className="space-y-1 pt-1">
                              {turn.toolEvents.map((ev, idx) => (
                                <div
                                  key={`${ev.step}-${ev.tool}-${idx}`}
                                  className="rounded-[14px] border border-[var(--glass-border-subtle)] bg-[var(--bg-deep)] px-2.5 py-1.5 text-[11px]"
                                >
                                  <div className="flex items-center justify-between gap-2">
                                    <span className="flex items-center gap-1.5 font-mono text-[var(--text-1)]">
                                      {ev.tool === 'run_check' ? (
                                        <Terminal className="h-3 w-3 text-[var(--cobalt-text)]" />
                                      ) : ev.tool === 'search_code' ? (
                                        <Search className="h-3 w-3 text-[var(--cobalt-text)]" />
                                      ) : (
                                        <FileCode2 className="h-3 w-3 text-[var(--cobalt-text)]" />
                                      )}
                                      <span>{ev.tool}</span>
                                      {typeof ev.args?.path === 'string' && (
                                        <span className="text-[var(--text-2)]">{ev.args.path}</span>
                                      )}
                                      {typeof ev.args?.query === 'string' && (
                                        <span className="text-[var(--text-2)]">&quot;{ev.args.query}&quot;</span>
                                      )}
                                      {typeof ev.args?.command === 'string' && (
                                        <span className="text-[var(--text-2)]">{ev.args.command}</span>
                                      )}
                                    </span>
                                    <span
                                      className={
                                        ev.ok === undefined
                                          ? 'text-[var(--cobalt-text)]'
                                          : ev.ok
                                            ? 'text-[var(--lime)]'
                                            : 'text-[var(--text-2)]'
                                      }
                                    >
                                      {ev.ok === undefined ? 'running' : ev.ok ? 'ok' : 'failed'}
                                    </span>
                                  </div>
                                  {ev.thought && (
                                    <div className="mt-0.5 truncate text-[10.5px] text-[var(--text-3)]">
                                      {ev.thought}
                                    </div>
                                  )}
                                </div>
                              ))}
                            </div>
                          )}

                          {turn.criticVerdict && (
                            <div className="flex items-center justify-between rounded-[14px] border border-[var(--glass-border-subtle)] bg-[var(--bg-deep)] px-2.5 py-1.5 text-[11px] text-[var(--text-2)]">
                              <span className="flex items-center gap-1.5">
                                <ShieldCheck className="h-3 w-3 text-[var(--cobalt-text)]" />
                                Critic review: {turn.criticVerdict}
                              </span>
                              {turn.meta && <span className="text-[var(--text-3)]">{turn.meta}</span>}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  )}

                  {turn.steps && turn.steps.length > 0 && (
                    <div>
                      <button
                        type="button"
                        onClick={() =>
                          setExpandedSteps((p) => ({ ...p, [turn.id]: !p[turn.id] }))
                        }
                        className="flex items-center gap-1 text-[11.5px] text-[var(--text-2)] hover:text-[var(--text-1)]"
                      >
                        {isExpanded ? (
                          <ChevronDown className="h-3.5 w-3.5" />
                        ) : (
                          <ChevronRight className="h-3.5 w-3.5" />
                        )}
                        <span>{turn.steps.length} step(s)</span>
                        {turn.meta && <span className="text-[var(--text-3)]">· {turn.meta}</span>}
                      </button>
                      {isExpanded && (
                        <div className="mt-1 space-y-0.5 pl-4 text-[11.5px] text-[var(--text-2)]">
                          {turn.steps.map((s, idx) => (
                            <div key={idx}>{s}</div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}

                  <MarkdownMessage content={turn.content} isError={turn.isError} />

                  {/* Applied / Proposed Workspace File Edits */}
                  {turn.edits && turn.edits.length > 0 && (
                    <div className="space-y-1.5 pt-1">
                      {turn.edits.map((edit, idx) => (
                        <div
                          key={`${edit.relativePath}-${idx}`}
                          className="flex items-center justify-between gap-2 rounded-[14px] border border-[var(--glass-border-subtle)] bg-[var(--surface-subtle)] px-3 py-1.5 text-[11.5px]"
                        >
                          <button
                            type="button"
                            onClick={() => onOpenFile(`${workspacePath}/${edit.relativePath}`)}
                            className="flex min-w-0 items-center gap-1.5 text-left text-[var(--text-1)] hover:text-[var(--cobalt-text)]"
                          >
                            <FileTypeIcon name={edit.relativePath.split('/').pop() || edit.relativePath} />
                            <span className="truncate font-mono">{edit.relativePath}</span>
                            <span className="shrink-0 text-[10.5px] text-[var(--text-3)]">
                              {edit.applied ? 'Applied' : edit.reverted ? 'Reverted' : 'Pending'}
                            </span>
                          </button>

                          <div className="flex shrink-0 items-center gap-1.5">
                            <button
                              type="button"
                              title="View diff in Monaco"
                              onClick={() =>
                                onOpenEditDiff(
                                  edit.relativePath,
                                  edit.previousContent ?? '',
                                  edit.content
                                )
                              }
                              className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[var(--text-2)] hover:bg-[var(--surface-hover)] hover:text-[var(--text-1)]"
                            >
                              <FileDiff className="h-3 w-3" />
                              <span>Diff</span>
                            </button>
                            {edit.applied ? (
                              <button
                                type="button"
                                title="Revert this edit"
                                onClick={() => handleManualRevertEdit(turn.id, idx)}
                                className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[var(--text-2)] hover:bg-[var(--surface-hover)] hover:text-[var(--text-1)]"
                              >
                                <RotateCcw className="h-3 w-3" />
                                <span>Revert</span>
                              </button>
                            ) : (
                              <button
                                type="button"
                                onClick={() => handleManualApplyEdit(turn.id, idx)}
                                className="lg-btn-cobalt px-2.5 py-0.5 text-[10.5px]"
                              >
                                Apply
                              </button>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  {turn.awaitingApproval && turn.runId && (
                    <button
                      type="button"
                      onClick={async () => {
                        const res = await engineClient.approveRun(turn.runId!);
                        setTurns((prev) => [
                          ...prev,
                          {
                            id: `a-${Date.now()}`,
                            role: 'assistant',
                            content: `Approved & verified run ${turn.runId}: status **${String(res.status)}**.`,
                          },
                        ]);
                        scrollToBottom();
                      }}
                      className="lg-btn-cobalt inline-flex items-center gap-1.5 px-3 py-1.5 text-[11.5px]"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      Approve &amp; run truth verifier
                    </button>
                  )}

                  {turn.citedFiles && turn.citedFiles.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 pt-0.5">
                      {turn.citedFiles.map((rel) => (
                        <button
                          key={rel}
                          type="button"
                          onClick={() => onOpenFile(`${workspacePath}/${rel}`)}
                          className="inline-flex items-center gap-1.5 rounded-full border border-[var(--glass-border-subtle)] bg-[var(--surface-subtle)] px-2.5 py-0.5 text-[11px] text-[var(--text-1)] hover:border-[var(--cobalt-border)] hover:bg-[var(--surface-hover)]"
                        >
                          <FileTypeIcon name={rel.split('/').pop() || rel} />
                          <span>{rel.split('/').pop()}</span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
            {sending && (
              <div className="text-[12px] text-[var(--text-2)]">Generating &amp; applying response...</div>
            )}
          </div>
        )}
      </div>

      {/* Scroll-to-Bottom Button */}
      <button
        type="button"
        aria-label="Scroll chat to bottom"
        onClick={scrollToBottom}
        title="Scroll to bottom"
        className="lg-glass-3 absolute right-4 bottom-28 flex h-7 w-7 items-center justify-center rounded-full text-[var(--text-2)] hover:text-[var(--text-1)]"
      >
        <ArrowDown className="h-3.5 w-3.5" />
      </button>

      {/* Mention / Slash Autocomplete Popovers */}
      {showMentionPicker && (allFiles.length > 0 || extOverview.rules.length > 0 || extOverview.skills.length > 0) && (
        <div className="lg-glass-3 lg-overlay-enter mx-2.5 mb-1.5 max-h-48 overflow-y-auto rounded-[16px] p-1.5 text-xs">
          {extOverview.rules.map((r) => (
            <button
              key={`rule-${r.relativePath}`}
              type="button"
              onClick={() => {
                if (!mentionedFiles.includes(r.relativePath)) {
                  setMentionedFiles((p) => [...p, r.relativePath]);
                }
                setInput((prev) => prev.replace(/@$/, `@rule:${r.name} `));
                setShowMentionPicker(false);
              }}
              className="flex w-full items-center gap-2 rounded-full px-3 py-1 text-left text-[var(--cobalt-text)] hover:bg-[var(--surface-hover)]"
            >
              <ShieldCheck className="h-3.5 w-3.5 text-[var(--cobalt-text)]" />
              <span className="truncate font-mono text-[11px]">Rule: {r.name}</span>
            </button>
          ))}
          {extOverview.skills.slice(0, 6).map((s) => (
            <button
              key={`skill-${s.relativePath}`}
              type="button"
              onClick={() => {
                if (!mentionedFiles.includes(s.relativePath)) {
                  setMentionedFiles((p) => [...p, s.relativePath]);
                }
                setInput((prev) => prev.replace(/@$/, `@skill:${s.name} `));
                setShowMentionPicker(false);
              }}
              className="flex w-full items-center gap-2 rounded-full px-3 py-1 text-left text-[var(--lime)] hover:bg-[var(--surface-hover)]"
            >
              <Sparkles className="h-3.5 w-3.5 text-[var(--lime)]" />
              <span className="truncate font-mono text-[11px]">Skill: {s.name}</span>
            </button>
          ))}
          {allFiles.slice(0, 12).map((f) => (
            <button
              key={f.path}
              type="button"
              onClick={() => {
                if (!mentionedFiles.includes(f.relativePath)) {
                  setMentionedFiles((p) => [...p, f.relativePath]);
                }
                setInput((prev) => prev.replace(/@$/, `@${f.name} `));
                setShowMentionPicker(false);
              }}
              className="flex w-full items-center gap-2 rounded-full px-3 py-1 text-left text-[var(--text-1)] hover:bg-[var(--surface-hover)]"
            >
              <FileCode2 className="h-3.5 w-3.5 text-[var(--cobalt-text)]" />
              <span className="truncate font-mono text-[11px]">{f.relativePath}</span>
            </button>
          ))}
        </div>
      )}

      {showSlashPicker && (
        <div className="lg-glass-3 lg-overlay-enter mx-2.5 mb-1.5 max-h-52 overflow-y-auto rounded-[16px] p-1.5 text-xs">
          {[
            ...SLASH_COMMANDS,
            ...extOverview.workflows.map((w) => ({
              cmd: `/${w.name} `,
              desc: `Workspace workflow (${w.relativePath})`,
            })),
          ].map((item) => (
            <button
              key={item.cmd}
              type="button"
              onClick={() => {
                setInput(item.cmd);
                setShowSlashPicker(false);
              }}
              className="flex w-full items-center justify-between gap-2 rounded-full px-3 py-1.5 text-left hover:bg-[var(--surface-hover)]"
            >
              <span className="font-mono text-[var(--cobalt-text)]">{item.cmd}</span>
              <span className="truncate text-[11px] text-[var(--text-2)]">{item.desc}</span>
            </button>
          ))}
        </div>
      )}

      {/* Attached Mention Chips */}
      {mentionedFiles.length > 0 && (
        <div className="flex flex-wrap gap-1.5 px-3 pt-1.5">
          {mentionedFiles.map((rel) => (
            <span
              key={rel}
              className="inline-flex items-center gap-1 rounded-full border border-[var(--glass-border-subtle)] bg-[var(--surface-subtle)] px-2.5 py-0.5 text-[11px] text-[var(--text-1)]"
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

      {/* Attached Media Image Chips */}
      {attachedImages.length > 0 && (
        <div className="flex flex-wrap gap-1.5 px-3 pt-1.5">
          {attachedImages.map((img, idx) => (
            <div
              key={`${img.name}-${idx}`}
              className="inline-flex items-center gap-1.5 rounded-full border border-[var(--glass-border-subtle)] bg-[var(--surface-subtle)] px-2 py-0.5 text-[11px] text-[var(--text-1)]"
            >
              <img src={img.dataUrl} alt={img.name} className="h-4 w-4 rounded-full object-cover" />
              <span className="max-w-[90px] truncate">{img.name}</span>
              <button
                type="button"
                aria-label={`Remove ${img.name}`}
                onClick={() => setAttachedImages((p) => p.filter((_, i) => i !== idx))}
                className="text-[var(--text-3)] hover:text-[var(--text-1)]"
              >
                ×
              </button>
            </div>
          ))}
        </div>
      )}

      {/* Floating Glass-3 Composer Pill */}
      <form onSubmit={handleSubmit} className="p-2.5">
        <div className="lg-glass-3 rounded-[22px] p-3">
          <textarea
            rows={2}
            value={input}
            onChange={(e) => handleInputChange(e.target.value)}
            onPaste={(e) => {
              const items = Array.from(e.clipboardData?.items || []);
              for (const item of items) {
                if (item.type.startsWith('image/')) {
                  const f = item.getAsFile();
                  if (!f) continue;
                  const reader = new FileReader();
                  reader.onload = () => {
                    if (typeof reader.result === 'string') {
                      setAttachedImages((prev) => [...prev, { name: f.name || 'pasted.png', dataUrl: reader.result as string }]);
                    }
                  };
                  reader.readAsDataURL(f);
                }
              }
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                handleSubmit(e);
              }
            }}
            placeholder="Ask anything, @ to mention files/rules/skills, / for actions"
            className="w-full resize-none bg-transparent text-[13px] text-[var(--text-1)] placeholder:text-[var(--text-3)] outline-none"
          />
          <input
            ref={mediaInputRef}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (!f) return;
              const reader = new FileReader();
              reader.onload = () => {
                if (typeof reader.result === 'string') {
                  setAttachedImages((prev) => [...prev, { name: f.name, dataUrl: reader.result as string }]);
                }
              };
              reader.readAsDataURL(f);
              e.target.value = '';
            }}
          />
          <div className="mt-2 flex items-center justify-between gap-2">
            <div className="flex min-w-0 flex-1 items-center gap-1.5">
              <button
                type="button"
                aria-label="Attach workspace file or rule"
                onClick={() => setShowMentionPicker((v) => !v)}
                title="Attach workspace file/rule/skill (@)"
                className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[var(--text-2)] hover:bg-[var(--surface-hover)] hover:text-[var(--text-1)]"
              >
                <Plus className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                aria-label="Upload image media"
                onClick={() => mediaInputRef.current?.click()}
                title="Upload screenshot or image media"
                className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[var(--text-2)] hover:bg-[var(--surface-hover)] hover:text-[var(--text-1)]"
              >
                <ImagePlus className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() =>
                  setAgentMode((m) => (m === 'agent' ? 'planning' : m === 'planning' ? 'chat' : 'agent'))
                }
                title={
                  agentMode === 'agent'
                    ? 'Agent mode: autonomous read/search/write/verify tool loop'
                    : agentMode === 'planning'
                      ? 'Planning mode: generate architectural plan & await approval'
                      : 'Chat mode: single-turn response'
                }
                className={`shrink-0 rounded-full px-2.5 py-0.5 text-[11px] font-semibold transition-all ${
                  agentMode === 'agent'
                    ? 'bg-[var(--cobalt)] text-[var(--on-cobalt)] shadow-[var(--cobalt-glow)]'
                    : agentMode === 'planning'
                      ? 'border border-[var(--lime-border)] bg-[var(--lime-soft)] text-[var(--lime)]'
                      : 'bg-[var(--surface-secondary)] text-[var(--text-2)]'
                }`}
              >
                {agentMode === 'agent' ? 'Agent' : agentMode === 'planning' ? 'Plan' : 'Chat'}
              </button>
              <select
                value={selectedModelId}
                onChange={(e) => setSelectedModelId(e.target.value)}
                aria-label="Select AI model"
                className="min-w-0 flex-1 truncate rounded-full bg-transparent px-1.5 py-0.5 text-[11.5px] text-[var(--text-2)] outline-none hover:text-[var(--text-1)]"
              >
                {modelChoices.map((m) => (
                  <option key={m.id} value={m.id} className="bg-[var(--bg-deep)] text-[var(--text-1)]">
                    {m.label}
                  </option>
                ))}
              </select>
            </div>
            {sending ? (
              <button
                type="button"
                aria-label="Stop active run"
                onClick={stopActiveRun}
                title="Stop active run"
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
