import { pathToFileURL } from "node:url";
// Phase 11 tests (appended per sub-part).
// 11A: scheduled research runs (engine CLI scheduler + endpoint + GH cron).
// 11B: richer analytics exports (pure builders in src/lib/exports.ts).
// 11C: Ctrl+K command palette (pure filter + wiring).
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { esbuildBin } from "./esbuild.mjs";

const bundle = (entry, name) => {
  const out = join(mkdtempSync(join(tmpdir(), `xgos-${name}-`)), `${name}.mjs`);
  execFileSync(esbuildBin, [entry, "--bundle", "--format=esm", `--outfile=${out}`], { stdio: "pipe" });
  return out;
};

test("11A: engine scheduler module builds schtasks-safe one-shot runs", () => {
  const sched = readFileSync("engine/src/schedule.rs", "utf8");
  assert.ok(sched.includes("schtasks_create_args"), "pure schtasks arg builder missing");
  assert.ok(sched.includes("pub fn parse_time"), "HH:MM parser missing");
  assert.ok(sched.includes("run --fast --output"), "scheduled command must be a one-shot pipeline run");
  assert.ok(sched.includes("TASK_NAME"), "task naming missing");
  const main = readFileSync("engine/src/main.rs", "utf8");
  assert.ok(main.includes('"schedule" => cmd_schedule'), "CLI dispatch for schedule missing");
  const server = readFileSync("engine/src/server.rs", "utf8");
  assert.ok(server.includes('("GET", "/schedule")'), "GET /schedule route missing");
  assert.ok(server.includes("parse_import_runs"), "pipeline-output import tolerance missing");
});

test("11A: GitHub research cycle is scheduled daily; Settings exposes status panel", () => {
  const wf = readFileSync(".github/workflows/research-cycle.yml", "utf8");
  assert.ok(wf.includes('cron: "0 3 * * *"'), "daily cron missing from research-cycle");
  const pages2 = readFileSync("src/pages/Pages2.tsx", "utf8");
  assert.ok(pages2.includes("Scheduled research runs"), "Settings schedule panel missing");
  assert.ok(pages2.includes("/schedule"), "panel must read engine /schedule status");
  assert.ok(pages2.includes("never publish"), "panel must state scheduled runs never publish");
});

test("11B: export builders produce escaped, score-sorted CSVs", async () => {
  const m = await import(pathToFileURL(bundle("src/lib/exports.ts", "exports")).href);
  const scoreFor = (t) => ({
    trendRelevance: 10, audienceRelevance: 10, originality: 10, competitiveSaturation: 5,
    timeliness: 10, discussionPotential: 10, brandAlignment: 10, evidenceQuality: 10,
    total: t.velocity,
  });
  const mk = (id, topic, velocity) => ({
    id, topic, description: "", category: "AI", source: 'x "quoted" feed', sourceUrl: "https://x/1",
    discoveredAt: "2026-12-31T00:00:00Z", keywords: ["a", "b"], velocity, maturity: 50,
    audienceRelevance: 60, competition: 20, evidenceQuality: 70, provenance: "DEMO DATA",
  });
  const csv = m.trendsToCsv([mk("t1", "Low", 40), mk("t2", "High, hot", 90)], scoreFor);
  const lines = csv.split("\n");
  assert.ok(lines[0].startsWith("id,topic,category,source,provenance,velocity"), "header");
  assert.ok(lines[0].includes("scoreTotal"), "scored column present");
  assert.ok(lines[1].startsWith("t2,"), "sorted by score desc");
  assert.ok(csv.includes('"High, hot"'), "comma topic escaped");
  assert.ok(csv.includes('"x ""quoted"" feed"'), "quotes doubled");
  assert.ok(csv.includes('"a|b"'), "keywords joined");
});

