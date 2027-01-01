import { pathToFileURL } from "node:url";
import { esbuildBin } from "./esbuild.mjs";
// Phase 6 tests: complete backups (approvals + agent jobs sections,
// v1 null tolerance, secret stripping), engine /backup endpoints and
// schema-version surfacing (static assertions on the wiring).
// Existing tests untouched.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const out = join(mkdtempSync(join(tmpdir(), "xgos-p6-")), "backup.mjs");
execFileSync(esbuildBin, ["src/lib/backup.ts", "--bundle", "--format=esm", `--outfile=${out}`], { stdio: "pipe" });
const backup = await import(pathToFileURL(out).href);

const settings = (extra = {}) => ({
  weights: { trendRelevance: 20, audienceRelevance: 20, originality: 15, timeliness: 15, discussionPotential: 10, brandAlignment: 12, evidenceQuality: 8 },
  voice: { tone: "Analytical", formality: "Professional", personality: "Direct", length: "Standard", audience: "builders", industry: "AI", pillars: ["AI"], style: "clear" },
  backendUrl: "http://localhost:8000", reduceMotion: false, accent: "#22d3ee", ...extra,
});

const approval = (extra = {}) => ({
  id: "ap-1", agentId: 12, agentCode: "12", agentName: "Reply Hunter", actionType: "reply",
  title: "Reply to @someone", draftText: "draft", status: "pending", createdAt: "2026-01-01T00:00:00Z", ...extra,
});
const job = (extra = {}) => ({
  id: "job-1", startedAt: "2026-01-01T00:00:00Z", status: "COMPLETED", results: [{ agentId: 1, status: "COMPLETED" }], ...extra,
});

test("buildBackup v2 includes approvals + agentJobs sections and counts", () => {
  const file = backup.buildBackup({
    trends: [], competitors: [], drafts: [{ id: "d1", text: "hello" }], runs: [],
    approvals: [approval()], agentJobs: [job()], settings: settings(),
  });
  assert.equal(file.schemaVersion, 2);
  assert.equal(file.counts.approvals, 1);
  assert.equal(file.counts.agentJobs, 1);
  assert.equal(file.data.approvals.length, 1);
  assert.equal(file.data.agentJobs.length, 1);
  assert.equal(file.data.approvals[0].id, "ap-1");
});

test("buildBackup leaves approvals/agentJobs null when not provided (restore keeps current)", () => {
  const file = backup.buildBackup({
    trends: [], competitors: [], drafts: [], runs: [], settings: settings(),
  });
  assert.equal(file.data.approvals, null);
  assert.equal(file.data.agentJobs, null);
  assert.equal(file.counts.approvals, 0);
});

test("validateBackup accepts a v1 flat backup; approvals/agentJobs are null", () => {
  const v1 = {
    version: 1,
    trends: [{ id: "t1", topic: "AI agents" }],
    competitors: [],
    drafts: [{ id: "d1", text: "old draft" }],
    runs: [],
    settings: settings(),
  };
  const v = backup.validateBackup(v1);
  assert.equal(v.ok, true, JSON.stringify(v.errors));
  assert.equal(v.version, 1);
  assert.equal(v.payload.approvals, null);
  assert.equal(v.payload.agentJobs, null);
  assert.equal(v.payload.drafts.length, 1);
});

test("validateBackup accepts v2 with approvals/agentJobs and rejects malformed entries", () => {
  const good = backup.buildBackup({
    trends: [], competitors: [], drafts: [], runs: [],
    approvals: [approval()], agentJobs: [job()], settings: settings(),
  });
  const v = backup.validateBackup(good);
  assert.equal(v.ok, true, JSON.stringify(v.errors));
  assert.equal(v.payload.approvals.length, 1);
  assert.equal(v.payload.agentJobs.length, 1);

  const badApproval = backup.validateBackup({
    ...good,
    data: { ...good.data, approvals: [{ id: "x" }] }, // missing numeric agentId
  });
  assert.equal(badApproval.ok, false);

  const badJob = backup.validateBackup({
    ...good,
    data: { ...good.data, agentJobs: [{ id: "j", results: "nope" }] },
  });
  assert.equal(badJob.ok, false);

  const badShape = backup.validateBackup({
    ...good,
    data: { ...good.data, approvals: "not-an-array" },
  });
  assert.equal(badShape.ok, false);
});

test("buildBackup strips secret material at any depth", () => {
  const file = backup.buildBackup({
    trends: [], competitors: [], drafts: [], runs: [],
    approvals: [approval({ apiToken: "FAKE_TOKEN_VALUE" })],
    agentJobs: [],
    settings: settings({ supabaseAnonKey: "FAKE_ANON_KEY_VALUE", localPasswordHash: "FAKE_HASH_VALUE" }),
  });
  const text = JSON.stringify(file);
  assert.ok(!text.includes("FAKE_TOKEN_VALUE"), "token value leaked into backup");
  assert.ok(!text.includes("FAKE_ANON_KEY_VALUE"), "anon key leaked into backup");
  assert.ok(!text.includes("FAKE_HASH_VALUE"), "password hash leaked into backup");
});

test("engine exposes GET /backup and POST /backup/import with run-in-progress guard", () => {
  const server = readFileSync("engine/src/server.rs", "utf8");
  assert.ok(server.includes('("GET", "/backup")'), "GET /backup route missing");
  assert.ok(server.includes('("POST", "/backup/import")'), "POST /backup/import route missing");
  assert.ok(server.includes("A run is in progress"), "import must refuse while a run is active (409)");
  assert.ok(server.includes("merge_new_first"), "import merge helper missing");
  assert.ok(server.includes('"kind": "engine-snapshot"'), "engine snapshot kind missing");
  assert.ok(server.includes("jobs.truncate(20)"), "imported jobs must be capped at 20");
});

test("Settings surfaces the database schema version; restore keeps current on null sections", () => {
  const supabase = readFileSync("src/lib/supabase.ts", "utf8");
  assert.ok(supabase.includes("fetchSchemaVersion"), "supabase.ts must export fetchSchemaVersion");
  assert.ok(supabase.includes("schema_versions"), "fetchSchemaVersion must read schema_versions");
  const pages2 = readFileSync("src/pages/Pages2.tsx", "utf8");
  assert.ok(pages2.includes("fetchSchemaVersion"), "Settings page must fetch the schema version");
  assert.ok(/schema version/i.test(pages2), "Settings page must display the schema version");
  const store = readFileSync("src/store.ts", "utf8");
  assert.ok(store.includes("p.approvals !== null"), "restore must keep current approvals when section is null");
  assert.ok(store.includes("p.agentJobs !== null"), "restore must keep current agent jobs when section is null");
});

test("null sections round-trip: buildBackup without approvals validates with nulls (regression)", () => {
  const file = backup.buildBackup({
    trends: [], competitors: [], drafts: [], runs: [], settings: settings(),
  });
  const v = backup.validateBackup(file);
  assert.equal(v.ok, true, JSON.stringify(v.errors));
  assert.equal(v.payload.approvals, null);
  assert.equal(v.payload.agentJobs, null);
  assert.ok(v.warnings.some((w) => w.includes("no approvals section")), "expected older-export warning");
});
