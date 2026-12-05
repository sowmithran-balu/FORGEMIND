import React, { useMemo, useState } from 'react';
import Editor from '@monaco-editor/react';
import {
  BookOpen,
  CheckCircle2,
  Circle,
  Code2,
  FilePlus2,
  FolderOpen,
  Play,
  RotateCcw,
  Sparkles,
} from 'lucide-react';
import type { RecentEntry } from '../../core/services/RecentItemsService';
import { WALKTHROUGH_CATALOG } from '../../renderer/commands/helpActions';
import { isMacPlatform } from '../../core/commands/ShortcutParser';

const PLAYGROUND_INITIAL_CODE = `// Welcome to the FORGEMIND Interactive Editor Playground!
// Practice essential keyboard shortcuts directly inside this buffer:
//   Multi-cursor:  Ctrl+Alt+Up/Down  or  Ctrl+D (Add Next Occurrence)
//   Move lines:    Alt+Up / Alt+Down    Copy line: Shift+Alt+Down
//   Find/Replace:  Ctrl+F / Ctrl+H      Comments: Ctrl+/
//   Emmet expand:  type div.card>h2+p inside JSX/HTML and press Tab

interface TaskSummary {
  id: number;
  title: string;
  completed: boolean;
}

const sampleTasks: TaskSummary[] = [
  { id: 1, title: 'Try Ctrl+D to rename completed everywhere', completed: false },
  { id: 2, title: 'Use Alt+Up / Alt+Down to reorder these objects', completed: true },
  { id: 3, title: 'Press F9 on a line to toggle a Breakpoint', completed: false },
];

export function summarize(items: TaskSummary[]): string {
  const done = items.filter((item) => item.completed).length;
  return \`\${done} of \${items.length} completed\`;
}
`;

interface WelcomeEditorViewProps {
  mode: 'welcome' | 'walkthrough' | 'playground';
  walkthroughId?: string;
  recentEntries: RecentEntry[];
  showWelcomeOnStartup: boolean;
  onToggleWelcomeOnStartup: (value: boolean) => void;
  walkthroughDoneSteps: Record<string, boolean>;
  onToggleWalkthroughStep: (stepId: string) => void;
  onSelectWalkthrough: (id: string) => void;
  onNewFile: () => void;
  onOpenFile: () => void;
  onOpenFolder: () => void;
  onOpenRecent: (path: string, kind: 'file' | 'folder' | 'workspace') => void;
  onRunCommand: (commandId: string) => void;
}

