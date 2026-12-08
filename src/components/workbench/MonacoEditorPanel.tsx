import React, { useEffect, useMemo, useRef, useState } from 'react';
import Editor, { DiffEditor, loader, type OnMount } from '@monaco-editor/react';
import * as monaco from 'monaco-editor';
import { emmetCSS, emmetHTML, emmetJSX } from 'emmet-monaco-es';
import editorWorker from 'monaco-editor/esm/vs/editor/editor.worker?worker';
import jsonWorker from 'monaco-editor/esm/vs/language/json/json.worker?worker';
import cssWorker from 'monaco-editor/esm/vs/language/css/css.worker?worker';
import htmlWorker from 'monaco-editor/esm/vs/language/html/html.worker?worker';
import tsWorker from 'monaco-editor/esm/vs/language/typescript/ts.worker?worker';
import {
  ArrowLeft,
  ArrowRight,
  Columns2,
  Eye,
  FileDiff,
  FileWarning,
  MoreHorizontal,
  Play,
  Save,
  Sparkles,
  Wand2,
  X,
} from 'lucide-react';
import { engineClient } from '../../services/engineClient';
import { editorService } from '../../core/services/EditorService';
import { debugService } from '../../core/services/DebugService';
import { navigationHistory } from '../../core/services/navigationHistory';
import type { RecentEntry } from '../../core/services/RecentItemsService';
import { expandEmmetAbbreviationAtCursor } from '../../renderer/commands/editActions';
import type { DiagnosticItem, EditorTab, ForgeSettings, GitHunkItem } from '../../types/forgemind';
import { FileTypeIcon } from '../common/FileTypeIcon';
import { ForgeLogoMark, KeyCap } from '../common/StatusBadges';
import { WelcomeEditorView } from './WelcomeEditorView';
import { getEditorThemeColors, readCssVar } from '../../styles/themeRuntime';

if (typeof window !== 'undefined' && !(window as unknown as { MonacoEnvironment?: unknown }).MonacoEnvironment) {
  (window as unknown as { MonacoEnvironment: unknown }).MonacoEnvironment = {
    getWorker(_moduleId: string, label: string) {
      if (label === 'json') return new jsonWorker();
      if (label === 'css' || label === 'scss' || label === 'less') return new cssWorker();
      if (label === 'html' || label === 'handlebars' || label === 'razor') return new htmlWorker();
      if (label === 'typescript' || label === 'javascript') return new tsWorker();
      return new editorWorker();
    },
  };
}

loader.config({ monaco });

interface MonacoEditorPanelProps {
  tabs: EditorTab[];
  activeTabPath: string | null;
  settings: ForgeSettings;
  columnSelectionMode?: boolean;
  workspacePath?: string;
  gitHunks?: GitHunkItem[];
  activeHunkPeek?: GitHunkItem | null;
  diagnostics: DiagnosticItem[];
  canGoBack: boolean;
  canGoForward: boolean;
  runningFile?: boolean;
  jumpRequest?: {
    path: string;
    line: number;
    column?: number;
    endLine?: number;
    endColumn?: number;
    seq: number;
  } | null;
  onGoBack: () => void;
  onGoForward: () => void;
  onToggleAssistant: () => void;
  onSelectTab: (path: string) => void;
  onCloseTab: (path: string) => void;
  onOpenResource?: (
    filePath: string,
    line: number,
    column: number,
    endLine?: number,
    endColumn?: number
  ) => void;
  onCloseHunkPeek?: () => void;
  onJumpToHunk?: (direction: 1 | -1) => void;
  onChangeContent: (path: string, value: string) => void;
  onCursorChange: (path: string, line: number, column: number) => void;
  onSelectionChange?: (path: string, text: string, rangeLabel: string) => void;
  onSaveTab: (path: string) => void;
  onRunTab?: (tab: EditorTab) => void;
  onOpenCommandPalette: () => void;
  onTriggerAssistantAction?: (prompt: string) => void;
  onToggleBreakpointAtLine?: (filePath: string, relativePath: string, line: number) => void;
  onEvaluateHoverVariable?: (expression: string) => Promise<string | null>;
  onForceOpenTab?: (path: string, mode: 'binary' | 'large') => void;
  welcomeContext?: {
    recentEntries: RecentEntry[];
    showWelcomeOnStartup: boolean;
    onToggleWelcomeOnStartup: (v: boolean) => void;
    walkthroughDoneSteps: Record<string, boolean>;
    onToggleWalkthroughStep: (id: string) => void;
    onSelectWalkthrough: (id: string) => void;
    onNewFile: () => void;
    onOpenFile: () => void;
    onOpenFolder: () => void;
    onOpenRecent: (path: string, kind: 'file' | 'folder' | 'workspace') => void;
    onRunCommand: (commandId: string) => void;
  };
}

function findEnclosingSymbol(content: string, cursorLine: number): string | null {
  const lines = content.split(/\r?\n/);
  const limit = Math.min(cursorLine - 1, lines.length - 1);
  for (let i = limit; i >= 0; i--) {
    const line = lines[i];
    const fnMatch = line.match(/(?:export\s+)?(?:async\s+)?function\s+([A-Za-z0-9_$]+)/);
    if (fnMatch) return fnMatch[1];
    const constMatch = line.match(/(?:export\s+)?const\s+([A-Za-z0-9_$]+)\s*[:=]/);
    if (constMatch) return constMatch[1];
    const classMatch = line.match(/(?:export\s+)?class\s+([A-Za-z0-9_$]+)/);
    if (classMatch) return classMatch[1];
  }
  return null;
}

