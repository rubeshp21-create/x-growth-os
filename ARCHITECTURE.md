# X GROWTH OS — Architecture

## Principles
- **Modular monolith**, not microservices. One frontend, one optional backend.
- **Static-first frontend:** GitHub Pages serves the app; no server required for full demo-mode functionality.
- **Secrets never in the browser:** X API keys live in backend `.env` or GitHub Actions secrets only.
- **Honest data:** every record carries provenance (`VERIFIED DATA` / `ESTIMATED ANALYSIS` / `AI INTERPRETATION` / `DEMO DATA`). Unavailable metrics render as unavailable.
- **Publishing is manual, always.** The pipeline ends at ranked drafts awaiting approval.

## Runtime modes
| | MODE A — Local | MODE B — GitHub Automation | Static demo |
|---|---|---|---|
| Frontend | GitHub Pages or localhost | GitHub Pages | GitHub Pages |
|_processing | Rust engine on your machine | Manual workflow_dispatch (Rust CLI) | In-browser fallback pipeline |
| Secrets | `backend/.env` | Repo secrets | None |
| Persistence | SQLite + localStorage | Committed JSON snapshots + localStorage | localStorage |

## Frontend
- React 18 + TypeScript + Vite + Tailwind; Framer Motion for transitions; hand-rolled canvas/SVG visuals (no Three.js) to stay smooth on 8 GB / dual-core hardware and respect reduced-motion.
- State: Zustand with `persist` middleware (localStorage). The autonomous pipeline runner lives in the **Rust engine** (`engine/src/pipeline.rs`): sequential stages, per-stage status (PENDING/RUNNING/COMPLETED/PARTIALLY COMPLETED/FAILED/SKIPPED), cooperative cancellation, duplicate-run guard (atomic), failure isolation. The browser store delegates to it over HTTP/SSE when reachable (`src/lib/rustEngine.ts`) and falls back to the identical in-browser pipeline on static hosts.
- Navigation: collapsible desktop sidebar + mobile bottom nav; in-page view switching (works on any static sub-path).

## Intelligence engine (`src/lib/engine.ts`)
- **Scoring:** weighted, normalized 0–100 across trend relevance, audience relevance, originality, timeliness, discussion potential, brand alignment, evidence quality; saturation penalty above 60 competition. Weights are user-configurable in Settings and recompute everywhere instantly.
- **Generation:** deterministic template engine keyed by format × trend × voice config; guaranteed ≤280 chars (URLs counted as 23, X-style); QA-friendly by construction (no invented personal experiences/claims).
- **Transforms:** shorten, expand, improve hook, change tone, thread conversion — pure functions, unit-tested.

## Automation engine (Rust, `engine/`)

- Pure-Rust port of the former TS pipeline + scoring + generation: same formulas/templates, JSON-identical to `src/types.ts`. Deps: serde only — std `TcpListener` HTTP/SSE server, thread-per-connection, ~1 MB release binary, builds and runs on modest hardware.
- CLI: `run` (one-shot pipeline → JSON) for MODE B/GitHub Actions; `serve` (MODE A local server).
- The legacy FastAPI backend (`backend/`) is retained for reference only.

## Backend (FastAPI modular monolith) — legacy
- SQLite via stdlib `sqlite3`; tables: runs, drafts, competitors, settings, kv.
- Security: optional `X-Growth-OS-Token` header auth (required when `XGROWTH_API_TOKEN` is set), per-IP rate limiting, CORS allowlist, error sanitization (no secret leakage in responses).
- Adapter pattern: `DemoAdapter` ↔ `XApiAdapter` selected by `DATA_SOURCE`. Swapping sources never touches the frontend.

## PWA & Android
- Manifest + PNG/SVG icons + cache-first service worker (offline shell).
- Capacitor wraps the same `dist/` build; `android.yml` builds a testable debug APK and, with user-supplied keystore secrets, a signed release APK.

## Failure handling
- Stage failures degrade gracefully: the cycle continues with remaining sources; failed stages are recorded with errors and the run lands as PARTIALLY COMPLETED.
- Backend unreachable → demo mode continues; Integrations page explains exactly what to do.
