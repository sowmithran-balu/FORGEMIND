"""Research Studio — evidence-grounded technical research without fabricated citations."""

from __future__ import annotations

import re
import uuid
from urllib.parse import urlparse

import httpx
from bs4 import BeautifulSoup

from ..graph import ProjectIntelligenceGraph
from ..memory import ExperienceMemoryService
from ..security import ActorContext, Permission, PromptInjectionGuard, SecurityGovernanceService
from .models import (
    AlternativeOption,
    ConflictNote,
    EvidenceRow,
    ResearchReport,
    SourceRecord,
)

OFFICIAL_DOMAINS = {
    "docs.python.org",
    "developer.mozilla.org",
    "nodejs.org",
    "react.dev",
    "typescriptlang.org",
    "www.typescriptlang.org",
    "postgresql.org",
    "www.postgresql.org",
    "langchain-ai.github.io",
}
REGISTRY_DOMAINS = {"pypi.org", "registry.npmjs.org"}
VERSION_RE = re.compile(r"\bv?\d+\.\d+(?:\.\d+)?\b")


class ResearchStudioService:
    """Executes verifiable technical research connected to project graph and Experience Memory."""

    def __init__(
        self,
        security: SecurityGovernanceService,
        memory: ExperienceMemoryService,
        graph: ProjectIntelligenceGraph,
    ) -> None:
        self.security = security
        self.memory = memory
        self.graph = graph
        self._reports: dict[str, ResearchReport] = {}

    @staticmethod
    def assess_credibility(url: str) -> tuple[str, float]:
        host = (urlparse(url).hostname or "").lower()
        if host in OFFICIAL_DOMAINS:
            return "official_docs", 0.95
        if host in REGISTRY_DOMAINS:
            return "registry", 0.88
        if host.endswith(".org") or host.endswith(".gov") or host.endswith(".edu"):
            return "standards_body", 0.85
        return "unverified", 0.45

    def fetch_allowlisted_source(
        self, actor: ActorContext, url: str, timeout_sec: float = 8.0
    ) -> tuple[SourceRecord, str]:
        decision = self.security.authorize(
            actor,
            Permission.NETWORK,
            action="research:fetch_source",
            resource=url,
            agent_name="researcher",
        )
        tier, score = self.assess_credibility(url)
        src_id = f"src-{uuid.uuid4().hex[:8]}"

        if not decision.allowed:
            return (
                SourceRecord(
                    source_id=src_id,
                    url=url,
                    title="Blocked by Network Policy",
                    credibility_tier=tier,
                    credibility_score=score,
                    fetched_ok=False,
                    fetch_error=decision.reason,
                ),
                "",
            )

        try:
            with httpx.Client(timeout=timeout_sec, follow_redirects=True) as client:
                resp = client.get(url)
                resp.raise_for_status()
                html = resp.text
            soup = BeautifulSoup(html, "html.parser")
            title = (soup.title.string.strip() if soup.title and soup.title.string else url)
            pub_meta = soup.find("meta", attrs={"property": "article:published_time"}) or soup.find(
                "meta", attrs={"name": "date"}
            )
            pub_date = (
                pub_meta.get("content")
                if pub_meta and pub_meta.get("content")
                else resp.headers.get("last-modified")
            )
            body_text = soup.get_text(separator=" ", strip=True)[:4000]
            wrapped = PromptInjectionGuard.wrap_untrusted_data(body_text, source=url)
            ver_match = VERSION_RE.search(body_text)
            return (
                SourceRecord(
                    source_id=src_id,
                    url=url,
                    title=title[:140],
                    publication_date=pub_date,
                    detected_version=ver_match.group(0) if ver_match else None,
                    credibility_tier=tier,
                    credibility_score=score,
                    fetched_ok=True,
                ),
                wrapped,
            )
        except Exception as exc:
            return (
                SourceRecord(
                    source_id=src_id,
                    url=url,
                    title=url,
                    credibility_tier=tier,
                    credibility_score=score,
                    fetched_ok=False,
                    fetch_error=str(exc),
                ),
                "",
            )

    def run_research(
        self,
        actor: ActorContext,
        project_id: str,
        question: str,
        urls: list[str],
        scope_assumptions: list[str] | None = None,
    ) -> ResearchReport:
        sources: list[SourceRecord] = []
        evidence_rows: list[EvidenceRow] = []
        confirmed_facts: list[str] = []
        unknowns: list[str] = []
        conflicts: list[ConflictNote] = []

        versions_seen: dict[str, str] = {}
        for url in urls:
            src, text = self.fetch_allowlisted_source(actor, url)
            sources.append(src)
            if src.fetched_ok and text:
                snippet = text.splitlines()[1][:240] if len(text.splitlines()) > 1 else text[:240]
                evidence_rows.append(
                    EvidenceRow(
                        evidence_id=f"ev-{uuid.uuid4().hex[:8]}",
                        source_id=src.source_id,
                        claim=f"Retrieved documentation from {src.title}",
                        excerpt=snippet,
                        publication_date=src.publication_date,
                    )
                )
                confirmed_facts.append(f"[{src.source_id}] Verified reachable documentation: {src.title} ({src.url}).")
                if src.detected_version:
                    versions_seen[src.source_id] = src.detected_version
            else:
                unknowns.append(f"Could not verify {url}: {src.fetch_error}")

        distinct_versions = set(versions_seen.values())
        if len(distinct_versions) > 1:
            ids = list(versions_seen.keys())
            conflicts.append(
                ConflictNote(
                    topic="Version Divergence",
                    source_a=f"{ids[0]} ({versions_seen[ids[0]]})",
                    source_b=f"{ids[1]} ({versions_seen[ids[1]]})",
                    description="Retrieved sources mention differing version numbers; verify target runtime pin.",
                )
            )

        lessons = self.memory.retrieve_relevant_lessons(question, top_k=3)
        graph_nodes = self.graph.backend.get_nodes(project_id)
        context_files = [n.file_path for n in graph_nodes if n.file_path][:8]

        if not sources:
            unknowns.append("No source URLs were provided; no external citations fabricated.")

        report = ResearchReport(
            report_id=f"res-{uuid.uuid4().hex[:10]}",
            project_id=project_id,
            research_objective=question,
            scope_and_assumptions=scope_assumptions
            or [
                f"Project context: {project_id}",
                "Only allowlisted URLs fetched cleanly are cited.",
            ],
            sources=sources,
            evidence_table=evidence_rows,
            confirmed_facts=confirmed_facts,
            interpretations=[
                f"Linked {len(lessons)} accepted Experience Memory lesson(s) matching query."
            ]
            if lessons
            else [],
            unknowns=unknowns,
            conflicting_evidence=conflicts,
            technical_recommendations=[
                "Pin verified dependency/runtime versions in project configuration before implementation.",
                "Validate changes through Engineering Truth Engine checks.",
            ],
            alternatives_and_tradeoffs=[
                AlternativeOption(
                    name="Adopt verified upstream pattern",
                    pros=["Backed by fetched official docs"],
                    cons=["Requires integration testing in target project"],
                )
            ],
            further_experiments=[
                "Run minimal reproduction or integration test against target SDK version."
            ],
            related_lesson_ids=[m.lesson_id for m in lessons],
            project_context_files=context_files,
        )
        self._reports[report.report_id] = report
        return report

    def list_reports(self) -> list[ResearchReport]:
        return list(self._reports.values())
