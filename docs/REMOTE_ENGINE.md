# Remote engine access — LAN / HTTPS setup

By default the Rust engine binds **127.0.0.1** (loopback) and needs no
token — that's the right setup for the normal single-PC use. This guide
covers the optional next step: reaching the engine from your phone
(Apache/APK or another browser) or exposing it on your home network.

## How the token works

- Engine side: set env var `XGROWTH_API_TOKEN` to a long random value.
  Every route except `GET /health` then requires header
  `X-Growth-OS-Token: <value>` (401 otherwise). Comparison is
  constant-time; the token is never logged.
- App side: Settings → **Engine access token** (Phase 9A). The token is
  a **device-only** setting: it is stripped from backups and never
  synced to Supabase. Type it on each device that talks to a
  token-guarded engine.
- Unset/empty on either side = no token checks (loopback personal mode).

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

## Setup — engine on your PC, browser on your home network

1. Build once: `cargo build --release --manifest-path engine/Cargo.toml`
2. Start it with a token, exposed on the LAN:
   - PowerShell:
     ```powershell
     $env:XGROWTH_API_TOKEN = "<your-token>"
     $env:CORS_ORIGIN = "http://localhost:5173"
     .\engine\target\release\x-growth-os-engine.exe serve --host 0.0.0.0 --port 8000
     ```
   - bash: `XGROWTH_API_TOKEN=<your-token> CORS_ORIGIN=http://localhost:5173 ./engine/target/release/x-growth-os-engine serve --host 0.0.0.0 --port 8000`
3. Windows Firewall will ask to allow the binary on **Private**
   networks — allow it (your home Wi-Fi). Block it on Public networks.
4. In the app: Settings → Backend URL = `http://<PC-LAN-IP>:8000`
   (e.g. `http://192.168.1.20:8000`), Engine access token = your token.
   **Test Connection** and the Connection Diagnostics panel verify it.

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