export const MonacoEditorPanel: React.FC<MonacoEditorPanelProps> = ({
  tabs,
  activeTabPath,
  settings,
  columnSelectionMode = false,
  workspacePath = '',
  gitHunks = [],
  activeHunkPeek = null,
  diagnostics,
  canGoBack,
  canGoForward,
  runningFile = false,
  jumpRequest,
  onGoBack,
  onGoForward,
  onToggleAssistant,
  onSelectTab,
  onCloseTab,
  onOpenResource,
  onCloseHunkPeek,
  onJumpToHunk,
  onChangeContent,
  onCursorChange,
  onSelectionChange,
  onSaveTab,
  onRunTab,
  onOpenCommandPalette,
  onTriggerAssistantAction,
  onToggleBreakpointAtLine,
  onEvaluateHoverVariable,
  onForceOpenTab,
  welcomeContext,
}) => {
  const themeDefinedRef = useRef(false);
  const providersRegisteredRef = useRef(false);
  const editorRef = useRef<monaco.editor.IStandaloneCodeEditor | null>(null);
  const activePathRef = useRef<string | null>(activeTabPath);
  activePathRef.current = activeTabPath;
  const triggerActionRef = useRef(onTriggerAssistantAction);
  triggerActionRef.current = onTriggerAssistantAction;
  const openResourceRef = useRef(onOpenResource);
  openResourceRef.current = onOpenResource;
  const lastCursorLineRef = useRef<number | null>(null);
  const gitDecoIdsRef = useRef<string[]>([]);
  const [previewTabs, setPreviewTabs] = useState<Record<string, boolean>>({});
  const [inlinePromptOpen, setInlinePromptOpen] = useState(false);
  const [inlinePromptText, setInlinePromptText] = useState('');
  const [inlineBusy, setInlineBusy] = useState(false);
  const [inlineError, setInlineError] = useState<string | null>(null);
  const [inlineUndoState, setInlineUndoState] = useState<{ path: string; previous: string } | null>(null);
  const activeTab = tabs.find((t) => t.path === activeTabPath) ?? null;
  const isHtmlTab = Boolean(
    activeTab &&
      !activeTab.isDiff &&
      (activeTab.language === 'html' ||
        activeTab.name.toLowerCase().endsWith('.html') ||
        activeTab.name.toLowerCase().endsWith('.htm'))
  );
  const isRunnableTab = Boolean(
    activeTab &&
      !activeTab.isDiff &&
      /\.(py|js|cjs|mjs|ts|tsx|ps1|html|htm)$/i.test(activeTab.name)
  );
  const showPreview = Boolean(activeTab && isHtmlTab && previewTabs[activeTab.path]);

  useEffect(() => {
    return () => {
      editorService.attach(null);
    };
  }, []);

  useEffect(() => {
    if (activeTabPath) {
      editorService.syncBreakpointDecorations(activeTabPath);
      lastCursorLineRef.current = activeTab?.cursorLine ?? 1;
    }
  }, [activeTab?.cursorLine, activeTabPath]);

  useEffect(() => {
    return debugService.subscribe(() => {
      if (activeTabPath) {
        editorService.syncBreakpointDecorations(activeTabPath);
      }
    });
  }, [activeTabPath]);

  // Sync Git diff hunk gutter decorations onto active editor
  useEffect(() => {
    const ed = editorRef.current;
    if (!ed) return;
    gitDecoIdsRef.current = ed.deltaDecorations(
      gitDecoIdsRef.current,
      gitHunks.map((h) => ({
        range: new monaco.Range(h.startLine, 1, h.endLine, 1),
        options: {
          isWholeLine: true,
          linesDecorationsClassName:
            h.kind === 'added'
              ? 'fm-git-added'
              : h.kind === 'deleted'
              ? 'fm-git-deleted'
              : 'fm-git-modified',
          overviewRuler: {
            color:
              h.kind === 'added'
                ? readCssVar('--lime')
                : h.kind === 'deleted'
                ? readCssVar('--text-2')
                : readCssVar('--cobalt-text'),
            position: monaco.editor.OverviewRulerLane.Left,
          },
        },
      }))
    );
  }, [gitHunks, activeTabPath]);

  // Preload workspace TS/JS sources into Monaco TS worker for cross-file Go to Definition / References / Type Def
  useEffect(() => {
    if (!workspacePath || typeof window === 'undefined' || !window.api?.getWorkspaceTsLibs) return;
    let canceled = false;
    void window.api
      .getWorkspaceTsLibs(workspacePath)
      .then(({ files }) => {
        if (canceled) return;
        const tsDefaults = monaco.languages.typescript.typescriptDefaults;
        const jsDefaults = monaco.languages.typescript.javascriptDefaults;
        const opts: monaco.languages.typescript.CompilerOptions = {
          target: monaco.languages.typescript.ScriptTarget.ESNext,
          module: monaco.languages.typescript.ModuleKind.ESNext,
          moduleResolution: monaco.languages.typescript.ModuleResolutionKind.NodeJs,
          jsx: monaco.languages.typescript.JsxEmit.ReactJSX,
          allowJs: true,
          allowNonTsExtensions: true,
          esModuleInterop: true,
          noEmit: true,
        };
        tsDefaults.setCompilerOptions(opts);
        jsDefaults.setCompilerOptions(opts);
        for (const f of files) {
          const uriStr = monaco.Uri.file(f.path).toString();
          tsDefaults.addExtraLib(f.content, uriStr);
        }
      })
      .catch(() => {});
    return () => {
      canceled = true;
    };
  }, [workspacePath]);

  useEffect(() => {
    if (!jumpRequest || !editorRef.current || !activeTab || jumpRequest.path !== activeTab.path) {
      return;
    }
    const ed = editorRef.current;
    if (jumpRequest.column && jumpRequest.endColumn) {
      const range = {
        startLineNumber: jumpRequest.line,
        startColumn: jumpRequest.column,
        endLineNumber: jumpRequest.endLine ?? jumpRequest.line,
        endColumn: jumpRequest.endColumn,
      };
      ed.revealRangeInCenter(range);
      ed.setSelection(range);
    } else {
      ed.revealLineInCenter(jumpRequest.line);
      ed.setPosition({ lineNumber: jumpRequest.line, column: jumpRequest.column ?? 1 });
    }
    ed.focus();
  }, [jumpRequest, activeTab]);

  const enclosingSymbol = useMemo(() => {
    if (!activeTab || activeTab.isDiff) return null;
    return findEnclosingSymbol(activeTab.content, activeTab.cursorLine);
  }, [activeTab]);

  // Sync real diagnostics into Monaco markers for the active model
  useEffect(() => {
    if (!activeTab || activeTab.isDiff) return;
    const model = monaco.editor.getModels().find((m) => m.uri.path.endsWith(activeTab.relativePath) || m.uri.toString().includes(activeTab.path.replace(/\\/g, '/')));
    if (!model) return;

    const matching = diagnostics.filter((d) => d.relativePath === activeTab.relativePath);
    monaco.editor.setModelMarkers(
      model,
      'forgemind-diagnostics',
      matching.map((d) => ({
        startLineNumber: d.line,
        startColumn: d.column,
        endLineNumber: d.line,
        endColumn: d.column + 1,
        message: `[${d.code}] ${d.message}`,
        severity:
          d.severity === 'error'
            ? monaco.MarkerSeverity.Error
            : monaco.MarkerSeverity.Warning,
        source: d.source,
      }))
    );
  }, [activeTab, diagnostics]);

  const handleMount: OnMount = (editor, monacoInstance) => {
    editorRef.current = editor;
    if (!themeDefinedRef.current) {
      monacoInstance.editor.defineTheme('antigravity-dark', {
        base: 'vs-dark',
        inherit: true,
        rules: [
          { token: 'comment', foreground: '6A9955', fontStyle: 'italic' },
          { token: 'keyword', foreground: 'C586C0' },
          { token: 'keyword.control', foreground: 'C586C0' },
          { token: 'storage', foreground: '569CD6' },
          { token: 'string', foreground: 'CE9178' },
          { token: 'number', foreground: 'B5CEA8' },
          { token: 'regexp', foreground: 'D16969' },
          { token: 'type', foreground: '4EC9B0' },
          { token: 'type.identifier', foreground: '4EC9B0' },
          { token: 'class', foreground: '4EC9B0' },
          { token: 'interface', foreground: '4EC9B0' },
          { token: 'function', foreground: 'DCDCAA' },
          { token: 'identifier', foreground: '9CDCFE' },
          { token: 'variable', foreground: '9CDCFE' },
          { token: 'tag', foreground: '569CD6' },
          { token: 'attribute.name', foreground: '9CDCFE' },
          { token: 'attribute.value', foreground: 'CE9178' },
          { token: 'delimiter', foreground: 'D4D4D4' },
          { token: 'operator', foreground: 'D4D4D4' },
        ],
        colors: getEditorThemeColors(),
      });
      themeDefinedRef.current = true;
    }
    monacoInstance.editor.setTheme('antigravity-dark');
    editorService.attach(editor, monacoInstance);

    if (activePathRef.current) {
      editorService.syncBreakpointDecorations(activePathRef.current);
    }

    editor.onMouseDown((e) => {
      if (
        e.target.type === monacoInstance.editor.MouseTargetType.GUTTER_GLYPH_MARGIN &&
        e.target.position?.lineNumber &&
        activePathRef.current
      ) {
        const lineNum = e.target.position.lineNumber;
        const p = activePathRef.current;
        if (onToggleBreakpointAtLine) {
          onToggleBreakpointAtLine(p, p.split(/[/\\]/).pop() || p, lineNum);
        } else {
          debugService.toggleBreakpoint(p, p.split(/[/\\]/).pop() || p, lineNum);
        }
      }
    });

    editor.onDidChangeCursorPosition((e) => {
      if (activePathRef.current) {
        onCursorChange(activePathRef.current, e.position.lineNumber, e.position.column);
        const prevLine = lastCursorLineRef.current;
        if (prevLine !== null && Math.abs(e.position.lineNumber - prevLine) > 10) {
          navigationHistory.recordCursorMove(prevLine, {
            filePath: activePathRef.current,
            line: e.position.lineNumber,
            column: e.position.column,
          });
        }
        lastCursorLineRef.current = e.position.lineNumber;
      }
    });

    editor.onDidChangeModelContent(() => {
      const p = activePathRef.current;
      const pos = editor.getPosition();
      if (p && pos) {
        navigationHistory.recordEditLocation({
          filePath: p,
          line: pos.lineNumber,
          column: pos.column,
        });
      }
    });

    editor.onDidChangeCursorSelection((e) => {
      if (!activePathRef.current || !onSelectionChange) return;
      const model = editor.getModel();
      if (!model) return;
      const text = model.getValueInRange(e.selection);
      const rangeLabel = `L${e.selection.startLineNumber}-L${e.selection.endLineNumber}`;
      onSelectionChange(activePathRef.current, text, rangeLabel);
    });

    // Antigravity Ctrl+I Inline Command shortcut
    editor.addCommand(monacoInstance.KeyMod.CtrlCmd | monacoInstance.KeyCode.KeyI, () => {
      setInlineError(null);
      setInlinePromptOpen(true);
    });

    // Emmet Tab Expansion (only when NOT jumping between snippet tab-stops and NOT in suggest widget)
    editor.addCommand(
      monacoInstance.KeyCode.Tab,
      () => {
        if (expandEmmetAbbreviationAtCursor(editor, true)) {
          return;
        }
        editor.trigger('emmet-fallback', 'tab', null);
      },
      'editorTextFocus && !inSnippetMode && !suggestWidgetVisible'
    );

    if (!providersRegisteredRef.current) {
      providersRegisteredRef.current = true;

      // Register Emmet abbreviation providers for HTML, CSS/SCSS/LESS, and JS/TS JSX/TSX
      emmetHTML(monacoInstance, ['html']);
      emmetCSS(monacoInstance, ['css', 'scss', 'less']);
      emmetJSX(monacoInstance, ['javascript', 'typescript']);

      // Ensure reliable per-language comment tokens (JSON intentionally has none)
      const registeredLanguages = new Set(
        monacoInstance.languages.getLanguages().map((l) => l.id)
      );
      const safeSetLangConfig = (
        langId: string,
        cfg: monaco.languages.LanguageConfiguration
      ) => {
        if (registeredLanguages.has(langId)) {
          monacoInstance.languages.setLanguageConfiguration(langId, cfg);
        }
      };

      safeSetLangConfig('python', {
        comments: { lineComment: '#' },
      });
      safeSetLangConfig('html', {
        comments: { blockComment: ['<!--', '-->'] },
      });
      for (const cssLang of ['css', 'scss', 'less']) {
        safeSetLangConfig(cssLang, {
          comments: { blockComment: ['/*', '*/'] },
        });
      }
      for (const jsLang of ['typescript', 'javascript']) {
        safeSetLangConfig(jsLang, {
          comments: { lineComment: '//', blockComment: ['/*', '*/'] },
        });
      }
      safeSetLangConfig('json', {
        comments: {},
      });

      // Cross-file opener for F12 / Ctrl+Click / Go to Definition / References / Type Definition / Implementations
      monacoInstance.editor.registerEditorOpener({
        openCodeEditor: (_source, resource, selectionOrPosition) => {
          let targetPath = resource.fsPath || resource.path || '';
          if (/^\/[A-Za-z]:\//.test(targetPath)) targetPath = targetPath.slice(1);
          if (!targetPath) return false;

          const curPos = editor.getPosition();
          if (activePathRef.current && curPos) {
            navigationHistory.push({
              filePath: activePathRef.current,
              line: curPos.lineNumber,
              column: curPos.column,
            });
          }

          let line = 1;
          let col = 1;
          let endLine: number | undefined;
          let endCol: number | undefined;
          if (selectionOrPosition) {
            if ('startLineNumber' in selectionOrPosition) {
              line = selectionOrPosition.startLineNumber;
              col = selectionOrPosition.startColumn;
              endLine = selectionOrPosition.endLineNumber;
              endCol = selectionOrPosition.endColumn;
            } else {
              line = selectionOrPosition.lineNumber;
              col = selectionOrPosition.column;
            }
          }
          openResourceRef.current?.(targetPath, line, col, endLine, endCol);
          return true;
        },
      });

      // Antigravity Tab Inline Completions (Ghost Text)
      monacoInstance.languages.registerInlineCompletionsProvider('*', {
        provideInlineCompletions: async (model, position, _ctx, token) => {
          if (token.isCancellationRequested) return { items: [] };
          const full = model.getValue();
          const offset = model.getOffsetAt(position);
          const prefix = full.slice(Math.max(0, offset - 1000), offset);
          const suffix = full.slice(offset, Math.min(full.length, offset + 300));
          if (!prefix.trim()) return { items: [] };
          try {
            const res = await engineClient.ideAutocomplete({
              file_path: model.uri.path || 'file.ts',
              prefix,
              suffix,
            });
            if (token.isCancellationRequested || !res.completion) return { items: [] };
            return {
              items: [
                {
                  insertText: res.completion,
                  range: new monacoInstance.Range(
                    position.lineNumber,
                    position.column,
                    position.lineNumber,
                    position.column
                  ),
                },
              ],
            };
          } catch {
            return { items: [] };
          }
        },
        freeInlineCompletions: () => {},
      });

      // Antigravity Inline Code Lenses (Explain / Refactor / Write Tests above functions & classes)
      const lensCmdExplain = editor.addAction({
        id: 'forgemind.codelens.explain',
        label: 'Explain Symbol with Antigravity',
        run: (_ed, symbolName?: string) => {
          if (symbolName) {
            triggerActionRef.current?.(`Explain \`${symbolName}\` cleanly and concisely.`);
          }
        },
      });
      const lensCmdRefactor = editor.addAction({
        id: 'forgemind.codelens.refactor',
        label: 'Refactor Symbol with Antigravity',
        run: (_ed, symbolName?: string) => {
          if (symbolName) {
            triggerActionRef.current?.(`Refactor \`${symbolName}\` for clarity and safety.`);
          }
        },
      });
      const lensCmdTests = editor.addAction({
        id: 'forgemind.codelens.tests',
        label: 'Write Unit Tests with Antigravity',
        run: (_ed, symbolName?: string) => {
          if (symbolName) {
            triggerActionRef.current?.(`Write unit tests covering \`${symbolName}\`.`);
          }
        },
      });
      void lensCmdExplain;
      void lensCmdRefactor;
      void lensCmdTests;

      monacoInstance.languages.registerCodeLensProvider(['typescript', 'javascript', 'python'], {
        provideCodeLenses: (model) => {
          const lenses: monaco.languages.CodeLens[] = [];
          const lineCount = Math.min(model.getLineCount(), 400);
          for (let ln = 1; ln <= lineCount; ln += 1) {
            const line = model.getLineContent(ln);
            const m = line.match(
              /^\s*(?:export\s+)?(?:async\s+)?(?:function|class|interface|def)\s+([A-Za-z0-9_$]+)/
            );
            if (!m) continue;
            const sym = m[1];
            const range = { startLineNumber: ln, startColumn: 1, endLineNumber: ln, endColumn: 1 };
            lenses.push(
              {
                range,
                command: { id: 'forgemind.codelens.explain', title: '✨ Explain', arguments: [sym] },
              },
              {
                range,
                command: { id: 'forgemind.codelens.refactor', title: '⚡ Refactor', arguments: [sym] },
              },
              {
                range,
                command: { id: 'forgemind.codelens.tests', title: '🧪 Write Tests', arguments: [sym] },
              }
            );
          }
          return { lenses, dispose: () => {} };
        },
      });

      // Snippet completions for launch.json files
      monacoInstance.languages.registerCompletionItemProvider('json', {
        provideCompletionItems: (model, position) => {
          const uriStr = (model.uri.path || '').toLowerCase();
          if (!uriStr.endsWith('launch.json')) return { suggestions: [] };
          const word = model.getWordUntilPosition(position);
          const range = {
            startLineNumber: position.lineNumber,
            endLineNumber: position.lineNumber,
            startColumn: word.startColumn,
            endColumn: word.endColumn,
          };
          return {
            suggestions: [
              {
                label: 'Node.js: Launch Program',
                kind: monacoInstance.languages.CompletionItemKind.Snippet,
                insertText:
                  '{\n  "name": "${1:Launch Program}",\n  "type": "node",\n  "request": "launch",\n  "program": "${workspaceFolder}/${2:index.js}"\n}',
                insertTextRules: monacoInstance.languages.CompletionItemInsertTextRule.InsertAsSnippet,
                range,
              },
              {
                label: 'Python: Current File',
                kind: monacoInstance.languages.CompletionItemKind.Snippet,
                insertText:
                  '{\n  "name": "Python: Current File",\n  "type": "python",\n  "request": "launch",\n  "program": "${file}"\n}',
                insertTextRules: monacoInstance.languages.CompletionItemInsertTextRule.InsertAsSnippet,
                range,
              },
            ],
          };
        },
      });

      // Debug hover expression evaluation when paused
      monacoInstance.languages.registerHoverProvider('*', {
        provideHover: async (model, position) => {
          if (!debugService.getSnapshot().paused || !onEvaluateHoverVariable) return null;
          const word = model.getWordAtPosition(position);
          if (!word?.word) return null;
          const result = await onEvaluateHoverVariable(word.word);
          if (!result) return null;
          return {
            contents: [
              { value: `**Debug Evaluate**: \`${word.word}\`` },
              { value: `\`\`\`\n${result}\n\`\`\`` },
            ],
          };
        },
      });
    }
  };

  const handleRunInlineCommand = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeTab || !inlinePromptText.trim() || !editorRef.current) return;
    setInlineBusy(true);
    setInlineError(null);
    const ed = editorRef.current;
    const model = ed.getModel();
    const sel = ed.getSelection();
    if (!model || !sel) {
      setInlineBusy(false);
      return;
    }
    const selectedCode = model.getValueInRange(sel);
    try {
      const res = await engineClient.ideInlineCommand({
        file_path: activeTab.relativePath,
        selected_code: selectedCode || model.getLineContent(sel.startLineNumber),
        surrounding_context: activeTab.content.slice(0, 3000),
        instruction: inlinePromptText.trim(),
      });
      setInlineUndoState({ path: activeTab.path, previous: activeTab.content });
      ed.executeEdits('antigravity-inline', [
        {
          range: selectedCode
            ? sel
            : new monaco.Range(sel.startLineNumber, 1, sel.startLineNumber, model.getLineMaxColumn(sel.startLineNumber)),
          text: res.replacement,
        },
      ]);
      setInlinePromptOpen(false);
      setInlinePromptText('');
    } catch (err) {
      setInlineError(err instanceof Error ? err.message : 'Inline command failed');
    } finally {
      setInlineBusy(false);
    }
  };

  if (tabs.length === 0 || !activeTab) {
    return (
      <div
        data-focus-zone="editor"
        className="lg-panel-solid flex h-full flex-col items-center justify-center text-[var(--text-2)] select-none"
      >
        <div className="mb-4 opacity-55">
          <ForgeLogoMark size={52} />
        </div>
        <div className="space-y-2.5 text-[12.5px]">
          <div className="flex items-center justify-between gap-8">
            <span>Command palette / Quick open</span>
            <button type="button" onClick={onOpenCommandPalette} className="rounded-full">
              <KeyCap>Ctrl+K</KeyCap>
            </button>
          </div>
          <div className="flex items-center justify-between gap-8">
            <span>Toggle explorer</span>
            <KeyCap>Ctrl+B</KeyCap>
          </div>
          <div className="flex items-center justify-between gap-8">
            <span>Toggle terminal</span>
            <KeyCap>Ctrl+`</KeyCap>
          </div>
          <div className="flex items-center justify-between gap-8">
            <span>Save file</span>
            <KeyCap>Ctrl+S</KeyCap>
          </div>
        </div>
      </div>
    );
  }

  const breadcrumbParts = activeTab.relativePath.split('/');
  if (enclosingSymbol) {
    breadcrumbParts.push(enclosingSymbol);
  }

  return (
    <div data-focus-zone="editor" className="lg-panel-solid flex h-full flex-col overflow-hidden">
      {/* Tab Bar + Right Editor Action Controls */}
      <div className="flex h-11 shrink-0 items-center justify-between gap-2 border-b border-[var(--glass-border-subtle)] px-2.5">
        <div className="flex min-w-0 flex-1 items-center gap-1.5 overflow-x-auto py-1">
          {tabs.map((tab) => {
            const isActive = tab.path === activeTab.path;
            const hasDuplicateName =
              !tab.isDiff &&
              !tab.path.startsWith('untitled://') &&
              tabs.filter((other) => !other.isDiff && other.name === tab.name).length > 1;
            const parentHint = hasDuplicateName
              ? tab.path
                  .split(/[\\/]/)
                  .slice(-2, -1)[0] || ''
              : '';

            return (
              <div
                key={tab.path}
                className={`group relative flex h-8 shrink-0 items-center gap-1.5 rounded-full px-3 text-[12.5px] font-medium transition-colors ${
                  isActive
                    ? 'bg-[var(--surface-tab-active)] text-[var(--text-1)]'
                    : 'text-[var(--text-2)] hover:bg-[var(--surface-subtle)] hover:text-[var(--text-1)]'
                }`}
              >
                <button
                  type="button"
                  onClick={() => onSelectTab(tab.path)}
                  title={tab.path}
                  className="flex items-center gap-1.5 rounded-full"
                >
                  {tab.isDiff ? (
                    <FileDiff className="h-3.5 w-3.5 text-[var(--cobalt-text)]" />
                  ) : (
                    <FileTypeIcon name={tab.name} />
                  )}
                  <span className="max-w-[180px] truncate">{tab.name}</span>
                  {parentHint && (
                    <span className="max-w-[90px] truncate text-[11px] text-[var(--text-3)]">
                      {parentHint}
                    </span>
                  )}
                  {tab.isDirty && (
                    <span
                      className="h-1.5 w-1.5 rounded-full bg-[var(--lime)] shadow-[0_0_8px_var(--lime)]"
                      aria-label="Unsaved changes"
                    />
                  )}
                </button>
                <button
                  type="button"
                  aria-label={`Close ${tab.name}`}
                  title="Close (Ctrl+W)"
                  onClick={() => onCloseTab(tab.path)}
                  className="rounded-full p-0.5 text-[var(--text-3)] opacity-75 hover:bg-[var(--surface-hover)] hover:text-[var(--text-1)] group-hover:opacity-100"
                >
                  <X className="h-3 w-3" />
                </button>
                {isActive && (
                  <span
                    aria-hidden="true"
                    className="pointer-events-none absolute right-3 bottom-0 left-3 h-[2px] rounded-full bg-[var(--lime)] shadow-[0_0_10px_var(--lime)]"
                  />
                )}
              </div>
            );
          })}
        </div>

        <div className="flex shrink-0 items-center gap-1 text-[var(--text-2)]">
          {isRunnableTab && (
            <button
              type="button"
              disabled={runningFile}
              onClick={() => {
                if (!activeTab) return;
                if (isHtmlTab) {
                  setPreviewTabs((prev) => ({ ...prev, [activeTab.path]: true }));
                } else {
                  onRunTab?.(activeTab);
                }
              }}
              title={isHtmlTab ? 'Run / Preview HTML' : `Run ${activeTab.name}`}
              className="lg-btn-lime mr-1 inline-flex items-center gap-1.5 px-3 py-1 text-[11.5px] disabled:opacity-45"
            >
              <Play className="h-3 w-3" />
              <span>{runningFile ? 'Running' : 'Run'}</span>
            </button>
          )}
          <button
            type="button"
            disabled={!canGoBack}
            onClick={onGoBack}
            aria-label="Navigate back"
            title="Navigate back"
            className="rounded-full p-1.5 hover:bg-[var(--surface-hover)] hover:text-[var(--text-1)] disabled:opacity-35"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            disabled={!canGoForward}
            onClick={onGoForward}
            aria-label="Navigate forward"
            title="Navigate forward"
            className="rounded-full p-1.5 hover:bg-[var(--surface-hover)] hover:text-[var(--text-1)] disabled:opacity-35"
          >
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={onToggleAssistant}
            aria-label="Toggle side pane"
            title="Toggle side pane"
            className="rounded-full p-1.5 hover:bg-[var(--surface-hover)] hover:text-[var(--text-1)]"
          >
            <Columns2 className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={onOpenCommandPalette}
            aria-label="More editor actions"
            title="More editor actions (Ctrl+K)"
            className="rounded-full p-1.5 hover:bg-[var(--surface-hover)] hover:text-[var(--text-1)]"
          >
            <MoreHorizontal className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Breadcrumbs Row */}
      <div className="flex h-7 shrink-0 items-center justify-between border-b border-[var(--glass-border-subtle)] px-4 text-[12px] text-[var(--text-3)]">
        <div className="flex items-center gap-1.5 truncate">
          {breadcrumbParts.map((part, idx) => (
            <React.Fragment key={`${part}-${idx}`}>
              {idx > 0 && <span className="text-[var(--text-3)]">&gt;</span>}
              <span
                className={
                  idx === breadcrumbParts.length - 1 ? 'font-medium text-[var(--text-1)]' : 'text-[var(--text-2)]'
                }
              >
                {part}
              </span>
            </React.Fragment>
          ))}
        </div>
        <div className="flex items-center gap-2.5">
          {!activeTab.isDiff && (
            <button
              type="button"
              onClick={() => {
                setInlineError(null);
                setInlinePromptOpen((v) => !v);
              }}
              title="Antigravity inline command (Ctrl+I)"
              className="flex items-center gap-1 rounded-full px-2 py-0.5 text-[11.5px] text-[var(--text-2)] hover:bg-[var(--surface-hover)] hover:text-[var(--cobalt-text)]"
            >
              <Sparkles className="h-3 w-3 text-[var(--cobalt-text)]" />
              Inline Ctrl+I
            </button>
          )}
          {diagnostics.some((d) => d.relativePath === activeTab.relativePath) && onTriggerAssistantAction && (
            <button
              type="button"
              onClick={() => {
                const fileDiags = diagnostics
                  .filter((d) => d.relativePath === activeTab.relativePath)
                  .slice(0, 5)
                  .map((d) => `Line ${d.line}: [${d.code}] ${d.message}`)
                  .join('; ');
                onTriggerAssistantAction(`Fix diagnostics in ${activeTab.relativePath}: ${fileDiags}`);
              }}
              className="flex items-center gap-1 rounded-full px-2 py-0.5 text-[11.5px] text-[var(--cobalt-text)] hover:bg-[var(--cobalt-soft)]"
            >
              <Wand2 className="h-3 w-3" />
              Fix problems
            </button>
          )}
          {inlineUndoState && inlineUndoState.path === activeTab.path && (
            <button
              type="button"
              onClick={() => {
                onChangeContent(activeTab.path, inlineUndoState.previous);
                setInlineUndoState(null);
              }}
              className="rounded-full px-2 py-0.5 text-[11.5px] text-[var(--text-1)] underline"
            >
              Revert inline edit
            </button>
          )}
          {isHtmlTab && (
            <button
              type="button"
              onClick={() =>
                setPreviewTabs((prev) => ({
                  ...prev,
                  [activeTab.path]: !prev[activeTab.path],
                }))
              }
              className={`flex items-center gap-1 rounded-full px-2 py-0.5 text-[11.5px] ${
                showPreview
                  ? 'bg-[var(--cobalt-soft)] text-[var(--cobalt-text)]'
                  : 'text-[var(--text-2)] hover:bg-[var(--surface-hover)] hover:text-[var(--text-1)]'
              }`}
            >
              <Eye className="h-3 w-3" />
              {showPreview ? 'Close preview' : 'Live preview'}
            </button>
          )}
          {activeTab.isDirty && !activeTab.isDiff && (
            <button
              type="button"
              onClick={() => onSaveTab(activeTab.path)}
              className="flex items-center gap-1 rounded-full bg-[var(--cobalt-soft)] px-2.5 py-0.5 text-[11.5px] font-medium text-[var(--cobalt-text)] hover:brightness-110"
            >
              <Save className="h-3 w-3" />
              Save
            </button>
          )}
        </div>
      </div>

      {/* Antigravity Inline Command Bar (Ctrl+I) */}
      {inlinePromptOpen && !activeTab.isDiff && (
        <form
          onSubmit={handleRunInlineCommand}
          className="flex flex-col gap-1.5 border-b border-[var(--glass-border-subtle)] bg-[var(--surface-subtle)] px-3.5 py-2 text-xs"
        >
          <div className="flex items-center gap-2">
            <Sparkles className="h-3.5 w-3.5 text-[var(--cobalt-text)]" />
            <input
              autoFocus
              value={inlinePromptText}
              onChange={(e) => setInlinePromptText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape') setInlinePromptOpen(false);
              }}
              placeholder="Inline instruction (refactor selection, add JSDoc/docstring, implement logic)..."
              className="flex-1 rounded-full border border-[var(--glass-border)] bg-[var(--bg-deep)] px-3 py-1 text-xs text-[var(--text-1)] placeholder:text-[var(--text-3)] outline-none focus:border-[var(--cobalt-text)]"
            />
            <button
              type="submit"
              disabled={inlineBusy || !inlinePromptText.trim()}
              className="lg-btn-cobalt px-3 py-1 text-[11.5px] disabled:opacity-50"
            >
              {inlineBusy ? 'Applying...' : 'Apply'}
            </button>
            <button
              type="button"
              onClick={() => setInlinePromptOpen(false)}
              className="rounded-full px-2 py-1 text-[11px] text-[var(--text-2)] hover:text-[var(--text-1)]"
            >
              Esc
            </button>
          </div>
          {inlineError && <div className="text-[11.5px] text-[var(--cobalt-text)]">{inlineError}</div>}
        </form>
      )}

      {/* Source Control Inline Hunk Diff Peek (Next / Previous Change Alt+F3) */}
      {activeHunkPeek && !activeTab.isDiff && (
        <div
          data-testid="git-hunk-peek"
          className="border-b border-[var(--cobalt-border)] bg-[var(--surface-subtle)] px-3.5 py-2.5 text-[12px]"
        >
          <div className="flex items-center justify-between text-[var(--text-1)]">
            <span className="font-mono text-[var(--cobalt-text)]">
              Git {activeHunkPeek.kind} · L{activeHunkPeek.startLine}-L{activeHunkPeek.endLine}
            </span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => onJumpToHunk?.(-1)}
                className="rounded-full px-2.5 py-0.5 text-[11px] text-[var(--cobalt-text)] hover:bg-[var(--surface-hover)]"
              >
                Prev (Shift+Alt+F3)
              </button>
              <button
                type="button"
                onClick={() => onJumpToHunk?.(1)}
                className="rounded-full px-2.5 py-0.5 text-[11px] text-[var(--cobalt-text)] hover:bg-[var(--surface-hover)]"
              >
                Next (Alt+F3)
              </button>
              <button
                type="button"
                onClick={() => onCloseHunkPeek?.()}
                className="rounded-full px-2.5 py-0.5 text-[11px] text-[var(--text-2)] hover:text-[var(--text-1)]"
              >
                Close
              </button>
            </div>
          </div>
          <div className="mt-2 grid grid-cols-2 gap-2.5 font-mono text-[11px]">
            <pre className="max-h-24 overflow-auto rounded-[14px] border border-[var(--glass-border)] bg-[var(--bg-deep)] p-2 text-[var(--text-2)]">
              {activeHunkPeek.originalText || '(none)'}
            </pre>
            <pre className="max-h-24 overflow-auto rounded-[14px] border border-[var(--lime-border)] bg-[var(--bg-deep)] p-2 text-[var(--text-1)]">
              {activeHunkPeek.modifiedText || '(deleted)'}
            </pre>
          </div>
        </div>
      )}

      {/* Monaco Editor / Git Diff Editor / Optional Side-by-Side Live HTML Preview */}
      <div className="flex min-h-0 flex-1 overflow-hidden">
        <div className={showPreview ? 'min-w-0 flex-1 border-r border-[var(--glass-border-subtle)]' : 'min-w-0 flex-1'}>
          {activeTab.isDiff ? (
            <DiffEditor
              original={activeTab.diffOriginal ?? ''}
              modified={activeTab.content}
              language={activeTab.language}
              theme="antigravity-dark"
              options={{
                readOnly: true,
                fontSize: settings.fontSize,
                lineHeight: 20,
                renderSideBySide: true,
                minimap: { enabled: false },
                fontFamily: '"SF Mono", ui-monospace, Menlo, "JetBrains Mono", monospace',
                fontLigatures: true,
                automaticLayout: true,
              }}
            />
          ) : activeTab.isImage && activeTab.dataUrl ? (
            <div className="flex h-full flex-col items-center justify-center overflow-auto bg-[var(--bg-deep)] p-6">
              <img
                src={activeTab.dataUrl}
                alt={activeTab.name}
                className="max-h-[75vh] max-w-full rounded-[16px] border border-[var(--glass-border)] object-contain shadow-[var(--glass-shadow)]"
              />
              <div className="mt-3 text-[11.5px] text-[var(--text-2)]">
                {activeTab.relativePath}
                {activeTab.size ? ` · ${(activeTab.size / 1024).toFixed(1)} KB` : ''}
              </div>
            </div>
          ) : activeTab.binary || activeTab.tooLarge ? (
            <div className="flex h-full flex-col items-center justify-center p-6 text-center text-[var(--text-2)]">
              <FileWarning className="mb-2 h-7 w-7 text-[var(--cobalt-text)]" />
              <div className="text-xs font-medium text-[var(--text-1)]">
                {activeTab.binary
                  ? 'This file appears to be binary or uses an unsupported text encoding.'
                  : `File exceeds the 50 MB editor threshold (${((activeTab.size || 0) / (1024 * 1024)).toFixed(1)} MB).`}
              </div>
              <div className="mt-1 text-[11.5px] text-[var(--text-3)]">{activeTab.relativePath}</div>
              {onForceOpenTab && (
                <button
                  type="button"
                  onClick={() =>
                    onForceOpenTab(activeTab.path, activeTab.tooLarge ? 'large' : 'binary')
                  }
                  className="lg-btn-secondary mt-3 px-3.5 py-1.5 text-xs"
                >
                  Open anyway
                </button>
              )}
            </div>
          ) : (activeTab.path.startsWith('welcome://') ||
              activeTab.path.startsWith('walkthrough://') ||
              activeTab.path.startsWith('playground://')) &&
            welcomeContext ? (
            <WelcomeEditorView
              mode={
                activeTab.path.startsWith('playground://')
                  ? 'playground'
                  : activeTab.path.startsWith('walkthrough://')
                  ? 'walkthrough'
                  : 'welcome'
              }
              walkthroughId={
                activeTab.path.startsWith('walkthrough://')
                  ? activeTab.path.replace('walkthrough://', '')
                  : undefined
              }
              {...welcomeContext}
            />
          ) : (
            <Editor
              path={activeTab.path}
              language={activeTab.language}
              value={activeTab.content}
              keepCurrentModel={true}
              theme="antigravity-dark"
              onMount={handleMount}
              onChange={(val) => onChangeContent(activeTab.path, val ?? '')}
              options={{
                fontSize: settings.fontSize,
                lineHeight: 20,
                tabSize: settings.tabSize,
                minimap: { enabled: settings.minimap },
                wordWrap: settings.wordWrap,
                lineNumbers: settings.lineNumbers,
                emptySelectionClipboard: true,
                multiCursorModifier: settings.multiCursorModifier ?? 'alt',
                columnSelection: Boolean(columnSelectionMode),
                fontFamily: '"SF Mono", ui-monospace, Menlo, "JetBrains Mono", monospace',
                fontLigatures: true,
                smoothScrolling: true,
                renderWhitespace: 'selection',
                bracketPairColorization: { enabled: true },
                guides: { bracketPairs: true, indentation: true },
                padding: { top: 8 },
                automaticLayout: true,
                inlineSuggest: { enabled: true },
                codeLens: true,
                glyphMargin: true,
              }}
            />
          )}
        </div>
        {showPreview && (
          <div className="flex min-w-0 flex-1 flex-col bg-[var(--bg-deep)]">
            <div className="flex h-7 items-center justify-between border-b border-[var(--glass-border-subtle)] px-3 text-[11px] text-[var(--text-2)]">
              <span>Sandboxed live preview · {activeTab.name}</span>
              <button
                type="button"
                aria-label="Close live preview"
                onClick={() =>
                  setPreviewTabs((prev) => ({ ...prev, [activeTab.path]: false }))
                }
                className="rounded-full px-1.5 text-[var(--text-2)] hover:text-[var(--text-1)]"
              >
                ×
              </button>
            </div>
            <iframe
              title={`Preview ${activeTab.name}`}
              srcDoc={activeTab.content}
              sandbox="allow-scripts"
              className="min-h-0 w-full flex-1 bg-white"
            />
          </div>
        )}
      </div>
    </div>
  );
};
