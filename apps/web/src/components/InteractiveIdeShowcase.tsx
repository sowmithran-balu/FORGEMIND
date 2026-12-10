import React, { useState } from 'react';
import {
  CheckCircle2,
  Cpu,
  FileCode2,
  FolderTree,
  Play,
  ShieldCheck,
  Sparkles,
  Terminal,
} from 'lucide-react';

type PreviewTab = 'workspace' | 'swarm' | 'truth';

const SAMPLE_FILES = [
  {
    name: 'gateway.py',
    lang: 'Python',
    code: [
      'from fastapi import APIRouter',
      'from .multi_agent import MultiAgentOrchestrator',
      '',
      'router = APIRouter(prefix="/api/agent")',
      'orchestrator = MultiAgentOrchestrator()',
      '',
      '@router.post("/run")',
      'async def run_goal(goal: str, workspace_root: str):',
      '    plan = await orchestrator.plan(goal, workspace_root)',
      '    verdict = await orchestrator.verify_truth(plan)',
      '    return {"steps": plan.steps, "verified": verdict.ok}',
    ],
  },
  {
    name: 'MonacoEditorPanel.tsx',
    lang: 'TypeScript',
    code: [
      'export const MonacoEditorPanel: React.FC<Props> = ({',
      '  tabs, activeTabPath, settings, onRunFile',
      '}) => {',
      '  const colors = getEditorThemeColors();',
      '  return (',
      '    <section className="lg-panel-solid rounded-[20px]">',
      '      <Editor theme="forgemind-glass" options={{',
      '        fontSize: settings.fontSize, minimap: { enabled: settings.minimap }',
      '      }} />',
      '    </section>',
      '  );',
      '};',
    ],
  },
  {
    name: 'extensionsService.cjs',
    lang: 'CommonJS',
    code: [
      'async function runLifecycleHooks(workspaceRoot, phase, toolName, args) {',
      '  const overview = await getExtensionsOverview(workspaceRoot);',
      '  for (const hook of overview.hooks?.[phase] || []) {',
      '    if (hook.matcher !== "*" && hook.matcher !== toolName) continue;',
      '    const verdict = await runHookProcess(hook.command, { phase, args });',
      '    if (!verdict.allowed) return verdict;',
      '  }',
      '  return { allowed: true, reason: "" };',
      '}',
    ],
  },
];

