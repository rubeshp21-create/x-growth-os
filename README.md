# X GROWTH OS

**Understand the Conversation. Own the Attention.**

A private AI-powered X Growth Intelligence Command Center. One button — **INITIATE GROWTH INTELLIGENCE** — runs a 10-stage autonomous cycle: connectivity check → trend discovery → competitor analysis → audience intelligence → account analysis → opportunity detection → content strategy → draft generation → quality assurance → final intelligence report. Publishing is **always manual**.

> **Demo mode:** Until an X API / backend data source is configured, the app runs on clearly-labeled demo adapters. Every number derived from demo data is marked `DEMO DATA` in the UI. Nothing is fabricated as live X analytics.

---

## Quick start (frontend)

```bash
npm install
npm run dev        # http://localhost:5173
npm run build      # production build -> dist/
npm test           # engine unit tests (scoring, generation, transforms)
```

## Repository structure

```
x-growth-os/
├─ src/
│  ├─ App.tsx               # shell: sidebar/bottom-nav, pipeline overlay, landing gate
│  ├─ main.tsx              # entry + PWA service-worker registration
│  ├─ store.ts              # Zustand store (localStorage-persisted), autonomous pipeline runner
│  ├─ types.ts              # Trend / Competitor / Draft / Run / scoring types
│  ├─ lib/engine.ts         # transparent scoring, deterministic content generation, draft transforms
│  ├─ data/demo.ts          # labeled demo trends/competitors + pipeline stage definitions
│  ├─ components/
│  │  ├─ Landing.tsx        # cinematic canvas-particle hero (GSAP-free, lightweight)
│  │  └─ ui.tsx             # badges, counters, meters, SVG charts
│  └─ pages/
│     ├─ Pages.tsx          # Overview, Trend Radar, Competitors, Content Intelligence, Draft Studio
│     └─ Pages2.tsx         # Analytics, Growth Strategy, History, Integrations, Settings
├─ public/                  # PWA manifest, service worker, icons (192/512 PNG + SVG)
├─ engine/                  # RUST automation engine (Overview workflow) — see RUST_ENGINE.md
│  ├─ Cargo.toml
│  └─ src/                  # types, scoring, content, pipeline, demo data, HTTP/SSE server, CLI
├─ backend/                 # LEGACY Python backend (superseded by engine/; kept for reference)
│  ├─ main.py               # FastAPI modular monolith (SQLite, token auth, rate limit)
│  ├─ requirements.txt
│  └─ .env.example          # secret template — copy to .env locally, never commit
├─ .github/workflows/
│  ├─ pages.yml             # GitHub Pages deployment
│  ├─ android.yml           # Debug APK / signed release APK
│  └─ research-cycle.yml    # MODE B automated research snapshots
├─ capacitor.config.ts      # Android app config (appId os.xgrowth.app)
└─ test/engine.test.mjs     # node:test suite against the real engine
```

## Modules

| Module | What it does |
|---|---|
| Overview | Cycle status, animated counters, activity feed, alerts, next actions |
| Trend Radar | Search/filter/classify trends; transparent 0–100 opportunity scores with full breakdown; source attribution |
| Competitor Intelligence | Add by @handle/URL; themes, formats, gaps, differentiation openings; comparison matrix |
| Content Intelligence | Voice configuration (tone, formality, audience, pillars…) → generates ≥5 concepts |
| Draft Studio | Editor with live 280-char counter (URLs count as 23); shorten/expand/hook/tone/thread/copy/approve/archive — all functional |
| Analytics | Demo series charts + pillar performance; API-only metrics shown as UNAVAILABLE, never invented |
| Growth Strategy | Evidence-based recommendations with reasoning + generated 7-day plan |
| Research History | Every run persisted with stage timings/statuses; delete/clear |
| Integrations | X API + backend status, connection test, MODE A/B guidance |
| Settings | Scoring weights (live), reduced motion, backup/restore, CSV/JSON export, demo reset |

