# X GROWTH OS — 40-Agent Upgrade: Repository Audit & Implementation Plan

**Status: AUDIT ONLY.** No production code was modified for this document.
Branch: `feature/40-agent-upgrade` (created from local `main` @ `ab9fe06`).
GitHub `main` @ `caecaf1` ("Add demo data for trends and competitors").

> Owner note (copyright/IP, personal use): all application code in this repo was
> written originally for this project. No third-party app code, X/Twitter assets,
> or scraped content is included. Demo records are invented examples, labeled
> `DEMO DATA`, with links to public homepages only. The app icon is an original
> generic "X" letterform drawn for this project — not X Corp's official logo.
> Personal sideloaded APK use is low-risk; public distribution / Play Store
> listing would need a separate trademark & policy review. Missing item found
> by audit: there is no `LICENSE` file yet — Phase 0 adds MIT LICENSE for the
> project's own code plus a THIRD_PARTY_NOTICES file (all current dependencies
> are permissive: React/Vite/TypeScript/Tailwind/Framer Motion/Zustand/
> React Router/clsx/Capacitor = MIT; lucide-react = ISC; serde/serde_json =
> MIT-or-Apache-2.0).

---

## 1. Audit findings (verified 2026-12-29)

### 1.1 Inventory — what exists today
| Area | State |
|---|---|
| Frontend | React 18 + TS + Vite + Tailwind, 10 modules (Overview, Trend Radar, Competitors, Content Intelligence, Draft Studio, Analytics, Strategy, History, Integrations, Settings), cinematic landing, PWA (manifest/SW/icons) |
| Automation | Rust engine (`engine/`, ~1.1 MB release binary, serde-only): 10-stage pipeline, scoring, draft generation/transforms, CLI + HTTP/SSE server. Frontend delegates to it when reachable, TS fallback otherwise |
| Backend (legacy) | FastAPI in `backend/` — superseded by Rust engine, kept for reference |
| Persistence | Browser localStorage (zustand-persist) + Rust in-memory store (optional JSONL via `XGROWTH_RUNS_FILE`) |
| CI/CD | 4 workflows: Pages deploy, Rust CI (passing), Android APK (manual), Research Cycle (manual). Pages build historically failed — root cause §1.2 |
| Android | Capacitor config committed; `android/` project intentionally not committed (workflow runs `cap add android`). Debug APK path exists, never run yet |
| Tests (baseline) | TS `npm test` 6/6 ✅ · Rust `cargo test` 19/19 ✅ · full `tsc --noEmit` ✅ · Vite production build ✅ (same tree) |

### 1.2 Bugs / discrepancies found
1. **`.gitignore` `data/` ignored `src/data/`** (any-depth match) → `src/data/demo.ts`
   was never tracked locally, so ZIP/archives built from git omitted it and the
   GitHub Pages build failed with `Cannot find module '../data/demo'` (+ cascade
   implicit-any errors). **Fixed on this branch:** pattern is now `/data/`
   (root only); `demo.ts` (md5-identical to the copy already on GitHub) is tracked.
2. **GitHub `main` vs local `main` divergence:** GitHub (`caecaf1`, 51 files) =
   local (`ab9fe06`, 50 tracked) + `demo.ts`. Shared files verified identical
   (`store.ts`, `pipeline.rs`, `pages.yml`). Recommendation: fast-forward-sync
   local with GitHub before merging the feature branch (no content conflicts).
3. **No `LICENSE` file.** Add MIT + third-party notices (Phase 0).
4. **No authentication yet.** Anyone with the URL can open the app. Acceptable
   today (demo data only, zero secrets in frontend — verified by scan), but must
   be fixed **before** any real data/credentials are connected (Phase 1).
5. **No shared/cross-device database.** PC and phone do not sync; Rust server
   store is volatile across restarts (optional JSONL only). Phase 1/5 fix.
6. **X API not integrated.** Rust engine reads no `X_BEARER_TOKEN` yet;
   `/health` hardcodes `x_api_configured:false`; all sources are labeled demo
   adapters. Phase 4 fix (official API only, pay-per-use credits, caching).
7. **No `.env` or hardcoded secrets found** in the tree ✅. Token design is
   env-only on the backend — preserve this.

### 1.3 Compliance posture (copyright / platform safety)
- **Original code only**; demo datasets are invented & labeled — no scraping,
  no copied competitor content, no fabricated analytics (by design).
- **X Developer Agreement:** official API only; no bypassing restrictions, no
  spam/engagement automation. The approval-queue design (Phase 3) keeps every
  external action owner-approved and manual-send.
- **APK:** personal sideload of a debug APK built from your own repo is fine.
  Do not publish the listing with X branding/logo assets; keep personal use.
- **Supabase (planned):** official hosted service, free tier sufficient for
  single-owner use; Row Level Security will enforce owner-only access.

---

## 2. Implementation plan (additive, branch-based, no big-bang rewrite)

**Phase 0 — Sync & hygiene (this branch, docs/config only)**
- `.gitignore` fix (done), track `demo.ts`, add `LICENSE` (MIT) +
  `THIRD_PARTY_NOTICES.md`, sync branch base with GitHub `main`.
- Gate: existing tests still pass; Pages build green on GitHub after merge.

**Phase 1 — Auth + database foundation**
- User creates a free Supabase project; provides Project URL + anon key
  (public-safe) via local config — **passwords/tokens never in chat or git**.
