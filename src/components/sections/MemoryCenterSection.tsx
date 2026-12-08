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
    <div className="flex h-full flex-col overflow-hidden rounded-[20px]">
      <SectionHeader
        title="Memory & adaptive learning center"
        subtitle="Verified experience memory, safety-isolated user preferences & slow-loop prompt/policy versioning."
        maturity={backendOnline ? 'live' : 'hybrid'}
        actions={
          <div className="flex items-center gap-2">
            <span
              className={`rounded-full border px-2.5 py-1 text-[11px] font-medium ${
                backendOnline
                  ? 'border-[var(--lime-border)] bg-[var(--lime-soft)] text-[var(--lime)]'
                  : 'border-[var(--glass-border-subtle)] bg-[var(--surface-subtle)] text-[var(--text-2)]'
              }`}
            >
              {backendOnline ? 'Python engine connected' : 'Local fallback only'}
            </span>
            <button
              type="button"
              onClick={loadBackendData}
              disabled={loading}
              className="lg-btn-secondary inline-flex items-center gap-1.5 px-3 py-1.5 text-xs"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
              Sync
            </button>
          </div>
        }
      />

      {/* Sub-navigation pill tabs */}
      <div className="border-b border-[var(--glass-border-subtle)] px-5 py-2.5">
        <div className="inline-flex items-center gap-1 rounded-full bg-[var(--surface-segment)] p-[3px]">
          {(
            [
              { id: 'lessons', label: `Verified lessons & ADRs (${lessons.length + entries.length})` },
              { id: 'preferences', label: `User preferences (${preferences.length})` },
              { id: 'learning', label: `Slow-loop eval & versions (${versions.length})` },
            ] as Array<{ id: MemoryTab; label: string }>
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`rounded-full px-3.5 py-1 text-xs font-medium transition-colors ${
                activeTab === tab.id
                  ? 'bg-[var(--surface-segment-active)] text-[var(--text-1)] shadow-[var(--glass-shadow-segment)]'
                  : 'text-[var(--text-2)] hover:text-[var(--text-1)]'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-3">
        {statusError && (
          <div className="mb-3 rounded-[16px] border border-[var(--lime-border)] bg-[var(--lime-soft)] px-3.5 py-2 text-xs text-[var(--lime)]">
            {statusError}
          </div>
        )}

        {activeTab === 'lessons' && (
          <div className="grid grid-cols-1 gap-3 lg:grid-cols-3">
            <SurfaceCard glass title="Record engineering memory" badge={<MaturityBadge level="live" compact />}>
              <form onSubmit={handleAddMemory} className="space-y-3">
                <div>
                  <label className="lg-section-label mb-1 block">Category</label>
                  <select
                    value={category}
                    onChange={(e) => setCategory(e.target.value as MemoryEntry['category'])}
                    className="w-full rounded-full border border-[var(--glass-border)] bg-[var(--bg-deep)] px-3 py-1.5 text-xs text-[var(--text-1)] outline-none"
                  >
                    <option value="architecture">Architecture decision (ADR)</option>
                    <option value="convention">Coding convention</option>
                    <option value="constraint">Hard system constraint</option>
                    <option value="postmortem">Incident / lesson learned</option>
                  </select>
                </div>
                <div>
                  <label className="lg-section-label mb-1 block">Symptom / title</label>
                  <input
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="e.g., Electron IPC path boundary check"
                    className="w-full rounded-full border border-[var(--glass-border)] bg-[var(--bg-deep)] px-3.5 py-1.5 text-xs text-[var(--text-1)] placeholder:text-[var(--text-3)] outline-none focus:border-[var(--cobalt-text)]"
                  />
                </div>
                <div>
                  <label className="lg-section-label mb-1 block">Root cause &amp; rule</label>
                  <textarea
                    rows={4}
                    value={content}
                    onChange={(e) => setContent(e.target.value)}
                    placeholder="Why this decision exists and what invariants it enforces..."
                    className="w-full resize-none rounded-[16px] border border-[var(--glass-border)] bg-[var(--bg-deep)] p-3 text-xs text-[var(--text-1)] placeholder:text-[var(--text-3)] outline-none focus:border-[var(--cobalt-text)]"
                  />
                </div>
                <button
                  type="submit"
                  className="lg-btn-cobalt inline-flex items-center gap-1.5 px-4 py-1.5 text-xs"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Commit to memory
                </button>
              </form>
            </SurfaceCard>

            <div className="space-y-3 lg:col-span-2">
              <SurfaceCard
                glass
                title={`Memory ledger (${filteredLessons.length} engine · ${filteredLocal.length} local)`}
                badge={<Database className="h-4 w-4 text-[var(--cobalt-text)]" />}
              >
                <div className="mb-3 flex items-center gap-2 rounded-full border border-[var(--glass-border)] bg-[var(--bg-deep)] px-3 py-1.5">
                  <Search className="h-3.5 w-3.5 text-[var(--text-3)]" />
                  <input
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="Filter verified lessons, prevention rules, and ADRs..."
                    className="w-full bg-transparent text-xs text-[var(--text-1)] placeholder:text-[var(--text-3)] outline-none"
                  />
                </div>

                <div className="space-y-2.5">
                  {filteredLessons.map((lesson) => (
                    <div
                      key={lesson.lesson_id}
                      className="rounded-[16px] border border-[var(--glass-border-subtle)] bg-[var(--surface-subtle)] p-3.5"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="flex items-center gap-1.5">
                            <span className="rounded-full border border-[var(--cobalt-border)] bg-[var(--cobalt-soft)] px-2 py-0.5 font-mono text-[10px] text-[var(--cobalt-text)]">
                              {lesson.component}
                            </span>
                            <span
                              className={`rounded-full px-2 py-0.5 font-mono text-[10px] ${
                                lesson.review_status === 'accepted'
                                  ? 'border border-[var(--lime-border)] bg-[var(--lime-soft)] text-[var(--lime)]'
                                  : 'bg-[var(--surface-secondary)] text-[var(--text-2)]'
                              }`}
                            >
                              {lesson.review_status}
                            </span>
                            <span className="font-mono text-[10.5px] text-[var(--text-3)]">
                              conf {Math.round(lesson.confidence * 100)}%
                            </span>
                          </div>
                          <div className="mt-1.5 text-xs font-semibold text-[var(--text-1)]">
                            {lesson.failure_symptom}
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5">
                          {lesson.review_status === 'draft' && (
                            <button
                              type="button"
                              onClick={async () => {
                                await engineClient.acceptLesson(lesson.lesson_id, true);
                                await loadBackendData();
                              }}
                              className="rounded-full border border-[var(--lime-border)] bg-[var(--lime-soft)] px-2.5 py-0.5 text-[10.5px] font-medium text-[var(--lime)]"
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
                            className="lg-btn-secondary px-2.5 py-0.5 text-[10.5px]"
                          >
                            {lesson.enabled ? 'Disable' : 'Enable'}
                          </button>
                          <button
                            type="button"
                            aria-label={`Delete lesson ${lesson.failure_symptom}`}
                            onClick={async () => {
                              await engineClient.deleteLesson(lesson.lesson_id);
                              await loadBackendData();
                            }}
                            className="rounded-full p-1 text-[var(--text-2)] hover:bg-[var(--surface-hover)] hover:text-[var(--text-1)]"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                      <p className="mt-1.5 text-xs text-[var(--text-2)]">{lesson.prevention_rule}</p>
                      <div className="mt-1.5 font-mono text-[10.5px] text-[var(--text-3)]">
                        Enforcement: {lesson.enforcement_mechanism} · Scope: {lesson.applicability_scope}
                      </div>
                    </div>
                  ))}

                  {filteredLocal.map((item) => (
                    <div
                      key={item.id}
                      className="rounded-[16px] border border-[var(--glass-border-subtle)] bg-[var(--surface-subtle)] p-3.5"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <span className="rounded-full bg-[var(--surface-secondary)] px-2 py-0.5 font-mono text-[10px] text-[var(--text-2)]">
                            local · {item.category}
                          </span>
                          <div className="mt-1.5 text-xs font-semibold text-[var(--text-1)]">
                            {item.title}
                          </div>
                        </div>
                        <button
                          type="button"
                          aria-label={`Delete memory ${item.title}`}
                          onClick={() => persistLocal(entries.filter((e) => e.id !== item.id))}
                          className="rounded-full p-1 text-[var(--text-2)] hover:bg-[var(--surface-hover)] hover:text-[var(--text-1)]"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                      <p className="mt-1.5 whitespace-pre-wrap text-xs text-[var(--text-2)]">
                        {item.content}
                      </p>
                      <div className="mt-2 font-mono text-[10.5px] text-[var(--text-3)]">
                        Recorded {item.createdAt}
                      </div>
                    </div>
                  ))}

                  {filteredLessons.length === 0 && filteredLocal.length === 0 && (
                    <div className="py-6 text-center text-xs text-[var(--text-3)]">
                      No engineering memory entries recorded yet.
                    </div>
                  )}
                </div>
              </SurfaceCard>
            </div>
          </div>
        )}

        {activeTab === 'preferences' && (
          <div className="grid grid-cols-1 gap-3 lg:grid-cols-3">
            <SurfaceCard
              glass
              title="Add preference (firewall protected)"
              badge={<Sliders className="h-4 w-4 text-[var(--cobalt-text)]" />}
            >
              <form onSubmit={handleAddPreference} className="space-y-3">
                <div>
                  <label className="lg-section-label mb-1 block">Tier / scope</label>
                  <select
                    value={prefScope}
                    onChange={(e) => setPrefScope(e.target.value as UserPreferenceRecord['scope'])}
                    className="w-full rounded-full border border-[var(--glass-border)] bg-[var(--bg-deep)] px-3 py-1.5 text-xs text-[var(--text-1)] outline-none"
                  >
                    <option value="explicit_permanent">Explicit permanent</option>
                    <option value="confirmed_recurring">Confirmed recurring</option>
                    <option value="context_specific">Project / context specific</option>
                    <option value="temporary_session">Temporary session only</option>
                  </select>
                </div>
                <div>
                  <label className="lg-section-label mb-1 block">Preference key</label>
                  <input
                    value={prefKey}
                    onChange={(e) => setPrefKey(e.target.value)}
                    placeholder="e.g., explanation_depth, code_style"
                    className="w-full rounded-full border border-[var(--glass-border)] bg-[var(--bg-deep)] px-3.5 py-1.5 text-xs text-[var(--text-1)] placeholder:text-[var(--text-3)] outline-none"
                  />
                </div>
                <div>
                  <label className="lg-section-label mb-1 block">Value</label>
                  <input
                    value={prefValue}
                    onChange={(e) => setPrefValue(e.target.value)}
                    placeholder="e.g., concise bullets, strict TypeScript"
                    className="w-full rounded-full border border-[var(--glass-border)] bg-[var(--bg-deep)] px-3.5 py-1.5 text-xs text-[var(--text-1)] placeholder:text-[var(--text-3)] outline-none"
                  />
                </div>
                <p className="text-[11px] text-[var(--text-3)]">
                  Preferences never override verification, security, or human approval gates.
                </p>
                <button
                  type="submit"
                  disabled={!backendOnline}
                  className="lg-btn-cobalt inline-flex items-center gap-1.5 px-4 py-1.5 text-xs disabled:opacity-40"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Save preference
                </button>
              </form>
            </SurfaceCard>

            <div className="space-y-3 lg:col-span-2">
              <SurfaceCard glass title={`Active preferences (${preferences.length})`}>
                {preferences.length === 0 ? (
                  <div className="py-6 text-center text-xs text-[var(--text-3)]">
                    No user preferences stored. Add one or confirm recurring patterns below.
                  </div>
                ) : (
                  <div className="space-y-2">
                    {preferences.map((p) => (
                      <div
                        key={p.preference_id}
                        className="flex items-center justify-between gap-2 rounded-[16px] border border-[var(--glass-border-subtle)] bg-[var(--surface-subtle)] px-3.5 py-2.5 text-xs"
                      >
                        <div>
                          <div className="flex items-center gap-2">
                            <span className="font-mono font-semibold text-[var(--text-1)]">
                              {p.preference_key}
                            </span>
                            <span className="rounded-full bg-[var(--surface-secondary)] px-2 py-0.5 font-mono text-[10px] text-[var(--cobalt-text)]">
                              {p.scope}
                            </span>
                          </div>
                          <div className="mt-0.5 text-[var(--text-2)]">{p.preference_value}</div>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={async () => {
                              await engineClient.togglePreference(p.preference_id, !p.enabled);
                              await loadBackendData();
                            }}
                            className="lg-btn-secondary px-2.5 py-0.5 text-[10.5px]"
                          >
                            {p.enabled ? 'Enabled' : 'Disabled'}
                          </button>
                          <button
                            type="button"
                            aria-label={`Delete preference ${p.preference_key}`}
                            onClick={async () => {
                              await engineClient.deletePreference(p.preference_id);
                              await loadBackendData();
                            }}
                            className="rounded-full p-1 text-[var(--text-2)] hover:bg-[var(--surface-hover)] hover:text-[var(--text-1)]"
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
                <SurfaceCard glass title={`Pending recurring confirmations (${pendingConfirmations.length})`}>
                  <div className="space-y-2 text-xs text-[var(--text-2)]">
                    {pendingConfirmations.map((c) => (
                      <div
                        key={c.preference_id}
                        className="flex items-center justify-between rounded-[16px] border border-[var(--glass-border-subtle)] bg-[var(--surface-subtle)] px-3.5 py-2"
                      >
                        <span>
                          <strong className="font-mono text-[var(--text-1)]">{c.preference_key}</strong>: {c.preference_value} (seen{' '}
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
                          className="lg-btn-cobalt px-3 py-1 text-[11px]"
                        >
                          Confirm recurring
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
          <div className="space-y-3">
            <SurfaceCard
              glass
              title="Slow-loop learning & independent generator/critic evaluation"
              badge={<Activity className="h-4 w-4 text-[var(--cobalt-text)]" />}
            >
              <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="text-xs text-[var(--text-2)]">
                  Analyzes completed Truth Engine episodes, scores Generator vs Discriminator separately,
                  and gates candidate prompt/policy updates against benchmark quality.
                </p>
                <button
                  type="button"
                  disabled={!backendOnline || loading}
                  onClick={handleRunSlowLoop}
                  className="lg-btn-cobalt px-4 py-1.5 text-xs disabled:opacity-40"
                >
                  Run slow-loop evaluation
                </button>
              </div>

              {evalReport && (
                <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
                  <div className="rounded-[16px] border border-[var(--glass-border-subtle)] bg-[var(--surface-subtle)] p-3.5">
                    <div className="lg-section-label">Episodes analyzed</div>
                    <div className="lg-stat-number mt-1 font-mono text-[24px] text-[var(--text-1)]">
                      {evalReport.episodes_analyzed}
                    </div>
                  </div>
                  <div className="rounded-[16px] border border-[var(--glass-border-subtle)] bg-[var(--surface-subtle)] p-3.5">
                    <div className="lg-section-label">Generator verified rate</div>
                    <div className="lg-stat-number mt-1 font-mono text-[24px] text-[var(--lime)]">
                      {Math.round(evalReport.generator_verified_rate * 100)}%
                    </div>
                  </div>
                  <div className="rounded-[16px] border border-[var(--glass-border-subtle)] bg-[var(--surface-subtle)] p-3.5">
                    <div className="lg-section-label">Critic true positive rate</div>
                    <div className="lg-stat-number mt-1 font-mono text-[24px] text-[var(--cobalt-text)]">
                      {Math.round(evalReport.critic_true_positive_rate * 100)}%
                    </div>
                  </div>
                  <div className="rounded-[16px] border border-[var(--glass-border-subtle)] bg-[var(--surface-subtle)] p-3.5">
                    <div className="lg-section-label">Critic missed defects</div>
                    <div className="lg-stat-number mt-1 font-mono text-[24px] text-[var(--text-1)]">
                      {evalReport.critic_missed_defects}
                    </div>
                  </div>
                </div>
              )}
            </SurfaceCard>

            <SurfaceCard glass title={`Versioned prompts & policies (${versions.length})`}>
              <div className="space-y-2">
                {versions.map((v) => (
                  <div
                    key={v.version_id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-[16px] border border-[var(--glass-border-subtle)] bg-[var(--surface-subtle)] px-3.5 py-2.5 text-xs"
                  >
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-mono font-semibold text-[var(--text-1)]">
                          {v.component} @ {v.semantic_version}
                        </span>
                        <span
                          className={`rounded-full px-2 py-0.5 font-mono text-[10px] ${
                            v.status === 'active'
                              ? 'border border-[var(--lime-border)] bg-[var(--lime-soft)] text-[var(--lime)]'
                              : v.status === 'rolled_back'
                                ? 'border border-[var(--cobalt-border)] bg-[var(--cobalt-soft)] text-[var(--cobalt-text)]'
                                : 'bg-[var(--surface-secondary)] text-[var(--text-2)]'
                          }`}
                        >
                          {v.status}
                        </span>
                        {v.benchmark_score !== null && (
                          <span className="font-mono text-[10.5px] text-[var(--text-2)]">
                            score {Math.round(v.benchmark_score * 100)}%
                          </span>
                        )}
                      </div>
                      <div className="mt-1 truncate font-mono text-[11px] text-[var(--text-3)]">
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
                          className="lg-btn-cobalt px-3 py-1 text-[11px]"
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
                          className="lg-btn-secondary inline-flex items-center gap-1 px-3 py-1 text-[11px]"
                        >
                          <RotateCcw className="h-3 w-3" />
                          Restore version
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
