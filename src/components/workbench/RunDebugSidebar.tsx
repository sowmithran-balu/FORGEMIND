import React, { useState } from 'react';
import {
  ArrowDownToLine,
  ArrowUpFromLine,
  Braces,
  ChevronRight,
  CircleDot,
  Eye,
  Layers,
  Play,
  Plus,
  RotateCw,
  Search,
  Settings,
  Square,
  StepForward,
  Trash2,
} from 'lucide-react';
import { debugService, type DebugSnapshot } from '../../core/services/DebugService';

interface FloatingDebugToolbarProps {
  snapshot: DebugSnapshot;
  onAction: (actionId: string) => void;
}

export const FloatingDebugToolbar: React.FC<FloatingDebugToolbarProps> = ({ snapshot, onAction }) => {
  if (!snapshot.active) return null;

  return (
    <div
      data-testid="floating-debug-toolbar"
      className="lg-glass-3 lg-overlay-enter fixed top-14 left-1/2 z-[95] flex -translate-x-1/2 items-center gap-1 rounded-full px-3 py-1.5"
    >
      <span className="mr-1.5 rounded-full bg-[var(--lime-soft)] border border-[var(--lime-border)] px-2.5 py-0.5 font-mono text-[11px] font-medium text-[var(--lime)]">
        {snapshot.paused ? 'Paused' : snapshot.noDebug ? 'Running' : 'Debugging'}
      </span>
      <button
        type="button"
        disabled={!snapshot.paused}
        onClick={() => onAction('run.continue')}
        aria-label="Continue debugging"
        title="Continue (F5)"
        className="rounded-full p-1.5 text-[var(--lime)] hover:bg-[var(--surface-hover)] disabled:opacity-35"
      >
        <Play className="h-3.5 w-3.5" />
      </button>
      <button
        type="button"
        disabled={!snapshot.paused}
        onClick={() => onAction('run.stepOver')}
        aria-label="Step over"
        title="Step over (F10)"
        className="rounded-full p-1.5 text-[var(--cobalt-text)] hover:bg-[var(--surface-hover)] disabled:opacity-35"
      >
        <StepForward className="h-3.5 w-3.5" />
      </button>
      <button
        type="button"
        disabled={!snapshot.paused}
        onClick={() => onAction('run.stepInto')}
        aria-label="Step into"
        title="Step into (F11)"
        className="rounded-full p-1.5 text-[var(--cobalt-text)] hover:bg-[var(--surface-hover)] disabled:opacity-35"
      >
        <ArrowDownToLine className="h-3.5 w-3.5" />
      </button>
      <button
        type="button"
        disabled={!snapshot.paused}
        onClick={() => onAction('run.stepOut')}
        aria-label="Step out"
        title="Step out (Shift+F11)"
        className="rounded-full p-1.5 text-[var(--cobalt-text)] hover:bg-[var(--surface-hover)] disabled:opacity-35"
      >
        <ArrowUpFromLine className="h-3.5 w-3.5" />
      </button>
      <button
        type="button"
        onClick={() => onAction('run.restartDebugging')}
        aria-label="Restart debugging"
        title="Restart (Ctrl+Shift+F5)"
        className="rounded-full p-1.5 text-[var(--text-1)] hover:bg-[var(--surface-hover)]"
      >
        <RotateCw className="h-3.5 w-3.5" />
      </button>
      <button
        type="button"
        onClick={() => onAction('run.stopDebugging')}
        aria-label="Stop debugging"
        title="Stop (Shift+F5)"
        className="rounded-full p-1.5 text-[var(--text-2)] hover:bg-[var(--surface-hover)] hover:text-[var(--text-1)]"
      >
        <Square className="h-3.5 w-3.5" />
      </button>
    </div>
  );
};

interface RunDebugSidebarProps {
  snapshot: DebugSnapshot;
  onRunCommand: (id: string) => void;
  onSelectFrame: (index: number) => void;
  onOpenBreakpointLocation: (filePath: string, line: number, column?: number) => void;
  onSyncBreakpoints: () => void;
  onEvaluateWatch: (id: string, expr: string) => void;
}

