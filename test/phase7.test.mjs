// Phase 7 tests: security regression guardrails.
//  - No HTML/script injection sinks in the frontend source.
//  - Rust engine: request body cap, poison-recovering locks everywhere,
//    constant-time token compare, loopback default bind.
//  - Dependency hygiene: no dead/vulnerable packages, tar override pinned.
// Existing tests untouched.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

function walk(dir) {
  const out = [];
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out.push(...walk(p));
    else if (/\.(ts|tsx)$/.test(name)) out.push(p);
  }
  return out;
}

test("frontend has no dangerouslySetInnerHTML / innerHTML / eval sinks", () => {
  const bad = [];
  for (const f of walk("src")) {
    const text = readFileSync(f, "utf8");
    if (/dangerouslySetInnerHTML|innerHTML|outerHTML|document\.write|new Function\s*\(/.test(text)) bad.push(f);
    if (/(^|[^.\w])eval\s*\(/.test(text)) bad.push(f);
  }
  assert.deepEqual(bad, [], `injection sinks found in: ${bad.join(", ")}`);
});

test("engine caps request bodies before reading them (MAX_BODY_BYTES)", () => {
  const server = readFileSync("engine/src/server.rs", "utf8");
  assert.ok(server.includes("MAX_BODY_BYTES"), "body cap constant missing");
  assert.ok(server.includes("content_length > MAX_BODY_BYTES"), "cap must be checked before the body read loop");
  assert.ok(server.includes("read_request_rejects_oversized_body_without_reading_it"), "oversized-body regression test missing");
});

test("engine locks recover from poisoning (no bare .lock().unwrap() in src)", () => {
  for (const f of ["engine/src/server.rs", "engine/src/usage.rs", "engine/src/xapi.rs", "engine/src/rss.rs"]) {
    const text = readFileSync(f, "utf8");
    assert.ok(!/\.lock\(\)\.unwrap\(\)/.test(text), `${f} still uses bare lock().unwrap()`);
    assert.ok(text.includes("lock_recover"), `${f} must use lock_recover`);
  }
  const util = readFileSync("engine/src/util.rs", "utf8");
  assert.ok(util.includes("pub fn lock_recover"), "util::lock_recover missing");
  assert.ok(util.includes("lock_recover_survives_poisoned_mutex"), "poison recovery test missing");
});

test("engine token check is constant-time and bind defaults to loopback", () => {
  const server = readFileSync("engine/src/server.rs", "utf8");
  assert.ok(server.includes("diff |= x ^ y"), "token compare must be constant-time");
  const main = readFileSync("engine/src/main.rs", "utf8");
  assert.ok(main.includes('.unwrap_or_else(|| "127.0.0.1".into())'), "default host must be 127.0.0.1");
});

test("engine CORS defaults to local frontend and rejects untrusted browser origins", () => {
  const main = readFileSync("engine/src/main.rs", "utf8");
  assert.ok(main.includes('const DEFAULT_CORS_ORIGIN: &str = "http://localhost:5173"'));
  assert.ok(main.includes("validate_public_tls"));
  assert.ok(main.includes("XGROWTH_TLS_CERT"));
  assert.ok(main.includes("XGROWTH_TLS_KEY"));
  const server = readFileSync("engine/src/server.rs", "utf8");
  assert.ok(server.includes("if !origin_allowed(&req, state)"));
  assert.ok(server.includes("browser_origin_must_match_configured_cors_origin"));
});

test("workflow tokens are least-privilege and Pages deploy permissions are job-scoped", () => {
  const pages = readFileSync(".github/workflows/pages.yml", "utf8");
  assert.ok(pages.includes("  build:\n    runs-on: ubuntu-latest\n    permissions:\n      contents: read"));
  assert.ok(pages.includes("      pages: write\n      id-token: write"));
  assert.ok(!pages.startsWith("name: Deploy to GitHub Pages\n\non:\n  push:\n    branches: [main]\n  workflow_dispatch:\n\npermissions:\n  contents: read\n  pages: write"));
  for (const workflow of [".github/workflows/rust.yml", ".github/workflows/android.yml"]) {
    assert.ok(readFileSync(workflow, "utf8").includes("permissions:\n  contents: read"), `${workflow} must use a read-only token`);
  }
});

test("Rust and legacy backends have bounded or loopback-only request access", () => {
  const engine = readFileSync("engine/src/server.rs", "utf8");
  assert.ok(engine.includes("const MAX_REQUESTS_PER_MINUTE: usize = 600"));
  assert.ok(engine.includes("if !state.allow_request()"));
  const backend = readFileSync("backend/main.py", "utf8");
  assert.ok(backend.includes("hmac.compare_digest(x_growth_os_token, API_TOKEN)"));
  assert.ok(backend.includes("if not is_loopback_host(host):"));
});

test("PostgREST owner filter values are URL-encoded", () => {
  const sync = readFileSync("src/lib/sync.ts", "utf8");
  assert.ok(sync.includes("owner_id=eq.${encodeURIComponent(ownerId)}"), "owner_id filter must be encoded");
});

test("dependency hygiene: router removed, tar override pinned, capacitor on 7.x", () => {
  const pkg = JSON.parse(readFileSync("package.json", "utf8"));
  const all = { ...(pkg.dependencies ?? {}), ...(pkg.devDependencies ?? {}) };
  assert.ok(!("react-router-dom" in all), "react-router-dom is unused and must not ship as a dependency");
  assert.equal(pkg.overrides?.tar, "^8", "tar must be overridden to the patched v8 line");
  assert.match(all["@capacitor/cli"] ?? "", /^\^7\./, "@capacitor/cli must stay on the Node-20-compatible 7.x line");
  assert.match(all["vite"] ?? "", /^\^8\./, "vite must be on the patched 8.x line");
});

test("dev/preview servers default to loopback (env opt-in for LAN)", () => {
  const cfg = readFileSync("vite.config.ts", "utf8");
  assert.ok(cfg.includes('process.env.XGROWTH_DEV_HOST || "127.0.0.1"'), "vite dev host must default to loopback");
  assert.ok(!cfg.includes("isi6o9yvvqnbv44dbzdvr"), "stale sandbox host must not be committed");
});
