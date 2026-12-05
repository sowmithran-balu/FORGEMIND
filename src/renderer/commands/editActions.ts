import expandEmmet, { extract as extractEmmetAbbreviation } from 'emmet';
import type * as monaco from 'monaco-editor';
import { runMonacoActionOrTrigger } from './editorHelpers';

export type EditActionId =
  | 'edit.undo'
  | 'edit.redo'
  | 'edit.cut'
  | 'edit.copy'
  | 'edit.paste'
  | 'edit.find'
  | 'edit.replace'
  | 'edit.findInFiles'
  | 'edit.replaceInFiles'
  | 'edit.toggleLineComment'
  | 'edit.toggleBlockComment'
  | 'edit.emmetExpand';

export interface EditUiHandlers {
  openFindInFiles: (initialQuery?: string) => void;
  openReplaceInFiles: (initialQuery?: string) => void;
  reportStatus?: (message: string) => void;
}

export interface EditActionResult {
  handled: boolean;
  reason?: string;
}

const MARKUP_SYNTAX_HINT = /^[.#!\w][\w:-]*(?:[.#>+*^$[\]()@:][\w.#>+*^$[\]()@:='" -]*)$|^!$/;

function resolveEmmetSyntax(
  languageId: string,
  modelUriPath = ''
): { syntax: 'html' | 'css' | 'scss' | 'less' | 'jsx'; type: 'markup' | 'stylesheet'; isJsFamily: boolean } | null {
  const lower = languageId.toLowerCase();
  const pathLower = modelUriPath.toLowerCase();
  if (lower === 'html') return { syntax: 'html', type: 'markup', isJsFamily: false };
  if (lower === 'css') return { syntax: 'css', type: 'stylesheet', isJsFamily: false };
  if (lower === 'scss') return { syntax: 'scss', type: 'stylesheet', isJsFamily: false };
  if (lower === 'less') return { syntax: 'less', type: 'stylesheet', isJsFamily: false };
  if (
    lower === 'javascript' ||
    lower === 'typescript' ||
    lower === 'javascriptreact' ||
    lower === 'typescriptreact'
  ) {
    // Only auto-expand in JS/TSX/JSX (explicit menu command always checks structural Emmet too)
    if (
      pathLower.endsWith('.jsx') ||
      pathLower.endsWith('.tsx') ||
      pathLower.endsWith('.js') ||
      pathLower.endsWith('.ts') ||
      !pathLower
    ) {
      return { syntax: 'jsx', type: 'markup', isJsFamily: true };
    }
  }
  return null;
}

export function expandEmmetAbbreviationAtCursor(
  editor: monaco.editor.IStandaloneCodeEditor | null,
  fromTabKey = false
): boolean {
  if (!editor) return false;
  const model = editor.getModel();
  const pos = editor.getPosition();
  if (!model || !pos) return false;

  const langId =
    typeof (model as { getLanguageId?: () => string }).getLanguageId === 'function'
      ? model.getLanguageId()
      : 'plaintext';
  const modelPath =
    typeof (model as { uri?: { path?: string } }).uri?.path === 'string'
      ? model.uri.path
      : '';
  const emmetSpec = resolveEmmetSyntax(langId, modelPath);
  if (!emmetSpec) return false;

  const lineText = model.getLineContent(pos.lineNumber);
  const extracted = extractEmmetAbbreviation(lineText, pos.column - 1, {
    type: emmetSpec.type,
    lookAhead: false,
  });
  if (!extracted || !extracted.abbreviation) return false;

  // On Tab in JS/TS/TSX/JSX, avoid hijacking normal identifiers unless structural Emmet chars (., #, >, *, +, !) appear
  if (fromTabKey && emmetSpec.isJsFamily && !MARKUP_SYNTAX_HINT.test(extracted.abbreviation)) {
    return false;
  }

  let expanded: string;
  try {
    expanded = expandEmmet(extracted.abbreviation, {
      syntax: emmetSpec.syntax,
      type: emmetSpec.type,
      options: {
        'output.field': (index: number, placeholder: string) =>
          placeholder ? `\${${index}:${placeholder}}` : `$${index}`,
      },
    });
  } catch {
    return false;
  }

  if (!expanded || expanded === extracted.abbreviation) return false;

  const replaceRange: monaco.IRange = {
    startLineNumber: pos.lineNumber,
    startColumn: extracted.start + 1,
    endLineNumber: pos.lineNumber,
    endColumn: extracted.end + 1,
  };

  editor.focus();
  const snippetCtrl =
    typeof (editor as { getContribution?: (id: string) => unknown }).getContribution === 'function'
      ? (editor.getContribution('snippetController2') as {
          insert?: (template: string, opts?: { overwriteBefore?: number; overwriteAfter?: number }) => void;
        } | null)
      : null;

  if (snippetCtrl && typeof snippetCtrl.insert === 'function') {
    const overwriteBefore = pos.column - 1 - extracted.start;
    snippetCtrl.insert(expanded, { overwriteBefore, overwriteAfter: 0 });
    return true;
  }

  // Fallback without snippet controller (strips snippet tabstop tokens cleanly)
  const plainText = expanded.replace(/\$\{\d+:([^}]*)\}/g, '$1').replace(/\$\d+/g, '');
  editor.executeEdits('emmet.expandAbbreviation', [{ range: replaceRange, text: plainText }]);
  return true;
}