export const RunDebugSidebar: React.FC<RunDebugSidebarProps> = ({
  snapshot,
  onRunCommand,
  onSelectFrame,
  onOpenBreakpointLocation,
  onSyncBreakpoints,
  onEvaluateWatch,
}) => {
  const [watchInput, setWatchInput] = useState('');

  const addWatch = (e: React.FormEvent) => {
    e.preventDefault();
    if (!watchInput.trim()) return;
    debugService.addWatch(watchInput.trim());
    setWatchInput('');
  };

  return (
    <div className="flex h-full flex-col text-[12.5px] text-[var(--text-1)]">
      <div className="flex items-center justify-between px-3 py-2">
        <span className="lg-section-label">Run and debug</span>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            title="Start debugging (F5)"
            onClick={() => onRunCommand('run.startDebugging')}
            className="lg-btn-lime inline-flex items-center gap-1 px-3 py-1 text-[11.5px]"
          >
            <Play className="h-3 w-3" />
            <span>Run</span>
          </button>
          <button
            type="button"
            aria-label={snapshot.hasLaunchJson ? 'Open launch.json' : 'Add debug configuration'}
            title={snapshot.hasLaunchJson ? 'Open launch.json' : 'Add configuration'}
            onClick={() =>
              onRunCommand(snapshot.hasLaunchJson ? 'run.openConfigurations' : 'run.addConfiguration')
            }
            className="rounded-full p-1.5 text-[var(--text-2)] hover:bg-[var(--surface-hover)] hover:text-[var(--text-1)]"
          >
            <Settings className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      <div className="min-h-0 flex-1 space-y-2.5 overflow-y-auto px-2.5 pb-3">
        {/* Variables */}
        <section className="rounded-[16px] border border-[var(--glass-border-subtle)] bg-[var(--surface-subtle)] p-3">
          <div className="mb-2 flex items-center gap-2.5">
            <span className="flex h-[30px] w-[30px] shrink-0 items-center justify-center rounded-[10px] bg-[var(--cobalt)] text-[var(--on-cobalt)]">
              <Braces className="h-4 w-4" />
            </span>
            <span className="text-[13px] font-semibold text-[var(--text-1)]">Variables</span>
          </div>
          {!snapshot.paused || snapshot.scopes.length === 0 ? (
            <div className="text-[12px] text-[var(--text-3)]">
              {snapshot.active
                ? 'Running (pause at a breakpoint to inspect variables).'
                : 'Not paused.'}
            </div>
          ) : (
            <div className="space-y-2">
              {snapshot.scopes.map((scope) => (
                <div key={scope.scopeName}>
                  <div className="flex items-center gap-1 text-[11.5px] font-medium text-[var(--cobalt-text)]">
                    <ChevronRight className="h-3 w-3 rotate-90" />
                    <span>{scope.scopeName}</span>
                  </div>
                  <div className="mt-1 space-y-0.5 pl-3 font-mono text-[11.5px]">
                    {scope.variables.map((v) => (
                      <div key={`${scope.scopeName}-${v.name}`} className="flex items-baseline gap-1.5 truncate">
                        <span className="text-[var(--cobalt-text)]">{v.name}:</span>
                        <span className="truncate text-[var(--text-1)]">{v.value}</span>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Watch */}
        <section className="rounded-[16px] border border-[var(--glass-border-subtle)] bg-[var(--surface-subtle)] p-3">
          <div className="mb-2 flex items-center gap-2.5">
            <span className="flex h-[30px] w-[30px] shrink-0 items-center justify-center rounded-[10px] bg-[var(--cobalt-text)] text-[var(--on-lime)]">
              <Eye className="h-4 w-4" />
            </span>
            <span className="text-[13px] font-semibold text-[var(--text-1)]">Watch</span>
          </div>
          <form onSubmit={addWatch} className="mb-2 flex items-center gap-1.5">
            <div className="relative min-w-0 flex-1">
              <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-3)]" />
              <input
                type="text"
                value={watchInput}
                onChange={(e) => setWatchInput(e.target.value)}
                placeholder="Expression to watch..."
                className="w-full rounded-full border border-[var(--glass-border)] bg-[var(--bg-deep)] py-1 pr-3 pl-8 text-[12px] text-[var(--text-1)] placeholder:text-[var(--text-3)] outline-none focus:border-[var(--cobalt-text)]"
              />
            </div>
            <button
              type="submit"
              aria-label="Add watch expression"
              title="Add watch expression"
              className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[var(--cobalt)] text-[var(--on-cobalt)] shadow-[var(--cobalt-glow)] transition-transform hover:scale-105"
            >
              <Plus className="h-3.5 w-3.5" />
            </button>
          </form>
          {snapshot.watches.length > 0 && (
            <div className="space-y-1 font-mono text-[11.5px]">
              {snapshot.watches.map((w) => (
                <div
                  key={w.id}
                  className="flex items-center justify-between gap-1 rounded-full px-2 py-1 hover:bg-[var(--surface-hover)]"
                >
                  <button
                    type="button"
                    onClick={() => onEvaluateWatch(w.id, w.expression)}
                    className="min-w-0 flex-1 truncate text-left"
                    title="Click to evaluate"
                  >
                    <span className="text-[var(--cobalt-text)]">{w.expression}</span>
                    {w.value !== undefined && (
                      <span className={w.isError ? 'text-[var(--lime)]' : 'text-[var(--text-1)]'}>
                        {' = '}
                        {w.value}
                      </span>
                    )}
                  </button>
                  <button
                    type="button"
                    aria-label={`Remove watch ${w.expression}`}
                    onClick={() => debugService.removeWatch(w.id)}
                    className="rounded-full p-0.5 text-[var(--text-3)] hover:text-[var(--text-1)]"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Call stack */}
        <section className="rounded-[16px] border border-[var(--glass-border-subtle)] bg-[var(--surface-subtle)] p-3">
          <div className="mb-2 flex items-center gap-2.5">
            <span className="flex h-[30px] w-[30px] shrink-0 items-center justify-center rounded-[10px] bg-[var(--cobalt)] text-[var(--on-cobalt)]">
              <Layers className="h-4 w-4" />
            </span>
            <span className="text-[13px] font-semibold text-[var(--text-1)]">Call stack</span>
          </div>
          {snapshot.callFrames.length === 0 ? (
            <div className="text-[12px] text-[var(--text-3)]">No active call stack.</div>
          ) : (
            <div className="space-y-1">
              {snapshot.callFrames.map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => {
                    onSelectFrame(f.id);
                    if (f.filePath) onOpenBreakpointLocation(f.filePath, f.line, f.column);
                  }}
                  className={`flex w-full items-center justify-between gap-2 rounded-full px-2.5 py-1 text-left text-[11.5px] transition-colors ${
                    f.id === snapshot.activeFrameIndex
                      ? 'bg-[var(--cobalt-soft)] text-[var(--cobalt-text)]'
                      : 'text-[var(--text-1)] hover:bg-[var(--surface-hover)]'
                  }`}
                >
                  <span className="truncate font-mono">{f.name}</span>
                  <span className="shrink-0 text-[10.5px] text-[var(--text-3)]">
                    {f.filePath.split(/[/\\]/).pop()}:{f.line}
                  </span>
                </button>
              ))}
            </div>
          )}
        </section>

        {/* Breakpoints */}
        <section className="rounded-[16px] border border-[var(--glass-border-subtle)] bg-[var(--surface-subtle)] p-3">
          <div className="mb-2 flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <span className="flex h-[30px] w-[30px] shrink-0 items-center justify-center rounded-[10px] bg-[var(--lime)] text-[var(--on-lime)]">
                <CircleDot className="h-4 w-4" />
              </span>
              <span className="text-[13px] font-semibold text-[var(--text-1)]">
                Breakpoints ({snapshot.breakpoints.length})
              </span>
            </div>
            {snapshot.breakpoints.length > 0 && (
              <button
                type="button"
                aria-label="Remove all breakpoints"
                title="Remove all breakpoints"
                onClick={() => onRunCommand('run.removeAllBreakpoints')}
                className="rounded-full p-1 text-[var(--text-2)] hover:bg-[var(--surface-hover)] hover:text-[var(--text-1)]"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
          {snapshot.breakpoints.length === 0 ? (
            <div className="text-[12px] text-[var(--text-3)]">
              Click the editor gutter or press F9 to add a breakpoint.
            </div>
          ) : (
            <div className="space-y-1">
              {snapshot.breakpoints.map((bp) => (
                <div
                  key={bp.id}
                  className="flex items-center gap-2 rounded-full px-2 py-1 hover:bg-[var(--surface-hover)]"
                >
                  <input
                    type="checkbox"
                    checked={bp.enabled}
                    onChange={() => {
                      debugService.toggleBreakpointEnabled(bp.id);
                      onSyncBreakpoints();
                    }}
                    aria-label={`Toggle breakpoint ${bp.relativePath} line ${bp.line}`}
                    className="h-3.5 w-3.5 accent-[var(--cobalt)]"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      if (bp.kind !== 'function') {
                        onOpenBreakpointLocation(bp.filePath, bp.line, bp.column);
                      }
                    }}
                    className="min-w-0 flex-1 truncate text-left text-[11.5px]"
                  >
                    <span className="text-[var(--text-1)]">
                      {bp.kind === 'function' ? `fn ${bp.functionName}` : bp.relativePath}
                    </span>
                    {bp.kind !== 'function' && (
                      <span className="ml-1 font-mono text-[10.5px] text-[var(--text-2)]">
                        :{bp.line}
                        {bp.column ? `:${bp.column}` : ''}
                      </span>
                    )}
                    {bp.condition && (
                      <span className="ml-1 font-mono text-[10.5px] text-[var(--cobalt-text)]">
                        [{bp.condition}]
                      </span>
                    )}
                    {bp.logMessage && (
                      <span className="ml-1 font-mono text-[10.5px] text-[var(--lime)]">
                        log({bp.logMessage})
                      </span>
                    )}
                  </button>
                  <button
                    type="button"
                    aria-label={`Remove breakpoint ${bp.relativePath}`}
                    onClick={() => {
                      debugService.removeBreakpoint(bp.id);
                      onSyncBreakpoints();
                    }}
                    className="rounded-full p-0.5 text-[var(--text-3)] hover:text-[var(--text-1)]"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