## Deployment — GitHub Pages (no custom domain)

1. Push this repo to GitHub (`main` branch).
2. Repo **Settings → Pages → Source: GitHub Actions**.
3. The `pages.yml` workflow builds and deploys automatically.
4. Your app is live at `https://<user>.github.io/<repo>/`.

The build uses a relative base (`./`) and in-page navigation, so it works at any sub-path without server rewrites. A service worker provides an offline app shell after first load.

**Install as PWA:** open the deployed URL in Chrome (Android/desktop) → "Install app". The manifest, icons, and offline shell are included.

## Rust automation engine (MODE A — local personal mode)

The Overview **INITIATE GROWTH INTELLIGENCE** workflow now runs in Rust (`engine/`, see **RUST_ENGINE.md**):

```bash
cd engine
cargo run --release -- serve --port 8000     # HTTP/SSE server (default http://localhost:8000)
# or one-shot CLI (MODE B / CI snapshots):
cargo run --release -- run --fast --output ../data/latest-research.json
```

Then in the app: **Integrations → Backend URL** (default `http://localhost:8000`) → **Test Connection**. When the engine answers `/health` with `{"engine":"rust"}`, the Overview button streams the 10-stage cycle from Rust (stage events + drafts + final run). When it is unreachable (e.g. static GitHub Pages hosting), the app automatically falls back to the built-in browser pipeline — toggle in **Settings → "Run Overview automation in the Rust engine…"**.

Endpoints: `GET /health`, `GET /trends`, `GET /competitors`, `GET /runs`, `GET /drafts`, `POST /runs/initiate` (SSE), `POST /runs/cancel`, `POST /engine/run|score|generate|transform`. Local browser requests default to `http://localhost:5173`; browser `Origin` headers must match `CORS_ORIGIN`, including preflight and simple requests. The engine allows up to 600 requests per rolling minute per process as an abuse guard, not DDoS protection. Protected routes require a configured engine token for local legacy use, or a valid Supabase AAL2 owner session when Supabase is configured; without either authentication configuration, protected requests fail closed. A non-loopback bind requires `SUPABASE_URL`, `SUPABASE_OWNER_ID`, `XGROWTH_API_TOKEN`, an explicit non-wildcard `CORS_ORIGIN`, and HTTPS certificate/key files through `XGROWTH_TLS_CERT` and `XGROWTH_TLS_KEY`. Bearer tokens are never sent by the Rust engine over plaintext public HTTP.

> The former FastAPI backend in `backend/` is **legacy** (superseded by the Rust engine) and kept only for reference.

## X API integration

1. Create a developer app at <https://developer.x.com> (respect your plan's rate limits/quotas).
2. Provide `X_BEARER_TOKEN=...` (and OAuth tokens for user-context endpoints) as environment variables to the Rust engine process — never in frontend code.
3. Implement the live adapter inside the Rust engine (`engine/src/`) against your plan's endpoints (caching, incremental sync via cursors, 429 backoff, "never fabricate" rules). The frontend needs **no rebuild or code change** — it already speaks the engine's JSON/SSE contract.

**Security rule:** GitHub Pages is static hosting — it cannot run the Rust engine binary or hold secrets. Never embed X API keys or GitHub tokens in frontend code.

## MODE B — GitHub automation

**Actions → Research Cycle → Run workflow.** Optionally add the `X_BEARER_TOKEN` repository secret; the workflow builds the Rust engine and runs its pipeline CLI (`run --fast`) inside the runner and commits a JSON snapshot to `data/latest-research.json` (also uploaded as an artifact).

## Android APK (Capacitor)

**Actions → Build Android APK → Run workflow.**
- Debug build (default) → downloadable `x-growth-os-debug-apk` artifact — install directly on your phone for testing.
- Release build: first create an upload keystore, base64-encode it, and add four repo secrets: `ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD`. Then run with the *release* input checked. Signing files are never committed.

