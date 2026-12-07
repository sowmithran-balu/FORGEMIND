export interface EngineHealth {
  status: string;
  database: {
    connected: boolean;
    backend: string;
    pgvector_installed: boolean;
    error: string | null;
  };
  model_providers: Record<string, boolean>;
  total_cost_usd?: number;
  emergency_stop: boolean;
}

export interface DomainCatalogItem {
  pack_id: string;
  name: string;
  version: string;
  implemented: boolean;
  supported_project_types: string[];
  tools_and_sdks: string[];
  permissions: string[];
  limitations: string[];
}

export interface ProposedEdit {
  relative_path: string;
  summary: string;
  content: string;
}

export interface AssistantChatResponse {
  reply: string;
  proposed_edits: ProposedEdit[];
  provider: string;
  model: string;
  input_tokens: number;
  output_tokens: number;
  estimated_cost_usd: number;
  cited_files: string[];
  related_lessons: string[];
}

export interface AgentEditSnapshot {
  relativePath: string;
  summary: string;
  content: string;
  previousContent: string | null;
  applied: boolean;
}

export interface AgentChecklistStep {
  title: string;
  status: 'pending' | 'in_progress' | 'done' | 'failed';
}

export type AgentStreamEvent =
  | { type: 'checklist'; steps: AgentChecklistStep[]; run_id: string }
  | { type: 'tool_call'; step: number; tool: string; args: Record<string, unknown>; thought?: string }
  | {
      type: 'tool_result';
      step: number;
      tool: string;
      ok: boolean;
      preview: string;
      snapshot?: AgentEditSnapshot | null;
    }
  | { type: 'critic_review'; verdict: 'approve' | 'needs_repair'; issues: string[] }
  | {
      type: 'done';
      run_id: string;
      task_id: string;
      final_answer: string;
      verification_status: 'Verified' | 'Not verified';
      critic_verdict: 'approve' | 'needs_repair';
      modified_files: string[];
      snapshots: AgentEditSnapshot[];
      input_tokens: number;
      output_tokens: number;
      estimated_cost_usd: number;
    }
  | { type: 'error'; detail?: string; message?: string; status_code?: number };

export interface UserPreferenceRecord {
  preference_id: string;
  user_id: string;
  project_id: string | null;
  scope: 'explicit_permanent' | 'confirmed_recurring' | 'context_specific' | 'temporary_session';
  preference_key: string;
  preference_value: string;
  occurrence_count: number;
  confirmed_by_user: boolean;
  enabled: boolean;
  created_at: string;
  updated_at: string;
}

export interface VerifiedLessonRecord {
  lesson_id: string;
  task_id: string;
  project_id: string;
  repository_revision: string;
  programming_language: string;
  component: string;
  failure_symptom: string;
  root_cause: string;
  accepted_correction: string;
  prevention_rule: string;
  enforcement_mechanism: string;
  supporting_evidence: string[];
  confidence: number;
  applicability_scope: string;
  review_status: 'draft' | 'accepted' | 'disabled' | 'rejected';
  enabled: boolean;
  created_at: string;
  reviewed_at: string | null;
}

export interface PromptPolicyVersionRecord {
  version_id: string;
  component: string;
  semantic_version: string;
  content: string;
  checksum_sha256: string;
  status: 'draft' | 'active' | 'rolled_back' | 'archived';
  benchmark_score: number | null;
  created_at: string;
  activated_at: string | null;
}

export interface SlowLoopEvalReport {
  eval_id: string;
  episodes_analyzed: number;
  generator_first_pass_rate: number;
  generator_verified_rate: number;
  critic_true_positive_rate: number;
  critic_false_positive_rate: number;
  critic_missed_defects: number;
  accepted_lessons_count: number;
  active_versions: Record<string, string>;
  evaluated_at: string;
}

export interface GraphArchitecture {
  nodes: Array<{
    node_id: string;
    project_id: string;
    kind: string;
    name: string;
    file_path: string;
    line: number;
  }>;
  edges: Array<{
    source_id: string;
    target_id: string;
    kind: string;
    weight: number;
  }>;
  module_count: number;
  symbol_count: number;
}

