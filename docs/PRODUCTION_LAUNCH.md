# X GROWTH OS — Production Launch Guide

This guide prepares the application for a public launch. It does not perform a deployment.

## Recommended $0-first architecture

Use three components:

1. **Frontend:** GitHub Pages or Cloudflare Pages. The Vite app is static and already builds with a relative base.
2. **Account/database:** Supabase free tier for Supabase Auth, Postgres, migrations, and RLS.
3. **Optional Rust engine:** A container host with a persistent process and HTTPS. GitHub Pages cannot execute the Rust binary or store engine secrets.

GitHub Pages is the simplest frontend host. Supabase is already integrated. For a public Rust engine, use a free-tier container host with HTTPS and a persistent environment-variable secret store. Confirm the provider's current free-tier limits before selecting it: sleeping services, bandwidth, build minutes, storage, and cold-start behavior vary.

Do not expose the legacy `backend/` FastAPI process publicly; it is reference code and the Rust engine is the production backend.
If you still run the legacy backend behind any reverse proxy, configure `XGROWTH_API_TOKEN`; tokenless access is limited to direct loopback clients, and proxy forwarding headers are not trusted as client identity.
For explicitly authorized local-only legacy use, set `XGROWTH_ALLOW_TOKENLESS_LOOPBACK=1` and keep the listener bound to loopback. Never set this flag for a reverse-proxied or remotely reachable listener; use `XGROWTH_API_TOKEN` instead.
For legacy reverse-proxy deployments, set `XGROWTH_PROXY_MODE=1`, configure `XGROWTH_API_TOKEN`, and set `XGROWTH_REQUIRE_TLS=1` so the ASGI scheme must be HTTPS. The public ingress should terminate TLS and should not pass forwarding identity headers as authentication.

## Required environment variables

### Rust engine

| Variable | Required | Purpose |
|---|---:|---|
| `XGROWTH_API_TOKEN` | Public deploy | Long random bearer value for protected engine routes |
| `CORS_ORIGIN` | Public deploy | Exact HTTPS frontend origin, for example `https://owner.github.io` |
| `XGROWTH_TLS_CERT` | Public deploy | PEM certificate chain file; required for direct non-loopback HTTPS |
| `XGROWTH_TLS_KEY` | Public deploy | PEM private-key file; required for direct non-loopback HTTPS |
| `HOST` | Public deploy | `0.0.0.0` |
| `PORT` | Public deploy | Container port, normally `8000` |
| `XGROWTH_RUNS_FILE` | Optional | JSONL path for completed-run persistence |
| `X_BEARER_TOKEN` | Optional | Official X API bearer token for live features |
| `XGROWTH_RSS_FEEDS` | Optional | Comma-separated RSS URLs |
| `AI_API_KEY` | Optional | OpenAI-compatible provider key |
| `AI_BASE_URL` | Optional | OpenAI-compatible provider base URL |
| `AI_MODEL` | Optional | Optional model name |
| `XGROWTH_DAILY_SPEND_USD` | Optional | Paid-provider daily spend ceiling |
| `XGROWTH_MONTHLY_SPEND_USD` | Optional | Paid-provider monthly spend ceiling |

The public Rust process refuses plaintext public startup. It requires `SUPABASE_URL`, `SUPABASE_OWNER_ID`, `XGROWTH_API_TOKEN`, exact non-wildcard `CORS_ORIGIN`, `XGROWTH_TLS_CERT`, and `XGROWTH_TLS_KEY`; certificate/key parsing and certificate/private-key pairing are validated before the listener starts. Protected routes verify the Supabase JWT signature, issuer, audience, expiry, AAL2 claim, and owner subject.

### Supabase

Configure only the Project URL and publishable/anon key in the app. Never configure or commit the Supabase service-role key.

## Database setup

1. Export a local backup from Settings.
2. Create a free Supabase project.
3. Run `supabase/migrations/0001_initial_schema.sql`.
4. Run `supabase/migrations/0002_settings_table.sql`.
5. Create exactly one Supabase Auth user for the owner.
6. Disable public sign-up.
7. Enter the Project URL, anon key, owner username, and owner email in Settings.
8. Test the connection and sync.

Supabase provides managed backups according to the selected project plan. Before relying on the database, define an operator backup/export schedule and test restore recovery.

## Build and start commands

Frontend:

```bash
npm ci
npm test
npm run lint
npm run build
npm run preview
```

Rust engine locally:

```bash
cargo test --manifest-path engine/Cargo.toml
cargo build --release --manifest-path engine/Cargo.toml
./engine/target/release/x-growth-os-engine serve --host 127.0.0.1 --port 8000
```

Rust engine container:

```bash
docker build -t x-growth-os-engine .
docker run --rm -p 8000:8000 \
  -e XGROWTH_API_TOKEN="<long-random-secret>" \
  -e CORS_ORIGIN="https://your-public-site.example" \
  x-growth-os-engine
```

## GitHub Pages

The existing `pages.yml` workflow builds and deploys `dist` to GitHub Pages after tests and lint pass. Enable GitHub Pages with **GitHub Actions** as the source only after review and approval.

## Public launch approval checklist

- Choose the frontend host and engine host.
- Create Supabase production project and owner account.
- Apply migrations in order.
- Set exact production CORS origin.
- Set and test a strong engine API token.
- Use HTTPS for the engine.
- Add the engine URL and token to the app on the owner device.
- Test health, protected routes, login, sync, agent runs, and approvals.
- Test desktop and mobile layouts.
- Confirm that only demo/live provenance labels are shown accurately.
- Test restore from an exported backup.
- Verify the live URL in a browser before declaring launch successful.

## Known launch limitations

- GitHub Pages cannot host the Rust engine or secure backend environment variables.
- Demo/TS fallback remains available, but live X and AI features require backend credentials and an eligible provider plan.
- The Rust engine's in-memory state is not durable unless `XGROWTH_RUNS_FILE` uses persistent storage.
- The Rust engine is intentionally framework-light; its process-level request cap is an abuse guard, not DDoS protection. Use a reputable HTTPS reverse proxy/load balancer with provider-level rate limiting for public traffic.
- The local password gate and browser-persisted app state are not server-side authorization. Supabase session tokens are also persisted in browser storage by the current SPA design, so a successful XSS could expose them; use Supabase Auth/RLS and keep script injection risks low. HttpOnly session cookies would require a backend auth architecture.
