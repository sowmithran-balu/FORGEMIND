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
        : 'Live Runtime'
      : level === 'hybrid'
        ? compact
          ? 'Hybrid'
          : 'Live + Scaffold'
        : compact
          ? 'Scaffold'
          : 'Offline Scaffold';

  return (
    <span
      title={
        level === 'live'
          ? 'Working desktop feature backed by real filesystem/IPC'
          : level === 'hybrid'
            ? 'Real workspace telemetry combined with offline scaffold modules'
            : 'Offline scaffold — AI execution not yet wired'
      }
      className="text-[11px] font-normal text-[#7A808B]"
    >
      {label}
    </span>
  );
};

export const KeyCap: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <kbd className="inline-flex items-center rounded border border-[#2B2B2B] bg-[#202022] px-1.5 py-0.5 font-mono text-[10px] text-[#CCCCCC]">
    {children}
  </kbd>
);

export const SectionHeader: React.FC<{
  title: string;
  subtitle: string;
  maturity: MaturityLevel;
  actions?: React.ReactNode;
}> = ({ title, subtitle, maturity, actions }) => (
  <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#2B2B2B] bg-[#181818] px-4 py-2.5">
    <div className="min-w-0">
      <div className="flex items-center gap-2.5">
        <h1 className="text-[13px] font-semibold text-[#E5E5E5]">{title}</h1>
        <span className="text-[#4B505A]">·</span>
        <MaturityBadge level={maturity} />
      </div>
      <p className="mt-0.5 text-[11.5px] text-[#868686]">{subtitle}</p>
    </div>
    {actions ? <div className="flex items-center gap-2">{actions}</div> : null}
  </div>
);

export const SurfaceCard: React.FC<{
  title?: string;
  badge?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}> = ({ title, badge, children, className = '' }) => (
  <div className={`border border-[#2B2B2B] bg-[#181818] ${className}`}>
    {(title || badge) && (
      <div className="flex items-center justify-between border-b border-[#2B2B2B] px-3.5 py-2">
        {title ? (
          <h2 className="text-[11px] font-semibold tracking-wide text-[#B4B8C0] uppercase">
            {title}
          </h2>
        ) : (
          <span />
        )}
        {badge}
      </div>
    )}
    <div className="p-3.5">{children}</div>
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
      stroke="#3B82F6"
      strokeWidth="1.6"
    />
    <path d="M9 9H15.5M9 9V15.5M9 12.2H13.8" stroke="#D4D4D8" strokeWidth="1.6" />
  </svg>
);