export interface ResearchReportRecord {
  report_id: string;
  question: string;
  executive_summary: string;
  relevant_files_and_symbols: string[];
  dependency_graph_impact: string[];
  external_references: Array<Record<string, string>>;
  implementation_recommendations: string[];
  verification_strategy: string[];
  risks_and_uncertainties: string[];
  cited_sources: string[];
  untrusted_content_stripped: boolean;
  generated_at: string;
}

export interface SecurityAuditEntry {
  entry_id: string;
  timestamp: string;
  actor_id: string;
  role: string;
  action: string;
  permission: string;
  allowed: boolean;
  reason: string;
  target: string;
}

const DEFAULT_ENGINE_URL =
  typeof window !== 'undefined' && window.location.protocol.startsWith('http')
    ? ''
    : 'http://127.0.0.1:8787';

async function fetchJson<T>(path: string, init?: RequestInit): Promise<T> {
  const resp = await fetch(`${DEFAULT_ENGINE_URL}${path}`, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(init?.headers || {}),
    },
  });
  if (!resp.ok) {
    let message = `HTTP ${resp.status}`;
    try {
      const parsed = (await resp.json()) as { detail?: string };
      if (parsed.detail) message = parsed.detail;
    } catch {
      const txt = await resp.text();
      if (txt) message = txt;
    }
    throw new Error(message);
  }
  return (await resp.json()) as T;
}

export async function streamAgentRun(
  payload: {
    project_id: string;
    workspace_root: string;
    goal: string;
    provider: string;
    model: string;
    active_file?: string;
    mentioned_files?: string[];
    auto_apply?: boolean;
    max_steps?: number;
  },
  onEvent: (ev: AgentStreamEvent) => void,
  signal?: AbortSignal
): Promise<void> {
  const resp = await fetch(`${DEFAULT_ENGINE_URL}/api/assistant/agent/stream`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
    signal,
  });
  if (!resp.ok || !resp.body) {
    const txt = await resp.text().catch(() => '');
    throw new Error(txt || `HTTP ${resp.status}`);
  }
  const reader = resp.body.getReader();
  const decoder = new TextDecoder('utf-8');
  let buffer = '';

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const frames = buffer.split('\n\n');
    buffer = frames.pop() ?? '';
    for (const frame of frames) {
      for (const line of frame.split('\n')) {
        if (!line.startsWith('data: ')) continue;
        const rawJson = line.slice(6).trim();
        if (!rawJson) continue;
        try {
          const ev = JSON.parse(rawJson) as AgentStreamEvent;
          onEvent(ev);
        } catch {
          // Ignore malformed SSE frame
        }
      }
    }
  }
}

export interface OpenAIConnectionStatus {
  provider: string;
  model: string;
  provider_type: string;
  connected: boolean;
  status: 'Disconnected' | 'Connecting' | 'Connected';
  credential_storage: string;
  model_available: boolean;
  session_id: string | null;
  expires_at: string | null;
  idle_ttl_seconds: number;
  error: string | null;
}

// Held strictly in JS heap RAM; never written to localStorage/sessionStorage/IndexedDB.
let activeOpenAIRamToken: string | null = null;

function openAiHeaders(extra?: Record<string, string>): Record<string, string> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'X-Forgemind-Client': 'forgemind-ide-v1',
    ...(extra || {}),
  };
  if (activeOpenAIRamToken) {
    headers['X-OpenAI-Session-Token'] = activeOpenAIRamToken;
  }
  return headers;
}

async function fetchOpenAiJson<T>(path: string, init?: RequestInit): Promise<T> {
  const resp = await fetch(`${DEFAULT_ENGINE_URL}${path}`, {
    ...init,
    headers: openAiHeaders((init?.headers as Record<string, string>) || undefined),
  });
  if (!resp.ok) {
    let message = `HTTP ${resp.status}`;
    try {
      const parsed = (await resp.json()) as { detail?: string };
      if (parsed.detail) message = parsed.detail;
    } catch {
      const txt = await resp.text();
      if (txt) message = txt;
    }
    throw new Error(message);
  }
  return (await resp.json()) as T;
}

