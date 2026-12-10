export interface AgentRoleCard {
  id: string;
  name: string;
  phase: string;
  summary: string;
  modulePath: string;
  artifact: string;
}

export interface DomainPackItem {
  id: string;
  name: string;
  focus: string;
  tools: string[];
}

export interface ProviderCard {
  id: string;
  name: string;
  mode: string;
  detail: string;
  badge: string;
}

export const AGENT_ROLES: AgentRoleCard[] = [
  {
    id: 'planner',
    name: 'Planner',
    phase: '01 · Decompose',
    summary: 'Breaks complex repository goals into scoped execution steps with explicit acceptance criteria.',
    modulePath: 'agent-engine/agents/planner',
    artifact: 'task_plan.json',
  },
  {
    id: 'researcher',
    name: 'Researcher',
    phase: '02 · Discover',
    summary: 'Maps symbols, AST dependencies, configuration, and prior memory before edits begin.',
    modulePath: 'agent-engine/agents/researcher',
    artifact: 'context_brief.md',
  },
  {
    id: 'architect',
    name: 'Architect',
    phase: '03 · Design',
    summary: 'Shapes cross-layer contracts across Electron IPC, FastAPI services, and TypeScript schemas.',
    modulePath: 'agent-engine/agents/architect',
    artifact: 'interface_spec.md',
  },
  {
    id: 'developer',
    name: 'Developer',
    phase: '04 · Implement',
    summary: 'Produces reviewable diffs across frontend, backend, and workspace files with approval gates.',
    modulePath: 'agent-engine/agents/developer',
    artifact: 'patch_diff.json',
  },
  {
    id: 'debugger',
    name: 'Debugger',
    phase: '05 · Diagnose',
    summary: 'Attaches to DAP sessions, isolates stack traces, evaluates watch expressions, and traces faults.',
    modulePath: 'agent-engine/agents/debugger',
    artifact: 'root_cause.md',
  },
  {
    id: 'tester',
    name: 'Tester',
    phase: '06 · Exercise',
    summary: 'Runs Vitest and Pytest targets inside the workspace sandbox and captures failing assertions.',
    modulePath: 'agent-engine/agents/tester',
    artifact: 'test_report.json',
  },
  {
    id: 'critic',
    name: 'Critic',
    phase: '07 · Challenge',
    summary: 'Audits diffs for regressions, missing edge cases, security leaks, and rule compliance.',
    modulePath: 'agent-engine/agents/critic',
    artifact: 'review_notes.md',
  },
  {
    id: 'verifier',
    name: 'Verifier',
    phase: '08 · Confirm',
    summary: 'Validates every claim through the Truth Engine command runner before marking work done.',
    modulePath: 'agent-engine/agents/verifier',
    artifact: 'truth_verdict.json',
  },
];

export const DOMAIN_PACKS: DomainPackItem[] = [
  {
    id: 'software',
    name: 'Software',
    focus: 'Full-stack TypeScript, React, Python, LSP diagnostics, and automated test harnesses.',
    tools: ['Monaco LSP', 'Vitest', 'Pytest', 'AST Graph'],
  },
  {
    id: 'ai-ml',
    name: 'AI & ML',
    focus: 'Custom transformer pretraining, SFT, LoRA fine-tuning, and evaluation telemetry in lm-from-scratch.',
    tools: ['PyTorch', 'LoRA SFT', 'Model Eval', 'Dataset Prep'],
  },
  {
    id: 'cybersecurity',
    name: 'Cybersecurity',
    focus: 'Secret redaction, path traversal sandboxing, RBAC policies, and dependency hygiene scans.',
    tools: ['Path Validator', 'Secret Audit', 'RBAC', 'PreToolUse Hooks'],
  },
  {
    id: 'iot',
    name: 'IoT',
    focus: 'Edge device telemetry protocols, MQTT/HTTP bridges, and firmware configuration packs.',
    tools: ['Telemetry Schemas', 'Edge Sync', 'Serial / Shell'],
  },
  {
    id: 'robotics',
    name: 'Robotics',
    focus: 'Kinematics simulation pipelines, control loop verification, and sensor state inspection.',
    tools: ['Control Loops', 'State Traces', 'Simulation'],
  },
  {
    id: 'electronics',
    name: 'Electronics',
    focus: 'Hardware schematics helpers, pinout tables, embedded C/Python workflows, and timing checks.',
    tools: ['Pinout Maps', 'Embedded Build', 'Timing Checks'],
  },
  {
    id: 'cloud-devops',
    name: 'Cloud & DevOps',
    focus: 'Docker Compose multi-service orchestration, database schemas, and monitoring probes.',
    tools: ['docker-compose.yml', 'Postgres SQL', 'Process Explorer'],
  },
];

export const PROVIDERS: ProviderCard[] = [
  {
    id: 'gemini',
    name: 'Google Gemini',
    mode: 'Desktop IPC · @google/genai',
    detail: 'Native streaming agent loop with @file context mentions, rule/hook integration, and MCP stdio tools.',
    badge: 'Primary Cloud',
  },
  {
    id: 'openai',
    name: 'OpenAI GPT-4o mini',
    mode: 'RAM-Only Key Vault',
    detail: 'Ephemeral session credentials stored strictly in memory on backend/forgemind_engine/providers.',
    badge: 'RAM-Only',
  },
  {
    id: 'ollama',
    name: 'Ollama Local',
    mode: 'Offline · 127.0.0.1',
    detail: 'Zero-egress local inference for air-gapped code review, inline completions, and fast iteration.',
    badge: 'Local-First',
  },
  {
    id: 'lm-from-scratch',
    name: 'lm-from-scratch',
    mode: 'Custom GPT / LoRA',
    detail: 'Train, fine-tune, and benchmark custom domain language models directly inside the workspace.',
    badge: 'Self-Hosted ML',
  },
];

export const QUICK_START_STEPS = [
  {
    label: '1 · Clone repository',
    cmd: 'git clone https://github.com/sowmithran-balu/FORGEMIND.git && cd FORGEMIND',
  },
  {
    label: '2 · Start FastAPI intelligence engine',
    cmd: 'npm run engine',
  },
  {
    label: '3 · Launch desktop IDE or localhost',
    cmd: 'npm run dev',
  },
];
