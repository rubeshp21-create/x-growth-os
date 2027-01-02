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

test("security: MFA helpers decode AAL claims and call supported Supabase factor endpoints", async () => {
  const { dir, outfile } = bundleSupabase();
  const originalFetch = globalThis.fetch;
  try {
    const supabase = await import(`${outfile}?mfa-${Date.now()}`);
    const payload = (aal) => Buffer.from(JSON.stringify({ aal })).toString("base64url");
    assert.equal(supabase.decodeAal(`header.${payload("aal1")}.sig`), "aal1");
    assert.equal(supabase.decodeAal(`header.${payload("aal2")}.sig`), "aal2");

    const cfg = { url: "https://project.supabase.co", anonKey: "publishable-test-key" };
    const calls = [];
    globalThis.fetch = async (url, init = {}) => {
      calls.push({ url: String(url), method: init.method || "GET", body: init.body ? JSON.parse(init.body) : undefined });
      if (String(url).endsWith("/auth/v1/factors")) {
        if (init.method === "POST") {
          return new Response(JSON.stringify({
            id: "factor-1",
            totp: { qr_code: "data:image/svg+xml;base64,test", secret: "TESTSECRET" },
          }), { status: 200, headers: { "Content-Type": "application/json" } });
        }
        return new Response(JSON.stringify({ all: [
          { id: "factor-1", factor_type: "totp", status: "verified" },
          { id: "factor-unverified", factor_type: "totp", status: "unverified" },
        ] }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      if (String(url).includes("/challenge")) {
        return new Response(JSON.stringify({ id: "challenge-1", expires_at: Math.floor(Date.now() / 1000) + 300 }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      if (String(url).includes("/verify")) {
        if (init.body && JSON.parse(init.body).code === "000000") {
          return new Response(JSON.stringify({ message: "Invalid TOTP code" }), { status: 400, headers: { "Content-Type": "application/json" } });
        }
        return new Response(JSON.stringify({
          access_token: `header.${payload("aal2")}.sig`,
          refresh_token: "refresh-test",
          expires_in: 3600,
          user: { id: "owner-1" },
        }), { status: 200, headers: { "Content-Type": "application/json" } });
      }
      return new Response(JSON.stringify({ message: "unexpected" }), { status: 404 });
    };

    const factors = await supabase.listMfaFactors(cfg, "aal1-token");
    assert.equal(factors[0].status, "verified");
    assert.equal(factors.some((factor) => factor.status === "unverified"), true);
    const enrollment = await supabase.enrollTotp(cfg, "aal1-token");
    assert.equal(enrollment.id, "factor-1");
    assert.match(enrollment.totp.qr_code, /^data:image/);
    const challenge = await supabase.challengeTotp(cfg, "aal1-token", "factor-1");
    assert.equal(challenge.id, "challenge-1");
    const verified = await supabase.verifyTotp(cfg, "aal1-token", "factor-1", "challenge-1", "123456");
    assert.equal(verified.assuranceLevel, "aal2");
    assert.equal(verified.mfaVerified, true);
    await assert.rejects(
      supabase.verifyTotp(cfg, "aal1-token", "factor-1", "challenge-1", "000000"),
      /Invalid TOTP/
    );
    assert.equal(calls.some((call) => call.url.includes("/factor-") && call.method === "DELETE"), false);
  } finally {
    globalThis.fetch = originalFetch;
    rmSync(dir, { recursive: true, force: true });
  }
});

test("security: MFA migration requires AAL2 on owner application policies", () => {
  const migration = read("supabase/migrations/0003_owner_mfa_aal2.sql");
  assert.match(migration, /auth\.jwt\(\) ->> 'aal' = 'aal2'/);
  assert.match(migration, /is_owner_aal2/);
  assert.match(migration, /owner_mfa_aal2/);
});
