import React, { useEffect, useState } from 'react';
import { BookOpen, Compass, Play, Plus, Trash2 } from 'lucide-react';
import { MaturityBadge, SectionHeader, SurfaceCard } from '../common/StatusBadges';
import { engineClient, type ResearchReportRecord } from '../../services/engineClient';

interface ResearchNote {
  id: string;
  title: string;
  hypothesis: string;
  status: 'investigating' | 'validated' | 'rejected';
  updatedAt: string;
}

export const ResearchStudioSection: React.FC<{ workspacePath: string }> = ({ workspacePath }) => {
  const projectId = (workspacePath.split(/[\\/]/).pop() || 'forgemind').toLowerCase();
  const storageKey = `forgemind.research.${workspacePath}`;

  const [notes, setNotes] = useState<ResearchNote[]>([]);
  const [title, setTitle] = useState('');
  const [hypothesis, setHypothesis] = useState('');

  // Backend Automated Research Engine
  const [question, setQuestion] = useState('');
  const [urlsText, setUrlsText] = useState('');
  const [runningResearch, setRunningResearch] = useState(false);
  const [researchError, setResearchError] = useState<string | null>(null);
  const [report, setReport] = useState<ResearchReportRecord | null>(null);

  useEffect(() => {
    try {
      const raw = localStorage.getItem(storageKey);
      setNotes(raw ? JSON.parse(raw) : []);
    } catch {
      setNotes([]);
    }
  }, [storageKey]);

  const persist = (next: ResearchNote[]) => {
    setNotes(next);
    try {
      localStorage.setItem(storageKey, JSON.stringify(next));
    } catch {
      // ignore quota error
    }
  };

  const handleAdd = (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !hypothesis.trim()) return;
    persist([
      {
        id: `${Date.now()}`,
        title: title.trim(),
        hypothesis: hypothesis.trim(),
        status: 'investigating',
        updatedAt: new Date().toLocaleString(),
      },
      ...notes,
    ]);
    setTitle('');
    setHypothesis('');
  };

  const handleRunSynthesis = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!question.trim()) return;
    setRunningResearch(true);
    setResearchError(null);
    try {
      const urls = urlsText
        .split(/\r?\n/)
        .map((u) => u.trim())
        .filter(Boolean);
      const res = await engineClient.runResearch({
        project_id: projectId,
        workspace_root: workspacePath,
        question: question.trim(),
        urls,
      });
      setReport(res);
    } catch (err) {
      setResearchError(err instanceof Error ? err.message : 'Research synthesis failed');
    } finally {
      setRunningResearch(false);
    }
  };

  return (
    <div className="flex h-full flex-col overflow-hidden rounded-[20px]">
      <SectionHeader
        title="Research studio"
        subtitle="Grounded codebase & allowlisted documentation synthesis + workspace engineering hypotheses."
        maturity="hybrid"
      />

      <div className="flex-1 space-y-3 overflow-y-auto p-3">
        {/* Live Backend Automated Codebase + Docs Synthesis */}
        <SurfaceCard
          glass
          title="Automated codebase & allowlisted docs synthesis"
          badge={<Compass className="h-4 w-4 text-[var(--cobalt-text)]" />}
        >
          <form onSubmit={handleRunSynthesis} className="space-y-3">
            <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
              <div>
                <label className="lg-section-label mb-1 block">Research question</label>
                <input
                  value={question}
                  onChange={(e) => setQuestion(e.target.value)}
                  placeholder="e.g., How are verification gates enforced across agents and truth engine?"
                  className="w-full rounded-full border border-[var(--glass-border)] bg-[var(--bg-deep)] px-3.5 py-2 text-xs text-[var(--text-1)] placeholder:text-[var(--text-3)] outline-none focus:border-[var(--cobalt-text)]"
                />
              </div>
              <div>
                <label className="lg-section-label mb-1 block">
                  Allowlisted URLs (optional, one per line)
                </label>
                <input
                  value={urlsText}
                  onChange={(e) => setUrlsText(e.target.value)}
                  placeholder="https://docs.python.org/3/..."
                  className="w-full rounded-full border border-[var(--glass-border)] bg-[var(--bg-deep)] px-3.5 py-2 text-xs text-[var(--text-1)] placeholder:text-[var(--text-3)] outline-none focus:border-[var(--cobalt-text)]"
                />
              </div>
            </div>
            <button
              type="submit"
              disabled={runningResearch || !question.trim()}
              className="lg-btn-cobalt inline-flex items-center gap-1.5 px-4 py-1.5 text-xs disabled:opacity-40"
            >
              <Play className="h-3.5 w-3.5" />
              {runningResearch ? 'Synthesizing...' : 'Run grounded research'}
            </button>
          </form>

          {researchError && (
            <div className="mt-3 rounded-[16px] border border-[var(--lime-border)] bg-[var(--lime-soft)] p-3 text-xs text-[var(--lime)]">
              {researchError}
            </div>
          )}

          {report && (
            <div className="mt-4 space-y-3 rounded-[16px] border border-[var(--glass-border-subtle)] bg-[var(--surface-subtle)] p-3.5 text-xs">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-[var(--text-1)]">{report.question}</span>
                <span className="font-mono text-[10.5px] text-[var(--text-3)]">
                  Report {report.report_id}
                </span>
              </div>
              <p className="text-[var(--text-1)]">{report.executive_summary}</p>
              {report.relevant_files_and_symbols.length > 0 && (
                <div>
                  <div className="mb-1 font-medium text-[var(--cobalt-text)]">Relevant files &amp; symbols</div>
                  <ul className="list-disc space-y-0.5 pl-4 font-mono text-[11px] text-[var(--text-2)]">
                    {report.relevant_files_and_symbols.slice(0, 8).map((s, idx) => (
                      <li key={idx}>{s}</li>
                    ))}
                  </ul>
                </div>
              )}
              {report.implementation_recommendations.length > 0 && (
                <div>
                  <div className="mb-1 font-medium text-[var(--lime)]">Recommendations</div>
                  <ul className="list-disc space-y-0.5 pl-4 text-[var(--text-2)]">
                    {report.implementation_recommendations.map((r, idx) => (
                      <li key={idx}>{r}</li>
                    ))}
                  </ul>
                </div>
              )}
              {report.risks_and_uncertainties.length > 0 && (
                <div>
                  <div className="mb-1 font-medium text-[var(--cobalt-text)]">Risks &amp; uncertainties</div>
                  <ul className="list-disc space-y-0.5 pl-4 text-[var(--text-2)]">
                    {report.risks_and_uncertainties.map((r, idx) => (
                      <li key={idx}>{r}</li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}
        </SurfaceCard>

        <div className="grid grid-cols-1 gap-3 lg:grid-cols-3">
          <SurfaceCard glass title="New technical hypothesis" badge={<MaturityBadge level="live" compact />}>
            <form onSubmit={handleAdd} className="space-y-3">
              <div>
                <label className="lg-section-label mb-1 block">Investigation topic</label>
                <input
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="e.g., Evaluate SQLite vs DuckDB for telemetry"
                  className="w-full rounded-full border border-[var(--glass-border)] bg-[var(--bg-deep)] px-3.5 py-2 text-xs text-[var(--text-1)] placeholder:text-[var(--text-3)] outline-none focus:border-[var(--cobalt-text)]"
                />
              </div>
              <div>
                <label className="lg-section-label mb-1 block">Hypothesis / findings</label>
                <textarea
                  rows={4}
                  value={hypothesis}
                  onChange={(e) => setHypothesis(e.target.value)}
                  placeholder="Document benchmark criteria, assumptions, or trade-offs..."
                  className="w-full resize-none rounded-[16px] border border-[var(--glass-border)] bg-[var(--bg-deep)] p-3 text-xs text-[var(--text-1)] placeholder:text-[var(--text-3)] outline-none focus:border-[var(--cobalt-text)]"
                />
              </div>
              <button
                type="submit"
                className="lg-btn-cobalt inline-flex items-center gap-1.5 px-4 py-1.5 text-xs"
              >
                <Plus className="h-3.5 w-3.5" />
                Save research note
              </button>
            </form>
          </SurfaceCard>

          <div className="space-y-3 lg:col-span-2">
            <SurfaceCard
              glass
              title={`Workspace research notes (${notes.length})`}
              badge={<BookOpen className="h-4 w-4 text-[var(--cobalt-text)]" />}
            >
              {notes.length === 0 ? (
                <div className="py-6 text-center text-xs text-[var(--text-3)]">
                  No local research notes recorded for this workspace yet.
                </div>
              ) : (
                <div className="space-y-2.5">
                  {notes.map((note) => (
                    <div
                      key={note.id}
                      className="rounded-[16px] border border-[var(--glass-border-subtle)] bg-[var(--surface-subtle)] p-3.5"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="text-xs font-semibold text-[var(--text-1)]">{note.title}</div>
                          <div className="mt-0.5 font-mono text-[10.5px] text-[var(--text-3)]">
                            {note.updatedAt}
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <select
                            value={note.status}
                            onChange={(e) =>
                              persist(
                                notes.map((n) =>
                                  n.id === note.id
                                    ? { ...n, status: e.target.value as ResearchNote['status'] }
                                    : n
                                )
                              )
                            }
                            className="rounded-full border border-[var(--glass-border)] bg-[var(--bg-deep)] px-2.5 py-0.5 font-mono text-[10.5px] text-[var(--text-1)] outline-none"
                          >
                            <option value="investigating">Investigating</option>
                            <option value="validated">Validated</option>
                            <option value="rejected">Rejected</option>
                          </select>
                          <button
                            type="button"
                            aria-label={`Delete research note ${note.title}`}
                            onClick={() => persist(notes.filter((n) => n.id !== note.id))}
                            className="rounded-full p-1 text-[var(--text-2)] hover:bg-[var(--surface-hover)] hover:text-[var(--text-1)]"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                      <p className="mt-2 whitespace-pre-wrap text-xs leading-relaxed text-[var(--text-2)]">
                        {note.hypothesis}
                      </p>
                    </div>
                  ))}
                </div>
              )}
            </SurfaceCard>
          </div>
        </div>
      </div>
    </div>
  );
};