- Additive SQL migrations in `supabase/migrations/` (versioned, additive-only):
  `profiles` (single owner), `trends`, `competitors`, `ideas`, `drafts`,
  `content_history`, `engagement_opportunities`, `analytics_snapshots`,
  `experiments`, `calendar_items`, `publish_records`, `sponsorships`,
  `campaigns`, `invoices`, `payouts`, `rate_cards`, `agent_jobs`,
  `agent_logs`, `approvals`, `api_usage`, `schema_versions`.
  RLS: owner-only policies on every table. Automatic JSON backup exported
  before first migration runs (existing export feature, extended).
- Frontend: login gate (username → owner email mapping configured in Supabase
  profile; password handled only by Supabase Auth), persistent session,
  logout, expiry handling. Unconfigured = clearly-labeled local demo gate
  (NOT security) so the app still runs offline/GitHub Pages demo.

**Phase 2 — 40-agent registry + orchestration (Rust-first)**
- `engine/src/agents.rs`: one registry of 40 definitions (id, name,
  department 01–10/11–20/21–30/31–40, description, inputs, outputs,
  dependencies, external-action flag, usage tag). TS mirror
  `src/agents/registry.ts` for the UI + offline fallback execution.
- Orchestrator follows the existing pipeline pattern (duplicate-run guard,
  cooperative cancel, plus pause/resume flags checked between agents):
  `POST /agents/run`, `POST /agents/department`, `POST /agents/full`
  (SSE like `/runs/initiate`), `POST /agents/cancel|pause|resume`.
- Full-workflow order respects dependencies inside this mandated sequence:
  research (01–05) → ideas/hooks/writing (06–10) → engagement prep (11–20,
  draft-only) → analytics/strategy (21–30) → money prep (31–37, draft-only) →
  chief-of-staff rollup (38) + docs/usage (39–40). Existing 10-stage pipeline
  becomes the "core cycle" reused by agents 01–10/21–23.
- Agents without live sources run against stored/demo data and label their
  output provenance honestly (`DEMO DATA` / `ESTIMATED ANALYSIS`).

**Phase 3 — Agent Control Centre + Approvals + premium landing polish**
- New view: 40 agents grouped by department, per-agent Run, department Run,
  Start Full Workflow, Pause/Resume/Cancel, live job log, cost counters.
- Approvals queue generalizes today's draft approvals: publish posts, replies,
  DMs, follow/unfollow, sponsorship pitches, invoice reminders, financial
  changes — agents only ever *prepare* these; nothing sends without Approve.
- Landing: keep existing cinematic design; add login entry point polish.
  Integrations page becomes the central Integration Manager (status,
  permissions, errors, usage per provider).

**Phase 4 — Verified APIs + cost controls**
- X API adapter in Rust (`ureq` + rustls; bearer from env): trends
  (`/2/trends/by/woeid`), search (`/2/tweets/search/recent`), users/posts for
  competitor + reply/mention sensing. File cache with TTL (X bills per
  resource; same-day dedup), 429 backoff, graceful demo fallback.
- RSS/news adapter (official feeds only). AI provider interface (BYOK env;
  deterministic template fallback preserved — no paid dependency required).
- Usage ledger (per-agent/per-provider/day/month) + configurable caps in
  Settings and env; paid calls stop at cap. Surfaced in UI + agent 40.

**Phase 5 — PC/Android sync**
- Supabase tables = source of truth when configured; localStorage = offline
  cache. `updated_at` + version columns; single-owner last-write-wins with
  conflict surfacing (no silent overwrite of diverged records).
- Sync status chip (Synced / Offline-cache / Conflict) in header.

**Phase 6 — Backup & recovery**
- Pre-migration auto-backup (JSON), manual Export/Restore (extend existing),
  backup validation (parse + schema-version check before success),
  rollback notes per migration, `docs/RESTORE.md` for a new PC.
  Backups never contain passwords/API keys (verified by scan in tests).

**Phase 7 — Tests & gates (existing tests kept, none deleted)**
- Registry test: exactly 40 agents, unique ids, 10 per department.
- Orchestration tests: dependency order, duplicate-run refusal, cancel/pause,
  failure isolation (one agent fails → run continues, PARTIALLY COMPLETED).
- Approval-gate tests: no external-action record can leave `pending` without
  explicit approve; no publishing code paths exist outside approval.
- Auth tests: locked when unconfigured demo excepted; session expiry handling.
- Migration/backup tests: apply-on-empty, export→restore round-trip, no secrets.

**Phase 8 — Android**
- Existing `android.yml` unchanged: debug APK artifact via manual workflow run
  (signed release only with owner's keystore secrets in GitHub Actions).
- Verify APK installs & login/sync work on the owner's phone.

### Constraints honored throughout
Windows 10 / 8 GB RAM laptop: Rust engine stays serde-light (one small HTTP
client crate added in Phase 4), no Docker/local LLMs/GPU, no 24/7 daemons —
all runs are manual-triggered (button, CLI, or GitHub Actions dispatch).
GitHub Pages remains static-only; secrets live in backend env/GitHub Actions
secrets / Supabase — never in the APK or frontend build.

### Owner inputs needed (later phases, none urgent now)
1. Push `feature/40-agent-upgrade` from your PC (GitHub Desktop) — sandbox has
   no GitHub credentials; a fresh bundle of this branch is provided alongside.
2. Phase 1: create Supabase project (free), share Project URL + anon key only.
3. Phase 4 (optional): X API credits + `X_BEARER_TOKEN` set in engine env.
4. Phase 8 (optional): signing keystore secrets for release APK.

---

*Audit performed on the existing production tree. No production code was
changed. Next step after owner approval: Phase 0 merge + Phase 1 on this branch.*
