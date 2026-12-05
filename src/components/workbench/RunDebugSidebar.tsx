import React, { useState } from 'react';
import {
  ArrowDownToLine,
  ArrowUpFromLine,
  ChevronRight,
  Play,
  Plus,
  RotateCw,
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
      className="fixed top-10 left-1/2 z-[95] flex -translate-x-1/2 items-center gap-0.5 rounded-[6px] border border-[#3C3C3C] bg-[#252526]/95 px-2 py-1 shadow-[0_8px_24px_rgba(0,0,0,0.6)] backdrop-blur"
    >
      <span className="mr-1.5 rounded bg-[#181A1F] px-1.5 py-0.5 font-mono text-[10px] text-[#9CDCFE]">
        {snapshot.paused ? 'PAUSED' : snapshot.noDebug ? 'RUNNING' : 'DEBUGGING'}
      </span>
      <button
        type="button"
        disabled={!snapshot.paused}
        onClick={() => onAction('run.continue')}
        title="Continue (F5)"
        className="rounded p-1 text-emerald-400 hover:bg-[#33363E] disabled:opacity-35"
      >
        <Play className="h-3.5 w-3.5" />
      </button>
      <button
        type="button"
        disabled={!snapshot.paused}
        onClick={() => onAction('run.stepOver')}
        title="Step Over (F10)"
        className="rounded p-1 text-[#60A5FA] hover:bg-[#33363E] disabled:opacity-35"
      >
        <StepForward className="h-3.5 w-3.5" />
      </button>
      <button
        type="button"
        disabled={!snapshot.paused}
        onClick={() => onAction('run.stepInto')}
        title="Step Into (F11)"
        className="rounded p-1 text-[#60A5FA] hover:bg-[#33363E] disabled:opacity-35"
      >
        <ArrowDownToLine className="h-3.5 w-3.5" />
      </button>
      <button
        type="button"
        disabled={!snapshot.paused}
        onClick={() => onAction('run.stepOut')}
        title="Step Out (Shift+F11)"
        className="rounded p-1 text-[#60A5FA] hover:bg-[#33363E] disabled:opacity-35"
      >
        <ArrowUpFromLine className="h-3.5 w-3.5" />
      </button>
      <button
        type="button"
        onClick={() => onAction('run.restartDebugging')}
        title="Restart (Ctrl+Shift+F5)"
        className="rounded p-1 text-amber-300 hover:bg-[#33363E]"
      >
        <RotateCw className="h-3.5 w-3.5" />
      </button>
      <button
        type="button"
        onClick={() => onAction('run.stopDebugging')}
        title="Stop (Shift+F5)"
        className="rounded p-1 text-rose-400 hover:bg-[#33363E]"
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
    <div className="flex h-full flex-col bg-[#1E1E1E] text-[12px] text-[#CCCCCC]">
      <div className="flex items-center justify-between border-b border-[#2B2B2B] px-3 py-2">
        <span className="text-[11px] font-semibold uppercase tracking-wider text-[#9CA3AF]">
          Run and Debug
        </span>
        <div className="flex items-center gap-1">
          <button
            type="button"
            title="Start Debugging (F5)"
            onClick={() => onRunCommand('run.startDebugging')}
            className="rounded bg-[#0E639C] px-2 py-0.5 text-[11px] text-white hover:bg-[#1177BB]"
          >
            Run
          </button>
          <button
            type="button"
            title={snapshot.hasLaunchJson ? 'Open launch.json' : 'Add Configuration'}
            onClick={() =>
              onRunCommand(snapshot.hasLaunchJson ? 'run.openConfigurations' : 'run.addConfiguration')
            }
            className="rounded p-1 text-[#9CA3AF] hover:bg-[#2A2D34] hover:text-white"
          >
            <Settings className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto divide-y divide-[#2A2B2E]">
        {/* VARIABLES */}
        <section className="p-2.5">
          <div className="mb-1.5 text-[10.5px] font-semibold uppercase tracking-wider text-[#8B929E]">
            Variables
          </div>
          {!snapshot.paused || snapshot.scopes.length === 0 ? (
            <div className="text-[11.5px] text-[#6B7280]">
              {snapshot.active ? 'Running (pause at a breakpoint to inspect variables).' : 'Not paused.'}
            </div>
          ) : (
            <div className="space-y-2">
              {snapshot.scopes.map((scope) => (
                <div key={scope.scopeName}>
                  <div className="flex items-center gap-1 text-[11px] font-medium text-[#9CDCFE]">
                    <ChevronRight className="h-3 w-3 rotate-90" />
                    <span>{scope.scopeName}</span>
                  </div>
                  <div className="mt-1 space-y-0.5 pl-3 font-mono text-[11px]">
                    {scope.variables.map((v) => (
                      <div key={`${scope.scopeName}-${v.name}`} className="flex items-baseline gap-1.5 truncate">
                        <span className="text-[#C586C0]">{v.name}:</span>
                        <span className="truncate text-[#CE9178]">{v.value}</span>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* WATCH */}
        <section className="p-2.5">
          <div className="mb-1.5 flex items-center justify-between">
            <span className="text-[10.5px] font-semibold uppercase tracking-wider text-[#8B929E]">
              Watch
            </span>
          </div>
          <form onSubmit={addWatch} className="mb-2 flex gap-1">
            <input
              type="text"
              value={watchInput}
              onChange={(e) => setWatchInput(e.target.value)}
              placeholder="Expression to watch..."
              className="min-w-0 flex-1 rounded border border-[#32343A] bg-[#16171A] px-2 py-0.5 text-[11px] text-white outline-none focus:border-[#0078D4]"
            />
            <button
              type="submit"
              title="Add Watch Expression"
              className="rounded border border-[#32343A] px-1.5 text-[#9CA3AF] hover:bg-[#2A2D34] hover:text-white"
            >
              <Plus className="h-3.5 w-3.5" />
            </button>
          </form>
          {snapshot.watches.length > 0 && (
            <div className="space-y-1 font-mono text-[11px]">
              {snapshot.watches.map((w) => (
                <div key={w.id} className="flex items-center justify-between gap-1 rounded px-1 py-0.5 hover:bg-[#25272E]">
                  <button
                    type="button"
                    onClick={() => onEvaluateWatch(w.id, w.expression)}
                    className="min-w-0 flex-1 truncate text-left"
                    title="Click to evaluate"
                  >
                    <span className="text-[#9CDCFE]">{w.expression}</span>
                    {w.value !== undefined && (
                      <span className={w.isError ? ' text-rose-400' : ' text-[#CE9178]'}>
                        {' = '}
                        {w.value}
                      </span>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => debugService.removeWatch(w.id)}
                    className="text-[#6B7280] hover:text-rose-400"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* CALL STACK */}
        <section className="p-2.5">
          <div className="mb-1.5 text-[10.5px] font-semibold uppercase tracking-wider text-[#8B929E]">
            Call Stack
          </div>
          {snapshot.callFrames.length === 0 ? (
            <div className="text-[11.5px] text-[#6B7280]">No active call stack.</div>
          ) : (
            <div className="space-y-0.5">
              {snapshot.callFrames.map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => {
                    onSelectFrame(f.id);
                    if (f.filePath) onOpenBreakpointLocation(f.filePath, f.line, f.column);
                  }}
                  className={`flex w-full items-center justify-between gap-2 rounded px-1.5 py-1 text-left text-[11px] ${
                    f.id === snapshot.activeFrameIndex
                      ? 'bg-[#04395E] text-white'
                      : 'text-[#CCCCCC] hover:bg-[#25272E]'
                  }`}
                >
                  <span className="truncate font-mono">{f.name}</span>
                  <span className="shrink-0 text-[10px] opacity-75">
                    {f.filePath.split(/[/\\]/).pop()}:{f.line}
                  </span>
                </button>
              ))}
            </div>
          )}
        </section>

        {/* BREAKPOINTS */}
        <section className="p-2.5">
          <div className="mb-1.5 flex items-center justify-between">
            <span className="text-[10.5px] font-semibold uppercase tracking-wider text-[#8B929E]">
              Breakpoints ({snapshot.breakpoints.length})
            </span>
            {snapshot.breakpoints.length > 0 && (
              <button
                type="button"
                title="Remove All Breakpoints"
                onClick={() => onRunCommand('run.removeAllBreakpoints')}
                className="text-[#8B929E] hover:text-rose-400"
              >
                <Trash2 className="h-3 w-3" />
              </button>
            )}
          </div>
          {snapshot.breakpoints.length === 0 ? (
            <div className="text-[11.5px] text-[#6B7280]">
              Click the editor gutter or press F9 to add a breakpoint.
            </div>
          ) : (
            <div className="space-y-1">
              {snapshot.breakpoints.map((bp) => (
                <div
                  key={bp.id}
                  className="flex items-center gap-1.5 rounded px-1 py-0.5 hover:bg-[#25272E]"
                >
                  <input
                    type="checkbox"
                    checked={bp.enabled}
                    onChange={() => {
                      debugService.toggleBreakpointEnabled(bp.id);
                      onSyncBreakpoints();
                    }}
                    className="h-3 w-3 accent-[#0078D4]"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      if (bp.kind !== 'function') {
                        onOpenBreakpointLocation(bp.filePath, bp.line, bp.column);
                      }
                    }}
                    className="min-w-0 flex-1 truncate text-left text-[11px]"
                  >
                    <span className="text-[#E4E4E7]">
                      {bp.kind === 'function' ? `fn ${bp.functionName}` : bp.relativePath}
                    </span>
                    {bp.kind !== 'function' && (
                      <span className="ml-1 font-mono text-[10px] text-[#9CA3AF]">
                        :{bp.line}
                        {bp.column ? `:${bp.column}` : ''}
                      </span>
                    )}
                    {bp.condition && (
                      <span className="ml-1 font-mono text-[10px] text-amber-300">
                        [{bp.condition}]
                      </span>
                    )}
                    {bp.logMessage && (
                      <span className="ml-1 font-mono text-[10px] text-[#4EC9B0]">
                        log({bp.logMessage})
                      </span>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      debugService.removeBreakpoint(bp.id);
                      onSyncBreakpoints();
                    }}
                    className="text-[#6B7280] hover:text-rose-400"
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
