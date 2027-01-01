import { pathToFileURL } from "node:url";
import { esbuildBin } from "./esbuild.mjs";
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
  execFileSync(esbuildBin, [entry, "--bundle", "--format=esm", `--outfile=${out}`], { stdio: "pipe" });
  return out;
};
const sync = await import(pathToFileURL(bundle("src/lib/sync.ts", "sync")).href);
const backup = await import(pathToFileURL(bundle("src/lib/backup.ts", "backup")).href);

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
  assert.ok(pages2.includes("Engine access token"), "Settings must expose the token field");
  assert.ok(pages2.includes("settings.engineToken"), "Settings token field must bind to settings.engineToken");
  const store = readFileSync("src/store.ts", "utf8");
  assert.ok((store.match(/engineToken/g) ?? []).length >= 8, "store must pass the token at every engine call site");
  const syncText = readFileSync("src/lib/sync.ts", "utf8");
  assert.ok(syncText.includes('"engineToken"'), "engineToken must be a device-only sync field");
});

test("9B: web CI runs typecheck + tests + build on push/PR; Pages deploy is lockfile-exact", () => {
  const ci = readFileSync(".github/workflows/ci.yml", "utf8");
  assert.ok(ci.includes("npm ci"), "ci.yml must install lockfile-exact");
  assert.ok(ci.includes("tsc -p tsconfig.json --noEmit"), "ci.yml must typecheck the app");
  assert.ok(ci.includes("tsc -p tsconfig.node.json --noEmit"), "ci.yml must typecheck the vite/node config");
  assert.ok(ci.includes("npm test"), "ci.yml must run the test suite");
  assert.ok(ci.includes("npm run build"), "ci.yml must run the production build");
  assert.ok(ci.includes("permissions:") && ci.includes("contents: read"), "ci.yml must be least-privilege");

  const pages = readFileSync(".github/workflows/pages.yml", "utf8");
  assert.ok(pages.includes("npm ci"), "Pages deploy must use npm ci");
  assert.ok(!pages.includes("run: npm install"), "Pages deploy must not float dependencies");
});

test("9B: research cycle is artifact-only with read-only permissions (no dead commit-back)", () => {
  const rc = readFileSync(".github/workflows/research-cycle.yml", "utf8");
  assert.ok(rc.includes("contents: read"), "research-cycle must not hold write permissions");
  assert.ok(!rc.includes("git push"), "research-cycle must not attempt the (gitignored) commit-back");
  assert.ok(rc.includes("upload-artifact"), "snapshot artifact upload must remain");
  const rust = readFileSync(".github/workflows/rust.yml", "utf8");
  assert.ok(rust.includes("cargo test"), "Rust CI must run the full test suite");
  assert.ok(rust.includes("cargo clippy --all-targets"), "Rust CI must run clippy");
});

const diag = await import(pathToFileURL(bundle("src/lib/diagnostics.ts", "diag")).href);

const fakeRes = (status, json) => ({ status, ok: status >= 200 && status < 300, json: async () => json });
const router = (routes) => async (url) => {
  for (const [needle, handler] of routes) if (String(url).includes(needle)) return handler(url);
  throw new Error(`no fake route for ${url}`);
};
const byId = (rows) => Object.fromEntries(rows.map((r) => [r.id, r]));

test("9C: diagnostics all-ok path (engine, token, X, RSS, Supabase + schema)", async () => {
  const fetchImpl = router([
    ["/health", () => fakeRes(200, { engine: "rust", version: "1.0.0" })],
    ["/agents", () => fakeRes(200, { count: 40, agents: [] })],
    ["/integrations", () => fakeRes(200, { xApi: { configured: true }, rss: { configured: true, effectiveFeeds: 3 }, ai: { configured: false } })],
    ["schema_versions", () => fakeRes(200, [{ version: 2, name: "settings_table" }])],
    ["/rest/v1/", () => fakeRes(200, {})],
  ]);
  const rows = await diag.runDiagnostics(
    settings({ backendUrl: "http://localhost:8000", engineToken: "T", supabaseUrl: "https://x.supabase.co", supabaseAnonKey: "anon" }),
    { fetchImpl }
  );
  const m = byId(rows);
  assert.equal(m.engine.status, "ok");
  assert.equal(m["engine-auth"].status, "ok");
  assert.equal(m["x-api"].status, "ok");
  assert.equal(m.rss.status, "ok");
  assert.equal(m.ai.status, "skipped");
  assert.equal(m.supabase.status, "ok");
  assert.ok(m.supabase.detail.includes("v2"), "schema version should be surfaced");
});

