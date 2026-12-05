import type * as monaco from 'monaco-editor';

/**
 * Checks whether focus currently resides in a native HTML input/textarea/editable
 * element outside Monaco Editor so native Edit/SelectAll actions target that control.
 */
export function isDomTextInputFocused(
  el: Element | null = typeof document !== 'undefined' ? document.activeElement : null
): boolean {
  if (!el) return false;
  const htmlEl = el as HTMLElement;
  const tag = htmlEl.tagName;
  const isTextTag =
    tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || Boolean(htmlEl.isContentEditable);
  if (!isTextTag) return false;
  if (typeof htmlEl.closest === 'function' && htmlEl.closest('.monaco-editor')) {
    return false;
  }
  return true;
}

/**
 * Focuses an HTML input/textarea and selects all of its text cleanly when outside Monaco.
 */
export function selectAllInFocusedDomInput(
  el: Element | null = typeof document !== 'undefined' ? document.activeElement : null
): boolean {
  if (!el) return false;
  const target = el as HTMLInputElement | HTMLTextAreaElement;
  if (typeof target.select === 'function') {
    target.select();
    return true;
  }
  if (typeof document !== 'undefined' && typeof document.execCommand === 'function') {
    return document.execCommand('selectAll');
  }
  return false;
}

/**
 * Executes a Monaco action via `editor.getAction(id)?.run()` when registered as an
 * EditorAction, falling back to `editor.trigger(source, id, null)` for core commands
 * such as `editor.action.selectAll`, `undo`, and `redo`.
 */
export async function runMonacoActionOrTrigger(
  editor: monaco.editor.IStandaloneCodeEditor | null,
  actionIds: string | string[],
  source = 'menu'
): Promise<boolean> {
  if (!editor) return false;
  editor.focus();
  const candidates = Array.isArray(actionIds) ? actionIds : [actionIds];
  for (const id of candidates) {
    const action = editor.getAction(id);
    if (action && typeof action.run === 'function') {
      await action.run();
      return true;
    }
  }
  editor.trigger(source, candidates[0], null);
  return true;
}