export async function executeEditAction(
  actionId: EditActionId,
  editor: monaco.editor.IStandaloneCodeEditor | null,
  uiHandlers: EditUiHandlers
): Promise<EditActionResult> {
  if (actionId === 'edit.findInFiles' || actionId === 'edit.replaceInFiles') {
    let selectedText = '';
    if (editor) {
      const model = editor.getModel();
      const sel = editor.getSelection();
      if (model && sel && !sel.isEmpty()) {
        const raw = model.getValueInRange(sel);
        if (!raw.includes('\n')) selectedText = raw;
      }
    }
    if (actionId === 'edit.findInFiles') {
      uiHandlers.openFindInFiles(selectedText || undefined);
    } else {
      uiHandlers.openReplaceInFiles(selectedText || undefined);
    }
    return { handled: true };
  }

  if (!editor) {
    return { handled: false, reason: 'No active Monaco editor.' };
  }

  switch (actionId) {
    case 'edit.undo': {
      editor.focus();
      editor.trigger('menu', 'undo', null);
      return { handled: true };
    }
    case 'edit.redo': {
      editor.focus();
      editor.trigger('menu', 'redo', null);
      return { handled: true };
    }
    case 'edit.cut': {
      editor.focus();
      const model = editor.getModel();
      const sel = editor.getSelection();
      if (model && sel && sel.isEmpty() && typeof navigator !== 'undefined' && navigator.clipboard) {
        const lineText = model.getLineContent(sel.startLineNumber) + '\n';
        await navigator.clipboard.writeText(lineText).catch(() => {});
      }
      editor.trigger('menu', 'editor.action.clipboardCutAction', null);
      return { handled: true };
    }
    case 'edit.copy': {
      editor.focus();
      const model = editor.getModel();
      const sel = editor.getSelection();
      if (model && sel && sel.isEmpty() && typeof navigator !== 'undefined' && navigator.clipboard) {
        const lineText = model.getLineContent(sel.startLineNumber) + '\n';
        await navigator.clipboard.writeText(lineText).catch(() => {});
      }
      editor.trigger('menu', 'editor.action.clipboardCopyAction', null);
      return { handled: true };
    }
    case 'edit.paste': {
      editor.focus();
      const modelBefore = editor.getModel();
      const selBefore = editor.getSelection();
      const verBefore =
        modelBefore && typeof (modelBefore as { getAlternativeVersionId?: () => number }).getAlternativeVersionId === 'function'
          ? modelBefore.getAlternativeVersionId()
          : null;

      try {
        editor.trigger('menu', 'editor.action.clipboardPasteAction', null);
      } catch {
        // fallback below handles clipboard read
      }

      const verAfter =
        modelBefore && typeof (modelBefore as { getAlternativeVersionId?: () => number }).getAlternativeVersionId === 'function'
          ? modelBefore.getAlternativeVersionId()
          : null;

      // If browser clipboard permissions blocked Monaco's trigger (no version change), fall back to navigator.clipboard.readText()
      if ((verBefore === null || verAfter === verBefore) && selBefore && typeof navigator !== 'undefined' && navigator.clipboard?.readText) {
        try {
          const text = await navigator.clipboard.readText();
          if (text) {
            editor.executeEdits('menu.paste', [{ range: selBefore, text }]);
          }
        } catch {
          uiHandlers.reportStatus?.('Clipboard read blocked by browser permissions');
        }
      }
      return { handled: true };
    }
    case 'edit.find': {
      const ok = await runMonacoActionOrTrigger(editor, 'actions.find');
      return { handled: ok };
    }
    case 'edit.replace': {
      const ok = await runMonacoActionOrTrigger(editor, [
        'editor.action.startFindReplaceAction',
        'editor.action.startFindReplace',
      ]);
      return { handled: ok };
    }
    case 'edit.toggleLineComment': {
      const model = editor.getModel();
      const lang =
        model && typeof (model as { getLanguageId?: () => string }).getLanguageId === 'function'
          ? model.getLanguageId()
          : '';
      // JSON does not permit comments -> explicit no-op matching VS Code
      if (lang === 'json') {
        return { handled: true, reason: 'JSON does not support comments.' };
      }
      const ok = await runMonacoActionOrTrigger(editor, 'editor.action.commentLine');
      return { handled: ok };
    }
    case 'edit.toggleBlockComment': {
      const model = editor.getModel();
      const lang =
        model && typeof (model as { getLanguageId?: () => string }).getLanguageId === 'function'
          ? model.getLanguageId()
          : '';
      if (lang === 'json') {
        return { handled: true, reason: 'JSON does not support comments.' };
      }
      const ok = await runMonacoActionOrTrigger(editor, 'editor.action.blockComment');
      return { handled: ok };
    }
    case 'edit.emmetExpand': {
      const expanded = expandEmmetAbbreviationAtCursor(editor, false);
      if (!expanded) {
        uiHandlers.reportStatus?.('No Emmet abbreviation at cursor');
      }
      return { handled: expanded };
    }
  }
}
