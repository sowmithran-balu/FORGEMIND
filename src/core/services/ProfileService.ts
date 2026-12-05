export interface IdeProfile {
  id: string;
  name: string;
  description: string;
  settingsPatch?: Record<string, unknown>;
}

const PROFILES_KEY = 'forgemind.profiles.v1';

const DEFAULT_PROFILES: IdeProfile[] = [
  { id: 'default', name: 'Default', description: 'Standard FORGEMIND IDE configuration' },
  { id: 'ai-systems', name: 'AI Systems Engineering', description: 'Full workbench with Assistant & Telemetry active' },
  { id: 'minimal', name: 'Minimal Focus', description: 'Clean editor profile with compact layout' },
];

export function loadProfiles(): IdeProfile[] {
  try {
    const raw = localStorage.getItem(PROFILES_KEY);
    if (!raw) return DEFAULT_PROFILES;
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) && parsed.length > 0 ? parsed : DEFAULT_PROFILES;
  } catch {
    return DEFAULT_PROFILES;
  }
}

export function createProfile(name: string, description = 'Custom FORGEMIND profile'): IdeProfile[] {
  const existing = loadProfiles();
  const id = name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-+|-+$/g, '') || `profile-${Date.now()}`;
  if (existing.some((p) => p.id === id)) {
    throw new Error(`Profile "${id}" already exists. Choose a distinct name.`);
  }
  const next = [...existing, { id, name: name.trim(), description }];
  try {
    localStorage.setItem(PROFILES_KEY, JSON.stringify(next));
  } catch {
    // ignore
  }
  return next;
}
