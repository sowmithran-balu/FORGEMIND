const RESERVED_WINDOWS_NAMES = /^(CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])(\..*)?$/i;
const ILLEGAL_NAME_CHARS = /[<>:"/\\|?*\x00-\x1f]/;

export function validateFsEntryName(rawName: string): { valid: boolean; error?: string } {
  const name = String(rawName ?? '');
  if (!name.trim()) {
    return { valid: false, error: 'A file or folder name must be provided.' };
  }
  if (name === '.' || name === '..') {
    return { valid: false, error: `"${name}" is not a valid name.` };
  }
  if (ILLEGAL_NAME_CHARS.test(name)) {
    return { valid: false, error: 'Name contains illegal characters (< > : " / \\ | ? *).' };
  }
  if (/[. ]$/.test(name)) {
    return { valid: false, error: 'Name cannot end with a dot or space on Windows.' };
  }
  if (RESERVED_WINDOWS_NAMES.test(name.trim())) {
    return { valid: false, error: `"${name.trim()}" is a reserved Windows device name.` };
  }
  if (name.length > 255) {
    return { valid: false, error: 'Name exceeds the 255-character limit.' };
  }
  return { valid: true };
}

export function validateNewFilePathInput(rawInput: string): { valid: boolean; segments?: string[]; error?: string } {
  const trimmed = String(rawInput || '').trim().replace(/^[/\\]+|[/\\]+$/g, '');
  if (!trimmed) {
    return { valid: false, error: 'Enter a file name or relative path (e.g. src/utils/new.ts).' };
  }
  const segments = trimmed.split(/[/\\]+/);
  for (const seg of segments) {
    const check = validateFsEntryName(seg);
    if (!check.valid) return check;
  }
  return { valid: true, segments };
}
