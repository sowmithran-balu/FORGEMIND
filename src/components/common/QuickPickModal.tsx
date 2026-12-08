import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Search, X } from 'lucide-react';

export interface QuickPickOption {
  id: string;
  label: string;
  description?: string;
  detail?: string;
  badge?: string;
  data?: unknown;
}

export interface QuickPickRequest {
  title: string;
  placeholder?: string;
  mode: 'pick' | 'input';
  options?: QuickPickOption[];
  initialValue?: string;
  emptyMessage?: string;
  resolve: (value: QuickPickOption | string | null) => void;
}

interface QuickPickModalProps {
  request: QuickPickRequest | null;
  onClose: () => void;
}

export const QuickPickModal: React.FC<QuickPickModalProps> = ({ request, onClose }) => {
  const [query, setQuery] = useState('');
  const [selectedIndex, setSelectedIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!request) return;
    setQuery(request.mode === 'input' ? request.initialValue || '' : '');
    setSelectedIndex(0);
    setTimeout(() => inputRef.current?.focus(), 10);
  }, [request]);

  const filtered = useMemo(() => {
    if (!request || request.mode !== 'pick') return [];
    const opts = request.options || [];
    const q = query.trim().toLowerCase();
    if (!q) return opts;
    return opts.filter((o) =>
      `${o.label} ${o.description || ''} ${o.detail || ''}`.toLowerCase().includes(q)
    );
  }, [query, request]);

  useEffect(() => {
    if (selectedIndex >= filtered.length) {
      setSelectedIndex(Math.max(0, filtered.length - 1));
    }
  }, [filtered.length, selectedIndex]);

  if (!request) return null;

  const cancel = () => {
    request.resolve(null);
    onClose();
  };

  const acceptCurrent = () => {
    if (request.mode === 'input') {
      request.resolve(query.trim() || null);
      onClose();
      return;
    }
    const picked = filtered[selectedIndex];
    if (picked) {
      request.resolve(picked);
      onClose();
    }
  };

  return (
    <div
      data-focus-zone="palette"
      className="fixed inset-0 z-[120] flex items-start justify-center bg-black/45 pt-14"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) cancel();
      }}
    >
      <div className="lg-glass-3 lg-overlay-enter w-full max-w-[600px] overflow-hidden rounded-[20px] text-[var(--text-1)]">
        <div className="flex items-center justify-between border-b border-[var(--glass-border-subtle)] px-4 py-2.5 text-[12px] text-[var(--text-2)]">
          <span className="font-semibold text-[var(--text-1)]">{request.title}</span>
          <button
            type="button"
            onClick={cancel}
            className="rounded-full p-1 text-[var(--text-2)] hover:bg-[var(--surface-hover)] hover:text-[var(--text-1)]"
            aria-label="Close"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>

        <div className="flex items-center gap-2.5 border-b border-[var(--glass-border-subtle)] px-4 py-2.5">
          <Search className="h-4 w-4 shrink-0 text-[var(--cobalt-text)]" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={request.placeholder || (request.mode === 'input' ? 'Type a value and press Enter' : 'Type to filter...')}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                e.preventDefault();
                cancel();
              } else if (e.key === 'Enter') {
                e.preventDefault();
                acceptCurrent();
              } else if (request.mode === 'pick' && e.key === 'ArrowDown') {
                e.preventDefault();
                if (filtered.length > 0) setSelectedIndex((prev) => (prev + 1) % filtered.length);
              } else if (request.mode === 'pick' && e.key === 'ArrowUp') {
                e.preventDefault();
                if (filtered.length > 0) setSelectedIndex((prev) => (prev - 1 + filtered.length) % filtered.length);
              }
            }}
            className="w-full bg-transparent text-[13px] text-[var(--text-1)] placeholder:text-[var(--text-3)] outline-none"
          />
        </div>

        {request.mode === 'pick' ? (
          <div className="max-h-[320px] overflow-y-auto p-1.5">
            {filtered.length === 0 ? (
              <div className="px-4 py-6 text-center text-[12px] text-[var(--text-3)]">
                {request.emptyMessage || 'No matching items.'}
              </div>
            ) : (
              filtered.map((opt, idx) => (
                <button
                  key={opt.id}
                  type="button"
                  onMouseEnter={() => setSelectedIndex(idx)}
                  onClick={() => {
                    request.resolve(opt);
                    onClose();
                  }}
                  className={`flex w-full items-center justify-between rounded-full px-3.5 py-2 text-left text-[13px] transition-colors ${
                    idx === selectedIndex
                      ? 'bg-[var(--cobalt-soft)] text-[var(--text-1)]'
                      : 'text-[var(--text-1)] hover:bg-[var(--surface-hover)]'
                  }`}
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="truncate font-medium">{opt.label}</span>
                      {opt.description && (
                        <span className="truncate text-[11.5px] text-[var(--text-2)]">{opt.description}</span>
                      )}
                    </div>
                    {opt.detail && (
                      <div className="truncate font-mono text-[11px] text-[var(--text-3)]">{opt.detail}</div>
                    )}
                  </div>
                  {opt.badge && (
                    <span className="ml-3 shrink-0 rounded-full bg-[var(--surface-secondary)] px-2 py-0.5 font-mono text-[10.5px] text-[var(--cobalt-text)]">
                      {opt.badge}
                    </span>
                  )}
                </button>
              ))
            )}
          </div>
        ) : (
          <div className="flex items-center justify-end gap-2 border-t border-[var(--glass-border-subtle)] px-4 py-2.5 text-[12px]">
            <span className="mr-auto text-[var(--text-3)]">Press Enter to confirm, Esc to cancel</span>
            <button
              type="button"
              onClick={cancel}
              className="lg-btn-secondary px-3 py-1"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={acceptCurrent}
              className="lg-btn-cobalt px-3.5 py-1"
            >
              Confirm
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
