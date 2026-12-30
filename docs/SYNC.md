# PC / Android synchronisation (Phase 5)

When Supabase is configured and you are signed in with it, the shared
Postgres database is the **source of truth**; each device (Windows app /
PWA / Android APK) keeps localStorage as an offline cache. Sync is
**manual-triggered or sign-in-triggered only** — no background daemon,
no polling.

## When sync runs

- Automatically (background pull+push) right after a successful Supabase sign-in.
- Manually: **Sync Now** in Settings / Integrations.
- Optionally after each completed pipeline/agent run (**Auto-sync** toggle in Settings).

## Collections

| Local data | Supabase table | Merge rule |
|---|---|---|
| Drafts | `drafts` | Newer `updatedAt` wins |
| Trends | `trends` | Newer `updatedAt` wins |
| Competitors | `competitors` | Newer `updatedAt` wins |
| Research runs | `content_history` | Union by id (immutable) |
| Approvals | `approvals` | Decided beats pending; divergent decisions → newer decision wins **and is counted as a conflict** in the sync report |
| Agent jobs | `agent_jobs` | Union by id (immutable) |
| Settings | `settings` (migration 0002) | Whole-object last-write-wins by `settings.updatedAt` |

Requirements: run `supabase/migrations/0001_initial_schema.sql`, then
`0002_settings_table.sql` (existing projects) in the SQL Editor. If 0002
has not been run yet, only the settings collection fails — everything
else still syncs, and the sync report names the failing collection.

## Conflict surfacing (never silent)

- The sync result (Settings/Integrations message + activity log) lists
  per-collection pushed/pulled counts, total approval conflicts, and any
  per-collection errors.
- Approval conflicts (approved on one device, rejected on another) resolve
  to the **newer decision** and are counted — review them in Agent Control.
- Failed collections never touch local data; successful collections always apply.

## Settings privacy

Settings sync uploads only a sanitized payload: Supabase URL/anon key and
the local-gate username/password salt+hash are device fields and are
**never uploaded or overwritten from another device**. Weights, voice,
backend URL, motion/accent preferences, auto-sync toggle, and spend caps do sync.

## Sync status chip (header)

- `LOCAL SESSION` — signed in with the offline device gate (no sync possible).
- `SUPABASE` — signed in, not yet synced this session.
- `SYNCING…` — a sync is running.
- `SUPABASE SYNCED` — last sync fully succeeded.
- Errors show as `error` state with details in the activity log (refresh the
  chip by syncing again after fixing the reported collection).

## Offline behaviour

With no network or no Supabase session the app keeps working entirely on
local data. Changes made offline carry fresh `updatedAt` timestamps and
merge correctly on the next sync (last-write-wins per record).
