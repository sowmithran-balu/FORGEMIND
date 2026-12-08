import React from 'react';

export type MaturityLevel = 'live' | 'hybrid' | 'scaffold';

export const MaturityBadge: React.FC<{ level: MaturityLevel; compact?: boolean }> = ({
  level,
  compact = false,
}) => {
  const label =
    level === 'live'
      ? compact
        ? 'Live'
        : 'Live runtime'
      : level === 'hybrid'
        ? compact
          ? 'Hybrid'
          : 'Live + scaffold'
        : compact
          ? 'Scaffold'
          : 'Offline scaffold';

  return (
    <span
      title={
        level === 'live'
          ? 'Working desktop feature backed by real filesystem/IPC'
          : level === 'hybrid'
            ? 'Real workspace telemetry combined with offline scaffold modules'
            : 'Offline scaffold — AI execution not yet wired'
      }
      className="inline-flex items-center gap-1.5 rounded-full border border-[var(--glass-border-subtle)] bg-[var(--surface-subtle)] px-2 py-0.5 text-[11px] font-medium text-[var(--text-2)]"
    >
      {level === 'live' && (
        <span className="h-1.5 w-1.5 rounded-full bg-[var(--lime)] shadow-[0_0_8px_var(--lime)]" />
      )}
      {label}
    </span>
  );
};

export const KeyCap: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <kbd className="inline-flex items-center rounded-full border border-[var(--glass-border)] bg-[var(--surface-secondary)] px-2 py-0.5 font-mono text-[10.5px] font-medium text-[var(--text-1)]">
    {children}
  </kbd>
);

export const SectionHeader: React.FC<{
  title: string;
  subtitle: string;
  maturity: MaturityLevel;
  actions?: React.ReactNode;
}> = ({ title, subtitle, maturity, actions }) => (
  <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--glass-border-subtle)] px-5 py-3.5">
    <div className="min-w-0">
      <div className="flex items-center gap-2.5">
        <h1 className="lg-panel-title truncate">{title}</h1>
        <MaturityBadge level={maturity} />
      </div>
      <p className="mt-0.5 text-[12.5px] text-[var(--text-2)]">{subtitle}</p>
    </div>
    {actions ? <div className="flex items-center gap-2">{actions}</div> : null}
  </div>
);

export const SurfaceCard: React.FC<{
  title?: string;
  badge?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
  glass?: boolean;
}> = ({ title, badge, children, className = '', glass = false }) => (
  <div
    className={`rounded-[20px] ${
      glass
        ? 'lg-glass-2'
        : 'border border-[var(--glass-border)] bg-[var(--surface-subtle)] shadow-[var(--glass-shadow)]'
    } ${className}`}
  >
    {(title || badge) && (
      <div className="flex items-center justify-between border-b border-[var(--glass-border-subtle)] px-4 py-2.5">
        {title ? <h2 className="lg-section-label">{title}</h2> : <span />}
        {badge}
      </div>
    )}
    <div className="p-4">{children}</div>
  </div>
);

export const ForgeLogoMark: React.FC<{ size?: number }> = ({ size = 16 }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    aria-label="FORGEMIND Mark"
  >
    <path
      d="M12 2.5L20 7.2V16.8L12 21.5L4 16.8V7.2L12 2.5Z"
      stroke="var(--cobalt-text)"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <path
      d="M9 9H15.5M9 9V15.5M9 12.2H13.8"
      stroke="var(--text-1)"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);
