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
    <div className="flex h-full flex-col bg-[#1E1F23]">
      <SectionHeader
        title="Research Studio"
        subtitle="Grounded codebase & allowlisted documentation synthesis + workspace engineering hypotheses."
        maturity="hybrid"
      />

      <div className="flex-1 space-y-4 overflow-y-auto p-5">
        {/* Live Backend Automated Codebase + Docs Synthesis */}
        <SurfaceCard
          title="Automated Codebase & Allowlisted Docs Synthesis"
          badge={<Compass className="h-4 w-4 text-[#3B82F6]" />}
        >
          <form onSubmit={handleRunSynthesis} className="space-y-3">
            <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
              <div>
                <label className="mb-1 block text-[11px] text-[#8A8F98]">Research Question</label>
                <input
                  value={question}
                  onChange={(e) => setQuestion(e.target.value)}
                  placeholder="e.g., How are verification gates enforced across agents and truth engine?"
                  className="w-full rounded border border-[#2E323B] bg-[#141518] px-2.5 py-1.5 text-xs text-[#E4E4E7] outline-none focus:border-[#3B82F6]"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] text-[#8A8F98]">
                  Allowlisted URLs (optional, one per line)
                </label>
                <input
                  value={urlsText}
                  onChange={(e) => setUrlsText(e.target.value)}
                  placeholder="https://docs.python.org/3/..."
                  className="w-full rounded border border-[#2E323B] bg-[#141518] px-2.5 py-1.5 text-xs text-[#E4E4E7] outline-none focus:border-[#3B82F6]"
                />
              </div>
            </div>
            <button
              type="submit"
              disabled={runningResearch || !question.trim()}
              className="inline-flex items-center gap-1.5 rounded bg-[#2563EB] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#1D4ED8] disabled:opacity-40"
            >
              <Play className="h-3.5 w-3.5" />
              {runningResearch ? 'Synthesizing...' : 'Run Grounded Research'}
            </button>
          </form>

          {researchError && (
            <div className="mt-3 rounded border border-amber-500/40 bg-amber-500/10 p-2.5 text-xs text-amber-300">
              {researchError}
            </div>
          )}

          {report && (
            <div className="mt-4 space-y-3 rounded border border-[#2A2D34] bg-[#18191C] p-3 text-xs">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-[#F4F4F5]">{report.question}</span>
                <span className="font-mono text-[10px] text-[#6B7280]">
                  Report {report.report_id}
                </span>
              </div>
              <p className="text-[#D4D4D8]">{report.executive_summary}</p>
              {report.relevant_files_and_symbols.length > 0 && (
                <div>
                  <div className="mb-1 font-medium text-[#93C5FD]">Relevant Files &amp; Symbols</div>
                  <ul className="list-disc space-y-0.5 pl-4 font-mono text-[11px] text-[#B4B8C0]">
                    {report.relevant_files_and_symbols.slice(0, 8).map((s, idx) => (
                      <li key={idx}>{s}</li>
                    ))}
                  </ul>
                </div>
              )}
              {report.implementation_recommendations.length > 0 && (
                <div>
                  <div className="mb-1 font-medium text-emerald-300">Recommendations</div>
                  <ul className="list-disc space-y-0.5 pl-4 text-[#B4B8C0]">
                    {report.implementation_recommendations.map((r, idx) => (
                      <li key={idx}>{r}</li>
                    ))}
                  </ul>
                </div>
              )}
              {report.risks_and_uncertainties.length > 0 && (
                <div>
                  <div className="mb-1 font-medium text-amber-300">Risks &amp; Uncertainties</div>
                  <ul className="list-disc space-y-0.5 pl-4 text-[#B4B8C0]">
                    {report.risks_and_uncertainties.map((r, idx) => (
                      <li key={idx}>{r}</li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}
        </SurfaceCard>

        <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
          <SurfaceCard title="New Technical Hypothesis" badge={<MaturityBadge level="live" compact />}>
            <form onSubmit={handleAdd} className="space-y-3">
              <div>
                <label className="mb-1 block text-[11px] text-[#8A8F98]">Investigation Topic</label>
                <input
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="e.g., Evaluate SQLite vs DuckDB for telemetry"
                  className="w-full rounded border border-[#2E323B] bg-[#141518] px-2.5 py-1.5 text-xs text-[#E4E4E7] outline-none focus:border-[#3B82F6]"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] text-[#8A8F98]">Hypothesis / Findings</label>
                <textarea
                  rows={4}
                  value={hypothesis}
                  onChange={(e) => setHypothesis(e.target.value)}
                  placeholder="Document benchmark criteria, assumptions, or trade-offs..."
                  className="w-full resize-none rounded border border-[#2E323B] bg-[#141518] p-2.5 text-xs text-[#E4E4E7] outline-none focus:border-[#3B82F6]"
                />
              </div>
              <button
                type="submit"
                className="inline-flex items-center gap-1.5 rounded bg-[#2563EB] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#1D4ED8]"
              >
                <Plus className="h-3.5 w-3.5" />
                Save Research Note
              </button>
            </form>
          </SurfaceCard>

          <div className="space-y-4 lg:col-span-2">
            <SurfaceCard
              title={`Workspace Research Notes (${notes.length})`}
              badge={<BookOpen className="h-4 w-4 text-[#3B82F6]" />}
            >
              {notes.length === 0 ? (
                <div className="py-6 text-center text-xs text-[#6B7280]">
                  No local research notes recorded for this workspace yet.
                </div>
              ) : (
                <div className="space-y-2.5">
                  {notes.map((note) => (
                    <div
                      key={note.id}
                      className="rounded border border-[#2A2D34] bg-[#18191C] p-3"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="text-xs font-semibold text-[#E4E4E7]">{note.title}</div>
                          <div className="mt-0.5 font-mono text-[10px] text-[#6B7280]">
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
                            className="rounded border border-[#2E323B] bg-[#141518] px-2 py-0.5 font-mono text-[10px] text-[#D4D4D8]"
                          >
                            <option value="investigating">INVESTIGATING</option>
                            <option value="validated">VALIDATED</option>
                            <option value="rejected">REJECTED</option>
                          </select>
                          <button
                            type="button"
                            onClick={() => persist(notes.filter((n) => n.id !== note.id))}
                            className="rounded p-1 text-[#7D838D] hover:bg-rose-500/20 hover:text-rose-300"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                      <p className="mt-2 whitespace-pre-wrap text-xs leading-relaxed text-[#B4B8C0]">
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
