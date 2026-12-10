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
      setGraphError(err instanceof Error ? err.message : 'Python Engine graph service offline');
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
    <div className="flex h-full flex-col bg-[#1E1F23]">
      <SectionHeader
        title="Project Intelligence"
        subtitle="Workspace telemetry + AST/Import Semantic Architecture Graph & Untested Module Hotspot Detector."
        maturity={graph ? 'live' : 'hybrid'}
        actions={
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={loadGraph}
              disabled={indexingGraph}
              className="inline-flex items-center gap-1.5 rounded border border-[#2E323B] bg-[#212328] px-3 py-1.5 text-xs font-medium text-[#D4D4D8] hover:bg-[#2A2D34] disabled:opacity-50"
            >
              <GitFork className={`h-3.5 w-3.5 ${indexingGraph ? 'animate-spin' : ''}`} />
              {indexingGraph ? 'Indexing AST...' : 'Index Code Graph'}
            </button>
            <button
              type="button"
              onClick={onRefresh}
              disabled={loading}
              className="inline-flex items-center gap-1.5 rounded border border-[#2E323B] bg-[#212328] px-3 py-1.5 text-xs font-medium text-[#D4D4D8] hover:bg-[#2A2D34] disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
              {loading ? 'Scanning...' : 'Rescan Workspace'}
            </button>
          </div>
        }
      />

      <div className="flex-1 space-y-4 overflow-y-auto p-5">
        {/* KPI Row */}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <SurfaceCard title="Indexed Source Files" badge={<MaturityBadge level="live" compact />}>
            <div className="font-mono text-2xl font-bold text-[#F4F4F5]">
              {intelligence?.totalFiles ?? '—'}
            </div>
            <div className="mt-1 text-xs text-[#8A8F98]">
              {graph
                ? `${graph.module_count} graph modules · ${graph.symbol_count} AST symbols`
                : 'Excludes node_modules, .git, dist'}
            </div>
          </SurfaceCard>

          <SurfaceCard title="Total Lines of Code" badge={<MaturityBadge level="live" compact />}>
            <div className="font-mono text-2xl font-bold text-[#93C5FD]">
              {intelligence ? intelligence.totalLines.toLocaleString() : '—'}
            </div>
            <div className="mt-1 text-xs text-[#8A8F98]">
              {intelligence?.scannedAt && !Number.isNaN(Date.parse(intelligence.scannedAt))
                ? `Scanned at ${new Date(intelligence.scannedAt).toLocaleTimeString()}`
                : 'Workspace scan complete'}
            </div>
          </SurfaceCard>

          <SurfaceCard title="Workspace Footprint" badge={<MaturityBadge level="live" compact />}>
            <div className="font-mono text-2xl font-bold text-[#D4D4D8]">
              {(() => {
                if (!intelligence) return '—';
                const bytes =
                  typeof intelligence.totalBytes === 'number' && !Number.isNaN(intelligence.totalBytes)
                    ? intelligence.totalBytes
                    : largestRows.reduce((sum, f) => sum + (f.size || 0), 0);
                return bytes > 0 ? formatBytes(bytes) : '—';
              })()}
            </div>
            <div className="mt-1 text-xs text-[#8A8F98]">
              {intelligence?.packageManifest
                ? `${intelligence.packageManifest.dependenciesCount} deps • ${intelligence.packageManifest.devDependenciesCount} devDeps`
                : 'No package.json detected'}
            </div>
          </SurfaceCard>
        </div>

        {/* Interactive Semantic Dependency Graph */}
        <SurfaceCard
          title="Architecture Dependency Graph"
          badge={<Brain className="h-4 w-4 text-[#3B82F6]" />}
        >
          {graphError ? (
            <div className="py-4 text-xs text-[#8A8F98]">
              Backend graph indexer offline ({graphError}). Start Python Engine to render AST module edges.
            </div>
          ) : positionedNodes.length === 0 ? (
            <div className="py-4 text-xs text-[#8A8F98]">No module nodes indexed yet.</div>
          ) : (
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
              <div className="lg:col-span-2 overflow-hidden rounded border border-[#2A2D34] bg-[#141518] p-2">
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
                        stroke="#2E323B"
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
                        fill="#3B82F6"
                        stroke="#1E1F23"
                        strokeWidth={1.5}
                      />
                      <text
                        x={n.x + 8}
                        y={n.y + 3}
                        fill="#B4B8C0"
                        fontSize="9"
                        fontFamily="monospace"
                      >
                        {n.name.split('/').pop()}
                      </text>
                    </g>
                  ))}
                </svg>
              </div>
              <div className="space-y-2">
                <div className="text-[11px] font-medium text-[#D4D4D8]">
                  Untested Modules Detected ({untested.length})
                </div>
                <div className="max-h-[225px] space-y-1 overflow-y-auto pr-1">
                  {untested.slice(0, 14).map((rel) => (
                    <button
                      key={rel}
                      type="button"
                      onClick={() => onOpenFile(`${workspacePath}/${rel}`)}
                      className="block w-full truncate rounded border border-[#25272D] bg-[#18191C] px-2 py-1 text-left font-mono text-[10.5px] text-[#9CA3AF] hover:border-[#3B82F6] hover:text-white"
                    >
                      {rel}
                    </button>
                  ))}
                  {untested.length === 0 && (
                    <div className="text-xs text-[#6B7280]">No untested module alerts.</div>
                  )}
                </div>
              </div>
            </div>
          )}
        </SurfaceCard>

        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {/* Language Distribution */}
          <SurfaceCard title="Language Distribution" badge={<MaturityBadge level="live" compact />}>
            {!intelligence || languageRows.length === 0 ? (
              <div className="text-xs text-[#6B7280]">No source files found.</div>
            ) : (
              <div className="space-y-2.5">
                {languageRows.slice(0, 10).map((lang) => {
                  const pct = Math.max(4, Math.round(((lang.lines || lang.files) / maxLines) * 100));
                  return (
                    <div key={lang.language} className="space-y-1">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-medium text-[#E4E4E7]">{lang.language}</span>
                        <span className="font-mono text-[11px] text-[#8A8F98]">
                          {lang.files > 0 ? `${lang.files} files • ` : ''}{lang.lines.toLocaleString()} lines
                        </span>
                      </div>
                      <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#25272D]">
                        <div className="h-full rounded-full bg-[#3B82F6]" style={{ width: `${pct}%` }} />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </SurfaceCard>

          {/* Package Manifest + Largest Files */}
          <div className="space-y-4">
            <SurfaceCard
              title="Package Manifest"
              badge={<Package className="h-4 w-4 text-[#3B82F6]" />}
            >
              {intelligence?.packageManifest ? (
                <div className="space-y-2.5 text-xs">
                  <div className="flex items-center justify-between font-mono">
                    <span className="text-[#E4E4E7]">
                      {intelligence.packageManifest.name}@{intelligence.packageManifest.version}
                    </span>
                    <span className="text-[#93C5FD]">
                      {Object.keys(intelligence.packageManifest.scripts).length} scripts
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {intelligence.packageManifest.dependencies.map((dep) => (
                      <span
                        key={dep}
                        className="rounded border border-[#2A2D34] bg-[#18191C] px-2 py-0.5 font-mono text-[10px] text-[#B4B8C0]"
                      >
                        {dep}
                      </span>
                    ))}
                  </div>
                </div>
              ) : (
                <div className="text-xs text-[#6B7280]">No package.json in workspace root.</div>
              )}
            </SurfaceCard>

            <SurfaceCard
              title="Largest Source Files"
              badge={<FileCode2 className="h-4 w-4 text-[#3B82F6]" />}
            >
              <div className="space-y-1">
                {largestRows.map((f, idx) => (
                  <button
                    key={f.relativePath || `largest-${idx}`}
                    type="button"
                    onClick={() => onOpenFile(`${workspacePath}/${f.relativePath}`)}
                    className="flex w-full items-center justify-between rounded px-2 py-1 text-left text-xs text-[#D4D4D8] hover:bg-[#2A2D34]"
                  >
                    <span className="truncate font-mono text-[11px]">{f.relativePath}</span>
                    <span className="shrink-0 font-mono text-[10px] text-[#6B7280]">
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
