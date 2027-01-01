# Scheduled research runs

Phase 11A adds optional scheduling. The engine itself never runs a
background daemon and never starts anything on a timer — a schedule
simply fires a **one-shot pipeline run** at a set time via the OS
scheduler (or GitHub Actions). Scheduled runs only ever produce drafts
plus a JSON snapshot; **nothing is ever published automatically**
(approvals still wait for you in the app).

## Option A — your Windows PC (Task Scheduler via the engine CLI)

Prereq: a release build (`cargo build --release` in `engine/`). From
the folder containing `x-growth-os-engine.exe`:

```powershell
.\x-growth-os-engine.exe schedule --daily 09:00        # every day 09:00
.\x-growth-os-engine.exe schedule --weekly MON 09:00   # weekly, Mondays 09:00
.\x-growth-os-engine.exe schedule --status             # is it registered? when next?
.\x-growth-os-engine.exe schedule --remove             # unregister
```

This registers a task named **"XGrowthOS Research"** running:

```
x-growth-os-engine.exe run --fast --output "%USERPROFILE%\.xgrowth-os\latest-research.json"
```

(`--output PATH` overrides the snapshot location.) Remove it any time
with `schedule --remove` or in Task Scheduler itself.

On Linux/macOS the same commands print the equivalent crontab line
(install it with `crontab -e`) — automatic registration is Windows-only.

## Option B — GitHub Actions cron (MODE B)

`.github/workflows/research-cycle.yml` now also runs on
`cron: "0 3 * * *"` (daily 03:00 UTC — edit or delete that block to
change/disable). Each run uploads the JSON snapshot as a workflow
artifact. Notes:

- Schedules only run from the **default branch** (`main`) — merge this
  branch first, then the cron is live.
- GitHub auto-disables schedules after 60 days without repo activity.
- Secrets configured in the repo (e.g. `X_BEARER_TOKEN`) are picked up
  automatically; otherwise runs use demo adapters (labeled in output).

## Getting a snapshot into the app

A scheduled snapshot is pipeline-output JSON (`{run, drafts, ...}`).
`POST /backup/import` on a live engine accepts that shape directly
(it also accepts classic engine snapshots from `GET /backup`):

```powershell
# PowerShell — import the latest scheduled snapshot into the running engine
$body = Get-Content "$env:USERPROFILE\.xgrowth-os\latest-research.json" -Raw
Invoke-RestMethod -Method Post -Uri http://127.0.0.1:8000/backup/import `
  -ContentType "application/json" -Body $body
```

Imported runs/drafts merge by id (nothing is deleted, re-importing the
same file is a no-op). Import is refused with **409** while a run is in
progress on that engine. Then open the app (Stats/History) — or just
**Sync now** if Supabase sync is configured, and the new run appears on
your other devices too.

## In-app status

Settings → **Scheduled research runs** shows the registration status
read from the engine (`GET /schedule`) with a refresh button. Changes
are made from the CLI on the engine host only — the browser can never
modify your OS schedules remotely.

## Safety recap

- Scheduled runs = the same pipeline as the INITIATE button: drafts
  only, external actions only ever create *pending approvals*.
- The snapshot contains no secrets (engine env vars never enter it).
- To stop scheduling: `schedule --remove` (PC) and/or delete the cron
  block in `research-cycle.yml` (GitHub).
