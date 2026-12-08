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
      <div className="flex h-full flex-col bg-[var(--bg-deep)] text-[var(--text-1)]">
        <div className="flex shrink-0 items-center justify-between border-b border-[var(--glass-border-subtle)] px-5 py-3">
          <div className="flex items-center gap-2.5">
            <Code2 className="h-4 w-4 text-[var(--cobalt-text)]" />
            <div>
              <h2 className="lg-panel-title">Interactive editor playground</h2>
              <p className="text-[11.5px] text-[var(--text-2)]">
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
            className="lg-btn-secondary flex items-center gap-1.5 px-3 py-1 text-[11.5px]"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>Reset playground</span>
          </button>
        </div>

        <div className="grid shrink-0 grid-cols-2 gap-2.5 border-b border-[var(--glass-border-subtle)] px-5 py-3 sm:grid-cols-4">
          {shortcuts.map((sc) => (
            <div
              key={sc.title}
              className="flex items-center justify-between rounded-[14px] border border-[var(--glass-border-subtle)] bg-[var(--surface-subtle)] px-3 py-1.5 text-[11.5px]"
            >
              <span className="truncate text-[var(--text-1)]">{sc.title}</span>
              <span className="ml-2 shrink-0 rounded-full bg-[var(--surface-secondary)] px-2 py-0.5 font-mono text-[10.5px] text-[var(--cobalt-text)]">
                {sc.keys}
              </span>
            </div>
          ))}
        </div>

        <div className="min-h-0 flex-1">
          <Editor
            key={playgroundVersion}
            height="100%"
            theme="antigravity-dark"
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
      <div className="h-full overflow-y-auto bg-[var(--bg-deep)] px-8 py-8 text-[var(--text-1)]">
        <div className="mx-auto max-w-3xl">
          <button
            type="button"
            onClick={() => onRunCommand('help.welcome')}
            className="mb-4 rounded-full px-2.5 py-1 text-[12px] text-[var(--cobalt-text)] hover:bg-[var(--surface-hover)]"
          >
            &larr; Back to welcome
          </button>
          <div className="flex items-start justify-between gap-4 border-b border-[var(--glass-border-subtle)] pb-4">
            <div>
              <div className="flex items-center gap-2 text-[12px] font-semibold text-[var(--cobalt-text)]">
                <BookOpen className="h-3.5 w-3.5" />
                <span>Walkthrough</span>
              </div>
              <h1 className="mt-1 text-2xl font-bold tracking-tight text-[var(--text-1)]">{activeWalkthrough.title}</h1>
              <p className="mt-1 text-[13px] text-[var(--text-2)]">{activeWalkthrough.description}</p>
            </div>
            <div className="rounded-full border border-[var(--glass-border)] bg-[var(--surface-subtle)] px-3 py-1 font-mono text-[12px] text-[var(--cobalt-text)]">
              {completedCount} / {activeWalkthrough.steps.length} done
            </div>
          </div>

          <div className="mt-6 space-y-3">
            {activeWalkthrough.steps.map((step) => {
              const done = Boolean(walkthroughDoneSteps[step.id]);
              return (
                <div
                  key={step.id}
                  className={`rounded-[20px] border p-4 transition-colors ${
                    done
                      ? 'border-[var(--lime-border)] bg-[var(--lime-soft)]'
                      : 'border-[var(--glass-border-subtle)] bg-[var(--surface-subtle)] hover:border-[var(--cobalt-border)]'
                  }`}
                >
                  <div className="flex items-start gap-3">
                    <button
                      type="button"
                      onClick={() => onToggleWalkthroughStep(step.id)}
                      className="mt-0.5 shrink-0 text-[var(--text-2)] hover:text-[var(--text-1)]"
                      aria-label={done ? 'Mark incomplete' : 'Mark complete'}
                    >
                      {done ? (
                        <CheckCircle2 className="h-5 w-5 text-[var(--lime)]" />
                      ) : (
                        <Circle className="h-5 w-5" />
                      )}
                    </button>
                    <div className="min-w-0 flex-1">
                      <div className="text-[14px] font-semibold text-[var(--text-1)]">{step.title}</div>
                      <div className="mt-1 text-[12.5px] text-[var(--text-2)]">{step.detail}</div>
                      <div className="mt-3 flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            if (!done) onToggleWalkthroughStep(step.id);
                            onRunCommand(step.actionId);
                          }}
                          className="lg-btn-cobalt inline-flex items-center gap-1.5 px-3.5 py-1 text-[12px]"
                        >
                          <Play className="h-3 w-3" />
                          <span>Try now</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => onToggleWalkthroughStep(step.id)}
                          className="lg-btn-secondary px-3 py-1 text-[11.5px]"
                        >
                          {done ? 'Completed' : 'Mark done'}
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
    <div className="h-full overflow-y-auto bg-[var(--bg-deep)] px-8 py-10 text-[var(--text-1)]">
      <div className="mx-auto max-w-4xl">
        <div className="mb-8">
          <div className="flex items-center gap-2 text-[12px] font-semibold text-[var(--cobalt-text)]">
            <Sparkles className="h-4 w-4" />
            <span>FORGEMIND IDE</span>
          </div>
          <h1 className="mt-1 text-3xl font-bold tracking-tight text-[var(--text-1)]">Welcome to FORGEMIND</h1>
          <p className="mt-1 text-[13.5px] text-[var(--text-2)]">
            Editing evolved — local-first workspace, integrated debugger, task runner, and Gemini agent runtime.
          </p>
        </div>

        <div className="grid gap-8 md:grid-cols-2">
          <div className="space-y-7">
            <section>
              <h2 className="lg-section-label mb-3">Start</h2>
              <div className="space-y-1.5">
                <button
                  type="button"
                  onClick={onNewFile}
                  className="flex w-full items-center gap-2.5 rounded-full px-3 py-2 text-left text-[13px] font-medium text-[var(--cobalt-text)] hover:bg-[var(--surface-hover)]"
                >
                  <FilePlus2 className="h-4 w-4 shrink-0" />
                  <span>New file...</span>
                </button>
                <button
                  type="button"
                  onClick={onOpenFile}
                  className="flex w-full items-center gap-2.5 rounded-full px-3 py-2 text-left text-[13px] font-medium text-[var(--cobalt-text)] hover:bg-[var(--surface-hover)]"
                >
                  <Code2 className="h-4 w-4 shrink-0" />
                  <span>Open file...</span>
                </button>
                <button
                  type="button"
                  onClick={onOpenFolder}
                  className="flex w-full items-center gap-2.5 rounded-full px-3 py-2 text-left text-[13px] font-medium text-[var(--cobalt-text)] hover:bg-[var(--surface-hover)]"
                >
                  <FolderOpen className="h-4 w-4 shrink-0" />
                  <span>Open folder...</span>
                </button>
              </div>
            </section>

            <section>
              <h2 className="lg-section-label mb-3">Recent</h2>
              {recentEntries.length === 0 ? (
                <p className="text-[12.5px] text-[var(--text-3)]">No recent files or folders yet.</p>
              ) : (
                <div className="space-y-1">
                  {recentEntries.slice(0, 8).map((entry) => (
                    <button
                      key={`${entry.kind}-${entry.path}`}
                      type="button"
                      onClick={() => onOpenRecent(entry.path, entry.kind)}
                      className="flex w-full items-baseline justify-between gap-3 rounded-full px-3 py-1.5 text-left text-[12.5px] hover:bg-[var(--surface-hover)]"
                    >
                      <span className="truncate font-medium text-[var(--cobalt-text)]">{entry.label}</span>
                      <span className="truncate font-mono text-[11px] text-[var(--text-3)]">{entry.path}</span>
                    </button>
                  ))}
                </div>
              )}
            </section>
          </div>

          <section>
            <h2 className="lg-section-label mb-3">Walkthroughs</h2>
            <div className="space-y-3">
              {WALKTHROUGH_CATALOG.map((w) => {
                const doneCount = w.steps.filter((s) => walkthroughDoneSteps[s.id]).length;
                const pct = Math.round((doneCount / w.steps.length) * 100);
                return (
                  <button
                    key={w.id}
                    type="button"
                    onClick={() => onSelectWalkthrough(w.id)}
                    className="block w-full rounded-[20px] border border-[var(--glass-border-subtle)] bg-[var(--surface-subtle)] p-4 text-left transition-colors hover:border-[var(--cobalt-border)] hover:bg-[var(--surface-hover)]"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[13.5px] font-semibold text-[var(--text-1)]">{w.title}</span>
                      <span className="font-mono text-[11px] text-[var(--cobalt-text)]">{pct}%</span>
                    </div>
                    <p className="mt-1 text-[12px] text-[var(--text-2)]">{w.description}</p>
                    <div className="mt-3 h-[6px] w-full overflow-hidden rounded-full bg-[var(--surface-tile)]">
                      <div
                        className="h-full rounded-full"
                        style={{
                          width: `${pct}%`,
                          background: 'linear-gradient(90deg, var(--cobalt), var(--lime))',
                        }}
                      />
                    </div>
                  </button>
                );
              })}

              <button
                type="button"
                onClick={() => onRunCommand('help.playground')}
                className="flex w-full items-center justify-between rounded-[20px] border border-[var(--glass-border-subtle)] bg-[var(--surface-subtle)] px-4 py-3 text-left transition-colors hover:border-[var(--cobalt-border)] hover:bg-[var(--surface-hover)]"
              >
                <div>
                  <div className="text-[13px] font-semibold text-[var(--text-1)]">Interactive editor playground</div>
                  <div className="text-[11.5px] text-[var(--text-2)]">
                    Try multi-cursor, Emmet, and shortcuts hands-on
                  </div>
                </div>
                <Code2 className="h-4 w-4 text-[var(--cobalt-text)]" />
              </button>
            </div>
          </section>
        </div>

        <label className="mt-10 inline-flex cursor-pointer items-center gap-2 text-[12px] text-[var(--text-2)] hover:text-[var(--text-1)]">
          <input
            type="checkbox"
            checked={showWelcomeOnStartup}
            onChange={(e) => onToggleWelcomeOnStartup(e.target.checked)}
            className="h-3.5 w-3.5 accent-[var(--cobalt)]"
          />
          <span>Show welcome page on startup</span>
        </label>
      </div>
    </div>
  );
};
