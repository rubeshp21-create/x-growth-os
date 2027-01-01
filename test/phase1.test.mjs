import { pathToFileURL } from "node:url";
import { esbuildBin } from "./esbuild.mjs";
// Phase 1 tests (40-agent upgrade): backup secrecy/validation, sync merge,
// Supabase config helpers, and migration RLS sanity.
// Transpiles the real TS modules with esbuild (a Vite dependency), same
// pattern as test/engine.test.mjs. Existing tests are untouched.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const dir = mkdtempSync(join(tmpdir(), "xgos-p1-"));
const bundle = (entry, name) => {
  const out = join(dir, name);
  execFileSync(esbuildBin, [entry, "--bundle", "--format=esm", `--outfile=${out}`], { stdio: "pipe" });
  return out;
};
const backup = await import(pathToFileURL(bundle("src/lib/backup.ts", "backup.mjs")).href);
const sync = await import(pathToFileURL(bundle("src/lib/sync.ts", "sync.mjs")).href);
const supabase = await import(pathToFileURL(bundle("src/lib/supabase.ts", "supabase.mjs")).href);

const cleanSettings = {
  weights: { trendRelevance: 20, audienceRelevance: 20, originality: 15, timeliness: 15, discussionPotential: 10, brandAlignment: 12, evidenceQuality: 8 },
  voice: { tone: "Analytical", formality: "Professional", personality: "Direct", length: "Standard", audience: "builders", industry: "AI", pillars: ["AI"], style: "clear" },
  backendUrl: "http://localhost:8000",
  reduceMotion: false,
  accent: "#22d3ee",
};

test("buildBackup never contains secret material", () => {
  const dirty = {
    ...cleanSettings,
    supabaseUrl: "https://example.supabase.co",
    supabaseAnonKey: "FAKE-ANON-KEY-SECRET",
    ownerEmail: "owner@example.com",
    localUsername: "owner",
    localPasswordHash: "FAKEPASSWORDHASH",
    localPasswordSalt: "somesalt",
    nested: { apiToken: "FAKE-TOKEN-SECRET", note: "keep me" },
  };
  const file = backup.buildBackup({
    trends: [{ id: "t1", topic: "Agents" }],
    competitors: [],
    drafts: [{ id: "d1", text: "hello world" }],
    runs: [],
    settings: dirty,
  });
  const text = JSON.stringify(file);
  assert.ok(!text.includes("FAKE-ANON-KEY-SECRET"), "anon key leaked into backup");
  assert.ok(!text.includes("FAKEPASSWORDHASH"), "password hash leaked into backup");
  assert.ok(!text.includes("FAKE-TOKEN-SECRET"), "token leaked into backup");
  assert.equal(file.schemaVersion, 2);
  assert.equal(file.counts.drafts, 1);
  assert.equal(file.data.settings.ownerEmail, "owner@example.com", "non-secret config preserved");
});

test("validateBackup accepts v2 round-trip and v1 flat files", () => {
  const v2 = backup.buildBackup({ trends: [], competitors: [], drafts: [{ id: "d1", text: "x" }], runs: [], settings: cleanSettings });
  const r2 = backup.validateBackup(v2);
  assert.equal(r2.ok, true, JSON.stringify(r2.errors));
  assert.equal(r2.version, 2);
  assert.equal(r2.payload.drafts.length, 1);

  const v1 = { exportedAt: new Date().toISOString(), version: 1, trends: [{ id: "t", topic: "A" }], drafts: [], runs: [] };
  const r1 = backup.validateBackup(v1);
  assert.equal(r1.ok, true, JSON.stringify(r1.errors));
  assert.equal(r1.version, 1);
  assert.equal(r1.payload.competitors, null, "missing sections stay null so restore never wipes them");
});

test("validateBackup rejects unsupported versions and malformed records", () => {
  assert.equal(backup.validateBackup({ schemaVersion: 99, data: {} }).ok, false);
  assert.equal(backup.validateBackup({ schemaVersion: 2, data: { drafts: [{ id: "d1" }] } }).ok, false, "draft without text rejected");
  assert.equal(backup.validateBackup({ schemaVersion: 2, data: { trends: [{ topic: "no id" }] } }).ok, false, "trend without id rejected");
  assert.equal(backup.validateBackup("not an object").ok, false);
  assert.equal(backup.validateBackup({}).ok, false, "unversioned file rejected");
});