test("11B: run report markdown and jobs/approvals CSVs carry provenance + counts", async () => {
  const m = await import(pathToFileURL(bundle("src/lib/exports.ts", "exports2")).href);
  const run = {
    id: "r1", startedAt: "2026-12-31T05:00:00Z", completedAt: "2026-12-31T05:01:00Z",
    status: "COMPLETED", trendsFound: 4, opportunities: 1, draftsGenerated: 1,
    summary: "Found one | thing", provenance: "DEMO DATA",
    stages: [{ id: 1, name: "Collect", status: "COMPLETED", detail: "ok" }],
  };
  const drafts = [{ id: "d1", runId: "r1", format: "THREAD", status: "DRAFT", hook: "Hook", text: "Body", score: { total: 77 } }];
  const md = m.runReportMarkdown(run, drafts);
  assert.ok(md.includes("# Research run report — r1"), "title");
  assert.ok(md.includes("| Trends found | 4 |"), "meta table");
  assert.ok(md.includes("Found one / thing"), "pipe escaped in summary meta cells context");
  assert.ok(md.includes("score 77"), "draft score rendered");
  assert.ok(md.includes("> Body"), "draft text rendered");
  const runsCsv = m.runsToCsv([run]);
  assert.ok(runsCsv.split("\n")[0].startsWith("id,startedAt,completedAt,status"), "runs header");
  assert.ok(runsCsv.includes('"Found one | thing"'), "runs summary escaped");
  const jobsCsv = m.jobsToCsv([{ id: "j1", mode: "full", scopeLabel: "All", status: "COMPLETED", startedAt: "2026-12-31T05:00:00Z", provenance: "ESTIMATED ANALYSIS", results: [1, 2], approvals: [1], drafts: [] }]);
  assert.ok(jobsCsv.includes("ESTIMATED ANALYSIS,2,1,0"), "job counts derived");
  const apprCsv = m.approvalsToCsv([{ id: "a1", agentId: 12, agentName: "Poster", actionType: "PUBLISH", title: "Post it", draftText: 'Say "hi"', status: "PENDING", createdAt: "2026-12-31T05:00:00Z", provenance: "DEMO DATA" }]);
  assert.ok(apprCsv.split("\n")[0].includes("draftText"), "approvals header");
  assert.ok(apprCsv.includes('"Say ""hi"""'), "draft text escaped");
});

test("11B: History page wires the richer export buttons", () => {
  const pages2 = readFileSync("src/pages/Pages2.tsx", "utf8");
  for (const label of ["Export backup JSON", "Drafts CSV", "Trends CSV (scored)", "Runs CSV", "Agent jobs CSV", "Approvals CSV", "Run report (.md)"]) {
    assert.ok(pages2.includes(label), `missing ${label}`);
  }
  assert.ok(pages2.includes("drafts.filter((d) => d.runId === latest.id)"), "report scoped to latest run drafts");
});

test("11C: palette filter ranks prefix > substring > keyword/group, empty query returns all", async () => {
  const m = await import(pathToFileURL(bundle("src/lib/palette.ts", "palette")).href);
  const cmds = [
    { id: "1", label: "Trend Radar", group: "CREATE" },
    { id: "2", label: "Research History", group: "SYSTEM", keywords: "archive runs" },
    { id: "3", label: "Settings", group: "SYSTEM", keywords: "trend weights" },
  ];
  assert.equal(m.filterCommands(cmds, "").length, 3, "empty query returns all");
  const trend = m.filterCommands(cmds, "trend");
  assert.equal(trend[0].id, "1", "label prefix ranks first");
  const upper = m.filterCommands(cmds, "TREND");
  assert.equal(upper.length, 2, "case-insensitive; keyword hit included, non-match excluded");
  assert.deepEqual(upper.map((c) => c.id), ["1", "3"], "prefix match outranks keyword match");
  const archive = m.filterCommands(cmds, "archive");
  assert.equal(archive.length, 1);
  assert.equal(archive[0].id, "2", "keyword-only match works");
  assert.deepEqual(m.filterCommands(cmds, "zzzz"), [], "no match -> empty");
  assert.equal(m.isPaletteChord({ ctrlKey: true, key: "k" }), true, "ctrl+k");
  assert.equal(m.isPaletteChord({ metaKey: true, key: "K" }), true, "cmd+K upper");
  assert.equal(m.isPaletteChord({ key: "k" }), false, "bare k is not the chord");
  assert.equal(m.isPaletteChord({ ctrlKey: true, key: "j" }), false, "ctrl+j is not the chord");
});

test("11C: shell wires Ctrl+K palette with navigation + action commands", () => {
  const app = readFileSync("src/App.tsx", "utf8");
  assert.ok(app.includes("isPaletteChord"), "chord listener missing");
  assert.ok(app.includes("<CommandPalette"), "palette not mounted");
  assert.ok(app.includes("Run research cycle"), "run-cycle command missing");
  assert.ok(app.includes("Approve next pending approval"), "approve command missing");
  assert.ok(app.includes("Export backup JSON"), "backup command missing");
  const comp = readFileSync("src/components/CommandPalette.tsx", "utf8");
  assert.ok(comp.includes('aria-modal="true"'), "dialog semantics missing");
  assert.ok(comp.includes("ArrowDown"), "arrow navigation missing");
});
