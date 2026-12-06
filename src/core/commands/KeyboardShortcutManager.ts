import { detectActiveFocusZone, type CommandExecutionContext } from './CommandContext';
import type { CommandExecutor } from './CommandExecutor';
import type { CommandRegistry } from './CommandRegistry';
import {
  combosEqual,
  eventToKeyCombo,
  formatShortcutLabel,
  isMacPlatform,
  parseShortcut,
  type ParsedKeyCombo,
} from './ShortcutParser';

const NATIVE_EDITOR_SHORTCUT_IDS = new Set([
  'edit.undo',
  'edit.redo',
  'edit.cut',
  'edit.copy',
  'edit.paste',
  'edit.find',
  'edit.replace',
  'edit.toggleLineComment',
  'edit.toggleBlockComment',
  'edit.emmetExpand',
  'edit.duplicateLine',
  'selection.selectAll',
  'selection.expand',
  'selection.shrink',
  'selection.copyLineUp',
  'selection.copyLineDown',
  'selection.moveLineUp',
  'selection.moveLineDown',
  'selection.addCursorAbove',
  'selection.addCursorBelow',
  'selection.addCursorsToLineEnds',
  'selection.addNextOccurrence',
  'selection.selectAllOccurrences',
  'go.toSymbolInEditor',
  'go.toDefinition',
  'go.toImplementations',
  'go.toReferences',
  'go.toLine',
  'go.toBracket',
  'go.nextProblem',
  'go.previousProblem',
]);

const EDITOR_ONLY_SHORTCUT_PREFIXES = ['edit.', 'selection.', 'go.toDefinition', 'go.toDeclaration', 'go.toTypeDefinition', 'go.toImplementations', 'go.toReferences', 'go.toLine', 'go.toBracket', 'go.toSymbolInEditor', 'go.nextChange', 'go.previousChange'];
const NON_GLOBAL_EDITOR_ALLOW = new Set(['edit.findInFiles', 'edit.replaceInFiles']);

export class KeyboardShortcutManager {
  private pendingFirstCombo: ParsedKeyCombo | null = null;
  private chordTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(
    private readonly registry: CommandRegistry,
    private readonly executor: CommandExecutor,
    private readonly getContext: () => CommandExecutionContext,
    private readonly onPendingChordChange?: (label: string | null) => void,
    private readonly chordTimeoutMs = 2000
  ) {}

  clearPendingChord(): void {
    if (this.chordTimer) {
      clearTimeout(this.chordTimer);
      this.chordTimer = null;
    }
    this.pendingFirstCombo = null;
    this.onPendingChordChange?.(null);
  }

  private setPendingChord(combo: ParsedKeyCombo, label: string): void {
    if (this.chordTimer) clearTimeout(this.chordTimer);
    this.pendingFirstCombo = combo;
    this.onPendingChordChange?.(label);
    this.chordTimer = setTimeout(() => {
      this.clearPendingChord();
    }, this.chordTimeoutMs);
  }

