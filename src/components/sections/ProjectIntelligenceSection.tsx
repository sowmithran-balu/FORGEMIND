import React, { useEffect, useState } from 'react';
import { Brain, FileCode2, GitFork, Package, RefreshCw } from 'lucide-react';
import type { WorkspaceIntelligence } from '../../types/forgemind';
import { MaturityBadge, SectionHeader, SurfaceCard } from '../common/StatusBadges';
import { formatBytes } from '../../utils/languages';
import { engineClient, type GraphArchitecture } from '../../services/engineClient';

interface ProjectIntelligenceSectionProps {
  workspacePath: string;
  intelligence: WorkspaceIntelligence | null;
  loading: boolean;
  onRefresh: () => void;
  onOpenFile: (path: string) => void;
}

const PROGRESS_GRADIENTS = [
  'linear-gradient(90deg, var(--cobalt), var(--cobalt-text))',
  'linear-gradient(90deg, var(--cobalt), var(--lime))',
  'linear-gradient(90deg, var(--lime-dim), var(--lime))',
];

export const ProjectIntelligenceSection: React.FC<ProjectIntelligenceSectionProps> = ({
  workspacePath,
  intelligence,
  loading,
  onRefresh,
  onOpenFile,
}) => {
  const projectId = (workspacePath.split(/[\\/]/).pop() || 'forgemind').toLowerCase();
  const [graph, setGraph] = useState<GraphArchitecture | null>(null);
  const [untested, setUntested] = useState<string[]>([]);
  const [indexingGraph, setIndexingGraph] = useState(false);
  const [graphError, setGraphError] = useState<string | null>(null);

  const loadGraph = async () => {
    setIndexingGraph(true);
    setGraphError(null);
    try {
      await engineClient.indexGraph(projectId, workspacePath);
      const [arch, untestedList] = await Promise.all([
        engineClient.getGraph(projectId),
        engineClient.getUntestedModules(projectId),
      ]);
      setGraph(arch);
      setUntested(untestedList);
    } catch (err) {
      setGraphError(err instanceof Error ? err.message : 'Python engine graph service offline');
    } finally {
      setIndexingGraph(false);
    }
  };

  useEffect(() => {
    loadGraph();
  }, [workspacePath]);

  const rawLanguages = intelligence?.languages as unknown;
  const languageRows: Array<{ language: string; files: number; lines: number }> = Array.isArray(rawLanguages)
    ? rawLanguages
    : rawLanguages && typeof rawLanguages === 'object'
      ? Object.entries(rawLanguages as Record<string, number>)
          .map(([language, lines]) => ({ language, files: 0, lines: Number(lines) || 0 }))
          .sort((a, b) => b.lines - a.lines)
      : [];
  const maxLines = Math.max(1, ...languageRows.map((l) => l.lines || l.files || 1));
  const largestRows = (intelligence?.largestFiles ?? []).map((f) => {
    const item = f as { relativePath?: string; path?: string; size?: number; lines?: number };
    const rel = item.relativePath || item.path || '';
    return { relativePath: rel, size: item.size ?? 0, lines: item.lines ?? 0 };
  });

  const moduleNodes = (graph?.nodes ?? []).filter((n) => n.kind === 'module').slice(0, 18);
  const positionedNodes = moduleNodes.map((n, idx) => {
    const angle = (idx / Math.max(1, moduleNodes.length)) * Math.PI * 2 - Math.PI / 2;
    return {
      ...n,
      x: 260 + Math.cos(angle) * 160,
      y: 135 + Math.sin(angle) * 95,
    };
  });
  const nodePosById = new Map(positionedNodes.map((n) => [n.node_id, n]));
  const visibleEdges = (graph?.edges ?? []).filter(
    (e) => nodePosById.has(e.source_id) && nodePosById.has(e.target_id)
  );

  return (
    <div className="flex h-full flex-col overflow-hidden rounded-[20px]">
      <SectionHeader
        title="Project intelligence"
        subtitle="Workspace telemetry, AST semantic architecture graph, and untested module hotspot detector."
        maturity={graph ? 'live' : 'hybrid'}
        actions={
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={loadGraph}
              disabled={indexingGraph}
              className="lg-btn-cobalt inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs disabled:opacity-50"
            >
              <GitFork className={`h-3.5 w-3.5 ${indexingGraph ? 'animate-spin' : ''}`} />
              {indexingGraph ? 'Indexing AST...' : 'Index code graph'}
            </button>
            <button
              type="button"
              onClick={onRefresh}
              disabled={loading}
              className="lg-btn-secondary inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
              {loading ? 'Scanning...' : 'Rescan workspace'}
            </button>
          </div>
        }
      />

      <div className="flex-1 space-y-3 overflow-y-auto p-3">
        {/* KPI Row (12px gap, glass-2 20px cards) */}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <SurfaceCard glass title="Indexed source files" badge={<MaturityBadge level="live" compact />}>
            <div className="lg-stat-number font-mono text-[var(--text-1)]">
              {intelligence?.totalFiles ?? '—'}
            </div>
            <div className="mt-1.5 text-xs text-[var(--text-2)]">
              {graph
                ? `${graph.module_count} graph modules · ${graph.symbol_count} AST symbols`
                : 'Excludes node_modules, .git, dist'}
            </div>
          </SurfaceCard>

          <SurfaceCard glass title="Total lines of code" badge={<MaturityBadge level="live" compact />}>
            <div className="lg-stat-number font-mono text-[var(--cobalt-text)]">
              {intelligence ? intelligence.totalLines.toLocaleString() : '—'}
            </div>
            <div className="mt-1.5 text-xs text-[var(--text-2)]">
              {intelligence?.scannedAt && !Number.isNaN(Date.parse(intelligence.scannedAt))
                ? `Scanned at ${new Date(intelligence.scannedAt).toLocaleTimeString()}`
                : 'Workspace scan complete'}
            </div>
          </SurfaceCard>

          <SurfaceCard glass title="Workspace footprint" badge={<MaturityBadge level="live" compact />}>
            <div
              className="lg-stat-number font-mono text-[var(--lime)]"
              style={{ textShadow: '0 0 24px rgba(212, 255, 36, 0.35)' }}
            >
              {(() => {
                if (!intelligence) return '—';
                const bytes =
                  typeof intelligence.totalBytes === 'number' && !Number.isNaN(intelligence.totalBytes)
                    ? intelligence.totalBytes
                    : largestRows.reduce((sum, f) => sum + (f.size || 0), 0);
                return bytes > 0 ? formatBytes(bytes) : '—';
              })()}
            </div>
            <div className="mt-1.5 text-xs text-[var(--text-2)]">
              {intelligence?.packageManifest
                ? `${intelligence.packageManifest.dependenciesCount} deps • ${intelligence.packageManifest.devDependenciesCount} devDeps`
                : 'No package.json detected'}
            </div>
          </SurfaceCard>
        </div>

        {/* Interactive Semantic Dependency Graph */}
        <SurfaceCard
          glass
          title="Architecture dependency graph"
          badge={<Brain className="h-4 w-4 text-[var(--cobalt-text)]" />}
        >
          {graphError ? (
            <div className="py-3 text-xs text-[var(--text-2)]">
              Backend graph indexer offline ({graphError}). Start Python engine to render AST module edges.
            </div>
          ) : positionedNodes.length === 0 ? (
            <div className="py-3 text-xs text-[var(--text-2)]">No module nodes indexed yet.</div>
          ) : (
            <div className="grid grid-cols-1 gap-3 lg:grid-cols-3">
              <div className="lg:col-span-2 overflow-hidden rounded-[16px] border border-[var(--glass-border-subtle)] bg-[var(--bg-deep)] p-2">
                <svg viewBox="0 0 520 270" className="h-[260px] w-full">
                  {visibleEdges.map((e, idx) => {
                    const src = nodePosById.get(e.source_id)!;
                    const dst = nodePosById.get(e.target_id)!;
                    return (
                      <line
                        key={idx}
                        x1={src.x}
                        y1={src.y}
                        x2={dst.x}
                        y2={dst.y}
                        stroke="var(--glass-border)"
                        strokeWidth={1}
                      />
                    );
                  })}
                  {positionedNodes.map((n) => (
                    <g
                      key={n.node_id}
                      onClick={() => onOpenFile(`${workspacePath}/${n.file_path}`)}
                      className="cursor-pointer"
                    >
                      <circle
                        cx={n.x}
                        cy={n.y}
                        r={5}
                        fill="var(--cobalt)"
                        stroke="var(--cobalt-text)"
                        strokeWidth={1.5}
                      />
                      <text
                        x={n.x + 8}
                        y={n.y + 3}
                        fill="var(--text-2)"
                        fontSize="9.5"
                        fontFamily="monospace"
                      >
                        {n.name.split('/').pop()}
                      </text>
                    </g>
                  ))}
                </svg>
              </div>
              <div className="space-y-2">
                <div className="lg-section-label">
                  Untested modules detected ({untested.length})
                </div>
                <div className="max-h-[225px] space-y-1.5 overflow-y-auto pr-1">
                  {untested.slice(0, 14).map((rel) => (
                    <button
                      key={rel}
                      type="button"
                      onClick={() => onOpenFile(`${workspacePath}/${rel}`)}
                      className="block w-full truncate rounded-full border border-[var(--glass-border-subtle)] bg-[var(--surface-subtle)] px-3 py-1.5 text-left font-mono text-[11px] text-[var(--text-2)] transition-colors hover:border-[var(--cobalt-border)] hover:bg-[var(--surface-hover)] hover:text-[var(--text-1)]"
                    >
                      {rel}
                    </button>
                  ))}
                  {untested.length === 0 && (
                    <div className="text-xs text-[var(--text-3)]">No untested module alerts.</div>
                  )}
                </div>
              </div>
            </div>
          )}
        </SurfaceCard>

        <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
          {/* Language Distribution */}
          <SurfaceCard glass title="Language distribution" badge={<MaturityBadge level="live" compact />}>
            {!intelligence || languageRows.length === 0 ? (
              <div className="text-xs text-[var(--text-3)]">No source files found.</div>
            ) : (
              <div className="space-y-3">
                {languageRows.slice(0, 10).map((lang, idx) => {
                  const pct = Math.max(4, Math.round(((lang.lines || lang.files) / maxLines) * 100));
                  const barBg = PROGRESS_GRADIENTS[idx % PROGRESS_GRADIENTS.length];
                  return (
                    <div key={lang.language} className="space-y-1.5">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-medium text-[var(--text-1)]">{lang.language}</span>
                        <span className="font-mono text-[11px] text-[var(--text-2)]">
                          {lang.files > 0 ? `${lang.files} files • ` : ''}{lang.lines.toLocaleString()} lines
                        </span>
                      </div>
                      <div className="h-[6px] w-full overflow-hidden rounded-full bg-[var(--surface-tile)]">
                        <div
                          className="h-full rounded-full"
                          style={{ width: `${pct}%`, background: barBg }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </SurfaceCard>

          {/* Package Manifest + Largest Files */}
          <div className="space-y-3">
            <SurfaceCard
              glass
              title="Package manifest"
              badge={<Package className="h-4 w-4 text-[var(--cobalt-text)]" />}
            >
              {intelligence?.packageManifest ? (
                <div className="space-y-2.5 text-xs">
                  <div className="flex items-center justify-between font-mono">
                    <span className="text-[var(--text-1)]">
                      {intelligence.packageManifest.name}@{intelligence.packageManifest.version}
                    </span>
                    <span className="text-[var(--cobalt-text)]">
                      {Object.keys(intelligence.packageManifest.scripts).length} scripts
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {intelligence.packageManifest.dependencies.map((dep) => (
                      <span
                        key={dep}
                        className="rounded-full border border-[var(--glass-border-subtle)] bg-[var(--surface-subtle)] px-2.5 py-0.5 font-mono text-[10.5px] text-[var(--text-2)]"
                      >
                        {dep}
                      </span>
                    ))}
                  </div>
                </div>
              ) : (
                <div className="text-xs text-[var(--text-3)]">No package.json in workspace root.</div>
              )}
            </SurfaceCard>

            <SurfaceCard
              glass
              title="Largest source files"
              badge={<FileCode2 className="h-4 w-4 text-[var(--cobalt-text)]" />}
            >
              <div className="space-y-1">
                {largestRows.map((f, idx) => (
                  <button
                    key={f.relativePath || `largest-${idx}`}
                    type="button"
                    onClick={() => onOpenFile(`${workspacePath}/${f.relativePath}`)}
                    className="flex w-full items-center justify-between rounded-full px-3 py-1.5 text-left text-xs text-[var(--text-1)] transition-colors hover:bg-[var(--surface-hover)]"
                  >
                    <span className="truncate font-mono text-[11px]">{f.relativePath}</span>
                    <span className="shrink-0 font-mono text-[10.5px] text-[var(--text-3)]">
                      {f.lines}L • {formatBytes(f.size)}
                    </span>
                  </button>
                ))}
              </div>
            </SurfaceCard>
          </div>
        </div>
      </div>
    </div>
  );
};
