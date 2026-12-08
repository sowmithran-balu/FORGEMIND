import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Download,
  FolderOpen,
  Keyboard,
  Pencil,
  RotateCcw,
  Shield,
  Sliders,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import type { AccentPreset, ForgeSettings, WindowMaterialMode } from '../../types/forgemind';
import type { CommandRegistry } from '../../core/commands/CommandRegistry';
import { eventToKeyCombo, formatShortcutLabel } from '../../core/commands/ShortcutParser';
import { engineClient } from '../../services/engineClient';
import { KeyCap, SectionHeader, SurfaceCard } from '../common/StatusBadges';
import { OpenAIConnectionCard } from '../workbench/OpenAIConnectionCard';

interface SettingsSectionProps {
  workspacePath: string;
  settings: ForgeSettings;
  registry?: CommandRegistry;
  onUpdateSettings: (patch: Partial<ForgeSettings>) => void;
  onResetSettings: () => void;
  onPickFolder: () => void;
}

const KEYBINDINGS = [
  { action: 'Antigravity Inline Command (Refactor / Docs / Generate)', keys: 'Ctrl + I' },
  { action: 'Antigravity Tab (Accept Inline Ghost Completion)', keys: 'Tab' },
  { action: 'Open Command Bar / Quick Open', keys: 'Ctrl + K' },
  { action: 'Save Active Editor Buffer', keys: 'Ctrl + S' },
  { action: 'Close Active Editor Tab', keys: 'Ctrl + W' },
  { action: 'Toggle Project Explorer', keys: 'Ctrl + B' },
  { action: 'Toggle Bottom Terminal', keys: 'Ctrl + `' },
  { action: 'Toggle AI Assistant Panel', keys: 'Ctrl + Shift + A' },
  { action: 'Switch Main Sections (1..9)', keys: 'Ctrl + 1..9' },
];