  handleKeyDown = (e: KeyboardEvent): boolean => {
    if (e.defaultPrevented) return false;
    const mac = isMacPlatform();

    if (this.pendingFirstCombo && e.key === 'Escape') {
      e.preventDefault();
      this.clearPendingChord();
      return true;
    }

    const combo = eventToKeyCombo(e);
    if (!combo) return false;

    // Allow natural typing/copy/paste/select-all inside inputs & dialogs when not triggering global IDE chords
    const target = e.target as HTMLElement | null;
    const isInputEl = Boolean(
      target &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT' || target.isContentEditable) &&
        !target.closest('.monaco-editor')
    );

    const baseCtx = this.getContext();
    const detectedFocus = typeof document !== 'undefined' ? detectActiveFocusZone() : baseCtx.focusZone;
    const ctx: CommandExecutionContext = {
      ...baseCtx,
      focusZone: detectedFocus,
      editorFocus: detectedFocus === 'editor',
      terminalFocus: detectedFocus === 'terminal',
      inputFocus: isInputEl,
    };

    // Tab navigation & Monaco Emmet Tab expansion belong to DOM focus / Monaco editor directly
    if (!this.pendingFirstCombo && combo.key === 'tab' && !combo.ctrl && !combo.meta && !combo.alt) {
      return false;
    }

    const isFunctionKey = /^f\d{1,2}$/i.test(combo.key);
    if (isInputEl && !combo.ctrl && !combo.meta && !combo.alt && !isFunctionKey) {
      return false;
    }
    if (isInputEl && (combo.ctrl || combo.meta) && ['c', 'v', 'x', 'a', 'z', 'y'].includes(combo.key)) {
      return false;
    }
    if (isInputEl && combo.alt && ['arrowleft', 'arrowright'].includes(combo.key)) {
      return false;
    }
    if (isInputEl && combo.ctrl && combo.key === 'g') {
      return false;
    }
    if (
      ctx.focusZone === 'terminal' &&
      ((combo.alt && ['arrowleft', 'arrowright'].includes(combo.key)) ||
        (combo.ctrl && ['g', 'd', 'c', 'r', 'a', 'e', 'w', 'k'].includes(combo.key) && !combo.shift))
    ) {
      return false;
    }
    if (ctx.focusZone === 'palette' || ctx.focusZone === 'dialog') {
      if (!(combo.ctrl && (combo.key === 'k' || combo.key === 'p'))) {
        return false;
      }
    }

    const allDefs = this.registry
      .listAll()
      .slice()
      .sort((a, b) => (b.priority ?? 0) - (a.priority ?? 0));

    // 1. Check pending two-key chord completion first
    if (this.pendingFirstCombo) {
      const first = this.pendingFirstCombo;
      this.clearPendingChord();

      for (const def of allDefs) {
        const sc = this.registry.getRawShortcut(def.id, mac);
        if (!sc) continue;
        const parsed = parseShortcut(sc);
        if (
          parsed.chords.length === 2 &&
          combosEqual(parsed.chords[0], first) &&
          combosEqual(parsed.chords[1], combo)
        ) {
          if (this.executor.isEnabled(def.id, ctx)) {
            e.preventDefault();
            void this.executor.execute(def.id, ctx);
            return true;
          }
        }
      }
      // Consume invalid chord second key so plain letters don't leak into editor unintentionally
      e.preventDefault();
      return true;
    }

    // 2. Check if incoming combo starts any two-key chord
    const matchingChordStarters = allDefs.filter((def) => {
      const sc = this.registry.getRawShortcut(def.id, mac);
      if (!sc) return false;
      const parsed = parseShortcut(sc);
      return parsed.chords.length === 2 && combosEqual(parsed.chords[0], combo);
    });

    if (matchingChordStarters.length > 0) {
      e.preventDefault();
      const firstPart = formatShortcutLabel(
        this.registry.getRawShortcut(matchingChordStarters[0].id, mac)?.split(/[, ]+/)[0] || 'Ctrl+K',
        mac
      );
      this.setPendingChord(combo, `(${firstPart}) was pressed. Waiting for second key of chord...`);
      return true;
    }

    // 3. Single-combo match
    for (const def of allDefs) {
      if (def.id === 'edit.emmetExpand') continue;
      if (ctx.focusZone === 'editor' && NATIVE_EDITOR_SHORTCUT_IDS.has(def.id)) {
        // Monaco handles native editor keybindings directly without double-firing
        continue;
      }
      if (
        ctx.focusZone !== 'editor' &&
        (isInputEl || ctx.focusZone === 'terminal') &&
        !NON_GLOBAL_EDITOR_ALLOW.has(def.id) &&
        EDITOR_ONLY_SHORTCUT_PREFIXES.some((p) => def.id.startsWith(p))
      ) {
        // Editor-only shortcuts never run against the hidden editor while typing in an input or terminal
        continue;
      }
      const sc = this.registry.getRawShortcut(def.id, mac);
      if (!sc) continue;
      const parsed = parseShortcut(sc);
      const isRedoAlt =
        def.id === 'edit.redo' &&
        !mac &&
        combo.ctrl &&
        combo.shift &&
        !combo.alt &&
        combo.key === 'z';
      if (isRedoAlt || (parsed.chords.length === 1 && combosEqual(parsed.chords[0], combo))) {
        if (!this.executor.isEnabled(def.id, ctx)) continue;
        // System clipboard & undo shortcuts inside terminal or chat inputs pass natively
        if (ctx.focusZone === 'terminal' && ['c', 'v', 'x', 'z', 'y'].includes(combo.key) && !combo.shift) {
          return false;
        }
        e.preventDefault();
        void this.executor.execute(def.id, ctx);
        return true;
      }
    }

    // F1 alias for Command Palette (`view.commandPalette`)
    if (
      isFunctionKey &&
      combo.key === 'f1' &&
      !combo.ctrl &&
      !combo.shift &&
      !combo.alt &&
      !combo.meta &&
      this.executor.isEnabled('view.commandPalette', ctx)
    ) {
      e.preventDefault();
      void this.executor.execute('view.commandPalette', ctx);
      return true;
    }

    return false;
  };
}
