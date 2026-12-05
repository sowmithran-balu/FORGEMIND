import React, { useEffect, useState } from 'react';
import {
  Activity,
  Database,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Sliders,
  Trash2,
} from 'lucide-react';
import { MaturityBadge, SectionHeader, SurfaceCard } from '../common/StatusBadges';
import {
  engineClient,
  type PromptPolicyVersionRecord,
  type SlowLoopEvalReport,
  type UserPreferenceRecord,
  type VerifiedLessonRecord,
} from '../../services/engineClient';

interface MemoryEntry {
  id: string;
  category: 'architecture' | 'convention' | 'constraint' | 'postmortem';
  title: string;
  content: string;
  createdAt: string;
}

type MemoryTab = 'lessons' | 'preferences' | 'learning';

export const MemoryCenterSection: React.FC<{ workspacePath: string }> = ({ workspacePath }) => {
  const projectId = (workspacePath.split(/[\\/]/).pop() || 'forgemind').toLowerCase();
  const storageKey = `forgemind.memory.${workspacePath}`;

  const [activeTab, setActiveTab] = useState<MemoryTab>('lessons');
  const [backendOnline, setBackendOnline] = useState(false);
  const [loading, setLoading] = useState(false);
  const [statusError, setStatusError] = useState<string | null>(null);

  // Local fallback ADR entries + live backend lessons
  const [entries, setEntries] = useState<MemoryEntry[]>([]);
  const [lessons, setLessons] = useState<VerifiedLessonRecord[]>([]);
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<MemoryEntry['category']>('architecture');
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');

  // Preferences state (4-tier User Preference Memory)
  const [preferences, setPreferences] = useState<UserPreferenceRecord[]>([]);
  const [pendingConfirmations, setPendingConfirmations] = useState<UserPreferenceRecord[]>([]);
  const [prefKey, setPrefKey] = useState('');
  const [prefValue, setPrefValue] = useState('');
  const [prefScope, setPrefScope] =
    useState<UserPreferenceRecord['scope']>('explicit_permanent');

  // Slow-loop Evaluation & Prompt Versions
  const [evalReport, setEvalReport] = useState<SlowLoopEvalReport | null>(null);
  const [versions, setVersions] = useState<PromptPolicyVersionRecord[]>([]);

  useEffect(() => {
    try {
      const raw = localStorage.getItem(storageKey);
      setEntries(raw ? JSON.parse(raw) : []);
    } catch {
      setEntries([]);
    }
  }, [storageKey]);

  const loadBackendData = async () => {
    setLoading(true);
    setStatusError(null);
    try {
      const [lessonList, prefData, versionList] = await Promise.all([
        engineClient.listLessons(true),
        engineClient.listPreferences(),
        engineClient.listVersions(),
      ]);
      setLessons(lessonList);
      setPreferences(prefData.preferences);
      setPendingConfirmations(prefData.pending_confirmations);
      setVersions(versionList);
      setBackendOnline(true);
    } catch {
      setBackendOnline(false);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadBackendData();
  }, [workspacePath]);

  const persistLocal = (next: MemoryEntry[]) => {
    setEntries(next);
    try {
      localStorage.setItem(storageKey, JSON.stringify(next));
    } catch {
      // ignore
    }
  };

  const handleAddMemory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !content.trim()) return;
    persistLocal([
      {
        id: `${Date.now()}`,
        category,
        title: title.trim(),
        content: content.trim(),
        createdAt: new Date().toLocaleDateString(),
      },
      ...entries,
    ]);
    if (backendOnline) {
      try {
        await engineClient.createLesson({
          task_id: `manual-${Date.now()}`,
          project_id: projectId,
          repository_revision: 'HEAD',
          programming_language: 'typescript',
          component: category,
          failure_symptom: title.trim(),
          root_cause: content.trim(),
          accepted_correction: content.trim(),
          prevention_rule: `${category}: ${title.trim()}`,
          enforcement_mechanism: 'review_checklist',
          supporting_evidence: ['operator-recorded'],
          confidence: 0.85,
          applicability_scope: projectId,
        });
        await loadBackendData();
      } catch (err) {
        setStatusError(err instanceof Error ? err.message : 'Failed to store backend lesson draft');
      }
    }
    setTitle('');
    setContent('');
  };

  const handleAddPreference = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!prefKey.trim() || !prefValue.trim()) return;
    setStatusError(null);
    try {
      await engineClient.createPreference({
        preference_key: prefKey.trim(),
        preference_value: prefValue.trim(),
        scope: prefScope,
        project_id: prefScope === 'context_specific' ? projectId : null,
      });
      setPrefKey('');
      setPrefValue('');
      await loadBackendData();
    } catch (err) {
      setStatusError(err instanceof Error ? err.message : 'Preference rejected by safety policy');
    }
  };

  const handleRunSlowLoop = async () => {
    setStatusError(null);
    setLoading(true);
    try {
      const report = await engineClient.runSlowLoopEval();
      setEvalReport(report);
      const vers = await engineClient.listVersions();
      setVersions(vers);
    } catch (err) {
      setStatusError(err instanceof Error ? err.message : 'Slow-loop evaluation failed');
    } finally {
      setLoading(false);
    }
  };

  const filteredLocal = entries.filter(
    (item) =>
      !query.trim() ||
      item.title.toLowerCase().includes(query.toLowerCase()) ||
      item.content.toLowerCase().includes(query.toLowerCase())
  );

  const filteredLessons = lessons.filter(
    (l) =>
      !query.trim() ||
      l.failure_symptom.toLowerCase().includes(query.toLowerCase()) ||
      l.prevention_rule.toLowerCase().includes(query.toLowerCase()) ||
      l.component.toLowerCase().includes(query.toLowerCase())
  );

  return (
    <div className="flex h-full flex-col bg-[#1E1F23]">
      <SectionHeader
        title="Memory & Adaptive Learning Center"
        subtitle="Verified Experience Memory, Safety-Isolated User Preferences & Slow-Loop Prompt/Policy Versioning."
        maturity={backendOnline ? 'live' : 'hybrid'}
        actions={
          <div className="flex items-center gap-2">
            <span
              className={`rounded border px-2 py-1 text-[11px] ${
                backendOnline
                  ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
                  : 'border-[#2E323B] bg-[#212328] text-[#8A8F98]'
              }`}
            >
              {backendOnline ? 'Python Engine Connected' : 'Local Fallback Only'}
            </span>
            <button
              type="button"
              onClick={loadBackendData}
              disabled={loading}
              className="inline-flex items-center gap-1.5 rounded border border-[#2E323B] bg-[#212328] px-2.5 py-1 text-xs text-[#D4D4D8] hover:bg-[#2A2D34]"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
              Sync
            </button>
          </div>
        }
      />

      {/* Sub-navigation tabs */}
      <div className="flex items-center gap-1 border-b border-[#2A2D34] bg-[#18191C] px-5 pt-2">
        {(
          [
            { id: 'lessons', label: `Verified Lessons & ADRs (${lessons.length + entries.length})` },
            { id: 'preferences', label: `User Preferences (${preferences.length})` },
            { id: 'learning', label: `Slow-Loop Eval & Versions (${versions.length})` },
          ] as Array<{ id: MemoryTab; label: string }>
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setActiveTab(tab.id)}
            className={`border-b-2 px-3 py-2 text-xs font-medium transition ${
              activeTab === tab.id
                ? 'border-[#3B82F6] text-[#F4F4F5]'
                : 'border-transparent text-[#8A8F98] hover:text-[#D4D4D8]'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      <div className="flex-1 overflow-y-auto p-5">
        {statusError && (
          <div className="mb-4 rounded border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-300">
            {statusError}
          </div>
        )}

        {activeTab === 'lessons' && (
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
            <SurfaceCard title="Record Engineering Memory" badge={<MaturityBadge level="live" compact />}>
              <form onSubmit={handleAddMemory} className="space-y-3">
                <div>
                  <label className="mb-1 block text-[11px] text-[#8A8F98]">Category</label>
                  <select
                    value={category}
                    onChange={(e) => setCategory(e.target.value as MemoryEntry['category'])}
                    className="w-full rounded border border-[#2E323B] bg-[#141518] px-2.5 py-1.5 text-xs text-[#E4E4E7] outline-none"
                  >
                    <option value="architecture">Architecture Decision (ADR)</option>
                    <option value="convention">Coding Convention</option>
                    <option value="constraint">Hard System Constraint</option>
                    <option value="postmortem">Incident / Lesson Learned</option>
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-[11px] text-[#8A8F98]">Symptom / Title</label>
                  <input
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="e.g., Electron IPC path boundary check"
                    className="w-full rounded border border-[#2E323B] bg-[#141518] px-2.5 py-1.5 text-xs text-[#E4E4E7] outline-none focus:border-[#3B82F6]"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] text-[#8A8F98]">Root Cause &amp; Rule</label>
                  <textarea
                    rows={4}
                    value={content}
                    onChange={(e) => setContent(e.target.value)}
                    placeholder="Why this decision exists and what invariants it enforces..."
                    className="w-full resize-none rounded border border-[#2E323B] bg-[#141518] p-2.5 text-xs text-[#E4E4E7] outline-none focus:border-[#3B82F6]"
                  />
                </div>
                <button
                  type="submit"
                  className="inline-flex items-center gap-1.5 rounded bg-[#2563EB] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#1D4ED8]"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Commit to Memory
                </button>
              </form>
            </SurfaceCard>

            <div className="space-y-4 lg:col-span-2">
              <SurfaceCard
                title={`Memory Ledger (${filteredLessons.length} Engine · ${filteredLocal.length} Local)`}
                badge={<Database className="h-4 w-4 text-[#3B82F6]" />}
              >
                <div className="mb-3 flex items-center gap-2 rounded border border-[#2E323B] bg-[#141518] px-2.5 py-1.5">
                  <Search className="h-3.5 w-3.5 text-[#7D838D]" />
                  <input
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="Filter verified lessons, prevention rules, and ADRs..."
                    className="w-full bg-transparent text-xs text-[#E4E4E7] placeholder-[#6B7280] outline-none"
                  />
                </div>

                <div className="space-y-2.5">
                  {filteredLessons.map((lesson) => (
                    <div
                      key={lesson.lesson_id}
                      className="rounded border border-[#2A2D34] bg-[#18191C] p-3"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="flex items-center gap-1.5">
                            <span className="rounded bg-[#3B82F6]/15 px-1.5 py-0.5 font-mono text-[9.5px] text-[#93C5FD] uppercase">
                              {lesson.component}
                            </span>
                            <span
                              className={`rounded px-1.5 py-0.5 font-mono text-[9.5px] uppercase ${
                                lesson.review_status === 'accepted'
                                  ? 'bg-emerald-500/15 text-emerald-300'
                                  : 'bg-[#25272D] text-[#8A8F98]'
                              }`}
                            >
                              {lesson.review_status}
                            </span>
                            <span className="font-mono text-[10px] text-[#6B7280]">
                              conf {Math.round(lesson.confidence * 100)}%
                            </span>
                          </div>
                          <div className="mt-1 text-xs font-semibold text-[#E4E4E7]">
                            {lesson.failure_symptom}
                          </div>
                        </div>
                        <div className="flex items-center gap-1">
                          {lesson.review_status === 'draft' && (
                            <button
                              type="button"
                              onClick={async () => {
                                await engineClient.acceptLesson(lesson.lesson_id, true);
                                await loadBackendData();
                              }}
                              className="rounded border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[10px] text-emerald-300 hover:bg-emerald-500/20"
                            >
                              Accept
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={async () => {
                              await engineClient.toggleLesson(lesson.lesson_id, !lesson.enabled);
                              await loadBackendData();
                            }}
                            className="rounded border border-[#2E323B] px-2 py-0.5 text-[10px] text-[#9CA3AF] hover:text-white"
                          >
                            {lesson.enabled ? 'Disable' : 'Enable'}
                          </button>
                          <button
                            type="button"
                            onClick={async () => {
                              await engineClient.deleteLesson(lesson.lesson_id);
                              await loadBackendData();
                            }}
                            className="rounded p-1 text-[#7D838D] hover:bg-rose-500/20 hover:text-rose-300"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                      <p className="mt-1.5 text-xs text-[#B4B8C0]">{lesson.prevention_rule}</p>
                      <div className="mt-1.5 font-mono text-[10px] text-[#6B7280]">
                        Enforcement: {lesson.enforcement_mechanism} · Scope: {lesson.applicability_scope}
                      </div>
                    </div>
                  ))}

                  {filteredLocal.map((item) => (
                    <div
                      key={item.id}
                      className="rounded border border-[#2A2D34] bg-[#18191C] p-3"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <span className="rounded bg-[#25272D] px-1.5 py-0.5 font-mono text-[9.5px] text-[#9CA3AF] uppercase">
                            local · {item.category}
                          </span>
                          <div className="mt-1 text-xs font-semibold text-[#E4E4E7]">
                            {item.title}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => persistLocal(entries.filter((e) => e.id !== item.id))}
                          className="rounded p-1 text-[#7D838D] hover:bg-rose-500/20 hover:text-rose-300"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                      <p className="mt-1.5 whitespace-pre-wrap text-xs text-[#B4B8C0]">
                        {item.content}
                      </p>
                      <div className="mt-2 font-mono text-[10px] text-[#6B7280]">
                        Recorded {item.createdAt}
                      </div>
                    </div>
                  ))}

                  {filteredLessons.length === 0 && filteredLocal.length === 0 && (
                    <div className="py-6 text-center text-xs text-[#6B7280]">
                      No engineering memory entries recorded yet.
                    </div>
                  )}
                </div>
              </SurfaceCard>
            </div>
          </div>
        )}

        {activeTab === 'preferences' && (
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
            <SurfaceCard
              title="Add Preference (Firewall Protected)"
              badge={<Sliders className="h-4 w-4 text-[#3B82F6]" />}
            >
              <form onSubmit={handleAddPreference} className="space-y-3">
                <div>
                  <label className="mb-1 block text-[11px] text-[#8A8F98]">Tier / Scope</label>
                  <select
                    value={prefScope}
                    onChange={(e) => setPrefScope(e.target.value as UserPreferenceRecord['scope'])}
                    className="w-full rounded border border-[#2E323B] bg-[#141518] px-2.5 py-1.5 text-xs text-[#E4E4E7] outline-none"
                  >
                    <option value="explicit_permanent">Explicit Permanent</option>
                    <option value="confirmed_recurring">Confirmed Recurring</option>
                    <option value="context_specific">Project / Context Specific</option>
                    <option value="temporary_session">Temporary Session Only</option>
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-[11px] text-[#8A8F98]">Preference Key</label>
                  <input
                    value={prefKey}
                    onChange={(e) => setPrefKey(e.target.value)}
                    placeholder="e.g., explanation_depth, code_style"
                    className="w-full rounded border border-[#2E323B] bg-[#141518] px-2.5 py-1.5 text-xs text-[#E4E4E7] outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] text-[#8A8F98]">Value</label>
                  <input
                    value={prefValue}
                    onChange={(e) => setPrefValue(e.target.value)}
                    placeholder="e.g., concise bullets, strict TypeScript"
                    className="w-full rounded border border-[#2E323B] bg-[#141518] px-2.5 py-1.5 text-xs text-[#E4E4E7] outline-none"
                  />
                </div>
                <p className="text-[11px] text-[#7D838D]">
                  Preferences never override verification, security, or human approval gates.
                </p>
                <button
                  type="submit"
                  disabled={!backendOnline}
                  className="inline-flex items-center gap-1.5 rounded bg-[#2563EB] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#1D4ED8] disabled:opacity-40"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Save Preference
                </button>
              </form>
            </SurfaceCard>

            <div className="space-y-4 lg:col-span-2">
              <SurfaceCard title={`Active Preferences (${preferences.length})`}>
                {preferences.length === 0 ? (
                  <div className="py-6 text-center text-xs text-[#6B7280]">
                    No user preferences stored. Add one or confirm recurring patterns below.
                  </div>
                ) : (
                  <div className="space-y-2">
                    {preferences.map((p) => (
                      <div
                        key={p.preference_id}
                        className="flex items-center justify-between gap-2 rounded border border-[#2A2D34] bg-[#18191C] px-3 py-2 text-xs"
                      >
                        <div>
                          <div className="flex items-center gap-2">
                            <span className="font-mono font-medium text-[#E4E4E7]">
                              {p.preference_key}
                            </span>
                            <span className="rounded bg-[#25272D] px-1.5 py-0.5 font-mono text-[10px] text-[#93C5FD]">
                              {p.scope}
                            </span>
                          </div>
                          <div className="mt-0.5 text-[#B4B8C0]">{p.preference_value}</div>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={async () => {
                              await engineClient.togglePreference(p.preference_id, !p.enabled);
                              await loadBackendData();
                            }}
                            className="rounded border border-[#2E323B] px-2 py-0.5 text-[10.5px] text-[#9CA3AF] hover:text-white"
                          >
                            {p.enabled ? 'Enabled' : 'Disabled'}
                          </button>
                          <button
                            type="button"
                            onClick={async () => {
                              await engineClient.deletePreference(p.preference_id);
                              await loadBackendData();
                            }}
                            className="rounded p-1 text-[#7D838D] hover:text-rose-300"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </SurfaceCard>

              {pendingConfirmations.length > 0 && (
                <SurfaceCard title={`Pending Recurring Confirmations (${pendingConfirmations.length})`}>
                  <div className="space-y-2 text-xs text-[#B4B8C0]">
                    {pendingConfirmations.map((c) => (
                      <div
                        key={c.preference_id}
                        className="flex items-center justify-between rounded border border-[#2A2D34] bg-[#18191C] px-3 py-2"
                      >
                        <span>
                          <strong className="font-mono">{c.preference_key}</strong>: {c.preference_value} (seen{' '}
                          {c.occurrence_count}x)
                        </span>
                        <button
                          type="button"
                          onClick={async () => {
                            await engineClient.createPreference({
                              preference_key: c.preference_key,
                              preference_value: c.preference_value,
                              scope: 'confirmed_recurring',
                              project_id: c.project_id,
                            });
                            await loadBackendData();
                          }}
                          className="rounded bg-[#2563EB] px-2 py-1 text-[11px] text-white hover:bg-[#1D4ED8]"
                        >
                          Confirm Recurring
                        </button>
                      </div>
                    ))}
                  </div>
                </SurfaceCard>
              )}
            </div>
          </div>
        )}

        {activeTab === 'learning' && (
          <div className="space-y-4">
            <SurfaceCard
              title="Slow-Loop Learning & Independent Generator/Critic Evaluation"
              badge={<Activity className="h-4 w-4 text-[#3B82F6]" />}
            >
              <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="text-xs text-[#9CA3AF]">
                  Analyzes completed Truth Engine episodes, scores Generator vs Discriminator separately,
                  and gates candidate prompt/policy updates against benchmark quality.
                </p>
                <button
                  type="button"
                  disabled={!backendOnline || loading}
                  onClick={handleRunSlowLoop}
                  className="rounded bg-[#2563EB] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#1D4ED8] disabled:opacity-40"
                >
                  Run Slow-Loop Evaluation
                </button>
              </div>

              {evalReport && (
                <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
                  <div className="rounded border border-[#2A2D34] bg-[#18191C] p-3">
                    <div className="text-[11px] text-[#8A8F98]">Episodes Analyzed</div>
                    <div className="mt-1 font-mono text-lg text-[#E4E4E7]">
                      {evalReport.episodes_analyzed}
                    </div>
                  </div>
                  <div className="rounded border border-[#2A2D34] bg-[#18191C] p-3">
                    <div className="text-[11px] text-[#8A8F98]">Generator Verified Rate</div>
                    <div className="mt-1 font-mono text-lg text-emerald-300">
                      {Math.round(evalReport.generator_verified_rate * 100)}%
                    </div>
                  </div>
                  <div className="rounded border border-[#2A2D34] bg-[#18191C] p-3">
                    <div className="text-[11px] text-[#8A8F98]">Critic True Positive Rate</div>
                    <div className="mt-1 font-mono text-lg text-[#93C5FD]">
                      {Math.round(evalReport.critic_true_positive_rate * 100)}%
                    </div>
                  </div>
                  <div className="rounded border border-[#2A2D34] bg-[#18191C] p-3">
                    <div className="text-[11px] text-[#8A8F98]">Critic Missed Defects</div>
                    <div className="mt-1 font-mono text-lg text-amber-300">
                      {evalReport.critic_missed_defects}
                    </div>
                  </div>
                </div>
              )}
            </SurfaceCard>

            <SurfaceCard title={`Versioned Prompts & Policies (${versions.length})`}>
              <div className="space-y-2">
                {versions.map((v) => (
                  <div
                    key={v.version_id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded border border-[#2A2D34] bg-[#18191C] px-3 py-2 text-xs"
                  >
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-mono font-medium text-[#E4E4E7]">
                          {v.component} @ {v.semantic_version}
                        </span>
                        <span
                          className={`rounded px-1.5 py-0.5 font-mono text-[10px] uppercase ${
                            v.status === 'active'
                              ? 'bg-emerald-500/15 text-emerald-300'
                              : v.status === 'rolled_back'
                                ? 'bg-amber-500/15 text-amber-300'
                                : 'bg-[#25272D] text-[#8A8F98]'
                          }`}
                        >
                          {v.status}
                        </span>
                        {v.benchmark_score !== null && (
                          <span className="font-mono text-[10px] text-[#8A8F98]">
                            score {Math.round(v.benchmark_score * 100)}%
                          </span>
                        )}
                      </div>
                      <div className="mt-0.5 truncate font-mono text-[10.5px] text-[#7D838D]">
                        {v.content.slice(0, 100)}
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5">
                      {v.status === 'draft' && (
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              await engineClient.deployVersion(v.version_id);
                              await loadBackendData();
                            } catch (err) {
                              setStatusError(
                                err instanceof Error ? err.message : 'Deploy blocked by gate'
                              );
                            }
                          }}
                          className="rounded bg-[#2563EB] px-2 py-1 text-[10.5px] text-white hover:bg-[#1D4ED8]"
                        >
                          Deploy
                        </button>
                      )}
                      {(v.status === 'archived' || v.status === 'rolled_back') && (
                        <button
                          type="button"
                          onClick={async () => {
                            await engineClient.rollbackVersion(v.version_id);
                            await loadBackendData();
                          }}
                          className="inline-flex items-center gap-1 rounded border border-[#2E323B] px-2 py-1 text-[10.5px] text-[#9CA3AF] hover:text-amber-300"
                        >
                          <RotateCcw className="h-3 w-3" />
                          Restore Version
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </SurfaceCard>
          </div>
        )}
      </div>
    </div>
  );
};