test("validateBackup strips secret-shaped keys from restored settings", () => {
  const v2 = backup.buildBackup({ trends: [], competitors: [], drafts: [], runs: [], settings: cleanSettings });
  v2.data.settings.supabaseAnonKey = "SHOULD-BE-STRIPPED";
  v2.data.settings.localPasswordHash = "SHOULD-BE-STRIPPED";
  const r = backup.validateBackup(v2);
  assert.equal(r.ok, true);
  assert.equal(r.payload.settings.supabaseAnonKey, undefined);
  assert.equal(r.payload.settings.localPasswordHash, undefined);
});

test("mergeDrafts unions by id and newer updatedAt wins", () => {
  const local = [
    { id: "a", text: "old", createdAt: "2026-01-01T00:00:00Z", updatedAt: "2026-01-01T00:00:00Z" },
    { id: "b", text: "local only", createdAt: "2026-01-02T00:00:00Z" },
  ];
  const remote = [
    { id: "a", text: "newer remote", createdAt: "2026-01-01T00:00:00Z", updatedAt: "2026-02-01T00:00:00Z" },
    { id: "c", text: "remote only", createdAt: "2026-01-03T00:00:00Z" },
  ];
  const merged = sync.mergeDrafts(local, remote);
  assert.equal(merged.length, 3);
  assert.equal(merged.find((d) => d.id === "a").text, "newer remote");
  assert.ok(merged.some((d) => d.id === "b") && merged.some((d) => d.id === "c"));
});

test("supabaseConfig / authConfigured behave for unconfigured and configured states", () => {
  assert.equal(supabase.supabaseConfig({ supabaseUrl: "", supabaseAnonKey: "" }), null);
  assert.equal(supabase.supabaseConfig({ supabaseUrl: "not a url", supabaseAnonKey: "k" }), null);
  const cfg = supabase.supabaseConfig({ supabaseUrl: "https://abc.supabase.co/", supabaseAnonKey: "anon" });
  assert.ok(cfg && cfg.url === "https://abc.supabase.co", "trailing slash trimmed");
  assert.equal(supabase.authConfigured({ ...cleanSettings }), false);
  assert.equal(supabase.authConfigured({ ...cleanSettings, supabaseUrl: "https://x.supabase.co", supabaseAnonKey: "k" }), true);
  assert.equal(supabase.authConfigured({ ...cleanSettings, localUsername: "o", localPasswordHash: "h" }), true);
});

test("local password hashing is deterministic per salt and password-sensitive", async () => {
  const h1 = await supabase.hashLocalPassword("correct horse", "salt123");
  const h2 = await supabase.hashLocalPassword("correct horse", "salt123");
  const h3 = await supabase.hashLocalPassword("wrong horse", "salt123");
  const h4 = await supabase.hashLocalPassword("correct horse", "othersalt");
  assert.equal(h1, h2);
  assert.notEqual(h1, h3);
  assert.notEqual(h1, h4);
  assert.ok(h1.length >= 32);
});

test("migration enables owner-only RLS on every shared table and versions the schema", () => {
  const sql = readFileSync("supabase/migrations/0001_initial_schema.sql", "utf8");
  const tables = ["trends", "competitors", "drafts", "content_history", "engagement_opportunities", "analytics_snapshots", "experiments", "calendar_items", "publish_records", "sponsorships", "campaigns", "invoices", "payouts", "rate_cards", "agent_jobs", "agent_logs", "approvals", "api_usage"];
  for (const t of tables) {
    assert.ok(sql.includes(`create table if not exists public.${t}`), `missing table ${t}`);
    assert.ok(sql.includes(`alter table public.${t}`) && sql.includes("enable row level security"), `RLS not enabled for ${t}`);
    assert.ok(sql.includes(`create policy owner_full_access on public.${t}`), `owner policy missing for ${t}`);
  }
  assert.ok(sql.includes("auth.uid() = owner_id"), "policies scope rows to the owner");
  assert.ok(sql.includes("insert into public.schema_versions"), "schema version recorded");
  assert.ok(!/service_role/i.test(sql), "no service-role usage in client schema");
});