export const InteractiveIdeShowcase: React.FC = () => {
  const [activeView, setActiveView] = useState<PreviewTab>('workspace');
  const [fileIdx, setFileIdx] = useState(0);
  const [runTriggered, setRunTriggered] = useState(false);

  const currentFile = SAMPLE_FILES[fileIdx];

  return (
    <section id="showcase" className="mx-auto w-full max-w-6xl scroll-mt-20 px-4 py-12">
      <div className="mb-6 flex flex-col items-start justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--lime-border)] bg-[var(--lime-soft)] px-3 py-1 text-[11.5px] font-semibold text-[var(--lime)]">
            <span className="h-1.5 w-1.5 rounded-full bg-[var(--lime)]" />
            Live Liquid Glass workspace preview
          </span>
          <h2 className="mt-3 text-2xl font-bold tracking-[-0.02em] text-[var(--text-1)] sm:text-3xl">
            Three synchronized surfaces. Zero context switching.
          </h2>
        </div>

        <div className="inline-flex rounded-full bg-[var(--surface-segment)] p-1">
          {(
            [
              { id: 'workspace', label: 'Editor + Agent' },
              { id: 'swarm', label: '8-Agent Swarm' },
              { id: 'truth', label: 'Truth Engine' },
            ] as { id: PreviewTab; label: string }[]
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveView(tab.id)}
              className={`rounded-full px-3.5 py-1.5 text-[12px] font-medium transition ${
                activeView === tab.id
                  ? 'bg-[var(--surface-segment-active)] text-[var(--text-1)] shadow-sm'
                  : 'text-[var(--text-2)] hover:text-[var(--text-1)]'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* Simulated Floating Desktop Shell */}
      <div className="ag-glass-card relative overflow-hidden p-3 sm:p-4">
        {/* Top pill bar */}
        <div className="mb-2.5 flex h-10 items-center justify-between rounded-full border border-[var(--glass-border)] bg-[rgba(9,12,24,0.72)] px-4">
          <div className="flex items-center gap-2">
            <span className="h-2.5 w-2.5 rounded-full bg-[#ff5f57]" />
            <span className="h-2.5 w-2.5 rounded-full bg-[#febc2e]" />
            <span className="h-2.5 w-2.5 rounded-full bg-[#28c840]" />
            <span className="ml-2 hidden font-mono text-[11px] text-[var(--text-2)] sm:inline">
              File &nbsp; Edit &nbsp; Selection &nbsp; View &nbsp; Go &nbsp; Run &nbsp; Terminal
            </span>
          </div>
          <span className="text-[12px] font-semibold text-[var(--text-1)]">
            ForgeX — {currentFile.name}
          </span>
          <div className="flex items-center gap-2 font-mono text-[11px] text-[var(--text-2)]">
            <span>144 FPS</span>
            <span className="h-1.5 w-1.5 rounded-full bg-[var(--lime)]" />
          </div>
        </div>

        {/* 3-pane workspace grid */}
        <div className="grid grid-cols-1 gap-2.5 lg:grid-cols-12">
          {/* Left Explorer */}
          <div className="rounded-[18px] border border-[var(--glass-border)] bg-[rgba(9,12,24,0.62)] p-3 lg:col-span-3">
            <div className="mb-2.5 flex items-center gap-2 text-[12px] font-semibold text-[var(--text-2)]">
              <FolderTree className="h-3.5 w-3.5 text-[var(--cobalt-text)]" strokeWidth={1.7} />
              <span>Explorer</span>
            </div>
            <div className="space-y-1">
              {SAMPLE_FILES.map((file, idx) => (
                <button
                  key={file.name}
                  type="button"
                  onClick={() => {
                    setFileIdx(idx);
                    setActiveView('workspace');
                  }}
                  className={`flex w-full items-center justify-between rounded-full px-3 py-1.5 text-left text-[12px] transition ${
                    fileIdx === idx
                      ? 'bg-[var(--cobalt-tile)] font-semibold text-white'
                      : 'text-[var(--text-2)] hover:bg-[var(--surface-hover)] hover:text-[var(--text-1)]'
                  }`}
                >
                  <span className="flex items-center gap-2 truncate">
                    <FileCode2 className="h-3.5 w-3.5 shrink-0" strokeWidth={1.7} />
                    <span className="truncate">{file.name}</span>
                  </span>
                  <span className="font-mono text-[10px] opacity-80">{file.lang}</span>
                </button>
              ))}
            </div>

            <div className="mt-4 rounded-[14px] border border-[var(--glass-border-subtle)] bg-[var(--surface-subtle)] p-2.5">
              <div className="text-[11px] font-semibold text-[var(--text-2)]">Project intelligence</div>
              <div className="mt-1 flex items-baseline justify-between font-mono">
                <span className="text-lg font-bold text-[var(--cobalt-text)]">311</span>
                <span className="text-[10.5px] text-[var(--text-3)]">indexed files</span>
              </div>
              <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-[var(--surface-tile)]">
                <div
                  className="h-full w-3/4 rounded-full"
                  style={{ background: 'linear-gradient(90deg, var(--cobalt), var(--lime))' }}
                />
              </div>
            </div>
          </div>

          {/* Center Editor + Terminal */}
          <div className="flex flex-col gap-2.5 lg:col-span-6">
            <div className="rounded-[18px] border border-[var(--glass-border)] bg-[#030407] p-3">
              <div className="mb-3 flex items-center justify-between border-b border-[var(--glass-border-subtle)] pb-2">
                <div className="flex items-center gap-1.5">
                  <span className="rounded-full bg-[var(--surface-tab-active)] px-3 py-1 text-[11.5px] font-medium text-[var(--text-1)] shadow-[inset_0_-2px_0_var(--lime)]">
                    {currentFile.name}
                  </span>
                  <span className="rounded-full px-2.5 py-1 text-[11.5px] text-[var(--text-3)]">
                    index.css
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setRunTriggered((v) => !v)}
                  className="inline-flex items-center gap-1 rounded-full bg-[var(--lime)] px-3 py-1 text-[11.5px] font-bold text-[#030407] shadow-[var(--lime-glow)] transition hover:brightness-105"
                >
                  <Play className="h-3 w-3" strokeWidth={2} />
                  <span>{runTriggered ? 'Running...' : 'Run'}</span>
                </button>
              </div>

              {activeView === 'workspace' && (
                <pre className="overflow-x-auto font-mono text-[11.5px] leading-relaxed text-[var(--text-1)]">
                  {currentFile.code.map((line, i) => (
                    <div key={i} className="flex gap-3">
                      <span className="w-5 shrink-0 select-none text-right text-[var(--text-3)]">
                        {i + 1}
                      </span>
                      <span className={line.includes('def ') || line.includes('export ') ? 'text-[var(--cobalt-text)]' : ''}>
                        {line || ' '}
                      </span>
                    </div>
                  ))}
                </pre>
              )}

              {activeView === 'swarm' && (
                <div className="grid grid-cols-2 gap-2 py-1 sm:grid-cols-4">
                  {['Planner', 'Researcher', 'Architect', 'Developer', 'Debugger', 'Tester', 'Critic', 'Verifier'].map(
                    (role, i) => (
                      <div
                        key={role}
                        className="rounded-[12px] border border-[var(--glass-border-subtle)] bg-[rgba(255,255,255,0.04)] p-2.5"
                      >
                        <div className="font-mono text-[10px] text-[var(--cobalt-text)]">0{i + 1}</div>
                        <div className="mt-0.5 text-[12px] font-semibold text-[var(--text-1)]">{role}</div>
                      </div>
                    )
                  )}
                </div>
              )}

              {activeView === 'truth' && (
                <div className="space-y-2 py-1 font-mono text-[11.5px]">
                  <div className="flex items-center justify-between rounded-[12px] border border-[var(--lime-border)] bg-[var(--lime-soft)] px-3 py-2 text-[var(--lime)]">
                    <span className="flex items-center gap-2">
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      npm test · vitest run
                    </span>
                    <span>62 / 62 passed</span>
                  </div>
                  <div className="flex items-center justify-between rounded-[12px] border border-[var(--glass-border-subtle)] bg-[rgba(255,255,255,0.04)] px-3 py-2 text-[var(--cobalt-text)]">
                    <span className="flex items-center gap-2">
                      <ShieldCheck className="h-3.5 w-3.5" />
                      tsc --noEmit &amp;&amp; vite build
                    </span>
                    <span>exit 0</span>
                  </div>
                </div>
              )}
            </div>

            {/* Bottom Solid Terminal */}
            <div className="rounded-[18px] border border-[var(--glass-border)] bg-[#030407] p-3">
              <div className="mb-2 flex items-center justify-between text-[11.5px]">
                <div className="flex items-center gap-2">
                  <span className="rounded-full bg-[var(--surface-tab-active)] px-2.5 py-0.5 font-medium text-[var(--text-1)]">
                    Terminal
                    <span className="ml-1.5 inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-[var(--lime)] px-1 font-mono text-[10px] font-bold text-[#030407]">
                      1
                    </span>
                  </span>
                  <span className="text-[var(--text-3)]">Problems 0</span>
                </div>
                <span className="inline-flex items-center gap-1 rounded-full bg-[var(--surface-secondary)] px-2.5 py-0.5 font-mono text-[10.5px] text-[var(--cobalt-text)]">
                  <Terminal className="h-3 w-3" />
                  powershell
                </span>
              </div>
              <div className="font-mono text-[11.5px] text-[var(--text-2)]">
                <span className="text-[var(--lime)]">❯</span>{' '}
                {runTriggered
                  ? 'npm run engine && npm run dev  # FastAPI :8787 + Electron IDE ready'
                  : 'node electron/launch.cjs --prod --smoke-test  →  SMOKE_TEST_BRIDGE_OK: true'}
              </div>
            </div>
          </div>

          {/* Right Agent Rail */}
          <div className="flex flex-col justify-between rounded-[18px] border border-[var(--glass-border)] bg-[rgba(11,15,32,0.72)] p-3 lg:col-span-3">
            <div>
              <div className="flex items-center justify-between">
                <span className="text-[13px] font-bold text-[var(--text-1)]">Antigravity agent</span>
                <span className="rounded-full border border-[var(--lime-border)] bg-[var(--lime-soft)] px-2 py-0.5 font-mono text-[10px] text-[var(--lime)]">
                  ready
                </span>
              </div>

              <div className="mt-3 space-y-2 text-[12px]">
                <div className="rounded-[14px] border border-[var(--glass-border-subtle)] bg-[var(--surface-subtle)] p-2.5 text-[var(--text-2)]">
                  <div className="mb-1 flex items-center gap-1.5 font-semibold text-[var(--cobalt-text)]">
                    <Sparkles className="h-3.5 w-3.5" />
                    <span>Multi-agent diff loop</span>
                  </div>
                  Reads `@file` context, enforces PreToolUse security hooks, and runs Truth Engine checks before completion.
                </div>
                <div className="rounded-[14px] border border-[var(--glass-border-subtle)] bg-[var(--surface-subtle)] p-2.5 text-[var(--text-2)]">
                  <div className="mb-1 flex items-center gap-1.5 font-semibold text-[var(--text-1)]">
                    <Cpu className="h-3.5 w-3.5 text-[var(--cobalt-text)]" />
                    <span>Hybrid model routing</span>
                  </div>
                  Gemini · GPT-4o mini (RAM-only) · Ollama local · lm-from-scratch
                </div>
              </div>
            </div>

            <div className="mt-4 rounded-[18px] border border-[var(--glass-border-strong)] bg-[rgba(14,20,46,0.85)] p-2.5">
              <div className="text-[11.5px] text-[var(--text-3)]">Ask Antigravity agent, @ to attach...</div>
              <div className="mt-2.5 flex items-center justify-between">
                <div className="flex items-center gap-1.5">
                  <span className="rounded-full bg-[var(--cobalt)] px-2.5 py-0.5 text-[10.5px] font-semibold text-white">
                    Agent
                  </span>
                  <span className="font-mono text-[10.5px] text-[var(--text-2)]">Swarm</span>
                </div>
                <span className="flex h-6 w-6 items-center justify-center rounded-full bg-[var(--cobalt)] text-[11px] font-bold text-white">
                  ↑
                </span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
};