Local alternative: `npm run build && npx cap add android && npx cap sync android`, then open in Android Studio.

## Data & privacy

- Browser data persists in `localStorage` (trends, competitors, drafts, runs, settings); Rust-engine mode persists completed runs in the engine store (optional `XGROWTH_RUNS_FILE` JSONL).
- Exports (JSON backup, CSV drafts) contain **no credentials**.
- No automatic publishing, replies, follows, likes, or engagement manipulation. Competitor analysis uses public information only.

## Testing

- `npm test` — 6 engine tests (scoring bounds, saturation penalty, URL char counting, ≥5 drafts ≤280 chars, all draft transforms, length enforcement). ✔ passing
- `npm run build` — full TypeScript + Vite production build. ✔ passing
- Rust engine: `cargo test` (19 tests: scoring, generation, transforms, pipeline lifecycle, JSON parity) ✔ passing · CLI `run --fast` verified · HTTP `/health`, `/engine/run`, `/engine/transform`, SSE `/runs/initiate` verified locally ✔
- Not yet verified in CI: GitHub Pages deploy, Android APK build (workflows included; run them from your fork).

## Known limitations

- Demo adapters until X API/backend sources are configured; chart series in Analytics are demo-labeled.
- Content generation is a deterministic template engine (no paid AI dependency). A BYOK LLM provider can slot into `src/lib/engine.ts` behind the same interface.
- Draft "posting window" is a labeled heuristic until real account analytics are synced.
- Competitor profiles added manually start with placeholder analysis until a live sync characterizes them.

## Roadmap

1. Implement `XApiAdapter` (search, trends where the plan allows, user context metrics) + RSS source adapters.
2. Optional BYOK LLM generation provider (OpenAI/Anthropic-compatible) with deterministic fallback.
3. Scheduled research (GitHub Actions cron + optional local scheduler), incremental sync with cursors.
4. Posting-time analysis and best-post rankings from real synced data; weekly/monthly report emails (local only).
5. Signed release APK distribution and Play Console listing (optional).

---

## 40-Agent Upgrade — Phase 1: authentication, shared database, backups

Branch: `feature/40-agent-upgrade` (production `main` is unchanged until you merge).

- **Single-owner login** — Supabase Auth (username maps to the owner email),
  no public registration, persistent sessions with silent refresh, secure
  logout. Optional local device gate (salted hash only) for offline use.
  Setup: [`supabase/README.md`](supabase/README.md).
- **Shared database foundation** — additive, versioned Postgres schema
  (`supabase/migrations/0001_initial_schema.sql`): trends, competitors,
  drafts, content history, engagement, analytics, experiments, calendar,
  publish records, sponsorships, campaigns, invoices, payouts, rate cards,
  agent jobs/logs, approvals, API usage. Owner-only Row Level Security on
  every table. Drafts sync PC/Android now; remaining tables follow in later
  phases.
- **Versioned backups** — export/import with validation before restore;
  backups deep-strip passwords, tokens, and API keys; v1 backups remain
  restorable. See [`docs/BACKUP_RESTORE.md`](docs/BACKUP_RESTORE.md).
- **License hygiene** — MIT `LICENSE` + `THIRD_PARTY_NOTICES.md`.
- **Spending caps** — daily/monthly USD limits are configurable in Settings
  (enforcement lands with the API/agent phases).

Full audit & phased plan: [`docs/AGENT_UPGRADE_AUDIT.md`](docs/AGENT_UPGRADE_AUDIT.md).
Unconfigured installs keep working exactly as before (clearly labeled local
demo mode); configuring Supabase turns on real login + sync.

---

## 40-Agent Upgrade — Phase 2/3: agents, control centre, approvals

Branch `feature/40-agent-upgrade` (production `main` untouched until merge).

- **40 specialist agents** in 4 departments (Research & Writing, Replies &
  Engagement, Analytics & Strategy, Money & Bot Team), defined once in the
  Rust engine (`engine/src/agents.rs`) with a generated TypeScript mirror.
