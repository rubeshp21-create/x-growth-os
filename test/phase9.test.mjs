// Phase 9 tests (appended per sub-part).
// 9A: remote engine token — device-only secret handling + header plumbing.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const bundle = (entry, name) => {
  const out = join(mkdtempSync(join(tmpdir(), `xgos-${name}-`)), `${name}.mjs`);
  execFileSync("npx", ["esbuild", entry, "--bundle", "--format=esm", `--outfile=${out}`], { stdio: "pipe" });
  return out;
};
const sync = await import(bundle("src/lib/sync.ts", "sync"));
const backup = await import(bundle("src/lib/backup.ts", "backup"));

const settings = (extra = {}) => ({
  weights: { trendRelevance: 20, audienceRelevance: 20, originality: 15, timeliness: 15, discussionPotential: 10, brandAlignment: 12, evidenceQuality: 8 },
  voice: { tone: "Analytical", formality: "Professional", personality: "Direct", length: "Standard", audience: "builders", industry: "AI", pillars: ["AI"], style: "clear" },
  backendUrl: "http://localhost:8000", reduceMotion: false, accent: "#22d3ee", ...extra,
});

test("9A: engineToken is stripped from synced settings and survives merges locally", () => {
  const local = settings({ engineToken: "SECRET_TOKEN_VALUE", updatedAt: "2026-01-01T00:00:00Z" });
  const uploaded = sync.sanitizeSyncSettings(local);
  assert.equal(uploaded.engineToken, undefined, "token must never be uploaded");
  assert.ok(!JSON.stringify(uploaded).includes("SECRET_TOKEN_VALUE"));

  const remote = sync.sanitizeSyncSettings(settings({ accent: "#ff0000", updatedAt: "2026-02-01T00:00:00Z" }));
  const merged = sync.mergeSettings(local, remote);
  assert.equal(merged.accent, "#ff0000", "newer remote wins for shared fields");
  assert.equal(merged.engineToken, "SECRET_TOKEN_VALUE", "device token always stays local");
});

test("9A: engineToken never enters a backup file", () => {
  const file = backup.buildBackup({
    trends: [], competitors: [], drafts: [], runs: [],
    settings: settings({ engineToken: "SECRET_TOKEN_VALUE" }),
  });
  assert.ok(!JSON.stringify(file).includes("SECRET_TOKEN_VALUE"), "token leaked into backup");
});

test("9A: auth header plumbing reaches every engine client and the Settings UI", () => {
  const auth = readFileSync("src/lib/engineAuth.ts", "utf8");
  assert.ok(auth.includes('"X-Growth-OS-Token"'), "header name must match the engine's expectation");
  for (const f of ["src/lib/rustEngine.ts", "src/lib/rustAgents.ts"]) {
    const text = readFileSync(f, "utf8");
    assert.ok(text.includes("engineAuthHeaders"), `${f} must attach the auth header`);
  }
  const pages2 = readFileSync("src/pages/Pages2.tsx", "utf8");
  assert.ok(pages2.includes("ENGINE ACCESS TOKEN"), "Settings must expose the token field");
  assert.ok(pages2.includes("settings.engineToken"), "Settings token field must bind to settings.engineToken");
  const store = readFileSync("src/store.ts", "utf8");
  assert.ok((store.match(/engineToken/g) ?? []).length >= 8, "store must pass the token at every engine call site");
  const syncText = readFileSync("src/lib/sync.ts", "utf8");
  assert.ok(syncText.includes('"engineToken"'), "engineToken must be a device-only sync field");
});
