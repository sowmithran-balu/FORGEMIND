export interface ParsedKeyCombo {
  ctrl: boolean;
  shift: boolean;
  alt: boolean;
  meta: boolean;
  key: string;
}

export interface ParsedShortcut {
  raw: string;
  chords: ParsedKeyCombo[];
}

const MODIFIER_ONLY_KEYS = new Set(['control', 'ctrl', 'shift', 'alt', 'meta', 'os', 'windows']);

function normalizeKeyName(rawKey: string): string {
  const k = rawKey.trim().toLowerCase();
  if (k === '`' || k === 'backquote' || k === 'backtick') return '`';
  if (k === 'esc') return 'escape';
  if (k === 'space' || k === 'spacebar' || k === ' ') return ' ';
  if (k === 'up') return 'arrowup';
  if (k === 'down') return 'arrowdown';
  if (k === 'left') return 'arrowleft';
  if (k === 'right') return 'arrowright';
  if (k === 'plus' || k === 'equal') return '=';
  if (k === 'minus') return '-';
  if (k === 'del') return 'delete';
  return k;
}

export function parseKeyCombo(comboStr: string): ParsedKeyCombo {
  const parts = comboStr
    .split('+')
    .map((p) => p.trim())
    .filter(Boolean);

  let ctrl = false;
  let shift = false;
  let alt = false;
  let meta = false;
  let key = '';

  for (const part of parts) {
    const low = part.toLowerCase();
    if (low === 'ctrl' || low === 'control') ctrl = true;
    else if (low === 'shift') shift = true;
    else if (low === 'alt' || low === 'option') alt = true;
    else if (low === 'meta' || low === 'cmd' || low === 'command' || low === 'win' || low === 'windows') {
      meta = true;
    } else {
      key = normalizeKeyName(part);
    }
  }

  return { ctrl, shift, alt, meta, key };
}

export function parseShortcut(shortcutStr: string): ParsedShortcut {
  const normalized = shortcutStr
    .replace(/,\s+/g, ',')
    .replace(/\s+/g, ' ')
    .trim();
  if (!normalized) return { raw: shortcutStr, chords: [] };

  const rawChords = normalized.includes(',')
    ? normalized.split(',').map((s) => s.trim()).filter(Boolean)
    : normalized.split(' ').map((s) => s.trim()).filter(Boolean);

  return {
    raw: shortcutStr,
    chords: rawChords.map(parseKeyCombo),
  };
}

export function eventToKeyCombo(e: {
  key: string;
  ctrlKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
  metaKey: boolean;
}): ParsedKeyCombo | null {
  const norm = normalizeKeyName(e.key || '');
  if (!norm || MODIFIER_ONLY_KEYS.has(norm)) return null;
  return {
    ctrl: Boolean(e.ctrlKey),
    shift: Boolean(e.shiftKey),
    alt: Boolean(e.altKey),
    meta: Boolean(e.metaKey),
    key: norm,
  };
}

export function combosEqual(a: ParsedKeyCombo, b: ParsedKeyCombo): boolean {
  return (
    a.ctrl === b.ctrl &&
    a.shift === b.shift &&
    a.alt === b.alt &&
    a.meta === b.meta &&
    a.key === b.key
  );
}

export function canonicalizeShortcut(shortcutStr: string): string {
  const parsed = parseShortcut(shortcutStr);
  return parsed.chords
    .map((c) => {
      const mods: string[] = [];
      if (c.ctrl) mods.push('Ctrl');
      if (c.alt) mods.push('Alt');
      if (c.shift) mods.push('Shift');
      if (c.meta) mods.push('Win');
      const dispKey = c.key.length === 1 ? c.key.toUpperCase() : c.key.replace(/^f(\d+)$/, 'F$1').replace(/^arrow/, 'Arrow');
      return [...mods, dispKey].join('+');
    })
    .join(', ');
}

export function isMacPlatform(platform = typeof navigator !== 'undefined' ? navigator.platform : ''): boolean {
  return /mac|iphone|ipad|ipod/i.test(platform);
}

export function formatShortcutLabel(shortcutStr?: string, mac = isMacPlatform()): string {
  if (!shortcutStr) return '';
  if (!mac) return shortcutStr;
  return shortcutStr
    .replace(/\bWindows\+/gi, 'Cmd+')
    .replace(/\bWin\+/gi, 'Cmd+')
    .replace(/\bCtrl\+/gi, 'Cmd+')
    .replace(/\bAlt\+/gi, 'Option+');
}