- **Orchestration** — dependency-ordered runs (full workflow / department /
  single agent) with duplicate-run protection, cooperative pause/resume/
  cancel, per-agent failure isolation, and streaming progress over SSE.
  Endpoints: `GET /agents`, `POST /agents/run`, `POST /agents/cancel|pause|resume`,
  `GET /agents/jobs`. CLI: `x-growth-os-engine agents --list|--fast|--department N|--agent N`.
- **Agent Control page** — start controls, per-agent run buttons, live
  results log, and the **Owner Approval Queue**: replies, DMs, hiring
  replies, follow changes, sponsorship pitches, and invoice reminders are
  only *prepared* by agents; approving marks them ready for manual sending.
  Nothing is ever sent automatically.
- **Honest partials** — agents awaiting live APIs (X/RSS) report
  `PARTIALLY COMPLETED` with provenance labels; unavailable metrics are
  shown as unavailable, never invented. Details: [`docs/AGENTS.md`](docs/AGENTS.md).

---

## 40-Agent Upgrade — Phase 4: verified APIs & cost controls

- **Official X API v2** in the Rust engine (`engine/src/xapi.rs`): trends,
  recent search, user lookup. Bearer token from `X_BEARER_TOKEN` env only —
  never in frontend builds; `/health` and `/integrations` report booleans
  only. Agents use live data automatically when configured and fall back to
  labeled demo data on any failure. Live trends are `ESTIMATED ANALYSIS`.
- **RSS/news** (`engine/src/rss.rs`): configured feeds via
  `XGROWTH_RSS_FEEDS` (defaults for `GET /news`), 30-min cache, feed items
  labeled `VERIFIED DATA`. News Radar completes for real when feeds are set.
- **AI provider interface** (`engine/src/ai.rs`): optional OpenAI-compatible
  completions for Hook Lab; unset = deterministic templates (no paid
  dependency required, ever).
- **Spend caps enforced pre-flight** (`engine/src/usage.rs`): every paid
  call checks the usage ledger before any network traffic; at the cap the
  call is skipped ($0 spent) and demo/deterministic fallback is used.
  `GET /usage` + the Integrations page show today/month spend, caps, and
  per-provider totals. UI caps tighten against env ceilings
  (`XGROWTH_DAILY_SPEND_USD` / `XGROWTH_MONTHLY_SPEND_USD`).
- Setup & pricing details: [`docs/APIS.md`](docs/APIS.md), template: [`.env.example`](.env.example).

---

## 40-Agent Upgrade — Phase 5: full PC/Android synchronisation

- All collections now sync through Supabase: drafts, trends, competitors,
  research history (`content_history`), approvals, agent jobs, and settings
  (new additive migration `0002_settings_table.sql`).
- Merge rules: newer `updatedAt` wins for versioned records; immutable
  union for runs/jobs; approvals prefer decided records and **count**
  divergent-decision conflicts in the sync report (never silent); settings
  are whole-object last-write-wins with device fields (Supabase key,
  local-gate credentials) never leaving the device.
- Sync triggers: after Supabase sign-in, manual Sync Now, or optionally
  after each completed run (auto-sync). Per-collection failures are
  isolated and reported; the header chip shows sync state.
  Details: [`docs/SYNC.md`](docs/SYNC.md).

---

## 40-Agent Upgrade — Phase 6: complete backups, engine snapshot & rollback

- Frontend backups (v2) now include the **approvals queue** and **agent
  job history** alongside trends/competitors/drafts/runs/settings.
  Older exports without those sections restore with "keep current"
  semantics for the missing parts — never a silent wipe.
- Rust engine: `GET /backup` exports an engine snapshot (runs, drafts,
  agent jobs, approvals, usage — no secrets, the engine holds none);
  `POST /backup/import` merges by id (incoming wins) and refuses with
  **409** while a run is in progress. Imported jobs capped at latest 20.
