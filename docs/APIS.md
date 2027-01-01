# Phase 4 — verified APIs & cost controls

All live integrations live in the **Rust engine** and use **official,
permitted APIs only**. Credentials are read from the engine process
environment at call time — never from the frontend, git, or chat.

## Environment variables (engine process only)

| Variable | Purpose |
|---|---|
| `X_BEARER_TOKEN` | Official X API v2 bearer token (pay-per-use credits on your X developer account). |
| `XGROWTH_TREND_WOEID` | Where-on-Earth id for trends (default `1` = worldwide). |
| `XGROWTH_RSS_FEEDS` | Comma-separated RSS/Atom feed URLs. Explicitly setting this also enables live news in agent runs; the `/news` endpoint falls back to built-in defaults (Hacker News + Ars Technica) when unset. |
| `AI_API_KEY`, `AI_BASE_URL`, `AI_MODEL` | Optional OpenAI-compatible provider for Hook Lab. Unset = deterministic templates (no dependency). |
| `XGROWTH_AI_COST_PER_1K` | Optional USD-per-1k-tokens estimate so AI usage is charged against caps (default: tracked as units, $0). |
| `XGROWTH_DAILY_SPEND_USD`, `XGROWTH_MONTHLY_SPEND_USD` | Hard spend ceilings (0/unset = no cap). UI Settings caps are *tightened* against these — a run can lower a cap, never raise it past the env ceiling. |

See `.env.example` at the repo root for a copy-paste template. For GitHub
Actions, set the same names as **repository secrets** (the research-cycle
workflow already forwards `X_BEARER_TOKEN`).

## What calls what (and what it costs)

| Source | Endpoint (engine) | Used by | List cost |
|---|---|---|---|
| X trends | `GET /trends` → `api.x.com/2/trends/by/woeid/{woeid}` | `/trends`, agent context | $0.005 per trend returned |
| X search | `GET /2/tweets/search/recent` | Reply Radar (11) | $0.005 per post returned |
| X user lookup | `GET /2/users/by/username/{u}` | library function (competitor tooling) | $0.010 per user |
| RSS/Atom | configured feeds | News Radar (2), `GET /news` | free |
| AI provider | `POST {AI_BASE_URL}/chat/completions` | Hook Lab (7), optional | provider pricing (est. via env above) |

X list rates are the 2026 pay-per-use rates; every call is recorded in the
usage ledger at those rates, so totals are estimates that track the bill.

## Cost-control mechanics

1. **Pre-flight check** — before any paid call, the engine estimates the
   worst-case cost and asks the ledger `would_exceed`. If the daily or
   monthly cap would be exceeded, the call is **skipped entirely** and the
   agent/endpoint falls back to labeled demo data with an explanatory note
   (spend: $0.0000 — verified by tests/smoke).
2. **Caching** — trends cached 15 min, search 5 min, RSS 30 min in engine
   memory. Repeated runs within the TTL make no new paid calls.
3. **Ledger** — `GET /usage` returns today/month/total USD, caps, capped
   flags, and per-provider calls/units/cost. Agent 40 (Usage Bot) reports
   the same numbers in every run. The Integrations page shows them live.
4. **Failures are free and honest** — HTTP 401/429/network errors fall back
   to demo data with the reason in the agent detail; nothing is fabricated
   and no partial spend is recorded for failed calls.

## Provenance

- RSS headlines: `VERIFIED DATA` (fetched feed items; follow links for text).
- X-mapped trends: `ESTIMATED ANALYSIS` (counts from X; velocity/category derived).
- Demo adapters: `DEMO DATA` (unchanged default when unconfigured).
- Unconfigured installs behave exactly as before — live fetching only
  starts when the operator sets the env vars above.

## Status endpoints

- `GET /health` → `x_api_configured`, `ai_configured` booleans.
- `GET /integrations` → configured booleans + RSS feed count + caps
  (**no secret values, ever**).
- `GET /usage` → ledger summary (see above).
- `GET /news?limit=N` → live RSS items.

## Setting up X API access (operator checklist)

1. Create a developer app at https://developer.x.com; enable pay-per-use
   credits and set a **spend cap** in the X dashboard as a backstop.
2. Copy the Bearer Token (treat it like a password).
3. Local: set `X_BEARER_TOKEN` in the environment where you run
   `cargo run --release -- serve` (see `.env.example`).
4. GitHub: add `X_BEARER_TOKEN` under Settings → Secrets → Actions.
5. Restart the engine; check `GET /health` (`x_api_configured: true`) and
   the app's Integrations page. Watch `GET /usage` after the first run.
