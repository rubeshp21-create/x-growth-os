import { pathToFileURL } from "node:url";
// Phase 2 tests (40-agent upgrade): registry integrity + parity with the
// Rust registry contract, TS fallback orchestration (dependency order,
// approval gates, partial-honesty, pause/cancel). Existing tests untouched.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const out = join(mkdtempSync(join(tmpdir(), "xgos-p2-")), "runner.mjs");
execFileSync(process.execPath, ["node_modules/esbuild/bin/esbuild", "src/lib/agentRunner.ts", "--bundle", "--format=esm", `--outfile=${out}`], { stdio: "pipe" });
const runner = await import(pathToFileURL(out).href);
// Load the registry directly as well:
const regOut = join(mkdtempSync(join(tmpdir(), "xgos-p2c-")), "registry.mjs");
execFileSync(process.execPath, ["node_modules/esbuild/bin/esbuild", "src/agents/registry.ts", "--bundle", "--format=esm", `--outfile=${regOut}`], { stdio: "pipe" });
const registry = await import(pathToFileURL(regOut).href);
const DEFS = registry.AGENTS;

const weights = { trendRelevance: 20, audienceRelevance: 20, originality: 15, timeliness: 15, discussionPotential: 10, brandAlignment: 12, evidenceQuality: 8 };
const voice = { tone: "Analytical", formality: "Professional", personality: "Direct", length: "Standard", audience: "builders", industry: "AI", pillars: ["AI systems", "Building in public"], style: "clear" };
const mkTrend = (id, topic, extra = {}) => ({
  id, topic, description: "", category: "Accelerating", source: "demo", sourceUrl: "https://example.com",
  discoveredAt: new Date().toISOString(), keywords: ["agents"], velocity: 90, maturity: 40,
  audienceRelevance: 90, competition: 30, evidenceQuality: 85, provenance: "DEMO DATA", ...extra,
});
const ctx = {
  trends: [mkTrend("t1", "AI agents in production"), mkTrend("t2", "Developer tools go agentic")],
  competitors: [{ id: "c1", handle: "@demo", name: "Demo Co", url: "https://example.com", niche: "AI", themes: [], postsPerWeek: 3, dominantFormats: [], style: "", engagementSignal: 50, consistency: 50, gaps: ["no beginner guides", "no pricing transparency"], differentiation: [], provenance: "DEMO DATA", addedAt: new Date().toISOString() }],
  voice, weights,
};
const noControl = () => ({ cancelled: false, paused: false });

test("registry has exactly 40 agents, 10 per department, sequential ids", () => {
  assert.equal(DEFS.length, 40);
  assert.deepEqual(DEFS.map((a) => a.id), Array.from({ length: 40 }, (_, i) => i + 1));
  for (const d of [1, 2, 3, 4]) assert.equal(DEFS.filter((a) => a.departmentIndex === d).length, 10);
  for (const a of DEFS) assert.equal(a.code, String(a.id).padStart(2, "0"));
  const names = new Set(DEFS.map((a) => a.name));
  assert.equal(names.size, 40);
});

test("registry matches the Rust contract (external set, deps valid and lower)", () => {
  assert.deepEqual(DEFS.filter((a) => a.externalAction).map((a) => a.id), [12, 14, 15, 16, 30, 33, 35]);
  const rust = readFileSync("engine/src/agents.rs", "utf8");
  assert.ok(rust.includes("agent_registry()"), "Rust registry present");
  for (const a of DEFS) {
    assert.ok(rust.includes(`"${a.name}"`) || rust.includes(`"${a.name.replace(/&/g, "&")}"`), `Rust registry contains ${a.name}`);
    for (const dep of a.dependsOn) {
      assert.ok(dep >= 1 && dep <= 40 && dep < a.id, `agent ${a.id} dep ${dep} valid`);
    }
  }
});

test("topo order respects dependencies", () => {
  const ordered = runner.topoSortAgents([...DEFS]);
  const pos = new Map(ordered.map((a, i) => [a.id, i]));
  for (const a of ordered) for (const dep of a.dependsOn) assert.ok(pos.get(dep) < pos.get(a.id), `${dep} before ${a.id}`);
});

test("full local run: 40 results, drafts, 7 pending approvals, honest partials", async () => {
  const job = await runner.runAgentsLocal({ ctx, mode: "full", control: noControl(), delayMs: 0 });
  assert.equal(job.results.length, 40);
  assert.equal(job.mode, "full");
  assert.ok(job.drafts.length >= 6, "writer produced drafts");
  assert.equal(job.approvals.length, 7);
  assert.ok(job.approvals.every((a) => a.status === "pending"), "approvals never auto-approved/sent");
  assert.deepEqual(job.approvals.map((a) => a.agentId).sort((x, y) => x - y), [12, 14, 15, 16, 30, 33, 35]);
  const a23 = job.results.find((r) => r.agentId === 23);
  assert.equal(a23.status, "PARTIALLY COMPLETED");
  assert.ok(a23.detail.includes("UNAVAILABLE"), "metrics never fabricated");
  assert.equal(job.provenance, "DEMO DATA");
  assert.ok(["COMPLETED", "PARTIALLY COMPLETED"].includes(job.status));
});

test("department and single-agent scopes match Rust semantics", async () => {
  const dept = await runner.runAgentsLocal({ ctx, mode: "department", department: 4, control: noControl(), delayMs: 0 });
  assert.equal(dept.results.length, 10);
  assert.ok(dept.results.every((r) => r.agentId >= 31 && r.agentId <= 40));
  assert.equal(dept.approvals.length, 2); // pitch (33) + invoice reminder (35)

  const one = await runner.runAgentsLocal({ ctx, mode: "agent", agentId: 33, control: noControl(), delayMs: 0 });
  assert.equal(one.results.length, 1);
  assert.equal(one.approvals.length, 1);
  assert.equal(one.approvals[0].actionType, "sponsorship_pitch");
  assert.equal(one.approvals[0].status, "pending");
});

test("cancel stops the run and skips the rest (partial work preserved)", async () => {
  const control = noControl();
  let finished = 0;
  const job = await runner.runAgentsLocal({
    ctx, mode: "full", control, delayMs: 0,
    onFinished: () => { finished++; if (finished >= 3) control.cancelled = true; },
  });
  assert.equal(job.status, "CANCELLED");
  assert.ok(job.results.slice(0, 3).every((r) => r.status !== "SKIPPED"));
  assert.ok(job.results.slice(3).every((r) => r.status === "SKIPPED"));
});

test("pause gate holds the run until resumed", async () => {
  const control = { cancelled: false, paused: true };
  setTimeout(() => { control.paused = false; }, 120);
  const job = await runner.runAgentsLocal({ ctx, mode: "agent", agentId: 1, control, delayMs: 0 });
  assert.equal(job.results.length, 1);
  assert.equal(job.results[0].status, "COMPLETED");
});
