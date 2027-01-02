# Remote engine access — LAN / HTTPS setup

By default the Rust engine binds **127.0.0.1** (loopback). Protected routes
still require either a configured engine token or Supabase owner AAL2 auth.
This guide covers reaching the engine from another device or exposing it on
your home network.

## How the token works

- Engine side: `XGROWTH_API_TOKEN` enables local legacy token authentication.
  If `SUPABASE_URL` and `SUPABASE_OWNER_ID` are configured, protected routes
  instead require a signed Supabase AAL2 owner access token. Missing auth
  configuration fails closed; `GET /health` remains public for diagnostics.
- App side: Settings → **Engine access token** (Phase 9A). The token is
  a **device-only** setting: it is stripped from backups and never
  synced to Supabase. Type it on each device that talks to a
  token-guarded engine.
- A public bind also requires Supabase URL and owner ID, even when the engine
  token is configured.

The loopback server defaults to allowing browser requests only from
`http://localhost:5173`. Requests with an `Origin` header must match
`CORS_ORIGIN`, including preflight and simple requests. When binding outside
loopback, set `CORS_ORIGIN` explicitly to the exact frontend origin; wildcard
CORS and a missing origin are rejected at startup.
The listener also caps traffic at 600 requests per rolling minute per process.
Use host-level firewalling and a reverse proxy for public exposure; this limit
is an application abuse guard, not a DDoS defense.

Generate a token (PowerShell):
`[Convert]::ToBase64String((1..32 | ForEach-Object { Get-Random -Maximum 256 }))`
or bash: `openssl rand -base64 32`. Treat it like a password.

## Setup — engine on your PC, browser on your LAN

1. Build once: `cargo build --release --manifest-path engine/Cargo.toml`
2. Prefer HTTPS. Obtain a valid certificate and private key for a hostname
   trusted by the browser, then start the public/listener bind:
   - PowerShell:
     ```powershell
     $env:XGROWTH_API_TOKEN = "<your-token>"
     $env:SUPABASE_URL = "https://<project>.supabase.co"
     $env:SUPABASE_OWNER_ID = "<owner auth.users UUID>"
     $env:CORS_ORIGIN = "https://app.example.com"
     $env:XGROWTH_TLS_CERT = "C:\secure\fullchain.pem"
     $env:XGROWTH_TLS_KEY = "C:\secure\private-key.pem"
     .\engine\target\release\x-growth-os-engine.exe serve --host 0.0.0.0 --port 8443
     ```
   - bash:
     ```bash
     XGROWTH_API_TOKEN=<your-token> SUPABASE_URL=https://<project>.supabase.co \
       SUPABASE_OWNER_ID=<owner-uuid> CORS_ORIGIN=https://app.example.com \
       XGROWTH_TLS_CERT=/secure/fullchain.pem XGROWTH_TLS_KEY=/secure/private-key.pem \
       ./engine/target/release/x-growth-os-engine serve --host 0.0.0.0 --port 8443
     ```
   Missing/invalid cert/key files, wildcard CORS, token, or Supabase owner
   configuration refuse startup.
3. Windows Firewall only allow Private networks for trusted LAN use.
4. In the app: Settings → Backend URL = `https://<trusted-hostname>:8443`,
   Engine access token = your token. Plaintext `http://` public bindings are not supported.

## Setup — Android APK → PC engine (HTTPS required)

The APK's WebView blocks plain-HTTP calls to LAN IPs (cleartext policy
from the template — see `docs/ANDROID.md`). The supported remote path
is an HTTPS endpoint in front of the loopback engine, e.g. Caddy on
the PC:

```powershell
# Caddyfile / command — adapt the hostname to your setup
caddy reverse-proxy --from https://pc-home.example.com:8443 --to 127.0.0.1:8000
```

Then in the APK: Backend URL = `https://pc-home.example.com:8443`,
Engine access token = your token. (A self-signed cert will be rejected
by WebView TLS — use a real cert via your domain/DuckDNS + Caddy
automatic HTTPS, or a tailnet/HTTPS tunnel you control.) **Never**
expose the token-guarded engine directly to the public internet over
plain HTTP.

## Browser security notes

- The GitHub Pages deployment is HTTPS; browsers block `https:` pages
  calling `http://` engines (mixed content). From Pages, the engine
  must be HTTPS (as above) — or just use demo/TS-fallback mode there
  and the local engine from `npm run dev` / the APK.
- Remote ≠ trusted: anyone with the token has full engine access
  (runs, approvals, backup import). Rotate the token if it leaks:
  change the env var and restart the engine; update the app field.

## Diagnosing 401s

`GET /health` always answers (engine identity only). A 401 on every
other route means "engine has a token, your request didn't (match)".
Check: same token both sides, no trailing spaces, header name is
`X-Growth-OS-Token` (the Diagnostics panel shows this state per row).
