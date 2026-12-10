import React from 'react';
import { ArrowDown, ArrowUpRight, Sparkles } from 'lucide-react';
import { Navbar } from './components/Navbar';
import { ParticleField } from './components/ParticleField';
import { InteractiveIdeShowcase } from './components/InteractiveIdeShowcase';
import { AntigravitySections } from './components/AntigravitySections';

const LOCAL_IDE_URL = 'http://localhost:5173/';

export const App: React.FC = () => {
  return (
    <div id="top" className="ag-mesh-backdrop relative min-h-screen bg-[#030407] text-[var(--text-1)]">
      {/* Navbar */}
      <Navbar localIdeUrl={LOCAL_IDE_URL} />

      {/* Antigravity Hero with Interactive Orbital Particle Canvas */}
      <section className="relative flex min-h-[78vh] flex-col items-center justify-center overflow-hidden px-4 pt-12 pb-16 text-center">
        <ParticleField />

        <div className="relative z-10 mx-auto max-w-4xl">
          <div className="mb-6 inline-flex items-center gap-2 rounded-full border border-[var(--glass-border)] bg-[var(--surface-secondary)] px-4 py-1.5 text-[12px] font-medium text-[var(--text-1)]">
            <Sparkles className="h-3.5 w-3.5 text-[var(--lime)]" strokeWidth={1.8} />
            <span>ForgeX · Build. Challenge. Learn. Evolve.</span>
          </div>

          <h1 className="text-4xl font-bold tracking-[-0.035em] text-[var(--text-1)] sm:text-6xl lg:text-[68px] lg:leading-[1.05]">
            Experience liftoff with{' '}
            <span className="bg-gradient-to-r from-[#78A9F2] via-[#FFFFFF] to-[#D4FF24] bg-clip-text text-transparent">
              agent-first engineering
            </span>
          </h1>

          <p className="mx-auto mt-6 max-w-2xl text-[15px] leading-relaxed text-[var(--text-2)] sm:text-[17px]">
            A local-first desktop and web IDE pairing Monaco, xterm.js, AST architecture intelligence, eight specialized agents, and hybrid Gemini / OpenAI / Ollama / lm-from-scratch inference.
          </p>

          <div className="mt-9 flex flex-wrap items-center justify-center gap-3">
            <a
              href="#download"
              className="inline-flex items-center gap-2 rounded-full bg-[var(--lime)] px-6 py-3 text-[13.5px] font-bold text-[#030407] shadow-[var(--lime-glow)] transition hover:brightness-105"
            >
              <span>Download ForgeX</span>
              <ArrowDown className="h-4 w-4" strokeWidth={2} />
            </a>
            <a
              href={LOCAL_IDE_URL}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-2 rounded-full bg-[var(--cobalt)] px-6 py-3 text-[13.5px] font-semibold text-white shadow-[var(--cobalt-glow)] transition hover:brightness-110"
            >
              <span>Launch local workspace</span>
              <ArrowUpRight className="h-4 w-4" strokeWidth={1.8} />
            </a>
            <a
              href="#showcase"
              className="inline-flex items-center gap-2 rounded-full border border-[var(--glass-border)] bg-[var(--surface-secondary)] px-5 py-3 text-[13.5px] font-medium text-[var(--text-1)] transition hover:bg-[var(--surface-hover)]"
            >
              Explore workspace
            </a>
          </div>

          <div className="mt-10 flex flex-wrap items-center justify-center gap-x-6 gap-y-2 font-mono text-[11.5px] text-[var(--text-3)]">
            <span>Windows 11 Acrylic &amp; Mica</span>
            <span>·</span>
            <span>macOS Vibrancy</span>
            <span>·</span>
            <span>8 Agent Roles</span>
            <span>·</span>
            <span>7 Domain Packs</span>
          </div>
        </div>
      </section>

      {/* Interactive 3-Pane IDE Showcase */}
      <main className="relative z-10">
        <InteractiveIdeShowcase />
        <AntigravitySections localIdeUrl={LOCAL_IDE_URL} />
      </main>

      {/* Minimal Footer */}
      <footer className="relative z-10 border-t border-[var(--glass-border-subtle)] py-8">
        <div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-4 px-4 text-[12px] text-[var(--text-3)] sm:flex-row">
          <div className="flex items-center gap-2.5">
            <span className="flex h-6 w-6 items-center justify-center rounded-[7px] bg-[var(--cobalt)] font-mono text-[11px] font-bold text-white">
              FX
            </span>
            <span className="font-semibold text-[var(--text-2)]">ForgeX</span>
            <span>· Build. Challenge. Learn. Evolve.</span>
          </div>
          <div className="flex items-center gap-4">
            <a href="#showcase" className="hover:text-[var(--text-1)]">Workspace</a>
            <a href="#agents" className="hover:text-[var(--text-1)]">Agents</a>
            <a href="#architecture" className="hover:text-[var(--text-1)]">Architecture</a>
            <a
              href="https://github.com/sowmithran-balu/FORGEMIND"
              target="_blank"
              rel="noreferrer"
              className="hover:text-[var(--text-1)]"
            >
              GitHub
            </a>
          </div>
        </div>
      </footer>
    </div>
  );
};
