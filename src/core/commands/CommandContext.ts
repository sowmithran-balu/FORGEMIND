import type { EditorTab, WorkspaceSectionId } from '../../types/forgemind';

export type FocusZone =
  | 'editor'
  | 'explorer'
  | 'terminal'
  | 'search'
  | 'dialog'
  | 'palette'
  | 'workbench';

export interface CommandExecutionContext {
  workspacePath: string;
  workspaceName: string;
  extraRoots: string[];
  activeTab: EditorTab | null;
  tabs: EditorTab[];
  hasActiveTab: boolean;
  hasDirtyTabs: boolean;
  hasSelection: boolean;
  activeSection: WorkspaceSectionId;
  showExplorer: boolean;
  showTerminal: boolean;
  showAssistant: boolean;
  autoSave: boolean;
  zenMode: boolean;
  zoomLevel: number;
  isDesktop: boolean;
  focusZone: FocusZone;
  editorFocus?: boolean;
  terminalFocus?: boolean;
  inputFocus?: boolean;
  debugActive?: boolean;
  debugPaused?: boolean;
  hasLaunchJson?: boolean;
  breakpointCount?: number;
  terminalCount?: number;
  runningTaskCount?: number;
  hasWorkspace?: boolean;
  hasSavedActiveTab?: boolean;
  hasSavedDirtyActiveTab?: boolean;
  canReopenClosed?: boolean;
  workspaceTrusted?: boolean;
}

function getWhenTokenValue(token: string, ctx: CommandExecutionContext): boolean {
  const clean = token.trim();
  switch (clean) {
    case 'true':
      return true;
    case 'false':
      return false;
    case 'hasWorkspace':
      return ctx.hasWorkspace ?? Boolean(ctx.workspacePath);
    case 'hasSavedActiveTab':
      return ctx.hasSavedActiveTab ?? Boolean(
        ctx.activeTab &&
          !ctx.activeTab.path.startsWith('untitled://') &&
          !ctx.activeTab.path.startsWith('welcome://') &&
          !ctx.activeTab.path.startsWith('walkthrough://') &&
          !ctx.activeTab.path.startsWith('playground://')
      );
    case 'hasSavedDirtyActiveTab':
      return ctx.hasSavedDirtyActiveTab ?? Boolean(
        ctx.activeTab &&
          ctx.activeTab.isDirty &&
          !ctx.activeTab.path.startsWith('untitled://') &&
          !ctx.activeTab.path.startsWith('welcome://')
      );
    case 'canReopenClosed':
      return Boolean(ctx.canReopenClosed);
    case 'workspaceTrusted':
      return ctx.workspaceTrusted ?? true;
    case 'debugActive':
    case 'sessionActive':
    case 'inDebugMode':
      return Boolean(ctx.debugActive);
    case 'debugPaused':
      return Boolean(ctx.debugPaused);
    case 'editorFocus':
    case 'editorTextFocus':
      return ctx.editorFocus ?? ctx.focusZone === 'editor';
    case 'terminalFocus':
      return ctx.terminalFocus ?? ctx.focusZone === 'terminal';
    case 'inputFocus':
      return Boolean(ctx.inputFocus);
    case 'hasActiveTab':
      return Boolean(ctx.hasActiveTab);
    case 'hasDirtyTabs':
      return Boolean(ctx.hasDirtyTabs);
    case 'hasSelection':
    case 'editorHasSelection':
      return Boolean(ctx.hasSelection);
    case 'hasLaunchJson':
      return Boolean(ctx.hasLaunchJson);
    case 'hasBreakpoints':
    case 'breakpointCount':
      return (ctx.breakpointCount ?? 0) > 0;
    case 'hasTerminals':
    case 'terminalCount':
      return (ctx.terminalCount ?? 0) > 0;
    case 'hasRunningTasks':
    case 'taskRunning':
      return (ctx.runningTaskCount ?? 0) > 0;
    case 'isDesktop':
      return Boolean(ctx.isDesktop);
    default:
      return false;
  }
}

/**
 * Evaluates a minimal VS Code style `when` clause expression (`&&`, `||`, `!`, parens).
 */
export function evaluateWhenClause(
  expr: string | undefined,
  ctx: CommandExecutionContext
): boolean {
  if (!expr || !expr.trim()) return true;
  const orParts = expr.split('||');
  return orParts.some((orPart) => {
    const andParts = orPart.split('&&');
    return andParts.every((rawTerm) => {
      let term = rawTerm.trim();
      if (!term) return true;
      let negate = false;
      while (term.startsWith('!')) {
        negate = !negate;
        term = term.slice(1).trim();
      }
      const val = getWhenTokenValue(term, ctx);
      return negate ? !val : val;
    });
  });
}

function extractSimpleWhenLiterals(expr?: string): { pos: Set<string>; neg: Set<string> } {
  const pos = new Set<string>();
  const neg = new Set<string>();
  if (!expr) return { pos, neg };
  // For conflict analysis on conjunctions, split on &&
  if (expr.includes('||')) return { pos, neg };
  for (const part of expr.split('&&')) {
    let t = part.trim();
    if (!t) continue;
    let negated = false;
    while (t.startsWith('!')) {
      negated = !negated;
      t = t.slice(1).trim();
    }
    if (negated) neg.add(t);
    else pos.add(t);
  }
  return { pos, neg };
}

/**
 * Returns true if two `whenExpr` clauses can never both hold simultaneously.
 */
export function areWhenClausesMutuallyExclusive(a?: string, b?: string): boolean {
  if (!a || !b) return false;
  const la = extractSimpleWhenLiterals(a);
  const lb = extractSimpleWhenLiterals(b);
  for (const t of la.pos) {
    if (lb.neg.has(t)) return true;
  }
  for (const t of la.neg) {
    if (lb.pos.has(t)) return true;
  }
  // Domain implication: debugPaused implies debugActive, so !debugActive excludes debugPaused
  if ((la.pos.has('debugPaused') && lb.neg.has('debugActive')) ||
      (lb.pos.has('debugPaused') && la.neg.has('debugActive'))) {
    return true;
  }
  if ((la.pos.has('editorFocus') && lb.pos.has('terminalFocus')) ||
      (lb.pos.has('editorFocus') && la.pos.has('terminalFocus'))) {
    return true;
  }
  return false;
}

export function detectActiveFocusZone(): FocusZone {
  if (typeof document === 'undefined') return 'workbench';
  const el = document.activeElement as HTMLElement | null;
  if (!el) return 'workbench';
  if (el.closest('[data-focus-zone="palette"]')) return 'palette';
  if (el.closest('[data-focus-zone="dialog"]')) return 'dialog';
  if (el.closest('[data-focus-zone="terminal"]') || el.closest('.xterm')) return 'terminal';
  if (el.closest('[data-focus-zone="explorer"]')) return 'explorer';
  if (el.closest('[data-focus-zone="search"]')) return 'search';
  if (el.closest('[data-focus-zone="editor"]') || el.closest('.monaco-editor')) return 'editor';
  return 'workbench';
}
