import React, { useState } from 'react';
import { ArrowUpRight, Menu, X } from 'lucide-react';

interface NavbarProps {
  localIdeUrl: string;
}

const NAV_LINKS = [
  { href: '#showcase', label: 'Workspace' },
  { href: '#agents', label: 'Agents' },
  { href: '#architecture', label: 'Architecture' },
  { href: '#domains', label: 'Domains' },
  { href: '#download', label: 'Download' },
];

export const Navbar: React.FC<NavbarProps> = ({ localIdeUrl }) => {
  const [mobileOpen, setMobileOpen] = useState(false);

  return (
    <header className="sticky top-3 z-40 mx-auto w-full max-w-6xl px-4">
      <nav
        aria-label="Primary navigation"
        className="ag-glass-nav flex h-13 items-center justify-between rounded-full px-3 sm:px-4"
      >
        <a href="#top" className="flex items-center gap-2.5 pl-1 text-[var(--text-1)] no-underline">
          <span className="flex h-8 w-8 items-center justify-center rounded-[10px] bg-[var(--cobalt)] font-mono text-[13px] font-bold text-white shadow-[var(--cobalt-glow)]">
            FX
          </span>
          <span className="text-[14px] font-bold tracking-[-0.02em]">ForgeX</span>
        </a>

        <div className="hidden items-center gap-1 md:flex">
          {NAV_LINKS.map((item) => (
            <a
              key={item.href}
              href={item.href}
              className="rounded-full px-3.5 py-1.5 text-[13px] font-medium text-[var(--text-2)] transition-colors hover:bg-[var(--surface-hover)] hover:text-[var(--text-1)]"
            >
              {item.label}
            </a>
          ))}
        </div>

        <div className="hidden items-center gap-2 md:flex">
          <a
            href={localIdeUrl}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1 rounded-full border border-[var(--glass-border)] bg-[var(--surface-secondary)] px-3.5 py-1.5 text-[12.5px] font-medium text-[var(--text-1)] transition hover:bg-[var(--surface-hover)]"
          >
            <span>Open IDE</span>
            <ArrowUpRight className="h-3.5 w-3.5 text-[var(--cobalt-text)]" strokeWidth={1.7} />
          </a>
          <a
            href="#download"
            className="inline-flex items-center rounded-full bg-[var(--lime)] px-4 py-1.5 text-[12.5px] font-bold text-[#030407] shadow-[var(--lime-glow)] transition hover:brightness-105"
          >
            Get ForgeX
          </a>
        </div>

        <button
          type="button"
          aria-label={mobileOpen ? 'Close navigation menu' : 'Open navigation menu'}
          onClick={() => setMobileOpen((v) => !v)}
          className="inline-flex h-9 w-9 items-center justify-center rounded-full text-[var(--text-1)] hover:bg-[var(--surface-hover)] md:hidden"
        >
          {mobileOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
        </button>
      </nav>

      {mobileOpen && (
        <div className="ag-glass-elevated mt-2 flex flex-col gap-1 p-3 md:hidden">
          {NAV_LINKS.map((item) => (
            <a
              key={item.href}
              href={item.href}
              onClick={() => setMobileOpen(false)}
              className="rounded-full px-3.5 py-2 text-[13px] font-medium text-[var(--text-1)] hover:bg-[var(--surface-hover)]"
            >
              {item.label}
            </a>
          ))}
          <div className="mt-2 flex gap-2 border-t border-[var(--glass-border-subtle)] pt-3">
            <a
              href={localIdeUrl}
              target="_blank"
              rel="noreferrer"
              className="flex-1 rounded-full border border-[var(--glass-border)] bg-[var(--surface-secondary)] py-2 text-center text-[12.5px] font-medium text-[var(--text-1)]"
            >
              Open IDE
            </a>
            <a
              href="#download"
              onClick={() => setMobileOpen(false)}
              className="flex-1 rounded-full bg-[var(--lime)] py-2 text-center text-[12.5px] font-bold text-[#030407]"
            >
              Get ForgeX
            </a>
          </div>
        </div>
      )}
    </header>
  );
};
