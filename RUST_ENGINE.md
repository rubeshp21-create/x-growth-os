# X GROWTH OS — Rust Automation Engine

The Overview automation workflow — the 10-stage **INITIATE GROWTH INTELLIGENCE** cycle that previously ran as TypeScript in the browser store — has been converted to Rust. The frontend button now delegates to the Rust engine over HTTP/SSE whenever it is reachable, and falls back to the identical built-in browser pipeline on static hosting (GitHub Pages cannot execute a native binary — same constraint as any backend).

## Run it

```bash
# MODE A — local server (the Overview button streams from Rust)
cd engine
cargo run --release -- serve --port 8000        # http://localhost:8000

# MODE B — one-shot CLI (GitHub Actions snapshots, scripting)
cargo run --release -- run --fast --output ../data/latest-research.json
cargo run --release -- run --input my-input.json   # PipelineInput JSON

cargo test                                       # 19 tests
./target/release/x-growth-os-engine --help
```

In the app: **Integrations → Backend URL** defaults to `http://localhost:8000` → **Test Connection** should report the Rust engine. Toggle delegation in **Settings → "Run Overview automation in the Rust engine…"** (default on; auto-fallback when unreachable).

## Conversion map (TS → Rust)

| Before (TypeScript) | After (Rust) |
|---|---|
| `src/store.ts` — `initiate()` 10-stage runner (statuses, timing, cancel, duplicate guard) | `engine/src/pipeline.rs` — `run_pipeline()` + `CancelToken` (atomic) + `RunGuard` (compare-exchange) |
| `src/lib/engine.ts` — `scoreTrend()` | `engine/src/scoring.rs` — identical formulas/rounding/penalty |
| `src/lib/engine.ts` — `generateDrafts`, `charCount`, `enforceLength`, transforms | `engine/src/content.rs` — same templates, ≤280 enforcement, shorten/expand/hook/tone/thread |
| `src/types.ts` | `engine/src/types.rs` — serde, camelCase-identical JSON |
| `src/data/demo.ts` | `engine/src/demo.rs` — same labeled demo records |
| `src/lib/rustEngine.ts` (new) | SSE-over-fetch client: stage/drafts/complete events → same store updates |
| `backend/main.py` (FastAPI) | **Legacy.** Superseded by `engine/src/server.rs` (std-only HTTP/SSE, no web framework) |

## Behavior parity (verified by tests)

- Same 10 stages, names, statuses, detail strings, and run summary contract.
- Stage 05 (Account Analysis) ends **PARTIALLY COMPLETED** in demo mode — metrics stay UNAVAILABLE, never fabricated.
- Duplicate runs refused (409 on server; UI guard unchanged). Cancellation is cooperative and interruptible (10 ms sleep slices + `POST /runs/cancel` + AbortController); remaining stages become SKIPPED, run CANCELLED, partial drafts preserved.
- Stage failures are isolated: recorded FAILED with the error, cycle continues; a fully empty trend set fails Trend Discovery + Draft Generation visibly instead of silently succeeding.
- Scores are numerically identical (same weighted model + saturation penalty); drafts are ≤280 X-weighted chars (URLs = 23).
- Deliberate improvements over the TS version: QA stage actually gates on violations (limit/emptiness) instead of always passing; `draftsGenerated` reports the real count.

## HTTP/SSE API

| Route | Purpose |
|---|---|
| `GET /health` | `{engine:"rust", version, data_source:"demo", ...}` |
| `GET /trends`, `GET /competitors` | Labeled demo datasets |
| `GET /runs`, `GET /drafts` | Engine store of completed cycles |
| `POST /runs/initiate` | **SSE stream** of pipeline events (`stage` started/finished, `drafts`, `complete`) |
| `POST /runs/cancel` | Cancel in-flight run |
| `POST /engine/run` | Synchronous pipeline → `PipelineOutput` JSON |
| `POST /engine/score` | `{trend, weights?, brandKeywords?}` → `ScoreBreakdown` |
| `POST /engine/generate` | `{trends?, voice?, weights?, count?, runId?}` → `{drafts}` |
| `POST /engine/transform` | `{op: shorten\|expand\|improveHook\|changeTone\|toThread\|charCount\|enforceLength, text, tone?}` |

Env: `XGROWTH_API_TOKEN` (optional local `X-Growth-OS-Token` auth, `/health` exempt), `CORS_ORIGIN` (default `http://localhost:5173`; required explicitly for non-loopback binds), `XGROWTH_TLS_CERT` and `XGROWTH_TLS_KEY` (required for non-loopback HTTPS), `XGROWTH_RUNS_FILE` (append completed runs as JSONL), `HOST`/`PORT` for `serve`. Public or non-loopback binds refuse plaintext startup and load a validated PEM certificate/private key before listening. Browser `Origin` headers must match the configured origin; requests without an `Origin` header remain available for local CLI use. The listener limits the process to 600 requests per rolling minute; this is not a DDoS defense.

## Why std-only networking?

The product must run smoothly on 8 GB / dual-core hardware. The engine has **one** dependency (serde) and a **~1.1 MB** release binary: thread-per-connection `TcpListener`, manual HTTP/1.1 + chunked SSE. No tokio/axum needed for this workload, and `cargo build --release` stays fast.

## Tests

- `cargo test` — **19 passing**: scoring bounds/saturation/timeliness, char counting, draft contract (≥5 drafts… actually 8/run, all ≤280), transforms, full-cycle lifecycle, cancel semantics, duplicate guard, empty-input failure path, and JSON parity with `src/types.ts` (frontend-shaped input → engine → frontend-shaped output).
- CLI smoke: `run --fast` writes valid `PipelineOutput` (engine=`rust`, 10 stages, Stage 05 PARTIALLY COMPLETED).
- Server smoke: `/health`, `/engine/run`, `/engine/transform`, SSE `/runs/initiate` (22 events), `/runs` + `/drafts` persistence verified with curl.
- CI: `.github/workflows/rust.yml` (test + release + smoke), `research-cycle.yml` now runs the Rust CLI.

## Known limitations / roadmap

- Demo adapters remain until a live source is implemented **inside the Rust engine** (the adapter seam is `demo.rs`/`server.rs` routes; frontend contract unchanged). Secrets stay in the engine process environment — never in browser code.
- No WASM build yet: this environment has no `wasm32` target/rustup. The core modules (`types`, `scoring`, `content`, `pipeline`) are UI-agnostic and can be compiled to `wasm32-unknown-unknown` behind a thin binding layer so static hosting could eventually run the same Rust logic in-browser; the HTTP path above works today.
- The legacy Python backend (`backend/`) is kept for reference only.