- Settings shows the **database schema version** (live from
  `schema_versions`), so migrations can be confirmed at a glance, with
  a reminder to export a pre-migration backup first.
- Rollback drill: [`docs/BACKUP_RESTORE.md`](docs/BACKUP_RESTORE.md).

---

## 40-Agent Upgrade — Phase 7: security & regression pass

- **Engine hardening:** 16 MiB request-body cap (oversized bodies refused
  before reading), poison-recovering locks (`lock_recover`) so a panicked
  handler can no longer cascade failures, constant-time API-token
  comparison, invalid-JSON backup imports rejected with 400, and the
  default bind is now **127.0.0.1** (loopback) instead of `0.0.0.0`.
  Vite dev/preview servers likewise default to loopback
  (`XGROWTH_DEV_HOST=0.0.0.0` opts into LAN exposure).
- **Dependency cleanup:** removed the unused (and advisory-flagged)
  `react-router-dom`; upgraded Vite to **8.4.6** (+ plugin-react 6);
  Capacitor pinned to **7.6.11** with `tar` overridden to patched v8.
  **`npm audit` reports 0 vulnerabilities.** GitHub Actions now use
  Node 22.
- **Requirements note:** dev/build needs **Node ≥ 20.19 or 22 LTS**
  (Vite 8); the Rust engine is unaffected (static binary).
- Full audit trail, verified-sound areas, accepted residual risks, and
  the operator checklist: [`docs/SECURITY.md`](docs/SECURITY.md).

---

## 40-Agent Upgrade — Phase 8: Android APK verified

- The Capacitor Android platform is **generated in CI** (`android/` is
  gitignored): the workflow installs SDK 35, runs `cap add android`,
  appends the committed signing snippet (`.github/android-signing.gradle`),
  syncs the web build, and assembles. Toolchain verified by actually
  building a debug APK locally (4.2 MB, **INTERNET permission only**,
  web assets bundled, debug-signed).
- Two findings fixed along the way: CI must use **JDK 21**
  (`@capacitor/android` 7.6.x targets Java 21 — JDK 17 fails), and
  installs must stay lockfile-exact (`npm ci`) so Capacitor never floats
  to the Node-24-only v9 line. Release builds sign via four
  `ANDROID_*` GitHub secrets; keystore material never enters git.
- Try it: merge/push this branch, open **Actions → Build Android APK →
  Run workflow**, download the APK artifact, sideload. Signing-secret
  setup (one-time, optional for personal use):
  [`docs/ANDROID.md`](docs/ANDROID.md).

---

## 40-Agent Upgrade — Phase 9: remote access, CI polish, diagnostics & UX

- **9A — Remote engine access:** device-only **Engine access token**
  setting (Settings). When the engine runs with `XGROWTH_API_TOKEN` set
  (e.g. `--host 0.0.0.0` on a LAN), the app sends `X-Growth-OS-Token`
  on every engine call including SSE streams. The token is stripped
  from backups and never synced. Setup guide:
  [`docs/REMOTE_ENGINE.md`](docs/REMOTE_ENGINE.md). (Also fixed a latent
  contract bug: `/integrations` now returns the camelCase `xApi` shape
  the frontend always expected.)
- **9B — CI & release polish:** new web CI workflow runs typecheck +
  tests + production build on every push/PR; Pages deploy is now
  lockfile-exact (`npm ci`); the research-cycle workflow is artifact-only
  with `contents: read` (its commit-back targeted the gitignored `data/`
  dir and could never land — removed).
- **9C — Connection diagnostics:** Settings → **Connection Diagnostics**
  runs live read-only checks — engine health/version, token acceptance,
  X API / RSS / AI status *as reported by the engine* (credentials never
  enter the frontend), and Supabase reachability + DB schema version —
  with plain-language next steps per row.
