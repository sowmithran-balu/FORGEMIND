const TRUST_STORAGE_KEY = 'forgemind.trustedWorkspaces.v1';

function normalizeTrustPath(p: string): string {
  const clean = p.trim().replace(/[\\/]+$/, '');
  return clean.replace(/\\/g, '/').toLowerCase();
}

export function loadTrustedWorkspaces(): string[] {
  try {
    const raw = localStorage.getItem(TRUST_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.map(String) : [];
  } catch {
    return [];
  }
}

export function isWorkspaceTrusted(workspacePath: string): boolean {
  if (!workspacePath) return true;
  if (workspacePath.startsWith('browser://')) return true;
  const target = normalizeTrustPath(workspacePath);
  return loadTrustedWorkspaces().some((p) => normalizeTrustPath(p) === target);
}

export function trustWorkspace(workspacePath: string): string[] {
  if (!workspacePath) return loadTrustedWorkspaces();
  const target = normalizeTrustPath(workspacePath);
  const current = loadTrustedWorkspaces();
  if (current.some((p) => normalizeTrustPath(p) === target)) {
    return current;
  }
  const next = [...current, workspacePath];
  try {
    localStorage.setItem(TRUST_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // ignore storage errors
  }
  return next;
}

export function untrustWorkspace(workspacePath: string): string[] {
  const target = normalizeTrustPath(workspacePath);
  const next = loadTrustedWorkspaces().filter((p) => normalizeTrustPath(p) !== target);
  try {
    localStorage.setItem(TRUST_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // ignore
  }
  return next;
}
