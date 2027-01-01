// Richer analytics exports (Phase 11B). Pure builders — no DOM, no store
// access — so they are unit-testable and reusable by any surface. All
// builders are deterministic: inputs are copied before sorting and every
// row is derived only from the records passed in.
import type { AgentJobRecord, ApprovalItem, Draft, ResearchRun, ScoreBreakdown, Trend } from "../types";

const esc = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`;
const mdCell = (v: unknown) => String(v ?? "").replace(/\|/g, "/").replace(/\n/g, " ");

export function trendsToCsv(trends: Trend[], scoreFor: (t: Trend) => ScoreBreakdown): string {
  const rows: Array<[Trend, ScoreBreakdown]> = trends.map((t) => [t, scoreFor(t)]);
  rows.sort((a, b) => b[1].total - a[1].total || a[0].topic.localeCompare(b[0].topic));
  const header = [
    "id", "topic", "category", "source", "provenance",
    "velocity", "maturity", "audienceRelevance", "competition", "evidenceQualityRaw",
    "trendRelevance", "originality", "competitiveSaturation", "timeliness",
    "discussionPotential", "brandAlignment", "evidenceQuality", "scoreTotal",
    "keywords", "sourceUrl", "discoveredAt",
  ].join(",");
  const lines = rows.map(([t, s]) =>
    [
      t.id, esc(t.topic), t.category, esc(t.source), t.provenance,
      t.velocity, t.maturity, t.audienceRelevance, t.competition, t.evidenceQuality,
      s.trendRelevance, s.originality, s.competitiveSaturation, s.timeliness,
      s.discussionPotential, s.brandAlignment, s.evidenceQuality, s.total,
      esc(t.keywords.join("|")), esc(t.sourceUrl), t.discoveredAt,
    ].join(","),
  );
  return [header, ...lines].join("\n");
}

export function runsToCsv(runs: ResearchRun[]): string {
  const header = ["id", "startedAt", "completedAt", "status", "trendsFound", "opportunities", "draftsGenerated", "provenance", "summary"].join(",");
  const sorted = [...runs].sort((a, b) => b.startedAt.localeCompare(a.startedAt));
  const lines = sorted.map((r) =>
    [r.id, r.startedAt, r.completedAt ?? "", r.status, r.trendsFound, r.opportunities, r.draftsGenerated, r.provenance, esc(r.summary)].join(","),
  );
  return [header, ...lines].join("\n");
}

export function jobsToCsv(jobs: AgentJobRecord[]): string {
  const header = ["id", "mode", "scopeLabel", "status", "startedAt", "completedAt", "provenance", "agentsRun", "approvalsCreated", "draftsCreated"].join(",");
  const sorted = [...jobs].sort((a, b) => b.startedAt.localeCompare(a.startedAt));
  const lines = sorted.map((j) =>
    [
      j.id, j.mode, esc(j.scopeLabel), j.status, j.startedAt, j.completedAt ?? "", j.provenance,
      j.results.length, j.approvals.length, j.drafts.length,
    ].join(","),
  );
  return [header, ...lines].join("\n");
}

export function approvalsToCsv(items: ApprovalItem[]): string {
  const header = ["id", "agentId", "agentName", "actionType", "title", "status", "createdAt", "decidedAt", "provenance", "draftText"].join(",");
  const sorted = [...items].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const lines = sorted.map((a) =>
    [
      a.id, a.agentId, esc(a.agentName), a.actionType, esc(a.title), a.status,
      a.createdAt, a.decidedAt ?? "", a.provenance, esc(a.draftText),
    ].join(","),
  );
  return [header, ...lines].join("\n");
}

/** Human-readable Markdown report for one research run plus the drafts it produced. */
export function runReportMarkdown(run: ResearchRun, draftsForRun: Draft[]): string {
  const out: string[] = [
    `# Research run report — ${run.id}`,
    "",
    "| Field | Value |",
    "| --- | --- |",
    `| Started | ${mdCell(run.startedAt)} |`,
    `| Completed | ${mdCell(run.completedAt ?? "—")} |`,
    `| Status | ${mdCell(run.status)} |`,
    `| Provenance | ${mdCell(run.provenance)} |`,
    `| Trends found | ${run.trendsFound} |`,
    `| Opportunities | ${run.opportunities} |`,
    `| Drafts generated | ${run.draftsGenerated} |`,
    "",
    "## Summary",
    "",
    mdCell(run.summary) || "—",
    "",
    "## Pipeline stages",
    "",
    "| # | Stage | Status | Detail |",
    "| --- | --- | --- | --- |",
    ...run.stages.map((s) => `| ${s.id} | ${mdCell(s.name)} | ${mdCell(s.status)} | ${mdCell(s.error ? `${s.detail} (${s.error})` : s.detail)} |`),
    "",
    `## Drafts (${draftsForRun.length})`,
    "",
  ];
  if (draftsForRun.length === 0) out.push("_No drafts recorded for this run._");
  for (const d of draftsForRun) {
    out.push(`- **${mdCell(d.format)} · score ${d.score.total} · ${mdCell(d.status)}** — ${mdCell(d.hook)}`);
    out.push(`  > ${mdCell(d.text)}`);
  }
  out.push("", "_Exported from X Growth OS. Provenance is shown per record; nothing here was published automatically._", "");
  return out.join("\n");
}