test("9C: engine down short-circuits dependent rows; unconfigured Supabase skipped", async () => {
  const fetchImpl = async () => { throw new TypeError("fetch failed"); };
  const rows = await diag.runDiagnostics(settings({ engineToken: "T" }), { fetchImpl });
  const m = byId(rows);
  assert.equal(m.engine.status, "fail");
  assert.equal(m["engine-auth"].status, "skipped");
  assert.equal(m["x-api"].status, "skipped");
  assert.equal(m.rss.status, "skipped");
  assert.equal(m.ai.status, "skipped");
  assert.equal(m.supabase.status, "skipped");
});

test("9C: rejected engine token and rejected Supabase key are reported distinctly", async () => {
  const fetchImpl = router([
    ["/health", () => fakeRes(200, { engine: "rust", version: "1.0.0" })],
    ["/agents", () => fakeRes(401, { detail: "nope" })],
    ["/integrations", () => fakeRes(401, {})],
    ["/rest/v1/", () => fakeRes(401, {})],
  ]);
  const rows = await diag.runDiagnostics(
    settings({ engineToken: "wrong", supabaseUrl: "https://x.supabase.co", supabaseAnonKey: "bad" }),
    { fetchImpl }
  );
  const m = byId(rows);
  assert.equal(m["engine-auth"].status, "fail");
  assert.ok(m["engine-auth"].detail.includes("401"));
  assert.equal(m.supabase.status, "warn");
});

test("9C: Settings renders the diagnostics panel wired to runDiagnostics", () => {
  const pages2 = readFileSync("src/pages/Pages2.tsx", "utf8");
  assert.ok(pages2.includes("Connection diagnostics"), "panel heading missing");
  assert.ok(pages2.includes("runDiagnostics"), "panel must call runDiagnostics");
  assert.ok(!pages2.includes("engineToken} ms"), "token value must never be rendered");
});

test("9D: secondary modules are lazy-loaded; Overview stays eager", () => {
  const app = readFileSync("src/App.tsx", "utf8");
  assert.ok((app.match(/lazy\(\(\) => import\(/g) ?? []).length >= 8, "expected lazy() wrappers for secondary pages");
  assert.ok(app.includes('import { Overview } from "./pages/Pages"'), "Overview (default view) must stay eager");
  assert.ok(app.includes("<Suspense"), "lazy pages must render inside Suspense with a fallback");
});

test("9D: reduced motion gates framer-motion via MotionConfig from settings", () => {
  const app = readFileSync("src/App.tsx", "utf8");
  assert.ok(app.includes("MotionConfig"), "MotionConfig missing");
  assert.ok(app.includes('settings.reduceMotion ? "always" : "user"'), "MotionConfig must follow the in-app setting");
  const css = readFileSync("src/index.css", "utf8");
  assert.ok(css.includes(".reduce-motion *"), "CSS transitions must go instant under .reduce-motion");
  assert.ok(css.includes("prefers-reduced-motion"), "OS reduced-motion query must remain");
});

test("9D: keyboard accessibility — skip link, focus-visible ring, named nav buttons", () => {
  const app = readFileSync("src/App.tsx", "utf8");
  assert.ok(app.includes('className="skip-link"'), "skip link missing");
  assert.ok(app.includes('id="main-content"'), "skip-link target missing");
  assert.ok(app.includes("aria-label={n.label}"), "collapsed sidebar buttons must keep accessible names");
  const css = readFileSync("src/index.css", "utf8");
  assert.ok(css.includes(":focus-visible"), "global focus-visible style missing");
  assert.ok(css.includes(".skip-link:focus"), "skip link must appear on focus");
});