export const engineClient = {
  getHealth: () => fetchJson<EngineHealth>('/api/health'),
  configureProvider: (payload: { provider: string; api_key?: string; base_url?: string }) =>
    fetchJson<{ model_providers: Record<string, boolean>; discovered_models?: string[] }>(
      '/api/providers/configure',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    ),
  chat: (payload: {
    project_id: string;
    workspace_root: string;
    provider: string;
    model: string;
    messages: Array<{ role: 'user' | 'assistant'; content: string }>;
    active_file?: string;
    active_file_content?: string;
    cursor_line?: number;
    git_branch?: string;
    mentioned_files?: string[];
    workspace_files?: string[];
    open_files?: Array<{ relativePath: string; content: string }>;
  }) =>
    fetchJson<AssistantChatResponse>('/api/assistant/chat', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  streamAgentRun,
  listPreferences: () =>
    fetchJson<{
      preferences: UserPreferenceRecord[];
      pending_confirmations: UserPreferenceRecord[];
    }>('/api/preferences'),
  createPreference: (payload: {
    preference_key: string;
    preference_value: string;
    scope: UserPreferenceRecord['scope'];
    project_id?: string | null;
  }) =>
    fetchJson<UserPreferenceRecord>('/api/preferences', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  togglePreference: (preferenceId: string, enabled: boolean) =>
    fetchJson<UserPreferenceRecord>(
      `/api/preferences/${encodeURIComponent(preferenceId)}/toggle?enabled=${enabled}`,
      { method: 'POST' }
    ),
  deletePreference: (preferenceId: string) =>
    fetchJson<{ deleted: boolean }>(`/api/preferences/${encodeURIComponent(preferenceId)}`, {
      method: 'DELETE',
    }),
  listLessons: (includeUnaccepted = true) =>
    fetchJson<VerifiedLessonRecord[]>(`/api/memory/lessons?include_unaccepted=${includeUnaccepted}`),
  createLesson: (payload: {
    task_id: string;
    project_id: string;
    repository_revision: string;
    programming_language: string;
    component: string;
    failure_symptom: string;
    root_cause: string;
    accepted_correction: string;
    prevention_rule: string;
    enforcement_mechanism: string;
    supporting_evidence: string[];
    confidence: number;
    applicability_scope: string;
  }) =>
    fetchJson<VerifiedLessonRecord>('/api/memory/lessons', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  acceptLesson: (lessonId: string, verificationPassed: boolean) =>
    fetchJson<VerifiedLessonRecord>(
      `/api/memory/lessons/${encodeURIComponent(lessonId)}/accept?verification_passed=${verificationPassed}`,
      { method: 'POST' }
    ),
  toggleLesson: (lessonId: string, enabled: boolean) =>
    fetchJson<VerifiedLessonRecord>(
      `/api/memory/lessons/${encodeURIComponent(lessonId)}/toggle?enabled=${enabled}`,
      { method: 'POST' }
    ),
  deleteLesson: (lessonId: string) =>
    fetchJson<{ deleted: boolean }>(`/api/memory/lessons/${encodeURIComponent(lessonId)}`, {
      method: 'DELETE',
    }),
  runSlowLoopEval: () =>
    fetchJson<SlowLoopEvalReport>('/api/evals/slow-loop/run', { method: 'POST' }),
  listVersions: () => fetchJson<PromptPolicyVersionRecord[]>('/api/versions'),
  deployVersion: (versionId: string) =>
    fetchJson<PromptPolicyVersionRecord>(
      `/api/versions/${encodeURIComponent(versionId)}/deploy`,
      { method: 'POST' }
    ),
  rollbackVersion: (versionId: string) =>
    fetchJson<PromptPolicyVersionRecord>(
      `/api/versions/${encodeURIComponent(versionId)}/rollback`,
      { method: 'POST' }
    ),
  indexGraph: (projectId: string, workspaceRoot: string) =>
    fetchJson<{ nodes: number; edges: number }>(
      `/api/graph/index?project_id=${encodeURIComponent(projectId)}&workspace_root=${encodeURIComponent(workspaceRoot)}`,
      { method: 'POST' }
    ),
  getGraph: (projectId: string) =>
    fetchJson<GraphArchitecture>(`/api/graph/${encodeURIComponent(projectId)}`),
  getUntestedModules: (projectId: string) =>
    fetchJson<string[]>(`/api/graph/${encodeURIComponent(projectId)}/untested`),
  runResearch: (payload: {
    project_id: string;
    workspace_root: string;
    question: string;
    urls: string[];
  }) =>
    fetchJson<ResearchReportRecord>('/api/research/run', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  getSecurityAudit: (limit = 50) =>
    fetchJson<SecurityAuditEntry[]>(`/api/security/audit?limit=${limit}`),
  listDomainCatalog: () => fetchJson<DomainCatalogItem[]>('/api/domains/catalog'),
  listInstalledDomains: () => fetchJson<DomainCatalogItem[]>('/api/domains/installed'),
  installDomain: (packId: string, workspaceRoot: string) =>
    fetchJson<DomainCatalogItem>(
      `/api/domains/${encodeURIComponent(packId)}/install?workspace_root=${encodeURIComponent(workspaceRoot)}`,
      { method: 'POST' }
    ),
  runWorkspace: (payload: {
    workspace_root: string;
    file_path?: string;
    command?: string;
    args?: string[];
  }) =>
    fetchJson<{
      ok: boolean;
      exitCode: number;
      durationMs: number;
      stdout: string;
      stderr: string;
      command: string;
    }>('/api/workspace/run', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  listPackages: (workspaceRoot: string) =>
    fetchJson<{
      npm_dependencies: Record<string, string>;
      npm_dev_dependencies: Record<string, string>;
      npm_scripts: Record<string, string>;
      python_packages: string[];
      python_manager?: string;
    }>(`/api/extensions/packages?workspace_root=${encodeURIComponent(workspaceRoot)}`),
  installPackage: (payload: {
    workspace_root: string;
    manager: 'npm' | 'pip';
    package_name: string;
    dev?: boolean;
  }) =>
    fetchJson<{
      ok: boolean;
      exitCode: number;
      durationMs: number;
      stdout: string;
      stderr: string;
      manager: string;
      package_name: string;
    }>('/api/extensions/install-package', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  startBugFixRun: (payload: {
    project_id: string;
    workspace_root: string;
    bug_description: string;
    target_files: string[];
    provider: string;
    model: string;
    require_human_approval: boolean;
    verify_command: string;
    verify_args: string[];
  }) =>
    fetchJson<Record<string, unknown>>('/api/agents/bugfix/run', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  approveRun: (runId: string) =>
    fetchJson<Record<string, unknown>>(`/api/agents/runs/${encodeURIComponent(runId)}/approve`, {
      method: 'POST',
    }),
  cancelRun: (runId: string) =>
    fetchJson<Record<string, unknown>>(`/api/agents/runs/${encodeURIComponent(runId)}/cancel`, {
      method: 'POST',
    }),
  triggerEmergencyStop: (reset = false) =>
    fetchJson<{ emergency_stop: boolean }>(`/api/security/emergency-stop?reset=${reset}`, {
      method: 'POST',
    }),
  getModelsStatus: () =>
    fetchJson<{
      providers: Record<string, boolean>;
      ollama: { reachable: boolean; base_url: string; models: string[]; error: string | null };
      persistence: { mode: string; sqlite_path: string; postgres_connected: boolean };
    }>('/api/v1/models/status'),
  listProjects: () =>
    fetchJson<{
      projects: Array<{
        id: string;
        name: string;
        root_path: string;
        framework: string;
        is_active: number;
        updated_at: string;
      }>;
      active_project: {
        id: string;
        name: string;
        root_path: string;
        framework: string;
      } | null;
    }>('/api/v1/projects'),
  createProject: (payload: { parent_dir: string; name: string; template?: string; port?: number }) =>
    fetchJson<{
      ok: boolean;
      name: string;
      root_path: string;
      framework: string;
      created_files: string[];
      project: { id: string; name: string; root_path: string; framework: string };
    }>('/api/v1/projects/create', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  openProject: (payload: { root_path: string; name?: string }) =>
    fetchJson<{ project: { id: string; name: string; root_path: string; framework: string } }>(
      '/api/v1/projects/open',
      { method: 'POST', body: JSON.stringify(payload) }
    ),
  activateProject: (projectId: string) =>
    fetchJson<{ project: { id: string; name: string; root_path: string; framework: string } }>(
      `/api/v1/projects/${encodeURIComponent(projectId)}/activate`,
      { method: 'POST' }
    ),
  listServers: () =>
    fetchJson<
      Array<{
        server_id: string;
        workspace_root: string;
        command: string;
        url: string;
        port: number;
        pid: number;
        status: string;
      }>
    >('/api/v1/servers'),
  startServer: (payload: { workspace_root: string; command?: string; args?: string[]; port?: number }) =>
    fetchJson<{ server_id: string; status: string; url: string; port: number; logs: string[] }>(
      '/api/v1/servers/start',
      { method: 'POST', body: JSON.stringify(payload) }
    ),
  stopServer: (serverId: string) =>
    fetchJson<{ stopped: boolean }>(`/api/v1/servers/${encodeURIComponent(serverId)}/stop`, {
      method: 'POST',
    }),
  getServerOutput: (serverId: string) =>
    fetchJson<{ server_id: string; status: string; url: string; logs: string[] }>(
      `/api/v1/servers/${encodeURIComponent(serverId)}/output`
    ),
  inspectBrowser: (payload: {
    url: string;
    workspace_root?: string;
    screenshot_rel_path?: string;
    click_selector?: string;
  }) =>
    fetchJson<{
      url: string;
      passed: boolean;
      title: string;
      root_html_len: number;
      visible_text_len: number;
      visible_text_preview: string;
      blank_page: boolean;
      console_errors: string[];
      page_errors: string[];
      failed_requests: string[];
      http_errors: string[];
      screenshot_path: string | null;
      error: string | null;
    }>('/api/v1/browser/inspect', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  listHarnessSessions: (projectId?: string) =>
    fetchJson<
      Array<{
        id: string;
        project_id: string;
        state: string;
        provider: string;
        model: string;
        goal: string;
        error: string | null;
        result_summary: string | null;
        updated_at: string;
      }>
    >(projectId ? `/api/v1/sessions?project_id=${encodeURIComponent(projectId)}` : '/api/v1/sessions'),
  startHarnessSession: (payload: {
    project_id: string;
    workspace_root: string;
    goal: string;
    provider: string;
    model: string;
    require_approval?: boolean;
    verify_in_browser?: boolean;
  }) =>
    fetchJson<Record<string, unknown>>('/api/v1/sessions/start', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  getHarnessSession: (sessionId: string) =>
    fetchJson<{
      session: Record<string, unknown>;
      preview_url?: string | null;
      steps: Array<Record<string, unknown>>;
      tool_executions: Array<Record<string, unknown>>;
      approvals: Array<Record<string, unknown>>;
      handoffs: Array<Record<string, unknown>>;
      artifacts: Array<Record<string, unknown>>;
      events: Array<Record<string, unknown>>;
    }>(`/api/v1/sessions/${encodeURIComponent(sessionId)}`),
  approveHarnessSession: (sessionId: string, approvalId: string, approved: boolean) =>
    fetchJson<Record<string, unknown>>(`/api/v1/sessions/${encodeURIComponent(sessionId)}/approve`, {
      method: 'POST',
      body: JSON.stringify({ approval_id: approvalId, approved }),
    }),
  cancelHarnessSession: (sessionId: string) =>
    fetchJson<Record<string, unknown>>(`/api/v1/sessions/${encodeURIComponent(sessionId)}/cancel`, {
      method: 'POST',
    }),
  listArtifacts: (projectId?: string) =>
    fetchJson<
      Array<{
        id: string;
        session_id: string;
        project_id: string;
        artifact_type: string;
        title: string;
        file_path: string | null;
        content: string;
        metadata: Record<string, unknown>;
        created_at: string;
      }>
    >(projectId ? `/api/v1/artifacts?project_id=${encodeURIComponent(projectId)}` : '/api/v1/artifacts'),
  artifactFileUrl: (artifactId: string) =>
    `${DEFAULT_ENGINE_URL}/api/v1/artifacts/${encodeURIComponent(artifactId)}/file`,
  getExtensionsOverview: (workspaceRoot: string) =>
    fetchJson<{
      workspace_root: string;
      rules: Array<{ name: string; relativePath: string; content: string }>;
      skills: Array<{ name: string; relativePath: string; description: string; content: string; scope?: string }>;
      plugins?: Array<{ name: string; dir: string; version: string; description: string; scope: string; relativePath: string; skills: string[] }>;
      workflows: Array<{ name: string; relativePath: string; content: string }>;
      custom_agents: Array<{ name: string; relativePath: string; preview: string; content: string }>;
      hooks: { PreToolUse: Array<{ matcher?: string; command: string }>; PostToolUse: Array<{ matcher?: string; command: string }> };
      mcp_servers: Array<{ name: string; command: string; args: string[]; source: string }>;
    }>(`/api/v1/extensions/overview?workspace_root=${encodeURIComponent(workspaceRoot)}`),
  saveCustomization: (payload: {
    workspace_root: string;
    kind: 'rule' | 'skill' | 'workflow' | 'agent';
    name: string;
    content: string;
  }) =>
    fetchJson<{ ok: boolean; kind: string; name: string; relativePath: string }>(
      '/api/v1/extensions/save',
      { method: 'POST', body: JSON.stringify(payload) }
    ),
  discoverMcpTools: (workspaceRoot: string) =>
    fetchJson<Array<{ server: string; name: string; fullName: string; description: string }>>(
      `/api/v1/extensions/mcp/tools?workspace_root=${encodeURIComponent(workspaceRoot)}`
    ),
  callMcpTool: (payload: {
    workspace_root: string;
    server_name: string;
    tool_name: string;
    arguments: Record<string, unknown>;
  }) =>
    fetchJson<{ ok: boolean; result: unknown }>('/api/v1/extensions/mcp/call', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  listSchedules: (projectId?: string) =>
    fetchJson<
      Array<{
        id: string;
        project_id: string;
        name: string;
        cron_expression: string;
        prompt: string;
        enabled: number;
        last_run_at: string | null;
        created_at: string;
      }>
    >(projectId ? `/api/v1/schedules?project_id=${encodeURIComponent(projectId)}` : '/api/v1/schedules'),
  saveSchedule: (payload: {
    project_id: string;
    name: string;
    cron_expression: string;
    prompt: string;
    schedule_id?: string;
  }) =>
    fetchJson<Record<string, unknown>>('/api/v1/schedules', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  toggleSchedule: (scheduleId: string, enabled: boolean) =>
    fetchJson<Record<string, unknown>>(
      `/api/v1/schedules/${encodeURIComponent(scheduleId)}/toggle?enabled=${enabled}`,
      { method: 'POST' }
    ),
  deleteSchedule: (scheduleId: string) =>
    fetchJson<{ deleted: boolean }>(`/api/v1/schedules/${encodeURIComponent(scheduleId)}`, {
      method: 'DELETE',
    }),
  getPolicy: (scopeId = 'global') =>
    fetchJson<{
      scope_id: string;
      tool_execution_policy: 'always-proceed' | 'request-review' | 'strict' | 'proceed-in-sandbox';
      terminal_sandbox: boolean;
      non_workspace_file_access: 'allow' | 'ask' | 'deny';
      internet_access_policy: 'allow' | 'ask' | 'deny';
      command_allowlist: string[];
      command_denylist: string[];
      browser_allowlist: string[];
      updated_at: string;
    }>(`/api/v1/policies?scope_id=${encodeURIComponent(scopeId)}`),
  savePolicy: (payload: {
    scope_id: string;
    tool_execution_policy: string;
    terminal_sandbox: boolean;
    non_workspace_file_access: string;
    internet_access_policy: string;
    command_allowlist: string[];
    command_denylist: string[];
    browser_allowlist: string[];
  }) =>
    fetchJson<Record<string, unknown>>('/api/v1/policies', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  ideAutocomplete: (payload: {
    file_path: string;
    prefix: string;
    suffix: string;
    provider?: string;
    model?: string;
  }) =>
    fetchJson<{ completion: string; source: string; model: string }>('/api/v1/ide/autocomplete', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  ideInlineCommand: (payload: {
    file_path: string;
    selected_code: string;
    surrounding_context: string;
    instruction: string;
    provider?: string;
    model?: string;
  }) =>
    fetchJson<{ replacement: string; provider: string; model: string }>('/api/v1/ide/inline-command', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  listProvidersV1: () =>
    fetchJson<
      Array<{
        provider: string;
        model: string;
        provider_type: string;
        connected: boolean;
        credential_storage: string;
      }>
    >('/api/v1/providers'),
  openAiStatus: () => fetchOpenAiJson<OpenAIConnectionStatus>('/api/providers/openai/status'),
  openAiHasSessionToken: () => Boolean(activeOpenAIRamToken),
  openAiConnect: async (
    apiKey: string,
    options?: { attemptId?: string; idleTtlSeconds?: number; signal?: AbortSignal }
  ) => {
    const res = await fetchOpenAiJson<OpenAIConnectionStatus & { session_token?: string | null }>(
      '/api/providers/openai/connect',
      {
        method: 'POST',
        signal: options?.signal,
        body: JSON.stringify({
          api_key: apiKey,
          attempt_id: options?.attemptId,
          idle_ttl_seconds: options?.idleTtlSeconds ?? 1800,
        }),
      }
    );
    activeOpenAIRamToken = res.session_token ?? null;
    const { session_token: _ignored, ...sanitized } = res;
    void _ignored;
    return sanitized as OpenAIConnectionStatus;
  },
  openAiCancel: async (attemptId?: string) => {
    activeOpenAIRamToken = null;
    return fetchOpenAiJson<{ disconnected: boolean; status: string }>('/api/providers/openai/cancel', {
      method: 'POST',
      body: JSON.stringify({ attempt_id: attemptId }),
    });
  },
  openAiDisconnect: async () => {
    activeOpenAIRamToken = null;
    return fetchOpenAiJson<{ disconnected: boolean; status: string }>('/api/providers/openai/disconnect', {
      method: 'POST',
    });
  },
  openAiTest: () =>
    fetchOpenAiJson<OpenAIConnectionStatus>('/api/providers/openai/test', {
      method: 'POST',
    }),
  openAiChat: (payload: {
    messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }>;
    system_prompt?: string;
    temperature?: number;
    max_output_tokens?: number;
  }) =>
    fetchOpenAiJson<{
      provider: string;
      model: string;
      content: string;
      input_tokens: number;
      output_tokens: number;
      estimated_cost_usd: number;
    }>('/api/providers/openai/chat', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  openAiStream: async (
    payload: {
      messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }>;
      system_prompt?: string;
      temperature?: number;
      max_output_tokens?: number;
    },
    onEvent: (ev: { type: string; delta?: string; content?: string; message?: string; model?: string }) => void,
    signal?: AbortSignal
  ): Promise<void> => {
    const resp = await fetch(`${DEFAULT_ENGINE_URL}/api/providers/openai/stream`, {
      method: 'POST',
      headers: openAiHeaders(),
      body: JSON.stringify(payload),
      signal,
    });
    if (!resp.ok || !resp.body) {
      let detail = `HTTP ${resp.status}`;
      try {
        const parsed = (await resp.json()) as { detail?: string };
        if (parsed.detail) detail = parsed.detail;
      } catch {
        // ignore
      }
      throw new Error(detail);
    }
    const reader = resp.body.getReader();
    const decoder = new TextDecoder();
    let buf = '';
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buf += decoder.decode(value, { stream: true });
      const blocks = buf.split('\n\n');
      buf = blocks.pop() || '';
      for (const blk of blocks) {
        const ln = blk
          .split('\n')
          .find((l) => l.startsWith('data: '));
        if (!ln) continue;
        try {
          onEvent(JSON.parse(ln.slice(6)));
        } catch {
          // ignore partial frame
        }
      }
    }
  },
};
