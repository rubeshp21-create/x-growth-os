# Security notes — X GROWTH OS

Personal, single-owner app. This document records the Phase 7 security &
regression pass: what was audited, what was fixed, what was verified
already-sound, and the residual risks that remain (accepted, documented,
with operator guidance). Regression guardrails live in
`test/phase7.test.mjs` and the Rust unit tests in `engine/src/{util,server}.rs`.

## Threat model (brief)

- **Assets:** your Supabase data (protected by owner-only RLS), local
  drafts/backups on your devices, X/AI API credentials (engine env only).
- **Likely attackers:** other devices/people on your home network (only
  relevant if you expose the engine/Vite dev server beyond loopback),
  malicious websites probing `localhost` services, supply-chain bugs in
  npm dependencies, and a lost/stolen device.
- **Out of scope:** a fully compromised OS/browser, nation-state actors,
  multi-user sharing (this is a single-owner tool by design).

## Fixed in Phase 7

| # | Finding | Fix |
|---|---------|-----|
| 1 | Engine: unbounded request-body read — a huge declared `Content-Length` could exhaust memory | 16 MiB cap checked **before** reading the body; oversized requests are refused instantly (loopback-socket unit test + live smoke) |
| 2 | Engine: `.lock().unwrap()` everywhere — one panicked handler poisoned the mutex and cascaded failure into every later request; run completion silently skipped persistence on poison | `util::lock_recover` (poison-recovering lock) used in `server.rs`, `usage.rs`, `xapi.rs`, `rss.rs`; unit-tested with a deliberately poisoned mutex |
| 3 | Engine: API token compared with `==` (timing side channel) | Constant-time comparison in `authorized()` |
| 4 | Engine default bind was `0.0.0.0` with no token required out of the box | Default bind is now **127.0.0.1** (loopback). `--host 0.0.0.0` remains available for trusted LANs — set `XGROWTH_API_TOKEN` first (see checklist) |
| 5 | Vite dev/preview servers hardcoded `0.0.0.0` | Loopback by default; `XGROWTH_DEV_HOST=0.0.0.0` opts into LAN exposure explicitly |
| 6 | `POST /backup/import` accepted unparseable bodies as empty merges | Non-empty invalid JSON now returns **400** |
| 7 | PostgREST filter values interpolated unencoded in sync queries | `encodeURIComponent(ownerId)` at both query sites |
| 8 | `react-router-dom` shipped as a dependency but is imported nowhere (dead code with a HIGH-severity advisory) | Removed; navigation is in-page view state |
| 9 | npm advisories: vite CRITICAL (dev server), esbuild MODERATE, react-router HIGH, @capacitor/cli tar CRITICAL chain | vite **8.4.6** (+ plugin-react 6), Capacitor pinned to **7.6.11** (last line running on Node 20 — v9 needs Node ≥24), `tar` overridden to patched **v8** via npm `overrides`. **`npm audit` now reports 0 vulnerabilities** |
| 10 | `.gitignore` only matched `*.backup.json`; an export named `…-backup-….json` could be committed accidentally | Widened to `*backup*.json` + `backups/` |

Node requirements after Phase 7: **Node ≥ 20.19 or 22 LTS** for
dev/build (Vite 8); GitHub Actions workflows pin Node 22. The Rust
engine is unaffected (single static binary, `cargo build --release`).

## Verified already-sound (no change needed)

- **Secrets hygiene:** no credentials in source, `dist/` bundle scanned
  clean (no service-role keys/JWTs/bearer tokens), backups deep-strip
  secret-shaped keys (tested), engine snapshot contains no secret
  material (tested), X/AI tokens read from env per-call and never
  logged or returned (`/health` + `/integrations` expose booleans and
  env-var *names* only).
- **Frontend injection:** zero `dangerouslySetInnerHTML` / `innerHTML` /
  `eval` / `new Function` in `src/` (regression-tested) — React escaping
  is the only HTML path.
- **Engine auth gate:** protected routes require either a configured local
  `XGROWTH_API_TOKEN` or a signed Supabase AAL2 session for the configured
  owner. Missing authentication configuration fails closed; `GET /health`
  remains available for connection diagnostics.
  The body cap, 15 s read timeout, and 1 MB header-flood guard bound
  connection handling; the engine contains no `unsafe` Rust.
- **Data boundaries:** Supabase access is anon-key + user JWT with
  owner-only RLS (the anon key is public *by design* — RLS is the real
  boundary); sync never uploads device fields or secret-shaped keys.
- **Nothing acts without the owner:** external-action agents only ever
  create `pending` approvals; there is no auto-publish/reply code path.

## Accepted residual risks (read before exposing anything)

1. **Engine requests depend on local configuration.** Keep the default
   loopback bind. Public binds require Supabase URL and owner ID, the
   engine token, exact CORS origin, and HTTPS certificate/key files. See
   `docs/REMOTE_ENGINE.md` and `docs/PRODUCTION_LAUNCH.md`.
2. **The local device gate is a convenience lock, not encryption.**
   It stores a salted SHA-256 hash in localStorage to keep casual
   browsers out of demo mode. Anyone with access to your unlocked
   device/browser profile can read the app data. Real protection =
   Supabase account + device encryption + screen lock.
3. **No Content-Security-Policy meta tag.** A strict CSP would break
   user-configured backend/Supabase URLs and Vite dev HMR; with zero
   injection sinks found, the residual risk is accepted for this
   single-user app. Revisit if the XSS surface grows (e.g. rendering
   untrusted HTML).
4. **Session tokens live in localStorage** (zustand-persisted Supabase
   session). Standard for this stack; safe only while the no-XSS
   posture above holds.
5. **Backup JSON files contain your content** (drafts, approvals,
   settings minus secrets). Store them privately; never commit them
   (now gitignored broadly) and never share them publicly.

## Operator checklist

- Run the engine on loopback, or configure Supabase owner auth, the
  engine token, exact CORS origin, and HTTPS before using `--host 0.0.0.0`.
- Keep API tokens in env vars / GitHub secrets / Supabase only.
  Rotate the X bearer token immediately if it was ever pasted anywhere.
- Before each release: `npm audit` (expect **0**), `npm test`,
  `cargo test --lib`, and re-run the secret scan on the diff.
- Periodically: `cargo update` in `engine/`; consider installing
  `cargo audit` for Rust advisories (not installed in the dev sandbox).
- Android signing keys live only in GitHub secrets (Phase 8);
  `*.keystore`, `*.jks`, `keystore.properties` are gitignored.
  Note `android/` itself is gitignored — the platform is generated by
  CI (`cap add android`), verify that in the Phase 8 workflow.