- **9D — UX & performance polish:** secondary modules (Agents, Pages2
  views, Radar/Competitors/Content/Draft Studio) are lazy-loaded chunks
  (initial JS 184K → 62K); the in-app reduced-motion setting now also
  gates framer-motion via `MotionConfig`; skip-to-content link,
  `:focus-visible` ring, and accessible names on collapsed-nav buttons.

---

## 40-Agent Upgrade — Phase 10: premium futuristic UX overhaul

- **10A — Luxury visual system + simpler shell:** layered ambient glows,
  sheen-sweep hero panels, gradient display text, light-sweep primary
  buttons (transform-only animations); navigation regrouped into four
  tiers (COMMAND / CREATE / INSIGHT / SYSTEM) and a **journey bar**
  (Run → Review → Approve → Publish manually) that always shows the
  next step from live state.
- **10B — Animated Process Map:** the 10-stage cycle visualized as a
  glowing serpentine journey — progress fill, status-coded nodes, and a
  pulsing active stage — in the pipeline overlay (live) and the Overview
  status panel (last run). Pure SVG/CSS (`pathLength` fill + one CSS
  pulse), so it stays at 60fps on modest hardware and fully respects
  reduced-motion settings.

## Phase 11 — scheduled runs, richer exports, command palette

- **11A Scheduled research runs**: engine CLI `schedule` registers a Windows
  Task Scheduler task (or prints the crontab line elsewhere) that runs one
  fast pipeline snapshot to a JSON file — scheduled runs never publish.
  `GET /schedule` reports status to the Settings panel, backup import now
  accepts pipeline snapshot output directly, and the GitHub research-cycle
  workflow runs daily on cron. See `docs/SCHEDULING.md`.
- **11B Richer analytics exports**: score-sorted trends CSV with the full
  scoring breakdown, runs CSV, agent-jobs CSV (with derived counts),
  approvals CSV, and a per-run Markdown report — pure builders in
  `src/lib/exports.ts`, wired into the History export row.
- **11C Ctrl+K command palette**: keyboard-first jump-to-page and actions
  (run cycle, approve next pending, exports, lock) with a ranked,
  unit-tested pure filter in `src/lib/palette.ts`.

Verification: TS tests 74/74, Rust lib tests 47/47, `tsc` clean, production
build clean, `npm audit` 0 vulnerabilities.

## Phase 12 — calm first screen, premium login, simpler Overview