export const WelcomeEditorView: React.FC<WelcomeEditorViewProps> = ({
  mode,
  walkthroughId,
  recentEntries,
  showWelcomeOnStartup,
  onToggleWelcomeOnStartup,
  walkthroughDoneSteps,
  onToggleWalkthroughStep,
  onSelectWalkthrough,
  onNewFile,
  onOpenFile,
  onOpenFolder,
  onOpenRecent,
  onRunCommand,
}) => {
  const isMac = isMacPlatform();
  const [playgroundCode, setPlaygroundCode] = useState(PLAYGROUND_INITIAL_CODE);
  const [playgroundVersion, setPlaygroundVersion] = useState(0);

  const activeWalkthrough = useMemo(() => {
    return (
      WALKTHROUGH_CATALOG.find((w) => w.id === walkthroughId) ??
      WALKTHROUGH_CATALOG[0]
    );
  }, [walkthroughId]);

  if (mode === 'playground') {
    const shortcuts = [
      { title: 'Add Next Occurrence', keys: isMac ? '⌘D' : 'Ctrl+D' },
      { title: 'Add Cursor Above / Below', keys: isMac ? '⌥⌘↑ / ↓' : 'Ctrl+Alt+↑ / ↓' },
      { title: 'Move Line Up / Down', keys: isMac ? '⌥↑ / ↓' : 'Alt+↑ / ↓' },
      { title: 'Copy Line Down', keys: isMac ? '⇧⌥↓' : 'Shift+Alt+↓' },
      { title: 'Find & Replace', keys: isMac ? '⌘F / ⌥⌘F' : 'Ctrl+F / Ctrl+H' },
      { title: 'Toggle Line Comment', keys: isMac ? '⌘/' : 'Ctrl+/' },
      { title: 'Go to Line', keys: 'Ctrl+G' },
      { title: 'Toggle Breakpoint', keys: 'F9' },
    ];
    return (
      <div className="flex h-full flex-col bg-[#1E1E1E] text-[#D4D4D8]">
        <div className="flex shrink-0 items-center justify-between border-b border-[#2D2D30] bg-[#252526] px-4 py-2.5">
          <div className="flex items-center gap-2.5">
            <Code2 className="h-4 w-4 text-[#4EC9B0]" />
            <div>
              <h2 className="text-[13px] font-semibold text-white">Interactive Editor Playground</h2>
              <p className="text-[11px] text-[#9CA3AF]">
                Experiment with Monaco shortcuts, multi-cursor selection, and code folding.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              setPlaygroundCode(PLAYGROUND_INITIAL_CODE);
              setPlaygroundVersion((v) => v + 1);
            }}
            className="flex items-center gap-1.5 rounded border border-[#3C3C3C] bg-[#2D3038] px-3 py-1 text-[11.5px] text-[#E4E4E7] hover:bg-[#3A3E47]"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>Reset Playground</span>
          </button>
        </div>

        <div className="grid shrink-0 grid-cols-2 gap-2 border-b border-[#2D2D30] bg-[#19191B] px-4 py-2.5 sm:grid-cols-4">
          {shortcuts.map((sc) => (
            <div
              key={sc.title}
              className="flex items-center justify-between rounded border border-[#2B2D33] bg-[#212328] px-2.5 py-1.5 text-[11px]"
            >
              <span className="truncate text-[#CCCCCC]">{sc.title}</span>
              <span className="ml-2 shrink-0 rounded bg-[#141518] px-1.5 py-0.5 font-mono text-[10px] text-[#9CDCFE]">
                {sc.keys}
              </span>
            </div>
          ))}
        </div>

        <div className="min-h-0 flex-1">
          <Editor
            key={playgroundVersion}
            height="100%"
            theme="vs-dark"
            language="typescript"
            value={playgroundCode}
            onChange={(val) => setPlaygroundCode(val ?? '')}
            options={{
              minimap: { enabled: false },
              fontSize: 13,
              lineHeight: 20,
              folding: true,
              automaticLayout: true,
              scrollBeyondLastLine: false,
            }}
          />
        </div>
      </div>
    );
  }

  if (mode === 'walkthrough') {
    const completedCount = activeWalkthrough.steps.filter(
      (s) => walkthroughDoneSteps[s.id]
    ).length;
    return (
      <div className="h-full overflow-y-auto bg-[#1E1E1E] px-8 py-8 text-[#D4D4D8]">
        <div className="mx-auto max-w-3xl">
          <button
            type="button"
            onClick={() => onRunCommand('help.welcome')}
            className="mb-4 text-[12px] text-[#60A5FA] hover:underline"
          >
            &larr; Back to Welcome
          </button>
          <div className="flex items-start justify-between gap-4 border-b border-[#2D2D30] pb-4">
            <div>
              <div className="flex items-center gap-2 text-[11px] font-medium uppercase tracking-wider text-[#60A5FA]">
                <BookOpen className="h-3.5 w-3.5" />
                <span>Walkthrough</span>
              </div>
              <h1 className="mt-1 text-2xl font-semibold text-white">{activeWalkthrough.title}</h1>
              <p className="mt-1 text-[13px] text-[#9CA3AF]">{activeWalkthrough.description}</p>
            </div>
            <div className="rounded-md border border-[#323640] bg-[#25272E] px-3 py-1.5 text-[12px] font-mono text-[#9CDCFE]">
              {completedCount} / {activeWalkthrough.steps.length} done
            </div>
          </div>

          <div className="mt-6 space-y-3">
            {activeWalkthrough.steps.map((step) => {
              const done = Boolean(walkthroughDoneSteps[step.id]);
              return (
                <div
                  key={step.id}
                  className={`rounded-lg border p-4 transition-colors ${
                    done
                      ? 'border-emerald-700/50 bg-[#1B2521]'
                      : 'border-[#2E3138] bg-[#23252B] hover:border-[#3E434E]'
                  }`}
                >
                  <div className="flex items-start gap-3">
                    <button
                      type="button"
                      onClick={() => onToggleWalkthroughStep(step.id)}
                      className="mt-0.5 shrink-0 text-[#9CA3AF] hover:text-white"
                      aria-label={done ? 'Mark incomplete' : 'Mark complete'}
                    >
                      {done ? (
                        <CheckCircle2 className="h-5 w-5 text-emerald-400" />
                      ) : (
                        <Circle className="h-5 w-5" />
                      )}
                    </button>
                    <div className="min-w-0 flex-1">
                      <div className="text-[14px] font-medium text-white">{step.title}</div>
                      <div className="mt-1 text-[12.5px] text-[#9CA3AF]">{step.detail}</div>
                      <div className="mt-3 flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            if (!done) onToggleWalkthroughStep(step.id);
                            onRunCommand(step.actionId);
                          }}
                          className="inline-flex items-center gap-1.5 rounded bg-[#0078D4] px-3 py-1 text-[12px] text-white hover:bg-[#1084DD]"
                        >
                          <Play className="h-3 w-3" />
                          <span>Try Now</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => onToggleWalkthroughStep(step.id)}
                          className="rounded border border-[#3C3C3C] px-2.5 py-1 text-[11.5px] text-[#CCCCCC] hover:bg-[#2F323B]"
                        >
                          {done ? 'Completed' : 'Mark Done'}
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="h-full overflow-y-auto bg-[#1E1E1E] px-8 py-10 text-[#D4D4D8]">
      <div className="mx-auto max-w-4xl">
        <div className="mb-8">
          <div className="flex items-center gap-2 text-[12px] font-medium text-[#60A5FA]">
            <Sparkles className="h-4 w-4" />
            <span>FORGEMIND IDE</span>
          </div>
          <h1 className="mt-1 text-3xl font-light tracking-tight text-white">Welcome to FORGEMIND</h1>
          <p className="mt-1 text-[13.5px] text-[#9CA3AF]">
            Editing evolved — local-first workspace, integrated debugger, task runner, and Gemini agent runtime.
          </p>
        </div>

        <div className="grid gap-8 md:grid-cols-2">
          <div className="space-y-7">
            <section>
              <h2 className="mb-3 text-[13px] font-semibold uppercase tracking-wider text-[#9CA3AF]">
                Start
              </h2>
              <div className="space-y-1.5">
                <button
                  type="button"
                  onClick={onNewFile}
                  className="flex w-full items-center gap-2.5 rounded px-2.5 py-1.5 text-left text-[13px] text-[#60A5FA] hover:bg-[#25272D]"
                >
                  <FilePlus2 className="h-4 w-4 shrink-0" />
                  <span>New File...</span>
                </button>
                <button
                  type="button"
                  onClick={onOpenFile}
                  className="flex w-full items-center gap-2.5 rounded px-2.5 py-1.5 text-left text-[13px] text-[#60A5FA] hover:bg-[#25272D]"
                >
                  <Code2 className="h-4 w-4 shrink-0" />
                  <span>Open File...</span>
                </button>
                <button
                  type="button"
                  onClick={onOpenFolder}
                  className="flex w-full items-center gap-2.5 rounded px-2.5 py-1.5 text-left text-[13px] text-[#60A5FA] hover:bg-[#25272D]"
                >
                  <FolderOpen className="h-4 w-4 shrink-0" />
                  <span>Open Folder...</span>
                </button>
              </div>
            </section>

            <section>
              <h2 className="mb-3 text-[13px] font-semibold uppercase tracking-wider text-[#9CA3AF]">
                Recent
              </h2>
              {recentEntries.length === 0 ? (
                <p className="text-[12.5px] text-[#6B7280]">No recent files or folders yet.</p>
              ) : (
                <div className="space-y-1">
                  {recentEntries.slice(0, 8).map((entry) => (
                    <button
                      key={`${entry.kind}-${entry.path}`}
                      type="button"
                      onClick={() => onOpenRecent(entry.path, entry.kind)}
                      className="flex w-full items-baseline justify-between gap-3 rounded px-2.5 py-1 text-left text-[12.5px] hover:bg-[#25272D]"
                    >
                      <span className="truncate font-medium text-[#60A5FA]">{entry.label}</span>
                      <span className="truncate font-mono text-[11px] text-[#6B7280]">{entry.path}</span>
                    </button>
                  ))}
                </div>
              )}
            </section>
          </div>

          <section>
            <h2 className="mb-3 text-[13px] font-semibold uppercase tracking-wider text-[#9CA3AF]">
              Walkthroughs
            </h2>
            <div className="space-y-2.5">
              {WALKTHROUGH_CATALOG.map((w) => {
                const doneCount = w.steps.filter((s) => walkthroughDoneSteps[s.id]).length;
                const pct = Math.round((doneCount / w.steps.length) * 100);
                return (
                  <button
                    key={w.id}
                    type="button"
                    onClick={() => onSelectWalkthrough(w.id)}
                    className="block w-full rounded-lg border border-[#2C2F36] bg-[#23252B] p-3.5 text-left hover:border-[#0078D4] hover:bg-[#262932]"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[13.5px] font-medium text-white">{w.title}</span>
                      <span className="font-mono text-[11px] text-[#9CDCFE]">{pct}%</span>
                    </div>
                    <p className="mt-1 text-[12px] text-[#9CA3AF]">{w.description}</p>
                    <div className="mt-2.5 h-1 w-full overflow-hidden rounded-full bg-[#181A1F]">
                      <div
                        className="h-full bg-[#0078D4] transition-all"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </button>
                );
              })}

              <button
                type="button"
                onClick={() => onRunCommand('help.playground')}
                className="flex w-full items-center justify-between rounded-lg border border-[#2C2F36] bg-[#202227] px-3.5 py-2.5 text-left hover:border-[#4EC9B0]"
              >
                <div>
                  <div className="text-[13px] font-medium text-white">Interactive Editor Playground</div>
                  <div className="text-[11.5px] text-[#9CA3AF]">
                    Try multi-cursor, Emmet, and shortcuts hands-on
                  </div>
                </div>
                <Code2 className="h-4 w-4 text-[#4EC9B0]" />
              </button>
            </div>
          </section>
        </div>

        <label className="mt-10 inline-flex cursor-pointer items-center gap-2 text-[12px] text-[#9CA3AF] hover:text-[#D4D4D8]">
          <input
            type="checkbox"
            checked={showWelcomeOnStartup}
            onChange={(e) => onToggleWelcomeOnStartup(e.target.checked)}
            className="h-3.5 w-3.5 accent-[#0078D4]"
          />
          <span>Show welcome page on startup</span>
        </label>
      </div>
    </div>
  );
};
