import { pathToFileURL } from "node:url";
import { esbuildBin } from "./esbuild.mjs";
// Phase 5 tests: full PC/Android sync merge rules (versioned records,
// immutable unions, approval conflicts, settings last-write-wins with
// device-field preservation) + migration 0002 sanity.
// Existing tests untouched.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const out = join(mkdtempSync(join(tmpdir(), "xgos-p5-")), "sync.mjs");
execFileSync(esbuildBin, ["src/lib/sync.ts", "--bundle", "--format=esm", `--outfile=${out}`], { stdio: "pipe" });
const sync = await import(pathToFileURL(out).href);

const settings = (extra = {}) => ({
  weights: { trendRelevance: 20, audienceRelevance: 20, originality: 15, timeliness: 15, discussionPotential: 10, brandAlignment: 12, evidenceQuality: 8 },
  voice: { tone: "Analytical", formality: "Professional", personality: "Direct", length: "Standard", audience: "builders", industry: "AI", pillars: ["AI"], style: "clear" },
  backendUrl: "http://localhost:8000", reduceMotion: false, accent: "#22d3ee", ...extra,
});

test("mergeVersioned: newer updatedAt wins, union by id", () => {
  const local = [
    { id: "a", topic: "old", updatedAt: "2026-01-01T00:00:00Z" },
    { id: "b", topic: "local only", updatedAt: "2026-01-02T00:00:00Z" },
  ];
  const remote = [
    { id: "a", topic: "newer", updatedAt: "2026-02-01T00:00:00Z" },
    { id: "c", topic: "remote only", updatedAt: "2026-01-03T00:00:00Z" },
  ];
  const merged = sync.mergeVersioned(local, remote, (t) => Date.parse(t.updatedAt || ""));
  assert.equal(merged.length, 3);
  assert.equal(merged.find((t) => t.id === "a").topic, "newer");
});

test("mergeById: union for immutable runs/jobs, local wins ties", () => {
  const merged = sync.mergeById([{ id: "r1", status: "COMPLETED" }], [{ id: "r1", status: "COMPLETED" }, { id: "r2", status: "COMPLETED" }]);
  assert.equal(merged.length, 2);
  assert.ok(merged.some((r) => r.id === "r2"));
});

test("mergeApprovals: decided beats pending; divergent decisions conflict and newer wins", () => {
  const base = { agentId: 12, agentName: "Reply Scout", actionType: "send_reply", title: "t", draftText: "x", createdAt: "2026-01-01T00:00:00Z", provenance: "DEMO DATA" };
  const pending = { ...base, id: "a1", status: "pending" };
  const approved = { ...base, id: "a1", status: "approved", decidedAt: "2026-01-02T00:00:00Z" };
  const rejectedNewer = { ...base, id: "a1", status: "rejected", decidedAt: "2026-01-03T00:00:00Z" };

  let r = sync.mergeApprovals([pending], [approved]);
  assert.equal(r.merged[0].status, "approved");
  assert.equal(r.conflicts, 0, "pending vs decided is not a conflict");

  r = sync.mergeApprovals([approved], [rejectedNewer]);
  assert.equal(r.conflicts, 1, "divergent decisions are counted conflicts");
  assert.equal(r.merged[0].status, "rejected", "newer decision wins");

  r = sync.mergeApprovals([approved], [{ ...approved }]);
  assert.equal(r.conflicts, 0, "same decision is not a conflict");
});

test("settings sync: sanitized payload, device fields always local, newer wins", () => {
  const local = settings({
    updatedAt: "2026-01-01T00:00:00Z",
    supabaseUrl: "https://local-device.supabase.co",
    supabaseAnonKey: "LOCAL-SECRET-KEY",
    localUsername: "owner",
    localPasswordHash: "LOCAL-HASH",
    accent: "#111111",
  });
  const clean = sync.sanitizeSyncSettings(local);
  const text = JSON.stringify(clean);
  assert.ok(!text.includes("LOCAL-SECRET-KEY"), "anon key never uploaded in settings sync");
  assert.ok(!text.includes("LOCAL-HASH"), "local password hash never uploaded");
  assert.ok(!text.includes("local-device.supabase.co"), "project URL is a device field");

  const remoteNewer = settings({ updatedAt: "2026-02-01T00:00:00Z", accent: "#222222" });
  const merged = sync.mergeSettings(local, remoteNewer);
  assert.equal(merged.accent, "#222222", "newer remote settings win");
  assert.equal(merged.supabaseAnonKey, "LOCAL-SECRET-KEY", "device key preserved from local");
  assert.equal(merged.localPasswordHash, "LOCAL-HASH", "device credentials preserved from local");

  const merged2 = sync.mergeSettings(local, settings({ updatedAt: "2025-12-01T00:00:00Z", accent: "#333333" }));
  assert.equal(merged2.accent, "#111111", "older remote does not overwrite local");
  assert.equal(sync.mergeSettings(local, null), local);
});

test("migration 0002 adds the settings table additively with owner RLS", () => {
  const sql = readFileSync("supabase/migrations/0002_settings_table.sql", "utf8");
  assert.ok(sql.includes("create table if not exists public.settings"));
  assert.ok(sql.includes("enable row level security"));
  assert.ok(sql.includes("create policy owner_full_access on public.settings"));
  assert.ok(sql.includes("values (2, 'settings_table')"));
  assert.ok(!/drop table/i.test(sql), "additive: nothing dropped");
  assert.ok(!/drop column/i.test(sql), "additive: no columns dropped");
});

test("syncAll covers all seven collections with per-collection isolation", () => {
  const src = readFileSync("src/lib/sync.ts", "utf8");
  for (const table of ["drafts", "trends", "competitors", "content_history", "approvals", "agent_jobs", "settings"]) {
    assert.ok(src.includes(`"${table}"`), `collection ${table} wired`);
  }
  assert.ok(src.includes("owner_id,client_id"), "idempotent upsert key used");
  assert.ok(/catch/.test(src) && src.includes("errors.push"), "per-collection errors captured, not fatal");
});
