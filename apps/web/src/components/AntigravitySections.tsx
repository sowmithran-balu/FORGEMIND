import React, { useState } from 'react';
import {
  ArrowUpRight,
  Brain,
  Check,
  Copy,
  Cpu,
  Database,
  Layers,
  Lock,
  Monitor,
  ShieldCheck,
  Terminal,
  Workflow,
} from 'lucide-react';
import {
  AGENT_ROLES,
  DOMAIN_PACKS,
  PROVIDERS,
  QUICK_START_STEPS,
} from '../data/forgemindSiteData';

const MEMORY_LAYERS = [
  { name: 'conversation-memory', desc: 'Short-horizon session turns & context recall' },
  { name: 'project-memory', desc: 'Repository architecture, build commands & conventions' },
  { name: 'experience-memory', desc: 'Recorded failure symptoms & prevention rules' },
  { name: 'retrieval', desc: 'Fast semantic & symbol lookup across files' },
  { name: 'user-preferences', desc: 'Appearance, editor settings & shell profiles' },
  { name: 'verification', desc: 'Truth Engine assertions backing factual claims' },
];

export const AntigravitySections: React.FC<{ localIdeUrl: string }> = ({ localIdeUrl }) => {
  const [selectedAgentId, setSelectedAgentId] = useState(AGENT_ROLES[0].id);
  const [selectedDomainId, setSelectedDomainId] = useState(DOMAIN_PACKS[0].id);
  const [copiedIdx, setCopiedIdx] = useState<number | null>(null);

  const selectedAgent = AGENT_ROLES.find((a) => a.id === selectedAgentId) ?? AGENT_ROLES[0];
  const selectedDomain = DOMAIN_PACKS.find((d) => d.id === selectedDomainId) ?? DOMAIN_PACKS[0];

  const handleCopy = async (cmd: string, idx: number) => {
    try {
      await navigator.clipboard.writeText(cmd);
      setCopiedIdx(idx);
      setTimeout(() => setCopiedIdx(null), 1600);
    } catch {
      // ignore clipboard errors
    }
  };

  return (
    <>
      {/* Editorial Bento Pillars */}
      <section className="mx-auto w-full max-w-6xl px-4 py-14">
        <div className="mb-8 max-w-2xl">
          <p className="text-[12px] font-semibold text-[var(--cobalt-text)]">Why ForgeX</p>
          <h2 className="mt-2 text-2xl font-bold tracking-[-0.02em] text-[var(--text-1)] sm:text-3xl">
            Engineered for autonomous software creation, grounded in local verification.
          </h2>
        </div>

        <div className="grid grid-cols-1 gap-3.5 md:grid-cols-3">
          <div className="ag-glass-card p-6">
            <div className="mb-4 flex h-10 w-10 items-center justify-center rounded-[13px] bg-[var(--cobalt)] text-white shadow-[var(--cobalt-glow)]">
              <Monitor className="h-5 w-5" strokeWidth={1.7} />
            </div>
            <h3 className="text-[17px] font-bold tracking-[-0.015em] text-[var(--text-1)]">
              Native desktop &amp; Liquid Glass
            </h3>
            <p className="mt-2 text-[13.5px] leading-relaxed text-[var(--text-2)]">
              Windows 11 Acrylic and Mica, macOS Vibrancy, and CSS radial mesh surfaces framing unblurred Monaco and xterm.js workspaces.
            </p>
          </div>

          <div className="ag-glass-card p-6">
            <div className="mb-4 flex h-10 w-10 items-center justify-center rounded-[13px] bg-[var(--cobalt)] text-white shadow-[var(--cobalt-glow)]">
              <Workflow className="h-5 w-5" strokeWidth={1.7} />
            </div>
            <h3 className="text-[17px] font-bold tracking-[-0.015em] text-[var(--text-1)]">
              Deterministic rules &amp; MCP stdio
            </h3>
            <p className="mt-2 text-[13.5px] leading-relaxed text-[var(--text-2)]">
              Loads workspace <code className="text-[var(--cobalt-text)]">.agents/rules</code>, PreToolUse hooks, skills, and stdio MCP tool servers into live agent runs.
            </p>
          </div>

          <div className="ag-glass-card p-6">
            <div className="mb-4 flex h-10 w-10 items-center justify-center rounded-[13px] bg-[var(--lime)] text-[#030407] shadow-[var(--lime-glow)]">
              <ShieldCheck className="h-5 w-5" strokeWidth={1.8} />
            </div>
            <h3 className="text-[17px] font-bold tracking-[-0.015em] text-[var(--text-1)]">
              Truth Engine &amp; RAM-only keys
            </h3>
            <p className="mt-2 text-[13.5px] leading-relaxed text-[var(--text-2)]">
              Every completion check runs real Vitest, Pytest, and build gates inside a path-validated sandbox with volatile RAM-only API keys.
            </p>
          </div>
        </div>
      </section>

      {/* Interactive 8-Agent Orchestration */}
      <section id="agents" className="mx-auto w-full max-w-6xl scroll-mt-20 px-4 py-14">
        <div className="ag-glass-card p-6 sm:p-8">
          <div className="flex flex-col justify-between gap-4 border-b border-[var(--glass-border-subtle)] pb-6 md:flex-row md:items-end">
            <div>
              <p className="text-[12px] font-semibold text-[var(--cobalt-text)]">agent-engine/agents</p>
              <h2 className="mt-1.5 text-2xl font-bold tracking-[-0.02em] text-[var(--text-1)] sm:text-3xl">
                Eight specialized agents working in concert
              </h2>
            </div>
            <p className="max-w-md text-[13px] text-[var(--text-2)]">
              Select an agent role to inspect its handoff phase, workspace module path, and structured output artifact.
            </p>
          </div>

          <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-12">
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:col-span-7 lg:grid-cols-2">
              {AGENT_ROLES.map((agent) => {
                const active = agent.id === selectedAgent.id;
                return (
                  <button
                    key={agent.id}
                    type="button"
                    onClick={() => setSelectedAgentId(agent.id)}
                    className={`rounded-[16px] border px-4 py-3 text-left transition ${
                      active
                        ? 'border-[var(--cobalt-border)] bg-[var(--cobalt-soft)] shadow-[var(--cobalt-glow)]'
                        : 'border-[var(--glass-border-subtle)] bg-[var(--surface-subtle)] hover:bg-[var(--surface-hover)]'
                    }`}
                  >
                    <div className="font-mono text-[11px] text-[var(--cobalt-text)]">{agent.phase}</div>
                    <div className="mt-0.5 text-[14px] font-bold text-[var(--text-1)]">{agent.name}</div>
                  </button>
                );
              })}
            </div>

            <div className="flex flex-col justify-between rounded-[18px] border border-[var(--glass-border)] bg-[rgba(3,4,7,0.88)] p-6 lg:col-span-5">
              <div>
                <div className="inline-flex items-center gap-2 rounded-full border border-[var(--lime-border)] bg-[var(--lime-soft)] px-3 py-1 font-mono text-[11px] text-[var(--lime)]">
                  <span>{selectedAgent.phase}</span>
                </div>
                <h3 className="mt-4 text-2xl font-bold tracking-[-0.02em] text-[var(--text-1)]">
                  {selectedAgent.name} Agent
                </h3>
                <p className="mt-3 text-[13.5px] leading-relaxed text-[var(--text-2)]">
                  {selectedAgent.summary}
                </p>
              </div>

              <div className="mt-6 space-y-2 border-t border-[var(--glass-border-subtle)] pt-4 font-mono text-[11.5px]">
                <div className="flex items-center justify-between">
                  <span className="text-[var(--text-3)]">Module</span>
                  <span className="text-[var(--cobalt-text)]">{selectedAgent.modulePath}</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-[var(--text-3)]">Artifact</span>
                  <span className="text-[var(--text-1)]">{selectedAgent.artifact}</span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Hybrid Intelligence + Memory Engine */}
      <section id="architecture" className="mx-auto w-full max-w-6xl scroll-mt-20 px-4 py-14">
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          <div className="ag-glass-card p-6 lg:col-span-7">
            <div className="mb-5 flex items-center justify-between">
              <div>
                <p className="text-[12px] font-semibold text-[var(--cobalt-text)]">intelligence/ &amp; lm-from-scratch/</p>
                <h2 className="mt-1 text-2xl font-bold tracking-[-0.02em] text-[var(--text-1)]">
                  Hybrid model gateway
                </h2>
              </div>
              <Cpu className="h-5 w-5 text-[var(--cobalt-text)]" strokeWidth={1.7} />
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {PROVIDERS.map((p) => (
                <div
                  key={p.id}
                  className="rounded-[16px] border border-[var(--glass-border-subtle)] bg-[var(--surface-subtle)] p-4"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[14px] font-bold text-[var(--text-1)]">{p.name}</span>
                    <span className="rounded-full bg-[var(--cobalt-soft)] px-2.5 py-0.5 text-[10.5px] font-semibold text-[var(--cobalt-text)]">
                      {p.badge}
                    </span>
                  </div>
                  <div className="mt-1 font-mono text-[11px] text-[var(--text-3)]">{p.mode}</div>
                  <p className="mt-2 text-[12.5px] leading-relaxed text-[var(--text-2)]">{p.detail}</p>
                </div>
              ))}
            </div>
          </div>

          <div className="ag-glass-card p-6 lg:col-span-5">
            <div className="mb-5 flex items-center justify-between">
              <div>
                <p className="text-[12px] font-semibold text-[var(--cobalt-text)]">memory-engine/</p>
                <h2 className="mt-1 text-2xl font-bold tracking-[-0.02em] text-[var(--text-1)]">
                  Persistent engineering memory
                </h2>
              </div>
              <Database className="h-5 w-5 text-[var(--cobalt-text)]" strokeWidth={1.7} />
            </div>

            <div className="space-y-2">
              {MEMORY_LAYERS.map((m) => (
                <div
                  key={m.name}
                  className="flex items-start justify-between gap-3 rounded-[14px] border border-[var(--glass-border-subtle)] bg-[var(--surface-subtle)] px-3.5 py-2.5"
                >
                  <div>
                    <div className="font-mono text-[12px] font-semibold text-[var(--cobalt-text)]">
                      {m.name}
                    </div>
                    <div className="text-[12px] text-[var(--text-2)]">{m.desc}</div>
                  </div>
                  <Brain className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--text-3)]" strokeWidth={1.7} />
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* Domain Packs */}
      <section id="domains" className="mx-auto w-full max-w-6xl scroll-mt-20 px-4 py-14">
        <div className="ag-glass-card p-6 sm:p-8">
          <div className="flex flex-col justify-between gap-4 md:flex-row md:items-center">
            <div>
              <p className="text-[12px] font-semibold text-[var(--cobalt-text)]">domain-packs/</p>
              <h2 className="mt-1 text-2xl font-bold tracking-[-0.02em] text-[var(--text-1)]">
                Seven specialized engineering domain packs
              </h2>
            </div>
            <Layers className="hidden h-6 w-6 text-[var(--cobalt-text)] md:block" strokeWidth={1.7} />
          </div>

          <div className="mt-5 flex flex-wrap gap-2">
            {DOMAIN_PACKS.map((d) => {
              const active = d.id === selectedDomain.id;
              return (
                <button
                  key={d.id}
                  type="button"
                  onClick={() => setSelectedDomainId(d.id)}
                  className={`rounded-full px-4 py-1.5 text-[12.5px] font-medium transition ${
                    active
                      ? 'bg-[var(--cobalt)] text-white shadow-[var(--cobalt-glow)]'
                      : 'border border-[var(--glass-border-subtle)] bg-[var(--surface-subtle)] text-[var(--text-2)] hover:text-[var(--text-1)]'
                  }`}
                >
                  {d.name}
                </button>
              );
            })}
          </div>

          <div className="mt-5 flex flex-col justify-between gap-4 rounded-[16px] border border-[var(--glass-border)] bg-[rgba(3,4,7,0.88)] p-5 sm:flex-row sm:items-center">
            <div className="max-w-xl">
              <div className="text-[16px] font-bold text-[var(--text-1)]">{selectedDomain.name} Pack</div>
              <p className="mt-1 text-[13px] text-[var(--text-2)]">{selectedDomain.focus}</p>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {selectedDomain.tools.map((t) => (
                <span
                  key={t}
                  className="rounded-full border border-[var(--glass-border)] bg-[var(--surface-secondary)] px-3 py-1 font-mono text-[11px] text-[var(--cobalt-text)]"
                >
                  {t}
                </span>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* Download & Quick Start */}
      <section id="download" className="mx-auto w-full max-w-6xl scroll-mt-20 px-4 py-16">
        <div className="ag-glass-elevated p-6 sm:p-10">
          <div className="flex flex-col justify-between gap-6 lg:flex-row lg:items-start">
            <div className="max-w-lg">
              <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--lime-border)] bg-[var(--lime-soft)] px-3 py-1 text-[11.5px] font-semibold text-[var(--lime)]">
                <Lock className="h-3 w-3" />
                Local-first Electron + FastAPI + Browser
              </span>
              <h2 className="mt-4 text-3xl font-bold tracking-[-0.025em] text-[var(--text-1)] sm:text-4xl">
                Ready for liftoff in your workspace.
              </h2>
              <p className="mt-3 text-[14px] leading-relaxed text-[var(--text-2)]">
                Clone from GitHub, start the Python backend engine, and launch ForgeX across Windows, macOS, Linux, or browser localhost preview.
              </p>

              <div className="mt-6 flex flex-wrap gap-3">
                <a
                  href={localIdeUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-2 rounded-full bg-[var(--lime)] px-5 py-2.5 text-[13px] font-bold text-[#030407] shadow-[var(--lime-glow)] transition hover:brightness-105"
                >
                  <span>Open running localhost IDE</span>
                  <ArrowUpRight className="h-4 w-4" strokeWidth={2} />
                </a>
                <a
                  href="https://github.com/sowmithran-balu/FORGEMIND"
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-2 rounded-full border border-[var(--glass-border)] bg-[var(--surface-secondary)] px-5 py-2.5 text-[13px] font-semibold text-[var(--text-1)] transition hover:bg-[var(--surface-hover)]"
                >
                  <span>View source on GitHub</span>
                  <ArrowUpRight className="h-4 w-4 text-[var(--cobalt-text)]" strokeWidth={1.7} />
                </a>
              </div>
            </div>

            <div className="w-full max-w-xl space-y-2.5">
              {QUICK_START_STEPS.map((step, idx) => (
                <div
                  key={step.label}
                  className="rounded-[16px] border border-[var(--glass-border)] bg-[#030407] p-3.5"
                >
                  <div className="mb-1.5 flex items-center justify-between text-[11.5px]">
                    <span className="font-semibold text-[var(--text-2)]">{step.label}</span>
                    <button
                      type="button"
                      onClick={() => void handleCopy(step.cmd, idx)}
                      aria-label={`Copy command ${step.label}`}
                      className="inline-flex items-center gap-1 rounded-full border border-[var(--glass-border-subtle)] bg-[var(--surface-secondary)] px-2.5 py-0.5 text-[11px] text-[var(--text-1)] hover:bg-[var(--surface-hover)]"
                    >
                      {copiedIdx === idx ? (
                        <>
                          <Check className="h-3 w-3 text-[var(--lime)]" />
                          <span>Copied</span>
                        </>
                      ) : (
                        <>
                          <Copy className="h-3 w-3" />
                          <span>Copy</span>
                        </>
                      )}
                    </button>
                  </div>
                  <div className="flex items-center gap-2 overflow-x-auto font-mono text-[12px] text-[var(--cobalt-text)]">
                    <Terminal className="h-3.5 w-3.5 shrink-0 text-[var(--lime)]" />
                    <code>{step.cmd}</code>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>
    </>
  );
};
