import React, { useEffect, useState } from 'react';
import { Boxes, CheckCircle2, Clock, Download, Package, Play, Plus, RefreshCw, Sparkles, Trash2 } from 'lucide-react';
import { engineClient, type DomainCatalogItem } from '../../services/engineClient';
import { MaturityBadge, SectionHeader, SurfaceCard } from '../common/StatusBadges';

interface BoundedContext {
  id: string;
  name: string;
  ownerModule: string;
  invariants: string;
}

const DECLARED_PACKS_SUMMARY: DomainCatalogItem[] = [
  {
    pack_id: 'software_engineering',
    name: 'Software Engineering',
    version: '1.0.0',
    implemented: true,
    supported_project_types: ['TypeScript', 'Python', 'React', 'Electron'],
    tools_and_sdks: ['vitest', 'pytest', 'tsc', 'vite'],
    permissions: ['workspace:read', 'workspace:write', 'runner:execute'],
    limitations: [],
  },
  {
    pack_id: 'ai_ml',
    name: 'AI / Machine Learning',
    version: '0.1.0',
    implemented: false,
    supported_project_types: ['PyTorch', 'LoRA SFT', 'LangGraph'],
    tools_and_sdks: ['torch', 'peft', 'langgraph', 'pgvector'],
    permissions: ['workspace:read'],
    limitations: ['Requires domain activation'],
  },
  { pack_id: 'cybersecurity', name: 'Cybersecurity', version: '0.1.0', implemented: false, supported_project_types: [], tools_and_sdks: [], permissions: [], limitations: [] },
  { pack_id: 'iot_embedded', name: 'IoT / Embedded Systems', version: '0.1.0', implemented: false, supported_project_types: [], tools_and_sdks: [], permissions: [], limitations: [] },
  { pack_id: 'robotics', name: 'Robotics', version: '0.1.0', implemented: false, supported_project_types: [], tools_and_sdks: [], permissions: [], limitations: [] },
  { pack_id: 'electronics', name: 'Electronics', version: '0.1.0', implemented: false, supported_project_types: [], tools_and_sdks: [], permissions: [], limitations: [] },
  { pack_id: 'cloud_devops', name: 'Cloud / DevOps', version: '0.1.0', implemented: false, supported_project_types: [], tools_and_sdks: [], permissions: [], limitations: [] },
  { pack_id: 'data_engineering', name: 'Data Engineering', version: '0.1.0', implemented: false, supported_project_types: [], tools_and_sdks: [], permissions: [], limitations: [] },
  { pack_id: 'blockchain', name: 'Blockchain', version: '0.1.0', implemented: false, supported_project_types: [], tools_and_sdks: [], permissions: [], limitations: [] },
  { pack_id: 'scientific_computing', name: 'Scientific Computing', version: '0.1.0', implemented: false, supported_project_types: [], tools_and_sdks: [], permissions: [], limitations: [] },
];

type HubTab = 'antigravity' | 'packages' | 'extensions' | 'contexts';

