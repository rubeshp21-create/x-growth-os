import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { esbuildBin } from "./esbuild.mjs";

const read = (p) => readFileSync(p, "utf8");

function bundleSupabase() {
  const dir = mkdtempSync(join(tmpdir(), "x-growth-os-security-"));
  const outfile = join(dir, "supabase.mjs");
  const result = spawnSync(esbuildBin, [
    "src/lib/supabase.ts",
    "--bundle",
    "--platform=node",
    "--format=esm",
    `--outfile=${outfile}`,
  ], { cwd: process.cwd(), encoding: "utf8" });
  assert.equal(result.status, 0, result.stderr);
  return { dir, outfile };
}

test("security: Supabase URL policy accepts HTTPS and explicit local HTTP", async () => {
  const { dir, outfile } = bundleSupabase();
  try {
    const supabase = await import(`${outfile}?${Date.now()}`);
    const anonKey = "publishable-test-key";
    assert.ok(supabase.supabaseConfig({ supabaseUrl: "https://project.supabase.co", supabaseAnonKey: anonKey }));
    assert.ok(supabase.supabaseConfig({ supabaseUrl: "https://supabase.example.test:8443", supabaseAnonKey: anonKey }));
    assert.ok(supabase.supabaseConfig({ supabaseUrl: "http://localhost:54321", supabaseAnonKey: anonKey }));
    assert.ok(supabase.supabaseConfig({ supabaseUrl: "http://127.0.0.1:54321", supabaseAnonKey: anonKey }));
    assert.ok(supabase.supabaseConfig({ supabaseUrl: "http://[::1]:54321", supabaseAnonKey: anonKey }));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("security: Supabase URL policy rejects remote HTTP, malformed URLs, and credentials", async () => {
  const { dir, outfile } = bundleSupabase();
  try {
    const supabase = await import(`${outfile}?${Date.now()}`);
    const settings = { supabaseAnonKey: "publishable-test-key" };
    assert.equal(supabase.supabaseConfig({ ...settings, supabaseUrl: "http://project.supabase.co" }), null);
    assert.match(supabase.supabaseConfigError({ ...settings, supabaseUrl: "http://project.supabase.co" }), /HTTPS|insecure/i);
    assert.equal(supabase.supabaseConfig({ ...settings, supabaseUrl: "not a url" }), null);
    assert.equal(supabase.supabaseConfig({ ...settings, supabaseUrl: "ftp://project.supabase.co" }), null);
    assert.equal(supabase.supabaseConfig({ ...settings, supabaseUrl: "https://user:pass@project.supabase.co" }), null);
    assert.equal(supabase.supabaseConfig({ ...settings, supabaseUrl: "https://project.supabase.co/path" }), null);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("security: Zustand persistence excludes sessions and engine secrets while preserving settings", () => {
  const store = read("src/store.ts");
  const partialize = store.slice(store.indexOf("partialize:"));
  assert.match(partialize, /delete settings\.engineToken/);
  assert.doesNotMatch(partialize.slice(0, 500), /session:\s*s\.session/);
  assert.match(partialize, /settings,/);
  assert.match(partialize, /trends:\s*s\.trends/);
  assert.match(store, /clearPersistedSupabaseSession\(\)/);
  assert.match(store, /persistSupabaseSession\(session\)/);
  assert.match(store, /delete settings\.engineToken/);
});

test("security: logout clears memory and session storage before remote revocation", () => {
  const store = read("src/store.ts");
  const logout = store.slice(store.indexOf("signOut: async"), store.indexOf("ensureSession: async"));
  assert.match(logout, /clearPersistedSupabaseSession\(\)/);
  assert.match(logout, /set\(\{ session: null/);
  assert.match(logout, /signOutRemote/);
});

test("security: local fallback remains explicitly documented as a casual-access lock", () => {
  const supabase = read("src/lib/supabase.ts");
  const lock = read("src/components/LockScreen.tsx");
  assert.match(supabase, /ONLY a casual-access lock/i);
  assert.match(supabase, /real authentication is Supabase Auth/i);
  assert.match(lock, /convenience lock is not account security/i);
  assert.match(lock, /Local mode is a convenience gate, not account security/i);
});

test("security: migration RLS owner policies cover user-owned application tables", () => {
  const migration = read("supabase/migrations/0001_initial_schema.sql");
  assert.match(migration, /alter table public\.trends\s+enable row level security/);
  assert.match(migration, /create policy owner_full_access on public\.trends[\s\S]*auth\.uid\(\) = owner_id/);
  assert.match(migration, /alter table public\.drafts\s+enable row level security/);
  assert.match(migration, /create policy owner_full_access on public\.drafts[\s\S]*auth\.uid\(\) = owner_id/);
  assert.match(migration, /alter table public\.approvals\s+enable row level security/);
  const settings = read("supabase/migrations/0002_settings_table.sql");
  assert.match(settings, /alter table public\.settings enable row level security/);
  assert.match(settings, /auth\.uid\(\) = owner_id/);
});
