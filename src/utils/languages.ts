import type { SectionDefinition } from '../types/forgemind';

export const FORGEMIND_SECTIONS: SectionDefinition[] = [
  {
    id: 'project-home',
    label: 'Project Home',
    shortLabel: 'Home',
    group: 'workbench',
    shortcut: '1',
    description: 'Workspace telemetry, recent files, Git pulse, and quick entry points.',
    maturity: 'live',
  },
  {
    id: 'editor-workspace',
    label: 'Editor Workspace',
    shortLabel: 'Editor',
    group: 'workbench',
    shortcut: '2',
    description: 'Central Monaco code editor with multi-tab buffers and disk persistence.',
    maturity: 'live',
  },
  {
    id: 'file-explorer',
    label: 'File Explorer',
    shortLabel: 'Explorer',
    group: 'workbench',
    shortcut: '3',
    description: 'Full repository file tree, search filter, and file lifecycle actions.',
    maturity: 'live',
  },
  {
    id: 'integrated-terminal',
    label: 'Integrated Terminal',
    shortLabel: 'Terminal',
    group: 'workbench',
    shortcut: '4',
    description: 'Live PowerShell & CMD workspace terminal sessions.',
    maturity: 'live',
  },
  {
    id: 'agent-command-center',
    label: 'Agent Command Center',
    shortLabel: 'Agents',
    group: 'intelligence',
    shortcut: '5',
    description: 'Multi-agent orchestration blueprint & task queue scaffold (no fake execution).',
    maturity: 'scaffold',
  },
  {
    id: 'research-studio',
    label: 'Research Studio',
    shortLabel: 'Research',
    group: 'intelligence',
    shortcut: '6',
    description: 'Local engineering notes & architecture hypothesis bench + AI research scaffold.',
    maturity: 'hybrid',
  },
  {
    id: 'project-intelligence',
    label: 'Project Intelligence',
    shortLabel: 'Intel',
    group: 'intelligence',
    shortcut: '7',
    description: 'Real workspace LOC, language distribution, dependency & largest-file telemetry.',
    maturity: 'hybrid',
  },
  {
    id: 'memory-center',
    label: 'Memory Center',
    shortLabel: 'Memory',
    group: 'intelligence',
    shortcut: '8',
    description: 'Local persisted engineering decisions & conventions + vector recall scaffold.',
    maturity: 'hybrid',
  },
  {
    id: 'truth-engine',
    label: 'Engineering Truth Engine',
    shortLabel: 'Truth',
    group: 'assurance',
    shortcut: '9',
    description: 'Real command verification receipts (typecheck, build, test, git) + invariant scaffold.',
    maturity: 'hybrid',
  },
  {
    id: 'live-preview',
    label: 'Live Preview & Artifacts',
    shortLabel: 'Preview',
    group: 'workbench',
    shortcut: 'p',
    description: 'Project switcher, managed dev servers, Playwright Chromium verification, approvals & artifacts.',
    maturity: 'live',
  },
  {
    id: 'domain-hub',
    label: 'Domain Hub',
    shortLabel: 'Domains',
    group: 'assurance',
    shortcut: '0',
    description: 'Bounded-context & architecture glossary registry scaffold.',
    maturity: 'scaffold',
  },
  {
    id: 'security-governance',
    label: 'Security & Governance',
    shortLabel: 'Security',
    group: 'assurance',
    shortcut: '-',
    description: 'Real local secret-pattern & .env/.gitignore scanner + policy gate scaffold.',
    maturity: 'hybrid',
  },
  {
    id: 'settings',
    label: 'Settings',
    shortLabel: 'Settings',
    group: 'system',
    shortcut: '=',
    description: 'Editor preferences, shell runtime, layout controls, and keybindings.',
    maturity: 'live',
  },
];

export function detectMonacoLanguage(fileName: string): string {
  const lower = fileName.toLowerCase();
  if (lower.endsWith('.tsx') || lower.endsWith('.ts')) return 'typescript';
  if (lower.endsWith('.jsx') || lower.endsWith('.js') || lower.endsWith('.cjs') || lower.endsWith('.mjs'))
    return 'javascript';
  if (lower.endsWith('.json')) return 'json';
  if (lower.endsWith('.css')) return 'css';
  if (lower.endsWith('.scss')) return 'scss';
  if (lower.endsWith('.less')) return 'less';
  if (lower.endsWith('.html')) return 'html';
  if (lower.endsWith('.md')) return 'markdown';
  if (lower.endsWith('.py')) return 'python';
  if (lower.endsWith('.rs')) return 'rust';
  if (lower.endsWith('.go')) return 'go';
  if (lower.endsWith('.yaml') || lower.endsWith('.yml')) return 'yaml';
  if (lower.endsWith('.sql')) return 'sql';
  if (lower.endsWith('.ps1')) return 'powershell';
  if (lower.endsWith('.sh')) return 'shell';
  return 'plaintext';
}

export function getFileBadge(fileName: string): { tag: string; colorClass: string } {
  const lower = fileName.toLowerCase();
  if (lower.endsWith('.tsx')) return { tag: 'TSX', colorClass: 'text-[var(--cobalt-text)]' };
  if (lower.endsWith('.ts')) return { tag: 'TS', colorClass: 'text-[var(--cobalt-text)]' };
  if (lower.endsWith('.jsx')) return { tag: 'JSX', colorClass: 'text-[var(--cobalt-text)]' };
  if (lower.endsWith('.js') || lower.endsWith('.cjs') || lower.endsWith('.mjs'))
    return { tag: 'JS', colorClass: 'text-[var(--text-1)]' };
  if (lower.endsWith('.json')) return { tag: 'JSON', colorClass: 'text-[var(--text-2)]' };
  if (lower.endsWith('.css') || lower.endsWith('.scss')) return { tag: 'CSS', colorClass: 'text-[var(--cobalt-text)]' };
  if (lower.endsWith('.md')) return { tag: 'MD', colorClass: 'text-[var(--text-2)]' };
  if (lower.endsWith('.html')) return { tag: 'HTML', colorClass: 'text-[var(--text-1)]' };
  if (lower.endsWith('.py')) return { tag: 'PY', colorClass: 'text-[var(--cobalt-text)]' };
  return { tag: 'FILE', colorClass: 'text-[var(--text-3)]' };
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}