export const DomainHubSection: React.FC<{
  workspacePath: string;
  onRunScript?: (scriptName: string) => void;
  requestedFilter?: { query: string; seq: number } | null;
}> = ({ workspacePath, onRunScript, requestedFilter }) => {
  const storageKey = `forgemind.domains.${workspacePath}`;
  const [activeTab, setActiveTab] = useState<HubTab>('antigravity');
  const [extSearchQuery, setExtSearchQuery] = useState('');

  useEffect(() => {
    if (requestedFilter?.query) {
      setActiveTab('extensions');
      setExtSearchQuery(requestedFilter.query);
    }
  }, [requestedFilter]);
  const [contexts, setContexts] = useState<BoundedContext[]>([]);
  const [catalog, setCatalog] = useState<DomainCatalogItem[] | null>(null);
  const [installedIds, setInstalledIds] = useState<Set<string>>(new Set(['software_engineering']));

  const [packagesData, setPackagesData] = useState<{
    npm_dependencies: Record<string, string>;
    npm_dev_dependencies: Record<string, string>;
    npm_scripts: Record<string, string>;
    python_packages: string[];
    python_manager?: string;
  } | null>(null);
  const [pkgManager, setPkgManager] = useState<'npm' | 'pip'>('npm');
  const [pkgName, setPkgName] = useState('');
  const [pkgDev, setPkgDev] = useState(false);
  const [installingPkg, setInstallingPkg] = useState(false);
  const [installLog, setInstallLog] = useState<string | null>(null);

  const [name, setName] = useState('');
  const [ownerModule, setOwnerModule] = useState('');
  const [invariants, setInvariants] = useState('');

  const [extData, setExtData] = useState<{
    rules: Array<{ name: string; relativePath: string; content: string }>;
    skills: Array<{ name: string; relativePath: string; description: string; scope?: string }>;
    plugins?: Array<{ name: string; dir: string; version: string; description: string; scope: string; relativePath: string; skills: string[] }>;
    workflows: Array<{ name: string; relativePath: string }>;
    custom_agents: Array<{ name: string; relativePath: string }>;
    hooks: { PreToolUse: Array<{ matcher?: string; command: string }>; PostToolUse: Array<{ matcher?: string; command: string }> };
    mcp_servers: Array<{ name: string; command: string; args: string[] }>;
  } | null>(null);
  const [mcpTools, setMcpTools] = useState<Array<{ server: string; name: string; fullName: string; description: string }>>([]);
  const [schedules, setSchedules] = useState<
    Array<{ id: string; name: string; cron_expression: string; prompt: string; enabled: number }>
  >([]);
  const [custKind, setCustKind] = useState<'rule' | 'skill' | 'workflow' | 'agent'>('rule');
  const [custName, setCustName] = useState('');
  const [custBody, setCustBody] = useState('');
  const [schedName, setSchedName] = useState('');
  const [schedCron, setSchedCron] = useState('0 9 * * *');
  const [schedPrompt, setSchedPrompt] = useState('');

  const refreshData = async () => {
    try {
      const [cat, inst, pkgs, ov, scheds] = await Promise.all([
        engineClient.listDomainCatalog().catch(() => null),
        engineClient.listInstalledDomains().catch(() => null),
        engineClient.listPackages(workspacePath).catch(() => null),
        engineClient.getExtensionsOverview(workspacePath).catch(() => null),
        engineClient.listSchedules().catch(() => null),
      ]);
      if (cat) setCatalog(cat);
      if (inst) setInstalledIds(new Set(inst.map((d) => d.pack_id)));
      if (pkgs) setPackagesData(pkgs);
      if (ov) setExtData(ov);
      if (scheds) setSchedules(scheds);
    } catch {
      // keep fallback
    }
  };

  useEffect(() => {
    try {
      const raw = localStorage.getItem(storageKey);
      setContexts(raw ? JSON.parse(raw) : []);
    } catch {
      setContexts([]);
    }
    refreshData();
  }, [storageKey, workspacePath]);

  const persist = (next: BoundedContext[]) => {
    setContexts(next);
    try {
      localStorage.setItem(storageKey, JSON.stringify(next));
    } catch {
      // ignore
    }
  };

  const handleInstallPkg = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pkgName.trim()) return;
    setInstallingPkg(true);
    setInstallLog(null);
    try {
      const res = await engineClient.installPackage({
        workspace_root: workspacePath,
        manager: pkgManager,
        package_name: pkgName.trim(),
        dev: pkgDev,
      });
      setInstallLog(
        res.ok
          ? `Installed ${res.package_name} via ${res.manager} (${res.durationMs}ms)`
          : `Failed (exit ${res.exitCode}): ${res.stderr || res.stdout}`
      );
      if (res.ok) {
        setPkgName('');
        await refreshData();
      }
    } catch (err) {
      setInstallLog(err instanceof Error ? err.message : 'Package installation failed');
    } finally {
      setInstallingPkg(false);
    }
  };

  const handleInstallDomain = async (packId: string) => {
    try {
      await engineClient.installDomain(packId, workspacePath);
      await refreshData();
    } catch (err) {
      setInstallLog(err instanceof Error ? err.message : 'Domain install failed');
    }
  };

  const handleAddContext = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    persist([
      ...contexts,
      {
        id: `${Date.now()}`,
        name: name.trim(),
        ownerModule: ownerModule.trim() || 'src/',
        invariants: invariants.trim() || 'Pending invariant definition',
      },
    ]);
    setName('');
    setOwnerModule('');
    setInvariants('');
  };

  const packsToDisplay = catalog ?? DECLARED_PACKS_SUMMARY;

  return (
    <div className="flex h-full flex-col bg-[#1F1F1F]">
      <SectionHeader
        title="Extensions, Packages & Domain Hub"
        subtitle="Install real npm/Python packages, run project scripts, manage IDE extensions & bounded contexts."
        maturity={packagesData ? 'live' : 'hybrid'}
        actions={
          <button
            type="button"
            onClick={refreshData}
            className="inline-flex items-center gap-1.5 rounded border border-[#2B2B2B] bg-[#202022] px-2.5 py-1 text-xs text-[#CCCCCC] hover:bg-[#2A2D2E]"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Refresh
          </button>
        }
      />

      <div className="flex items-center gap-1 border-b border-[#2B2B2B] bg-[#181818] px-5 pt-2">
        {(
          [
            { id: 'antigravity', label: 'Skills, Rules, MCP & Schedules' },
            { id: 'packages', label: 'Packages & Scripts (npm / pip)' },
            { id: 'extensions', label: `Extensions & Domain Packs (${packsToDisplay.length})` },
            { id: 'contexts', label: `Bounded Contexts (${contexts.length})` },
          ] as Array<{ id: HubTab; label: string }>
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setActiveTab(tab.id)}
            className={`border-b-2 px-3 py-2 text-xs font-medium ${
              activeTab === tab.id
                ? 'border-[#0078D4] text-white'
                : 'border-transparent text-[#868686] hover:text-[#CCCCCC]'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      <div className="flex-1 space-y-4 overflow-y-auto p-5">
        {installLog && (
          <div className="rounded border border-[#2B2B2B] bg-[#181818] px-3 py-2 font-mono text-xs text-[#CCCCCC]">
            {installLog}
          </div>
        )}

        {activeTab === 'extensions' && (
          <SurfaceCard title="Extensions & Debug Adapters" badge={<Package className="h-4 w-4 text-[#4EC9B0]" />}>
            <input
              type="text"
              value={extSearchQuery}
              onChange={(e) => setExtSearchQuery(e.target.value)}
              placeholder="Search extensions & debuggers (e.g. @category:debuggers)..."
              className="mb-3 w-full rounded border border-[#32343A] bg-[#18181A] px-3 py-1.5 text-xs text-white outline-none focus:border-[#0078D4]"
            />
            <div className="grid gap-2 sm:grid-cols-2">
              {[
                { id: 'ms-vscode.node-debug2', name: 'Node.js Inspector (Built-in)', category: 'debuggers', desc: 'Step debugging, breakpoints, call stack & watch evaluation over Chrome/Node Inspector DAP.' },
                { id: 'ms-python.debugpy', name: 'Python Debug Adapter (debugpy)', category: 'debuggers', desc: 'Debug Python scripts via debugpy or fallback execution.' },
                { id: 'ms-vscode.js-debug', name: 'Chrome / Edge Target Debug Adapter', category: 'debuggers', desc: 'Attach or launch browser debug configurations against localhost.' },
              ]
                .filter((item) => {
                  const q = extSearchQuery.trim().toLowerCase();
                  if (!q) return true;
                  if (q === '@category:debuggers') return item.category === 'debuggers';
                  return `${item.name} ${item.desc} ${item.id}`.toLowerCase().includes(q);
                })
                .map((item) => (
                  <div key={item.id} className="rounded border border-[#2B2B2B] bg-[#18181B] p-2.5 text-xs">
                    <div className="font-medium text-white">{item.name}</div>
                    <div className="mt-0.5 font-mono text-[10.5px] text-[#9CDCFE]">{item.id}</div>
                    <div className="mt-1 text-[11px] text-[#9CA3AF]">{item.desc}</div>
                  </div>
                ))}
            </div>
          </SurfaceCard>
        )}

        {activeTab === 'antigravity' && (
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <SurfaceCard title="Create Antigravity Customization (.agents/)" badge={<Sparkles className="h-4 w-4 text-[#3794FF]" />}>
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  if (!custName.trim() || !custBody.trim()) return;
                  try {
                    const res = await engineClient.saveCustomization({
                      workspace_root: workspacePath,
                      kind: custKind,
                      name: custName.trim(),
                      content: custBody,
                    });
                    setInstallLog(`Saved ${res.kind}: ${res.relativePath}`);
                    setCustName('');
                    setCustBody('');
                    await refreshData();
                  } catch (err) {
                    setInstallLog(err instanceof Error ? err.message : 'Save failed');
                  }
                }}
                className="space-y-2.5 text-xs"
              >
                <div className="flex gap-2">
                  <select
                    value={custKind}
                    onChange={(e) => setCustKind(e.target.value as typeof custKind)}
                    className="rounded border border-[#2B2B2B] bg-[#141416] px-2 py-1.5 text-[#CCCCCC]"
                  >
                    <option value="rule">Rule (.agents/rules)</option>
                    <option value="skill">Skill (.agents/skills)</option>
                    <option value="workflow">Workflow (.agents/workflows)</option>
                    <option value="agent">Subagent (.agents/agents)</option>
                  </select>
                  <input
                    value={custName}
                    onChange={(e) => setCustName(e.target.value)}
                    placeholder="Name (e.g. code-style)"
                    className="flex-1 rounded border border-[#2B2B2B] bg-[#141416] px-2.5 py-1.5 text-[#CCCCCC]"
                  />
                </div>
                <textarea
                  rows={3}
                  value={custBody}
                  onChange={(e) => setCustBody(e.target.value)}
                  placeholder="Markdown instructions / SKILL.md / workflow steps..."
                  className="w-full rounded border border-[#2B2B2B] bg-[#141416] p-2 font-mono text-[11px] text-[#CCCCCC]"
                />
                <button
                  type="submit"
                  className="rounded bg-[#0078D4] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#1084DD]"
                >
                  Save Customization
                </button>
              </form>

              <div className="mt-4 space-y-1.5 border-t border-[#2B2B2B] pt-3 text-xs">
                <div className="text-[11px] font-medium text-[#868686]">
                  Discovered: {extData?.plugins?.length ?? 0} plugins · {extData?.rules.length ?? 0} rules · {extData?.skills.length ?? 0} skills · {extData?.workflows.length ?? 0} workflows · {extData?.custom_agents.length ?? 0} subagents
                </div>
                {(extData?.plugins || []).map((pl) => (
                  <div key={`${pl.scope}-${pl.dir}`} className="rounded border border-[#2B2B2B] bg-[#141416] px-2 py-1 text-[11px] text-purple-300">
                    <span className="font-mono font-medium">Plugin: {pl.name}</span> v{pl.version} ({pl.scope}) — <span className="text-[#8A8F98]">{pl.skills.length} skill(s)</span>
                  </div>
                ))}
                {(extData?.rules || []).map((r) => (
                  <div key={r.relativePath} className="rounded border border-[#2B2B2B] bg-[#141416] px-2 py-1 font-mono text-[11px] text-amber-200">
                    Rule: {r.name} ({r.relativePath})
                  </div>
                ))}
                {(extData?.workflows || []).map((w) => (
                  <div key={w.relativePath} className="rounded border border-[#2B2B2B] bg-[#141416] px-2 py-1 font-mono text-[11px] text-sky-300">
                    /{w.name} ({w.relativePath})
                  </div>
                ))}
                {(extData?.skills || []).slice(0, 8).map((s) => (
                  <div key={s.relativePath} className="rounded border border-[#2B2B2B] bg-[#141416] px-2 py-1 text-[11px] text-emerald-300">
                    <span className="font-mono">{s.name}</span> — <span className="text-[#8A8F98]">{s.description.slice(0, 70)}</span>
                  </div>
                ))}
              </div>
            </SurfaceCard>

            <div className="space-y-4">
              <SurfaceCard title="MCP Servers & Lifecycle Hooks" badge={<Boxes className="h-4 w-4 text-[#868686]" />}>
                <div className="space-y-2 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="text-[#9CA3AF]">
                      MCP Servers: {extData?.mcp_servers.length ?? 0} | PreToolUse Hooks: {extData?.hooks?.PreToolUse?.length ?? 0}
                    </span>
                    <button
                      type="button"
                      onClick={async () => {
                        const tools = await engineClient.discoverMcpTools(workspacePath).catch(() => []);
                        setMcpTools(tools);
                      }}
                      className="rounded border border-[#2B2B2B] bg-[#202022] px-2.5 py-1 text-[11px] text-[#CCCCCC] hover:bg-[#2A2D2E]"
                    >
                      Discover MCP Tools
                    </button>
                  </div>
                  {mcpTools.map((t) => (
                    <div key={t.fullName} className="flex items-center justify-between rounded border border-[#2B2B2B] bg-[#141416] px-2.5 py-1.5 text-[11px]">
                      <div>
                        <span className="font-mono text-[#3794FF]">{t.fullName}</span>
                        <span className="ml-2 text-[#868686]">{t.description}</span>
                      </div>
                      <button
                        type="button"
                        onClick={async () => {
                          const res = await engineClient.callMcpTool({
                            workspace_root: workspacePath,
                            server_name: t.server,
                            tool_name: t.name,
                            arguments: {},
                          });
                          setInstallLog(`MCP ${t.fullName}: ${JSON.stringify(res)}`);
                        }}
                        className="text-emerald-300 hover:underline"
                      >
                        Run
                      </button>
                    </div>
                  ))}
                </div>
              </SurfaceCard>

              <SurfaceCard title="Scheduled Automations (Cron & Timers)" badge={<Clock className="h-4 w-4 text-[#3794FF]" />}>
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    if (!schedName.trim() || !schedPrompt.trim()) return;
                    await engineClient.saveSchedule({
                      project_id: 'forgemind',
                      name: schedName.trim(),
                      cron_expression: schedCron.trim() || '0 9 * * *',
                      prompt: schedPrompt.trim(),
                    });
                    setSchedName('');
                    setSchedPrompt('');
                    await refreshData();
                  }}
                  className="space-y-2 text-xs"
                >
                  <div className="flex gap-2">
                    <input
                      value={schedName}
                      onChange={(e) => setSchedName(e.target.value)}
                      placeholder="Task name"
                      className="flex-1 rounded border border-[#2B2B2B] bg-[#141416] px-2 py-1 text-[#CCCCCC]"
                    />
                    <input
                      value={schedCron}
                      onChange={(e) => setSchedCron(e.target.value)}
                      placeholder="*/30 * * * *"
                      className="w-32 rounded border border-[#2B2B2B] bg-[#141416] px-2 py-1 font-mono text-[#CCCCCC]"
                    />
                  </div>
                  <div className="flex gap-2">
                    <input
                      value={schedPrompt}
                      onChange={(e) => setSchedPrompt(e.target.value)}
                      placeholder="Prompt to execute on schedule..."
                      className="flex-1 rounded border border-[#2B2B2B] bg-[#141416] px-2 py-1 text-[#CCCCCC]"
                    />
                    <button
                      type="submit"
                      className="rounded bg-[#0078D4] px-3 py-1 text-xs font-medium text-white"
                    >
                      Schedule
                    </button>
                  </div>
                </form>

                <div className="mt-3 space-y-1.5 text-xs">
                  {schedules.map((s) => (
                    <div key={s.id} className="flex items-center justify-between rounded border border-[#2B2B2B] bg-[#141416] px-2.5 py-1.5">
                      <div>
                        <div className="font-medium text-[#E5E5E5]">
                          {s.name} <span className="ml-1 font-mono text-[10px] text-[#3794FF]">{s.cron_expression}</span>
                        </div>
                        <div className="text-[11px] text-[#868686]">{s.prompt}</div>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={async () => {
                            await engineClient.toggleSchedule(s.id, !s.enabled);
                            await refreshData();
                          }}
                          className={`text-[11px] ${s.enabled ? 'text-emerald-300' : 'text-[#868686]'}`}
                        >
                          {s.enabled ? 'Enabled' : 'Paused'}
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            await engineClient.deleteSchedule(s.id);
                            await refreshData();
                          }}
                          className="text-rose-400 hover:underline"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </SurfaceCard>
            </div>
          </div>
        )}

        {activeTab === 'packages' && (
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
            <SurfaceCard
              title="Install Package / Extension Runtime"
              badge={<Download className="h-4 w-4 text-[#3794FF]" />}
            >
              <form onSubmit={handleInstallPkg} className="space-y-3 text-xs">
                <div>
                  <label className="mb-1 block text-[11px] text-[#868686]">Package Manager</label>
                  <select
                    value={pkgManager}
                    onChange={(e) => setPkgManager(e.target.value as 'npm' | 'pip')}
                    className="w-full rounded border border-[#2B2B2B] bg-[#141416] px-2.5 py-1.5 text-[#CCCCCC] outline-none"
                  >
                    <option value="npm">Node.js (npm install)</option>
                    <option value="pip">Python ({packagesData?.python_manager ?? 'venv-pip'})</option>
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-[11px] text-[#868686]">Package Name</label>
                  <input
                    value={pkgName}
                    onChange={(e) => setPkgName(e.target.value)}
                    placeholder={pkgManager === 'npm' ? 'e.g., tsx or zod' : 'e.g., requests or ruff'}
                    className="w-full rounded border border-[#2B2B2B] bg-[#141416] px-2.5 py-1.5 text-[#CCCCCC] outline-none focus:border-[#0078D4]"
                  />
                </div>
                {pkgManager === 'npm' && (
                  <label className="flex items-center gap-2 text-[11px] text-[#868686]">
                    <input
                      type="checkbox"
                      checked={pkgDev}
                      onChange={(e) => setPkgDev(e.target.checked)}
                    />
                    Install as devDependency (--save-dev)
                  </label>
                )}
                <button
                  type="submit"
                  disabled={installingPkg || !pkgName.trim()}
                  className="inline-flex items-center gap-1.5 rounded bg-[#0078D4] px-3 py-1.5 font-medium text-white hover:bg-[#1084DD] disabled:opacity-40"
                >
                  <Download className="h-3.5 w-3.5" />
                  {installingPkg ? 'Installing...' : `Install via ${pkgManager}`}
                </button>
              </form>
            </SurfaceCard>

            <div className="space-y-4 lg:col-span-2">
              <SurfaceCard
                title="Executable Project Scripts (package.json)"
                badge={<Play className="h-4 w-4 text-[#89D185]" />}
              >
                {!packagesData || Object.keys(packagesData.npm_scripts).length === 0 ? (
                  <div className="text-xs text-[#6E7681]">
                    Start Python Engine to inspect and run workspace package.json scripts.
                  </div>
                ) : (
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    {Object.entries(packagesData.npm_scripts).map(([scriptName, cmd]) => (
                      <div
                        key={scriptName}
                        className="flex items-center justify-between gap-2 rounded border border-[#2B2B2B] bg-[#141416] px-3 py-2 text-xs"
                      >
                        <div className="min-w-0">
                          <div className="font-mono font-medium text-[#E5E5E5]">{scriptName}</div>
                          <div className="truncate font-mono text-[10.5px] text-[#868686]">{cmd}</div>
                        </div>
                        {onRunScript && (
                          <button
                            type="button"
                            onClick={() => onRunScript(scriptName)}
                            className="inline-flex shrink-0 items-center gap-1 rounded border border-[#2B2B2B] bg-[#202022] px-2 py-1 text-[11px] text-[#89D185] hover:bg-[#2A2D2E]"
                          >
                            <Play className="h-3 w-3 fill-current" />
                            Run
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </SurfaceCard>

              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <SurfaceCard
                  title={`Node Dependencies (${Object.keys(packagesData?.npm_dependencies ?? {}).length})`}
                  badge={<Package className="h-4 w-4 text-[#3794FF]" />}
                >
                  <div className="flex max-h-48 flex-wrap gap-1.5 overflow-y-auto">
                    {Object.entries(packagesData?.npm_dependencies ?? {}).map(([dep, ver]) => (
                      <span
                        key={dep}
                        className="rounded border border-[#2B2B2B] bg-[#141416] px-2 py-0.5 font-mono text-[10.5px] text-[#CCCCCC]"
                      >
                        {dep} <span className="text-[#6E7681]">{ver}</span>
                      </span>
                    ))}
                    {Object.entries(packagesData?.npm_dev_dependencies ?? {}).map(([dep, ver]) => (
                      <span
                        key={dep}
                        className="rounded border border-[#2B2B2B] bg-[#141416] px-2 py-0.5 font-mono text-[10.5px] text-[#868686]"
                      >
                        {dep} (dev) {ver}
                      </span>
                    ))}
                  </div>
                </SurfaceCard>

                <SurfaceCard
                  title={`Python Packages (${packagesData?.python_packages.length ?? 0}) · ${packagesData?.python_manager ?? 'venv-pip'}`}
                  badge={<Package className="h-4 w-4 text-[#FFD43B]" />}
                >
                  <div className="flex max-h-48 flex-wrap gap-1.5 overflow-y-auto">
                    {(packagesData?.python_packages ?? []).map((p) => (
                      <span
                        key={p}
                        className="rounded border border-[#2B2B2B] bg-[#141416] px-2 py-0.5 font-mono text-[10.5px] text-[#CCCCCC]"
                      >
                        {p}
                      </span>
                    ))}
                  </div>
                </SurfaceCard>
              </div>
            </div>
          </div>
        )}

        {activeTab === 'extensions' && (
          <SurfaceCard title="Engineering Domain Packs & IDE Extensions" badge={<MaturityBadge level="hybrid" compact />}>
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
              {packsToDisplay.map((p) => {
                const isInstalled = installedIds.has(p.pack_id) || p.implemented;
                return (
                  <div
                    key={p.pack_id}
                    className="flex flex-col justify-between rounded border border-[#2B2B2B] bg-[#141416] p-3 text-xs"
                  >
                    <div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-medium text-[#E5E5E5]">{p.name}</span>
                        <span className="font-mono text-[10px] text-[#868686]">v{p.version}</span>
                      </div>
                      <div className="mt-1 text-[11px] text-[#868686]">
                        {p.tools_and_sdks.length
                          ? `SDKs: ${p.tools_and_sdks.join(', ')}`
                          : 'Domain template manifest'}
                      </div>
                    </div>
                    <div className="mt-3 flex items-center justify-between">
                      {isInstalled ? (
                        <span className="inline-flex items-center gap-1 text-[11px] text-[#89D185]">
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          Active
                        </span>
                      ) : (
                        <span className="text-[11px] text-[#6E7681]">Available</span>
                      )}
                      {!isInstalled && (
                        <button
                          type="button"
                          onClick={() => handleInstallDomain(p.pack_id)}
                          className="rounded bg-[#0078D4] px-2.5 py-1 text-[11px] text-white hover:bg-[#1084DD]"
                        >
                          Install
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </SurfaceCard>
        )}

        {activeTab === 'contexts' && (
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
            <SurfaceCard title="Define Bounded Context" badge={<MaturityBadge level="live" compact />}>
              <form onSubmit={handleAddContext} className="space-y-3">
                <div>
                  <label className="mb-1 block text-[11px] text-[#868686]">Context Name</label>
                  <input
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="e.g., Workspace IPC"
                    className="w-full rounded border border-[#2B2B2B] bg-[#141416] px-2.5 py-1.5 text-xs text-[#E5E5E5] outline-none focus:border-[#0078D4]"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] text-[#868686]">Module Path</label>
                  <input
                    value={ownerModule}
                    onChange={(e) => setOwnerModule(e.target.value)}
                    placeholder="e.g., electron/workspaceService.cjs"
                    className="w-full rounded border border-[#2B2B2B] bg-[#141416] px-2.5 py-1.5 text-xs text-[#E5E5E5] outline-none focus:border-[#0078D4]"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] text-[#868686]">Core Invariants</label>
                  <textarea
                    rows={3}
                    value={invariants}
                    onChange={(e) => setInvariants(e.target.value)}
                    placeholder="e.g., All file paths must remain strictly inside workspaceRoot"
                    className="w-full resize-none rounded border border-[#2B2B2B] bg-[#141416] p-2.5 text-xs text-[#E5E5E5] outline-none focus:border-[#0078D4]"
                  />
                </div>
                <button
                  type="submit"
                  className="inline-flex items-center gap-1.5 rounded bg-[#0078D4] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#1084DD]"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Register Context
                </button>
              </form>
            </SurfaceCard>

            <div className="space-y-4 lg:col-span-2">
              <SurfaceCard
                title={`Registered Bounded Contexts (${contexts.length})`}
                badge={<Boxes className="h-4 w-4 text-[#868686]" />}
              >
                {contexts.length === 0 ? (
                  <div className="py-6 text-center text-xs text-[#6E7681]">
                    No bounded contexts registered yet.
                  </div>
                ) : (
                  <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                    {contexts.map((ctx) => (
                      <div
                        key={ctx.id}
                        className="rounded border border-[#2B2B2B] bg-[#141416] p-3"
                      >
                        <div className="flex items-start justify-between">
                          <div>
                            <div className="text-xs font-semibold text-[#E5E5E5]">{ctx.name}</div>
                            <div className="mt-0.5 font-mono text-[10px] text-[#3794FF]">
                              {ctx.ownerModule}
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => persist(contexts.filter((c) => c.id !== ctx.id))}
                            className="rounded p-1 text-[#868686] hover:text-rose-400"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                        <p className="mt-2 text-[11px] text-[#CCCCCC]">{ctx.invariants}</p>
                      </div>
                    ))}
                  </div>
                )}
              </SurfaceCard>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
