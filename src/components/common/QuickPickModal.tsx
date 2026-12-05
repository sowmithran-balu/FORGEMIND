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
      <div className="w-full max-w-[600px] overflow-hidden rounded-[6px] border border-[#3C3C3C] bg-[#252526] text-[#E4E4E7] shadow-[0_16px_42px_rgba(0,0,0,0.7)]">
        <div className="flex items-center justify-between border-b border-[#323232] bg-[#1F1F21] px-3 py-1.5 text-[11px] text-[#9CA3AF]">
          <span className="font-medium text-[#D4D4D8]">{request.title}</span>
          <button
            type="button"
            onClick={cancel}
            className="rounded p-0.5 text-[#9CA3AF] hover:bg-[#33363E] hover:text-white"
            aria-label="Close"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>

        <div className="flex items-center gap-2 border-b border-[#323232] px-3 py-2">
          <Search className="h-3.5 w-3.5 shrink-0 text-[#8B929E]" />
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
            className="w-full bg-transparent text-[13px] text-[#E4E4E7] placeholder-[#6E7681] outline-none"
          />
        </div>

        {request.mode === 'pick' ? (
          <div className="max-h-[320px] overflow-y-auto py-1">
            {filtered.length === 0 ? (
              <div className="px-4 py-6 text-center text-[12px] text-[#8B929E]">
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
                  className={`flex w-full items-center justify-between px-3 py-1.5 text-left text-[12.5px] ${
                    idx === selectedIndex ? 'bg-[#04395E] text-white' : 'text-[#CCCCCC] hover:bg-[#2A2D2E]'
                  }`}
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="truncate font-medium">{opt.label}</span>
                      {opt.description && (
                        <span className="truncate text-[11px] opacity-75">{opt.description}</span>
                      )}
                    </div>
                    {opt.detail && (
                      <div className="truncate font-mono text-[11px] opacity-70">{opt.detail}</div>
                    )}
                  </div>
                  {opt.badge && (
                    <span className="ml-3 shrink-0 rounded bg-[#181A1F] px-1.5 py-0.5 font-mono text-[10px] text-[#9CDCFE]">
                      {opt.badge}
                    </span>
                  )}
                </button>
              ))
            )}
          </div>
        ) : (
          <div className="flex items-center justify-end gap-2 bg-[#1E1F22] px-3 py-2 text-[11.5px]">
            <span className="mr-auto text-[#8B929E]">Press Enter to confirm, Esc to cancel</span>
            <button
              type="button"
              onClick={cancel}
              className="rounded border border-[#3C3C3C] px-2.5 py-1 text-[#CCCCCC] hover:bg-[#2D3038]"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={acceptCurrent}
              className="rounded bg-[#0078D4] px-2.5 py-1 text-white hover:bg-[#1084DD]"
            >
              Confirm
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