export const SettingsSection: React.FC<SettingsSectionProps> = ({
  workspacePath,
  settings,
  registry,
  onUpdateSettings,
  onResetSettings,
  onPickFolder,
}) => {
  const [policyScope, setPolicyScope] = useState<string>('global');
  const [toolPolicy, setToolPolicy] = useState<'always-proceed' | 'request-review' | 'strict' | 'proceed-in-sandbox'>('request-review');
  const [terminalSandbox, setTerminalSandbox] = useState<boolean>(true);
  const [nonWorkspaceAccess, setNonWorkspaceAccess] = useState<'allow' | 'ask' | 'deny'>('ask');
  const [internetPolicy, setInternetPolicy] = useState<'allow' | 'ask' | 'deny'>('ask');
  const [cmdAllowlist, setCmdAllowlist] = useState<string>('git, npm, npx, node, python, pytest, pip');
  const [cmdDenylist, setCmdDenylist] = useState<string>('rm -rf, del /s, format');
  const [browserAllowlist, setBrowserAllowlist] = useState<string>('localhost, 127.0.0.1');
  const [policyStatus, setPolicyStatus] = useState<string>('');
  const [shortcutFilter, setShortcutFilter] = useState<string>('');
  const [editingCmdId, setEditingCmdId] = useState<string | null>(null);
  const [draftShortcut, setDraftShortcut] = useState<string>('');
  const [shortcutStatus, setShortcutStatus] = useState<string>('');
  const [importOpen, setImportOpen] = useState<boolean>(false);
  const [importJson, setImportJson] = useState<string>('');
  const [, setRegistryVersion] = useState(0);

  useEffect(() => {
    if (!registry) return;
    return registry.subscribe(() => setRegistryVersion((v) => v + 1));
  }, [registry]);

  useEffect(() => {
    const scope = policyScope === 'project' && workspacePath ? `project:${workspacePath}` : 'global';
    engineClient
      .getPolicy(scope)
      .then((p) => {
        setToolPolicy(p.tool_execution_policy);
        setTerminalSandbox(p.terminal_sandbox);
        setNonWorkspaceAccess(p.non_workspace_file_access);
        setInternetPolicy(p.internet_access_policy);
        setCmdAllowlist((p.command_allowlist || []).join(', '));
        setCmdDenylist((p.command_denylist || []).join(', '));
        setBrowserAllowlist((p.browser_allowlist || []).join(', '));
      })
      .catch(() => {});
  }, [policyScope, workspacePath]);

  const handleSavePolicies = async () => {
    const scope = policyScope === 'project' && workspacePath ? `project:${workspacePath}` : 'global';
    try {
      await engineClient.savePolicy({
        scope_id: scope,
        tool_execution_policy: toolPolicy,
        terminal_sandbox: terminalSandbox,
        non_workspace_file_access: nonWorkspaceAccess,
        internet_access_policy: internetPolicy,
        command_allowlist: cmdAllowlist.split(',').map((s) => s.trim()).filter(Boolean),
        command_denylist: cmdDenylist.split(',').map((s) => s.trim()).filter(Boolean),
        browser_allowlist: browserAllowlist.split(',').map((s) => s.trim()).filter(Boolean),
      });
      setPolicyStatus(`Saved ${policyScope} Antigravity policies.`);
    } catch (err) {
      setPolicyStatus(err instanceof Error ? err.message : 'Failed saving policy');
    }
  };

  return (
    <div className="flex h-full flex-col bg-transparent text-[var(--text-1)]">
      <SectionHeader
        title="Settings"
        subtitle="Persisted appearance, editor preferences, shell runtime, and keyboard-first bindings."
        maturity="live"
        actions={
          <button
            type="button"
            onClick={onResetSettings}
            className="inline-flex items-center gap-1.5 rounded-full border border-[rgba(255,255,255,0.12)] bg-[rgba(255,255,255,0.09)] px-3.5 py-1.5 text-[12px] font-medium text-[var(--text-1)] hover:bg-[rgba(255,255,255,0.14)]"
          >
            <RotateCcw className="h-3.5 w-3.5" strokeWidth={1.7} />
            Reset defaults
          </button>
        }
      />

      <div className="flex-1 overflow-y-auto p-5">
        <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
          <SurfaceCard
            title="Appearance"
            badge={<Sparkles className="h-4 w-4 text-[var(--cobalt-text)]" strokeWidth={1.7} />}
          >
            <div className="space-y-3.5 text-[12.5px]">
              <div className="space-y-2 rounded-[16px] border border-[rgba(255,255,255,0.08)] bg-[rgba(255,255,255,0.055)] p-3.5">
                <div className="flex items-center justify-between">
                  <div>
                    <div className="font-medium text-[var(--text-1)]">Glass intensity</div>
                    <div className="text-[11.5px] text-[var(--text-2)]">Scales backdrop blur and translucency live</div>
                  </div>
                  <span className="rounded-full border border-[rgba(255,255,255,0.12)] bg-[rgba(255,255,255,0.08)] px-2.5 py-0.5 font-mono text-[11px] font-semibold text-[var(--cobalt-text)]">
                    {settings.glassIntensity ?? 100}%
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={100}
                  step={5}
                  aria-label="Glass intensity"
                  value={settings.glassIntensity ?? 100}
                  onChange={(e) => onUpdateSettings({ glassIntensity: Number(e.target.value) })}
                  className="h-1.5 w-full cursor-pointer appearance-none rounded-full bg-[rgba(255,255,255,0.14)] accent-[var(--cobalt)]"
                />
              </div>

              <div className="space-y-2 rounded-[16px] border border-[rgba(255,255,255,0.08)] bg-[rgba(255,255,255,0.055)] p-3.5">
                <div>
                  <div className="font-medium text-[var(--text-1)]">Window material</div>
                  <div className="text-[11.5px] text-[var(--text-2)]">
                    Native Acrylic / Mica / Vibrancy or CSS mesh
                  </div>
                </div>
                <div className="flex flex-wrap gap-1 rounded-full bg-[rgba(255,255,255,0.07)] p-[3px]">
                  {(
                    [
                      { id: 'auto', label: 'Auto' },
                      { id: 'acrylic', label: 'Acrylic' },
                      { id: 'mica', label: 'Mica' },
                      { id: 'css', label: 'CSS only' },
                      { id: 'solid', label: 'Solid' },
                    ] as { id: WindowMaterialMode; label: string }[]
                  ).map((opt) => {
                    const active = (settings.material ?? 'auto') === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => onUpdateSettings({ material: opt.id })}
                        className={`rounded-full px-3 py-1 text-[12px] font-medium transition ${
                          active
                            ? 'bg-[rgba(255,255,255,0.17)] text-[var(--text-1)] shadow-sm'
                            : 'text-[var(--text-2)] hover:text-[var(--text-1)]'
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="flex items-center justify-between rounded-[16px] border border-[rgba(255,255,255,0.08)] bg-[rgba(255,255,255,0.055)] p-3.5">
                <div>
                  <div className="font-medium text-[var(--text-1)]">Reduce motion</div>
                  <div className="text-[11.5px] text-[var(--text-2)]">Disable root mesh drift and panel transitions</div>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={Boolean(settings.reduceMotion)}
                  aria-label="Reduce motion"
                  onClick={() => onUpdateSettings({ reduceMotion: !settings.reduceMotion })}
                  className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition ${
                    settings.reduceMotion
                      ? 'border-[rgba(255,255,255,0.2)] bg-[var(--cobalt)] shadow-[var(--shadow-cobalt-glow)]'
                      : 'border-[rgba(255,255,255,0.14)] bg-[rgba(255,255,255,0.09)]'
                  }`}
                >
                  <span
                    className={`inline-block h-4 w-4 rounded-full bg-white transition-transform ${
                      settings.reduceMotion ? 'translate-x-5' : 'translate-x-1'
                    }`}
                  />
                </button>
              </div>

              <div className="space-y-2 rounded-[16px] border border-[rgba(255,255,255,0.08)] bg-[rgba(255,255,255,0.055)] p-3.5">
                <div>
                  <div className="font-medium text-[var(--text-1)]">Accent preset</div>
                  <div className="text-[11.5px] text-[var(--text-2)]">Cobalt highlight calibration (live)</div>
                </div>
                <div className="flex flex-wrap gap-1 rounded-full bg-[rgba(255,255,255,0.07)] p-[3px]">
                  {(
                    [
                      { id: 'cobalt', label: 'Cobalt' },
                      { id: 'cobalt-bright', label: 'Cobalt bright' },
                      { id: 'cobalt-deep', label: 'Cobalt deep' },
                    ] as { id: AccentPreset; label: string }[]
                  ).map((opt) => {
                    const active = (settings.accentPreset ?? 'cobalt') === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => onUpdateSettings({ accentPreset: opt.id })}
                        className={`rounded-full px-3 py-1 text-[12px] font-medium transition ${
                          active
                            ? 'bg-[var(--cobalt)] text-white shadow-[var(--shadow-cobalt-glow)]'
                            : 'text-[var(--text-2)] hover:text-[var(--text-1)]'
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          </SurfaceCard>

          <SurfaceCard title="Editor & workbench preferences" badge={<Sliders className="h-4 w-4 text-[var(--text-2)]" strokeWidth={1.7} />}>
            <div className="space-y-4 text-[12.5px]">
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="font-medium text-[var(--text-1)]">Active workspace root</div>
                  <div className="truncate font-mono text-[11.5px] text-[var(--text-2)]">{workspacePath}</div>
                </div>
                <button
                  type="button"
                  onClick={onPickFolder}
                  className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-[rgba(255,255,255,0.12)] bg-[rgba(255,255,255,0.09)] px-3 py-1.5 text-[12px] font-medium text-[var(--text-1)] hover:bg-[rgba(255,255,255,0.14)]"
                >
                  <FolderOpen className="h-3.5 w-3.5 text-[var(--cobalt-text)]" strokeWidth={1.7} />
                  Change
                </button>
              </div>

              <div className="flex items-center justify-between border-t border-[rgba(255,255,255,0.08)] pt-3">
                <div>
                  <div className="font-medium text-[var(--text-1)]">Editor font size</div>
                  <div className="text-[11.5px] text-[var(--text-2)]">Monaco font size in pixels</div>
                </div>
                <select
                  value={settings.fontSize}
                  onChange={(e) => onUpdateSettings({ fontSize: Number(e.target.value) })}
                  className="rounded-full border border-[rgba(255,255,255,0.12)] bg-[var(--bg-deep-panel)] px-3 py-1 text-[12px] text-[var(--text-1)] outline-none focus:border-[var(--cobalt)]"
                >
                  {[12, 13, 14, 15, 16, 18].map((sz) => (
                    <option key={sz} value={sz}>
                      {sz}px
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex items-center justify-between border-t border-[rgba(255,255,255,0.08)] pt-3">
                <div>
                  <div className="font-medium text-[var(--text-1)]">Tab size</div>
                  <div className="text-[11.5px] text-[var(--text-2)]">Spaces per indentation level</div>
                </div>
                <select
                  value={settings.tabSize}
                  onChange={(e) => onUpdateSettings({ tabSize: Number(e.target.value) })}
                  className="rounded-full border border-[rgba(255,255,255,0.12)] bg-[var(--bg-deep-panel)] px-3 py-1 text-[12px] text-[var(--text-1)] outline-none focus:border-[var(--cobalt)]"
                >
                  <option value={2}>2 spaces</option>
                  <option value={4}>4 spaces</option>
                </select>
              </div>

              <div className="flex items-center justify-between border-t border-[rgba(255,255,255,0.08)] pt-3">
                <div>
                  <div className="font-medium text-[var(--text-1)]">Monaco minimap</div>
                  <div className="text-[11.5px] text-[var(--text-2)]">Show code overview rail</div>
                </div>
                <input
                  type="checkbox"
                  aria-label="Monaco minimap"
                  checked={settings.minimap}
                  onChange={(e) => onUpdateSettings({ minimap: e.target.checked })}
                  className="h-4 w-4 accent-[var(--cobalt)]"
                />
              </div>

              <div className="flex items-center justify-between border-t border-[rgba(255,255,255,0.08)] pt-3">
                <div>
                  <div className="font-medium text-[var(--text-1)]">Word wrap</div>
                  <div className="text-[11.5px] text-[var(--text-2)]">Wrap long lines in Monaco</div>
                </div>
                <select
                  value={settings.wordWrap}
                  onChange={(e) =>
                    onUpdateSettings({ wordWrap: e.target.value as 'off' | 'on' })
                  }
                  className="rounded-full border border-[rgba(255,255,255,0.12)] bg-[var(--bg-deep-panel)] px-3 py-1 text-[12px] text-[var(--text-1)] outline-none focus:border-[var(--cobalt)]"
                >
                  <option value="off">Off</option>
                  <option value="on">On</option>
                </select>
              </div>

              <div className="flex items-center justify-between border-t border-[rgba(255,255,255,0.08)] pt-3">
                <div>
                  <div className="font-medium text-[var(--text-1)]">Default terminal shell</div>
                  <div className="text-[11.5px] text-[var(--text-2)]">Shell used for new terminal tabs</div>
                </div>
                <select
                  value={settings.terminalShell}
                  onChange={(e) =>
                    onUpdateSettings({ terminalShell: e.target.value as 'powershell' | 'cmd' })
                  }
                  className="rounded-full border border-[rgba(255,255,255,0.12)] bg-[var(--bg-deep-panel)] px-3 py-1 text-[12px] text-[var(--text-1)] outline-none focus:border-[var(--cobalt)]"
                >
                  <option value="powershell">PowerShell</option>
                  <option value="cmd">Command Prompt (cmd)</option>
                </select>
              </div>

              <div className="flex items-center justify-between border-t border-[rgba(255,255,255,0.08)] pt-3">
                <div>
                  <div className="font-medium text-[var(--text-1)]">Auto save</div>
                  <div className="text-[11.5px] text-[var(--text-2)]">Automatically write dirty buffers to disk after delay</div>
                </div>
                <div className="flex items-center gap-2">
                  <input
                    type="number"
                    min={300}
                    max={10000}
                    step={200}
                    aria-label="Auto save delay ms"
                    value={settings.autoSaveDelayMs ?? 1200}
                    onChange={(e) => onUpdateSettings({ autoSaveDelayMs: Number(e.target.value) || 1200 })}
                    className="w-20 rounded-full border border-[rgba(255,255,255,0.12)] bg-[var(--bg-deep-panel)] px-2.5 py-1 text-right font-mono text-[11.5px] text-[var(--text-1)]"
                  />
                  <input
                    type="checkbox"
                    aria-label="Enable auto save"
                    checked={Boolean(settings.autoSave)}
                    onChange={(e) => onUpdateSettings({ autoSave: e.target.checked })}
                    className="h-4 w-4 accent-[var(--cobalt)]"
                  />
                </div>
              </div>
            </div>
          </SurfaceCard>

          <div id="keyboard-shortcuts-card">
            <SurfaceCard title="Keyboard shortcuts" badge={<Keyboard className="h-4 w-4 text-[var(--text-2)]" strokeWidth={1.7} />}>
              {registry ? (
                (() => {
                  const commands = registry.listAll();
                  const conflicts = registry.detectConflicts();
                  const q = shortcutFilter.trim().toLowerCase();
                  const filtered = q
                    ? commands.filter(
                        (c) =>
                          c.title.toLowerCase().includes(q) ||
                          c.id.toLowerCase().includes(q) ||
                          c.category.toLowerCase().includes(q) ||
                          registry.getDisplayShortcut(c.id).toLowerCase().includes(q)
                      )
                    : commands;

                  return (
                    <div className="space-y-2.5 text-[12px]">
                      <div className="flex flex-wrap items-center gap-2">
                        <input
                          value={shortcutFilter}
                          onChange={(e) => setShortcutFilter(e.target.value)}
                          placeholder="Search commands, IDs, or keybindings..."
                          className="min-w-[200px] flex-1 rounded-full border border-[rgba(255,255,255,0.12)] bg-[rgba(255,255,255,0.06)] px-3.5 py-1.5 text-[12px] text-[var(--text-1)] placeholder:text-[var(--text-3)] outline-none focus:border-[var(--cobalt)]"
                        />
                        <button
                          type="button"
                          onClick={() => {
                            const blob = new Blob([registry.exportKeybindingsJson()], {
                              type: 'application/json',
                            });
                            const url = URL.createObjectURL(blob);
                            const a = document.createElement('a');
                            a.href = url;
                            a.download = 'forgemind-keybindings.json';
                            a.click();
                            URL.revokeObjectURL(url);
                            setShortcutStatus('Exported keybindings JSON');
                          }}
                          className="inline-flex items-center gap-1 rounded-full border border-[rgba(255,255,255,0.12)] bg-[rgba(255,255,255,0.09)] px-3 py-1 text-[11.5px] font-medium text-[var(--text-1)] hover:bg-[rgba(255,255,255,0.14)]"
                        >
                          <Download className="h-3 w-3" strokeWidth={1.7} />
                          Export
                        </button>
                        <button
                          type="button"
                          onClick={() => setImportOpen((v) => !v)}
                          className="inline-flex items-center gap-1 rounded-full border border-[rgba(255,255,255,0.12)] bg-[rgba(255,255,255,0.09)] px-3 py-1 text-[11.5px] font-medium text-[var(--text-1)] hover:bg-[rgba(255,255,255,0.14)]"
                        >
                          <Upload className="h-3 w-3" strokeWidth={1.7} />
                          Import
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            registry.resetAllShortcuts();
                            setShortcutStatus('Restored default keybindings');
                          }}
                          className="inline-flex items-center gap-1 rounded-full border border-[rgba(255,255,255,0.12)] bg-[rgba(255,255,255,0.09)] px-3 py-1 text-[11.5px] font-medium text-[var(--text-1)] hover:bg-[rgba(255,255,255,0.14)]"
                        >
                          <RotateCcw className="h-3 w-3" strokeWidth={1.7} />
                          Reset all
                        </button>
                      </div>

                      {importOpen && (
                        <div className="space-y-2 rounded-[14px] border border-[rgba(255,255,255,0.1)] bg-[var(--bg-deep-panel)] p-3">
                          <textarea
                            rows={3}
                            value={importJson}
                            onChange={(e) => setImportJson(e.target.value)}
                            placeholder='Paste JSON mapping, e.g. {"file.save":"Ctrl+Shift+Alt+S"}'
                            className="w-full rounded-[12px] border border-[rgba(255,255,255,0.1)] bg-[rgba(255,255,255,0.05)] p-2.5 font-mono text-[11px] text-[var(--text-1)] outline-none focus:border-[var(--cobalt)]"
                          />
                          <div className="flex justify-end gap-2">
                            <button
                              type="button"
                              onClick={() => setImportOpen(false)}
                              className="rounded-full border border-[rgba(255,255,255,0.12)] bg-[rgba(255,255,255,0.09)] px-3 py-1 text-[11.5px] text-[var(--text-1)]"
                            >
                              Cancel
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                try {
                                  registry.importKeybindingsJson(importJson);
                                  setImportOpen(false);
                                  setImportJson('');
                                  setShortcutStatus('Imported keybindings successfully');
                                } catch (err) {
                                  setShortcutStatus(
                                    err instanceof Error ? err.message : 'Invalid JSON'
                                  );
                                }
                              }}
                              className="rounded-full bg-[var(--cobalt)] px-3 py-1 text-[11.5px] font-semibold text-white shadow-[var(--shadow-cobalt-glow)]"
                            >
                              Apply JSON
                            </button>
                          </div>
                        </div>
                      )}

                      {conflicts.length > 0 && (
                        <div className="flex items-start gap-2 rounded-[14px] border border-[rgba(212,255,36,0.25)] bg-[rgba(212,255,36,0.10)] px-3 py-2 text-[11.5px] text-[var(--lime)]">
                          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" strokeWidth={1.7} />
                          <div>
                            <div className="font-semibold">Shortcut conflicts detected</div>
                            {conflicts.map((cf) => (
                              <div key={cf.shortcut} className="font-mono text-[var(--text-1)]">
                                {cf.shortcut}: {cf.commandIds.join(', ')}
                              </div>
                            ))}
                          </div>
                        </div>
                      )}

                      {shortcutStatus && (
                        <div className="text-[11.5px] text-[var(--cobalt-text)]">{shortcutStatus}</div>
                      )}

                      <div className="max-h-72 space-y-1.5 overflow-y-auto pr-1">
                        {filtered.map((cmd) => {
                          const display = registry.getDisplayShortcut(cmd.id);
                          const isEditing = editingCmdId === cmd.id;
                          return (
                            <div
                              key={cmd.id}
                              className="flex flex-col gap-1.5 rounded-[14px] border border-[rgba(255,255,255,0.08)] bg-[rgba(255,255,255,0.055)] px-3 py-2"
                            >
                              <div className="flex items-center justify-between gap-2">
                                <div className="min-w-0">
                                  <div className="truncate font-medium text-[var(--text-1)]">
                                    {cmd.category}: {cmd.title}
                                  </div>
                                  <div className="truncate font-mono text-[10.5px] text-[var(--text-3)]">
                                    {cmd.id}
                                  </div>
                                </div>
                                <div className="flex shrink-0 items-center gap-1.5">
                                  {display ? <KeyCap>{display}</KeyCap> : <span className="text-[11px] text-[var(--text-3)]">Unbound</span>}
                                  <button
                                    type="button"
                                    title="Edit keybinding"
                                    aria-label={`Edit keybinding for ${cmd.title}`}
                                    onClick={() => {
                                      setEditingCmdId(isEditing ? null : cmd.id);
                                      setDraftShortcut(registry.getRawShortcut(cmd.id) ?? '');
                                    }}
                                    className="rounded-full p-1 text-[var(--text-2)] hover:bg-[rgba(255,255,255,0.1)] hover:text-[var(--text-1)]"
                                  >
                                    <Pencil className="h-3 w-3" strokeWidth={1.7} />
                                  </button>
                                  {display && (
                                    <button
                                      type="button"
                                      title="Remove keybinding"
                                      aria-label={`Remove keybinding for ${cmd.title}`}
                                      onClick={() => {
                                        registry.removeCustomShortcut(cmd.id);
                                        setShortcutStatus(`Unbound ${cmd.id}`);
                                      }}
                                      className="rounded-full p-1 text-[var(--text-2)] hover:bg-[rgba(255,255,255,0.1)] hover:text-[var(--text-1)]"
                                    >
                                      <Trash2 className="h-3 w-3" strokeWidth={1.7} />
                                    </button>
                                  )}
                                </div>
                              </div>

                              {isEditing && (
                                <div className="flex items-center gap-2 border-t border-[rgba(255,255,255,0.08)] pt-2">
                                  <input
                                    autoFocus
                                    value={draftShortcut}
                                    onChange={(e) => setDraftShortcut(e.target.value)}
                                    onKeyDown={(e) => {
                                      if (e.key === 'Escape') {
                                        setEditingCmdId(null);
                                        return;
                                      }
                                      if (e.key === 'Enter') {
                                        e.preventDefault();
                                        registry.setCustomShortcut(cmd.id, draftShortcut);
                                        setEditingCmdId(null);
                                        setShortcutStatus(`Bound ${cmd.id} to ${draftShortcut || 'none'}`);
                                        return;
                                      }
                                      const combo = eventToKeyCombo(e);
                                      if (combo) {
                                        e.preventDefault();
                                        const label = formatShortcutLabel(
                                          [
                                            combo.ctrl ? 'Ctrl' : '',
                                            combo.shift ? 'Shift' : '',
                                            combo.alt ? 'Alt' : '',
                                            combo.meta ? 'Cmd' : '',
                                            combo.key.length === 1 ? combo.key.toUpperCase() : combo.key,
                                          ]
                                            .filter(Boolean)
                                            .join('+'),
                                          false
                                        );
                                        setDraftShortcut((prev) =>
                                          prev && e.shiftKey && prev.split(' ').length === 1 && !prev.includes(label)
                                            ? label
                                            : label
                                        );
                                      }
                                    }}
                                    placeholder="Press keys or type e.g. Ctrl+K Ctrl+U"
                                    className="flex-1 rounded-full border border-[var(--cobalt)] bg-[var(--bg-deep-panel)] px-3 py-1 font-mono text-[11px] text-[var(--text-1)] outline-none"
                                  />
                                  <button
                                    type="button"
                                    onClick={() => {
                                      registry.setCustomShortcut(cmd.id, draftShortcut);
                                      setEditingCmdId(null);
                                      setShortcutStatus(`Bound ${cmd.id} to ${draftShortcut || 'none'}`);
                                    }}
                                    className="rounded-full bg-[var(--cobalt)] px-3 py-1 text-[11px] font-semibold text-white"
                                  >
                                    Save
                                  </button>
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  );
                })()
              ) : (
                <div className="space-y-2">
                  {KEYBINDINGS.map((kb) => (
                    <div
                      key={kb.action}
                      className="flex items-center justify-between rounded-[14px] border border-[rgba(255,255,255,0.08)] bg-[rgba(255,255,255,0.055)] px-3.5 py-2 text-[12px]"
                    >
                      <span className="text-[var(--text-2)]">{kb.action}</span>
                      <KeyCap>{kb.keys}</KeyCap>
                    </div>
                  ))}
                </div>
              )}
            </SurfaceCard>
          </div>

          <SurfaceCard
            title="Cloud AI provider · OpenAI GPT-4o mini"
            badge={<span className="rounded-full bg-[rgba(21,88,201,0.22)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--cobalt-text)]">RAM-only</span>}
          >
            <OpenAIConnectionCard />
          </SurfaceCard>

          <SurfaceCard
            title="Antigravity agent settings & permissions"
            badge={<Shield className="h-4 w-4 text-[var(--cobalt-text)]" strokeWidth={1.7} />}
          >
            <div className="space-y-3 text-[12.5px]">
              <div className="flex items-center justify-between">
                <span className="font-medium text-[var(--text-1)]">Policy scope</span>
                <select
                  value={policyScope}
                  onChange={(e) => setPolicyScope(e.target.value)}
                  className="rounded-full border border-[rgba(255,255,255,0.12)] bg-[var(--bg-deep-panel)] px-3 py-1 text-[12px] text-[var(--text-1)] outline-none focus:border-[var(--cobalt)]"
                >
                  <option value="global">Global default</option>
                  <option value="project">Project override</option>
                </select>
              </div>

              <div className="flex items-center justify-between border-t border-[rgba(255,255,255,0.08)] pt-2.5">
                <div>
                  <div className="font-medium text-[var(--text-1)]">Tool execution policy</div>
                  <div className="text-[11.5px] text-[var(--text-2)]">Controls command &amp; file mutation approval</div>
                </div>
                <select
                  value={toolPolicy}
                  onChange={(e) => setToolPolicy(e.target.value as typeof toolPolicy)}
                  className="rounded-full border border-[rgba(255,255,255,0.12)] bg-[var(--bg-deep-panel)] px-3 py-1 text-[12px] text-[var(--text-1)] outline-none focus:border-[var(--cobalt)]"
                >
                  <option value="always-proceed">Always proceed</option>
                  <option value="request-review">Request review</option>
                  <option value="proceed-in-sandbox">Proceed in sandbox</option>
                  <option value="strict">Strict (always ask)</option>
                </select>
              </div>

              <div className="flex items-center justify-between border-t border-[rgba(255,255,255,0.08)] pt-2.5">
                <div>
                  <div className="font-medium text-[var(--text-1)]">Terminal sandbox mode</div>
                  <div className="text-[11.5px] text-[var(--text-2)]">Isolate workspace commands inside sandbox</div>
                </div>
                <input
                  type="checkbox"
                  aria-label="Terminal sandbox mode"
                  checked={terminalSandbox}
                  onChange={(e) => setTerminalSandbox(e.target.checked)}
                  className="h-4 w-4 accent-[var(--cobalt)]"
                />
              </div>

              <div className="flex items-center justify-between border-t border-[rgba(255,255,255,0.08)] pt-2.5">
                <span className="font-medium text-[var(--text-1)]">Non-workspace file access</span>
                <select
                  value={nonWorkspaceAccess}
                  onChange={(e) => setNonWorkspaceAccess(e.target.value as typeof nonWorkspaceAccess)}
                  className="rounded-full border border-[rgba(255,255,255,0.12)] bg-[var(--bg-deep-panel)] px-3 py-1 text-[12px] text-[var(--text-1)] outline-none focus:border-[var(--cobalt)]"
                >
                  <option value="allow">Allow</option>
                  <option value="ask">Ask</option>
                  <option value="deny">Deny</option>
                </select>
              </div>

              <div className="flex items-center justify-between border-t border-[rgba(255,255,255,0.08)] pt-2.5">
                <span className="font-medium text-[var(--text-1)]">Internet access policy</span>
                <select
                  value={internetPolicy}
                  onChange={(e) => setInternetPolicy(e.target.value as typeof internetPolicy)}
                  className="rounded-full border border-[rgba(255,255,255,0.12)] bg-[var(--bg-deep-panel)] px-3 py-1 text-[12px] text-[var(--text-1)] outline-none focus:border-[var(--cobalt)]"
                >
                  <option value="allow">Allow</option>
                  <option value="ask">Ask</option>
                  <option value="deny">Deny</option>
                </select>
              </div>

              <div className="space-y-1.5 border-t border-[rgba(255,255,255,0.08)] pt-2.5">
                <label className="block font-medium text-[var(--text-1)]">Command allowlist</label>
                <input
                  value={cmdAllowlist}
                  onChange={(e) => setCmdAllowlist(e.target.value)}
                  className="w-full rounded-full border border-[rgba(255,255,255,0.12)] bg-[var(--bg-deep-panel)] px-3.5 py-1.5 font-mono text-[11.5px] text-[var(--text-1)] outline-none focus:border-[var(--cobalt)]"
                />
              </div>

              <div className="space-y-1.5">
                <label className="block font-medium text-[var(--text-1)]">Command denylist</label>
                <input
                  value={cmdDenylist}
                  onChange={(e) => setCmdDenylist(e.target.value)}
                  className="w-full rounded-full border border-[rgba(255,255,255,0.12)] bg-[var(--bg-deep-panel)] px-3.5 py-1.5 font-mono text-[11.5px] text-[var(--text-1)] outline-none focus:border-[var(--cobalt)]"
                />
              </div>

              <div className="space-y-1.5">
                <label className="block font-medium text-[var(--text-1)]">Browser domain allowlist</label>
                <input
                  value={browserAllowlist}
                  onChange={(e) => setBrowserAllowlist(e.target.value)}
                  className="w-full rounded-full border border-[rgba(255,255,255,0.12)] bg-[var(--bg-deep-panel)] px-3.5 py-1.5 font-mono text-[11.5px] text-[var(--text-1)] outline-none focus:border-[var(--cobalt)]"
                />
              </div>

              <div className="flex items-center justify-between pt-1">
                <span className="text-[11.5px] text-[var(--cobalt-text)]">{policyStatus}</span>
                <button
                  type="button"
                  onClick={handleSavePolicies}
                  className="rounded-full bg-[var(--cobalt)] px-4 py-1.5 text-[12px] font-semibold text-white shadow-[var(--shadow-cobalt-glow)] hover:brightness-110"
                >
                  Save agent policy
                </button>
              </div>
            </div>
          </SurfaceCard>
        </div>
      </div>
    </div>
  );
};