- **12A First screen + login**: the landing page's canvas particle field and
  staggered, layout-shifting text animations (felt as an "abnormal
  transition") were replaced with a fully static CSS welcome — one gentle
  fade-up, one button, smooth fade-out on enter. When authentication is
  configured, the username/password screen is now literally the first
  screen (no marketing step first), redesigned to match the premium
  system: gradient mark, "Welcome back", show/hide password, Caps Lock
  hint, larger sentence-case fields. The infinitely-looping shine sweep,
  shouty micro-labels, and cramped inputs were calmed globally.
- **12B Simpler dashboard**: Overview is now one hero (run summary +
  process map), one slim stats row, and Latest drafts / Recent activity —
  the demo chart and static filler panels are gone. Sidebar brand, group
  headers, and CTAs use quiet sentence case ("Run research cycle").

Verification: TS tests 80/80, `tsc` clean, production build clean.

## Phase 13 — visible login everywhere + all 11 pages simplified

- **13A Login you can actually see**: fresh installs now land on a calm
  one-time "Create your account" screen (username + password + confirm,
  stored as a salted hash on the device, quiet "Skip for now" remembered
  per device) instead of silently opening — previously, with nothing
  configured, no login UI ever appeared. Configured installs go straight
  to sign-in. The landing title is locked to one line ("OS" no longer
  wraps below "X GROWTH").
- **13B Pages.tsx** (Trend Radar, Competitors, Content Intelligence,
  Draft Studio): "MODULE B/C/D/F" kickers replaced with plain-language
  subtitles, sentence-case labels/buttons everywhere, shorter explainer
  copy, calmer shared Meter/EmptyState components.
- **13C Pages2.tsx + Agents** (Analytics, Strategy, History,
  Integrations, Settings, Agent Control): same treatment; History's
  eight cramped title-row buttons moved into a dedicated exports panel;
  Agent Control's four stat cards merged into one slim strip. All
  functionality, handlers, and provenance labels unchanged.

Verification: TS tests 82/82, `tsc` clean, production build clean.

## Phase 14 — intro → login flow

The app now always starts with the calm X GROWTH OS intro screen, then
transitions smoothly (fade-out/fade-in) to the sign-in page when
authentication is configured or first-run setup is pending. The intro
button reads "Continue to sign in" in that case. Signing out returns to
the intro, so the loop is intro → login → app every time.

## Phase 15 — full-screen intro scene

The app opens with a full-screen luxury brand scene: a giant gradient
"X GROWTH OS" title reveals letter by letter on a dark, hairline-framed
stage with a progress line, then moves into the login page (tap anywhere
to skip). Pure CSS transform/opacity animation — no canvas, no per-frame
JS — and reduced-motion users get a brief static title instead.

## Phase 16 — intro fit + login always visible

The intro title is now an SVG stretched to the screen width
(`textLength`), so "X GROWTH OS" fits edge-to-edge on every display —
the previous font-size approach could clip or under-fill. Tap-to-skip
now waits for the reveal (900ms, with a 5s failsafe), and account-setup
dismissal is session-only: if storage is unavailable (e.g. sandboxed
previews), the app now fails toward showing the signup/login screens
rather than silently opening the dashboard.

## Phase 17 — living process animation + automatic update prompts

- **17A Process flow**: while a research cycle is running, streams of
  light flow along the process-map path into each stage (CSS dash
  motion + SVG motion packets), on both the full pipeline overlay and
  the compact Overview map. Hidden under reduced motion; zero per-frame
  JS.
- **17B Update detection**: the app compares its loaded bundle hash
  against the deployed one every 45 seconds (and on focus/tab-show).
  When a new version is deployed it shows a quiet "New version ready"
  prompt with one-tap refresh — it never reloads on its own, so
  in-flight work is safe. Dismissals are remembered per version.

## Phase 18 — journey-road workflow map

Following a customer-journey road reference, the pipeline map is now a
winding dark road with a dashed centerline and a circular illustrated
station for every stage title — Connectivity, Trend, Competitor,
Audience, Account, Opportunity, Content, Drafts, Quality, Final Report.
Completed stations fill with the cyan→violet gradient and a check
badge, the running station pulses, and the Phase 17 light-stream still
flows along the road while a cycle runs. The pipeline overlay's
active-stage card shows the same station medallion.

## Phase 19 — login flow hardening

Setup dismissal is now purely in-memory visit state: no persisted flag
can ever hide the signup/login screens again (this was why login
"disappeared" in storage-blocked sandboxed previews — one tap on
"Skip for now" hid it for the whole preview session). The login card
also scrolls instead of clipping on short screens, the sign-in
username placeholder is correct per mode, and environments that cannot
persist accounts (sandboxed previews) show a note explaining that the
deployed/installed app saves the account normally.

## Phase 20 — glowing X GROWTH OS identity

The intro title now glows in layers: the gradient letters sit over a
soft breathing halo, with subtle cyan/violet chromatic-split echoes,
dual neon drop-shadows, twinkling sparkle dust, and a glowing hairline
— still pure CSS/SVG, still screen-fitted, still reduced-motion safe.
Inside the app, a reusable `.brand-text` style (gradient + halo glow)
and gradient logo marks carry the same unique identity in the sidebar,
mobile header, footer, and login screen.

## Phase 21 — vice-chrome title treatment

The intro title takes energy from premium game-title design (faceted
chrome gradient bands running cyan → white → indigo → hot pink, an
italic skew stance, neon halo) while remaining original typography —
no copied artwork or imagery. The in-app brand gradient and logo
marks (sidebar, mobile header, login) match the same palette.
