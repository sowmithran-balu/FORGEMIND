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
  Trash2,
  Upload,
} from 'lucide-react';
import type { ForgeSettings } from '../../types/forgemind';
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
  onReplayIntro?: (full?: boolean) => void;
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
  onReplayIntro,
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
    <div className="flex h-full flex-col bg-[#1F1F1F]">
      <SectionHeader
        title="Settings"
        subtitle="Persisted editor preferences, shell runtime, and keyboard-first bindings."
        maturity="live"
        actions={
          <button
            type="button"
            onClick={onResetSettings}
            className="inline-flex items-center gap-1.5 rounded border border-[#2B2B2B] bg-[#202022] px-3 py-1.5 text-xs text-[#CCCCCC] hover:bg-[#2A2D2E]"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Reset Defaults
          </button>
        }
      />

      <div className="flex-1 overflow-y-auto p-5">
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <SurfaceCard title="Editor & Workbench Preferences" badge={<Sliders className="h-4 w-4 text-[#868686]" />}>
            <div className="space-y-4 text-xs">
              <div className="flex items-center justify-between">
                <div>
                  <div className="font-medium text-[#E5E5E5]">Active Workspace Root</div>
                  <div className="font-mono text-[11px] text-[#868686]">{workspacePath}</div>
                </div>
                <button
                  type="button"
                  onClick={onPickFolder}
                  className="inline-flex items-center gap-1.5 rounded border border-[#2B2B2B] bg-[#202022] px-2.5 py-1.5 text-xs text-[#CCCCCC] hover:bg-[#2A2D2E]"
                >
                  <FolderOpen className="h-3.5 w-3.5 text-[#3794FF]" />
                  Change
                </button>
              </div>

              <div className="flex items-center justify-between border-t border-[#2B2B2B] pt-3">
                <div>
                  <div className="font-medium text-[#E5E5E5]">Editor Font Size</div>
                  <div className="text-[11px] text-[#868686]">Monaco font size in pixels</div>
                </div>
                <select
                  value={settings.fontSize}
                  onChange={(e) => onUpdateSettings({ fontSize: Number(e.target.value) })}
                  className="rounded border border-[#2B2B2B] bg-[#141416] px-2.5 py-1 text-[#CCCCCC]"
                >
                  {[12, 13, 14, 15, 16, 18].map((sz) => (
                    <option key={sz} value={sz}>
                      {sz}px
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex items-center justify-between border-t border-[#2B2B2B] pt-3">
                <div>
                  <div className="font-medium text-[#E5E5E5]">Tab Size</div>
                  <div className="text-[11px] text-[#868686]">Spaces per indentation level</div>
                </div>
                <select
                  value={settings.tabSize}
                  onChange={(e) => onUpdateSettings({ tabSize: Number(e.target.value) })}
                  className="rounded border border-[#2B2B2B] bg-[#141416] px-2.5 py-1 text-[#CCCCCC]"
                >
                  <option value={2}>2 spaces</option>
                  <option value={4}>4 spaces</option>
                </select>
              </div>

              <div className="flex items-center justify-between border-t border-[#2B2B2B] pt-3">
                <div>
                  <div className="font-medium text-[#E5E5E5]">Monaco Minimap</div>
                  <div className="text-[11px] text-[#868686]">Show code overview rail</div>
                </div>
                <input
                  type="checkbox"
                  checked={settings.minimap}
                  onChange={(e) => onUpdateSettings({ minimap: e.target.checked })}
                  className="h-4 w-4 accent-[#0078D4]"
                />
              </div>

              <div className="flex items-center justify-between border-t border-[#2B2B2B] pt-3">
                <div>
                  <div className="font-medium text-[#E5E5E5]">Word Wrap</div>
                  <div className="text-[11px] text-[#868686]">Wrap long lines in Monaco</div>
                </div>
                <select
                  value={settings.wordWrap}
                  onChange={(e) =>
                    onUpdateSettings({ wordWrap: e.target.value as 'off' | 'on' })
                  }
                  className="rounded border border-[#2B2B2B] bg-[#141416] px-2.5 py-1 text-[#CCCCCC]"
                >
                  <option value="off">Off</option>
                  <option value="on">On</option>
                </select>
              </div>

              <div className="flex items-center justify-between border-t border-[#2B2B2B] pt-3">
                <div>
                  <div className="font-medium text-[#E5E5E5]">Default Terminal Shell</div>
                  <div className="text-[11px] text-[#868686]">Shell used for new terminal tabs</div>
                </div>
                <select
                  value={settings.terminalShell}
                  onChange={(e) =>
                    onUpdateSettings({ terminalShell: e.target.value as 'powershell' | 'cmd' })
                  }
                  className="rounded border border-[#2B2B2B] bg-[#141416] px-2.5 py-1 text-[#CCCCCC]"
                >
                  <option value="powershell">PowerShell</option>
                  <option value="cmd">Command Prompt (cmd)</option>
                </select>
              </div>

              <div className="flex items-center justify-between border-t border-[#2B2B2B] pt-3">
                <div>
                  <div className="font-medium text-[#E5E5E5]">Auto Save</div>
                  <div className="text-[11px] text-[#868686]">Automatically write dirty buffers to disk after delay</div>
                </div>
                <div className="flex items-center gap-2">
                  <input
                    type="number"
                    min={300}
                    max={10000}
                    step={200}
                    aria-label="Auto Save Delay ms"
                    value={settings.autoSaveDelayMs ?? 1200}
                    onChange={(e) => onUpdateSettings({ autoSaveDelayMs: Number(e.target.value) || 1200 })}
                    className="w-20 rounded border border-[#2B2B2B] bg-[#141416] px-2 py-1 text-right font-mono text-[11px] text-[#CCCCCC]"
                  />
                  <input
                    type="checkbox"
                    aria-label="Enable Auto Save"
                    checked={Boolean(settings.autoSave)}
                    onChange={(e) => onUpdateSettings({ autoSave: e.target.checked })}
                    className="h-4 w-4 accent-[#0078D4]"
                  />
                </div>
              </div>

              {onReplayIntro && (
                <div className="flex items-center justify-between border-t border-[#2B2B2B] pt-3">
                  <div>
                    <div className="font-medium text-[#E5E5E5]">Startup Animation</div>
                    <div className="text-[11px] text-[#868686]">Replay the 1-minute ForgeX MultiAgent Keynote startup sequence</div>
                  </div>
                  <button
                    type="button"
                    onClick={(e) => onReplayIntro(e.shiftKey)}
                    title="Replay short intro (Shift+Click for full 60s intro)"
                    className="rounded border border-[#2B2B2B] bg-[#141416] px-2.5 py-1 text-[11px] text-[#CCCCCC] hover:bg-[#1E1E22]"
                  >
                    Replay Intro
                  </button>
                </div>
              )}
            </div>
          </SurfaceCard>

          <div id="keyboard-shortcuts-card">
            <SurfaceCard title="Keyboard Shortcuts Customizer" badge={<Keyboard className="h-4 w-4 text-[#868686]" />}>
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
                    <div className="space-y-2.5 text-xs">
                      <div className="flex flex-wrap items-center gap-2">
                        <input
                          value={shortcutFilter}
                          onChange={(e) => setShortcutFilter(e.target.value)}
                          placeholder="Search commands, IDs, or keybindings..."
                          className="min-w-[200px] flex-1 rounded border border-[#2B2B2B] bg-[#141416] px-2.5 py-1.5 text-xs text-[#E5E5E5] outline-none focus:border-[#0078D4]"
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
                          className="inline-flex items-center gap-1 rounded border border-[#2B2B2B] bg-[#1C1D22] px-2 py-1 text-[11px] text-[#CCCCCC] hover:bg-[#2A2D34]"
                        >
                          <Download className="h-3 w-3" />
                          Export
                        </button>
                        <button
                          type="button"
                          onClick={() => setImportOpen((v) => !v)}
                          className="inline-flex items-center gap-1 rounded border border-[#2B2B2B] bg-[#1C1D22] px-2 py-1 text-[11px] text-[#CCCCCC] hover:bg-[#2A2D34]"
                        >
                          <Upload className="h-3 w-3" />
                          Import
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            registry.resetAllShortcuts();
                            setShortcutStatus('Restored default keybindings');
                          }}
                          className="inline-flex items-center gap-1 rounded border border-[#2B2B2B] bg-[#1C1D22] px-2 py-1 text-[11px] text-[#CCCCCC] hover:bg-[#2A2D34]"
                        >
                          <RotateCcw className="h-3 w-3" />
                          Reset All
                        </button>
                      </div>

                      {importOpen && (
                        <div className="space-y-1.5 rounded border border-[#2B2B2B] bg-[#141416] p-2">
                          <textarea
                            rows={3}
                            value={importJson}
                            onChange={(e) => setImportJson(e.target.value)}
                            placeholder='Paste JSON mapping, e.g. {"file.save":"Ctrl+Shift+Alt+S"}'
                            className="w-full rounded border border-[#2B2B2B] bg-[#0E0F12] p-2 font-mono text-[11px] text-[#E5E5E5] outline-none"
                          />
                          <div className="flex justify-end gap-2">
                            <button
                              type="button"
                              onClick={() => setImportOpen(false)}
                              className="rounded border border-[#2B2B2B] px-2 py-1 text-[11px]"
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
                              className="rounded bg-[#0078D4] px-2 py-1 text-[11px] text-white"
                            >
                              Apply JSON
                            </button>
                          </div>
                        </div>
                      )}

                      {conflicts.length > 0 && (
                        <div className="flex items-start gap-2 rounded border border-amber-500/40 bg-amber-950/30 px-2.5 py-2 text-[11px] text-amber-200">
                          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                          <div>
                            <div className="font-medium">Shortcut Conflicts Detected</div>
                            {conflicts.map((cf) => (
                              <div key={cf.shortcut} className="font-mono">
                                {cf.shortcut}: {cf.commandIds.join(', ')}
                              </div>
                            ))}
                          </div>
                        </div>
                      )}

                      {shortcutStatus && (
                        <div className="text-[11px] text-emerald-300">{shortcutStatus}</div>
                      )}

                      <div className="max-h-72 space-y-1 overflow-y-auto pr-1">
                        {filtered.map((cmd) => {
                          const display = registry.getDisplayShortcut(cmd.id);
                          const isEditing = editingCmdId === cmd.id;
                          return (
                            <div
                              key={cmd.id}
                              className="flex flex-col gap-1.5 rounded border border-[#2B2B2B] bg-[#141416] px-2.5 py-1.5"
                            >
                              <div className="flex items-center justify-between gap-2">
                                <div className="min-w-0">
                                  <div className="truncate font-medium text-[#E5E5E5]">
                                    {cmd.category}: {cmd.title}
                                  </div>
                                  <div className="truncate font-mono text-[10px] text-[#6E7681]">
                                    {cmd.id}
                                  </div>
                                </div>
                                <div className="flex shrink-0 items-center gap-1.5">
                                  {display ? <KeyCap>{display}</KeyCap> : <span className="text-[10px] text-[#6E7681]">Unbound</span>}
                                  <button
                                    type="button"
                                    title="Edit Keybinding"
                                    onClick={() => {
                                      setEditingCmdId(isEditing ? null : cmd.id);
                                      setDraftShortcut(registry.getRawShortcut(cmd.id) ?? '');
                                    }}
                                    className="rounded p-1 text-[#8A8F98] hover:bg-[#2A2D34] hover:text-white"
                                  >
                                    <Pencil className="h-3 w-3" />
                                  </button>
                                  {display && (
                                    <button
                                      type="button"
                                      title="Remove Keybinding"
                                      onClick={() => {
                                        registry.removeCustomShortcut(cmd.id);
                                        setShortcutStatus(`Unbound ${cmd.id}`);
                                      }}
                                      className="rounded p-1 text-[#8A8F98] hover:bg-[#2A2D34] hover:text-rose-400"
                                    >
                                      <Trash2 className="h-3 w-3" />
                                    </button>
                                  )}
                                </div>
                              </div>

                              {isEditing && (
                                <div className="flex items-center gap-2 border-t border-[#26272B] pt-1.5">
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
                                    className="flex-1 rounded border border-[#0078D4] bg-[#0F1013] px-2 py-1 font-mono text-[11px] text-[#E5E5E5] outline-none"
                                  />
                                  <button
                                    type="button"
                                    onClick={() => {
                                      registry.setCustomShortcut(cmd.id, draftShortcut);
                                      setEditingCmdId(null);
                                      setShortcutStatus(`Bound ${cmd.id} to ${draftShortcut || 'none'}`);
                                    }}
                                    className="rounded bg-[#0078D4] px-2 py-1 text-[11px] text-white"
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
                      className="flex items-center justify-between rounded border border-[#2B2B2B] bg-[#141416] px-3 py-2 text-xs"
                    >
                      <span className="text-[#CCCCCC]">{kb.action}</span>
                      <KeyCap>{kb.keys}</KeyCap>
                    </div>
                  ))}
                </div>
              )}
            </SurfaceCard>
          </div>

          <SurfaceCard title="Cloud AI Provider · OpenAI GPT-4o Mini" badge={<span className="text-[10px] text-[#93C5FD]">RAM-Only</span>}>
            <OpenAIConnectionCard />
          </SurfaceCard>

          <SurfaceCard title="Antigravity Agent Settings & Permissions" badge={<Shield className="h-4 w-4 text-[#3794FF]" />}>
            <div className="space-y-3 text-xs">
              <div className="flex items-center justify-between">
                <span className="font-medium text-[#E5E5E5]">Policy Scope</span>
                <select
                  value={policyScope}
                  onChange={(e) => setPolicyScope(e.target.value)}
                  className="rounded border border-[#2B2B2B] bg-[#141416] px-2.5 py-1 text-[#CCCCCC]"
                >
                  <option value="global">Global Default</option>
                  <option value="project">Project Override</option>
                </select>
              </div>

              <div className="flex items-center justify-between border-t border-[#2B2B2B] pt-2.5">
                <div>
                  <div className="font-medium text-[#E5E5E5]">Tool Execution Policy</div>
                  <div className="text-[11px] text-[#868686]">Controls command & file mutation approval</div>
                </div>
                <select
                  value={toolPolicy}
                  onChange={(e) => setToolPolicy(e.target.value as typeof toolPolicy)}
                  className="rounded border border-[#2B2B2B] bg-[#141416] px-2.5 py-1 text-[#CCCCCC]"
                >
                  <option value="always-proceed">Always Proceed</option>
                  <option value="request-review">Request Review</option>
                  <option value="proceed-in-sandbox">Proceed in Sandbox</option>
                  <option value="strict">Strict (Always Ask)</option>
                </select>
              </div>

              <div className="flex items-center justify-between border-t border-[#2B2B2B] pt-2.5">
                <div>
                  <div className="font-medium text-[#E5E5E5]">Terminal Sandbox Mode</div>
                  <div className="text-[11px] text-[#868686]">Isolate workspace commands inside sandbox</div>
                </div>
                <input
                  type="checkbox"
                  checked={terminalSandbox}
                  onChange={(e) => setTerminalSandbox(e.target.checked)}
                  className="h-4 w-4 accent-[#0078D4]"
                />
              </div>

              <div className="flex items-center justify-between border-t border-[#2B2B2B] pt-2.5">
                <span className="font-medium text-[#E5E5E5]">Non-Workspace File Access</span>
                <select
                  value={nonWorkspaceAccess}
                  onChange={(e) => setNonWorkspaceAccess(e.target.value as typeof nonWorkspaceAccess)}
                  className="rounded border border-[#2B2B2B] bg-[#141416] px-2.5 py-1 text-[#CCCCCC]"
                >
                  <option value="allow">Allow</option>
                  <option value="ask">Ask</option>
                  <option value="deny">Deny</option>
                </select>
              </div>

              <div className="flex items-center justify-between border-t border-[#2B2B2B] pt-2.5">
                <span className="font-medium text-[#E5E5E5]">Internet Access Policy</span>
                <select
                  value={internetPolicy}
                  onChange={(e) => setInternetPolicy(e.target.value as typeof internetPolicy)}
                  className="rounded border border-[#2B2B2B] bg-[#141416] px-2.5 py-1 text-[#CCCCCC]"
                >
                  <option value="allow">Allow</option>
                  <option value="ask">Ask</option>
                  <option value="deny">Deny</option>
                </select>
              </div>

              <div className="space-y-1 border-t border-[#2B2B2B] pt-2.5">
                <label className="block font-medium text-[#E5E5E5]">Command Allowlist</label>
                <input
                  value={cmdAllowlist}
                  onChange={(e) => setCmdAllowlist(e.target.value)}
                  className="w-full rounded border border-[#2B2B2B] bg-[#141416] px-2.5 py-1 font-mono text-[11px] text-[#CCCCCC]"
                />
              </div>

              <div className="space-y-1">
                <label className="block font-medium text-[#E5E5E5]">Command Denylist</label>
                <input
                  value={cmdDenylist}
                  onChange={(e) => setCmdDenylist(e.target.value)}
                  className="w-full rounded border border-[#2B2B2B] bg-[#141416] px-2.5 py-1 font-mono text-[11px] text-[#CCCCCC]"
                />
              </div>

              <div className="space-y-1">
                <label className="block font-medium text-[#E5E5E5]">Browser Domain Allowlist</label>
                <input
                  value={browserAllowlist}
                  onChange={(e) => setBrowserAllowlist(e.target.value)}
                  className="w-full rounded border border-[#2B2B2B] bg-[#141416] px-2.5 py-1 font-mono text-[11px] text-[#CCCCCC]"
                />
              </div>

              <div className="flex items-center justify-between pt-1">
                <span className="text-[11px] text-emerald-300">{policyStatus}</span>
                <button
                  type="button"
                  onClick={handleSavePolicies}
                  className="rounded bg-[#2563EB] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#1D4ED8]"
                >
                  Save Agent Policy
                </button>
              </div>
            </div>
          </SurfaceCard>
        </div>
      </div>
    </div>
  );
};
