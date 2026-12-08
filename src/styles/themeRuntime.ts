/**
 * Reads computed Liquid Glass CSS variables at runtime for Canvas/Monaco/xterm
 * consumers without duplicating hard-coded palette hexes across components.
 */
export function readCssVar(name: string): string {
  if (typeof document === 'undefined') return '';
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
}

export function getEditorThemeColors(): Record<string, string> {
  const bg = readCssVar('--bg-deep');
  const cobalt = readCssVar('--cobalt');
  const cobaltText = readCssVar('--cobalt-text');
  const lime = readCssVar('--lime');
  const fg = readCssVar('--editor-fg');
  const lineNum = readCssVar('--editor-line-num');
  return {
    'editor.background': bg,
    'editor.foreground': fg,
    'editorLineNumber.foreground': lineNum,
    'editorLineNumber.activeForeground': fg,
    'editor.selectionBackground': `${cobalt}55`,
    'editor.inactiveSelectionBackground': `${cobalt}30`,
    'editor.lineHighlightBackground': readCssVar('--editor-line-hl'),
    'editorCursor.foreground': lime,
    'editorIndentGuide.background': readCssVar('--editor-indent'),
    'editorIndentGuide.activeBackground': `${cobaltText}45`,
    'editorGutter.background': bg,
    'editorWidget.background': readCssVar('--editor-widget-bg'),
    'editorWidget.border': readCssVar('--editor-widget-border'),
  };
}

export function getXtermThemeColors() {
  const bg = readCssVar('--bg-deep');
  const cobalt = readCssVar('--cobalt');
  const cobaltText = readCssVar('--cobalt-text');
  const lime = readCssVar('--lime');
  const limeDim = readCssVar('--lime-dim');
  const termFg = readCssVar('--term-fg');
  const termBrightWhite = readCssVar('--term-bright-white');
  const dim = readCssVar('--editor-line-num');
  return {
    background: bg,
    foreground: termFg,
    cursor: lime,
    cursorAccent: bg,
    selectionBackground: `${cobalt}66`,
    black: bg,
    brightBlack: dim,
    blue: cobalt,
    brightBlue: cobaltText,
    cyan: cobaltText,
    brightCyan: cobaltText,
    green: limeDim,
    brightGreen: lime,
    yellow: lime,
    brightYellow: lime,
    red: cobaltText,
    brightRed: termBrightWhite,
    magenta: cobaltText,
    brightMagenta: termBrightWhite,
    white: termFg,
    brightWhite: termBrightWhite,
  };
}
