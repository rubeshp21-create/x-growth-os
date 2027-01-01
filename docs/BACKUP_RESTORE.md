# Backup & restore — X GROWTH OS

## What a backup contains

Settings → **Export Backup JSON** downloads a versioned file:

```json
{ "app": "x-growth-os", "schemaVersion": 2, "exportedAt": "...",
  "counts": { "trends": n, "competitors": n, "drafts": n, "runs": n,
              "approvals": n, "agentJobs": n },
  "data": { "trends": [...], "competitors": [...], "drafts": [...],
            "runs": [...], "approvals": [...] | null,
            "agentJobs": [...] | null, "settings": { ... } } }
```

- **Never included:** passwords or password hashes, session/access tokens,
  Supabase keys, X API tokens, or any credential-shaped field. Exporters
  deep-strip secret-shaped keys (`password`, `token`, `secret`, `api_key`,
  `anon_key`, …) before writing — this is covered by automated tests.
- v1 backups (flat shape exported by v1.0.0) can still be restored.
- Phase 6: `approvals` (owner approval queue) and `agentJobs` (agent run
  history, latest 20 kept) are included. In older exports these sections
  are **absent or `null`** — restoring such a file keeps your *current*
  approvals/agent jobs instead of wiping them. A warning says so.

## Restore validation (before anything is applied)

Importing a backup runs `validateBackup()` first:

1. Must be a JSON object with a supported `schemaVersion` (1 or 2).
2. `trends`/`drafts` entries must have `id` (+ `topic`/`text`) fields.
3. `approvals` entries must have `id` + numeric `agentId`; `agentJobs`
   entries must have `id` + a `results` array. (A `null`/absent section
   is *not* an error — it means "not in this export; keep current".)
4. Secret-shaped keys are stripped from restored settings.
5. Any error → restore is rejected wholesale (no partial writes) and the
   Settings page shows the reason.

Only after validation passes does the app replace trends, competitors,
drafts, runs, settings, the approvals queue, and agent job history
(latest 20). Sections absent from the backup are left untouched.

## Automatic pre-migration backup

Before applying a new Supabase migration (`supabase/migrations/NNNN_*.sql`):

1. Export a backup JSON from the app (step above) and keep the file.
2. Apply the migration in the Supabase SQL Editor.
3. Confirm the new version row exists in `public.schema_versions`.
   (Settings → Database schema version shows the live value from
   `schema_versions`, so you can confirm the migration landed.)

Migrations are additive (create/extend only). If something looks wrong,
roll back by restoring the pre-migration backup in the app; database
objects created by the migration can be dropped in the SQL Editor without
affecting the app's local data, because the app keeps a full local copy.

## Restore everything on a new PC

1. Install GitHub Desktop; clone `rubeshp21-create/x-growth-os`
   (or copy the project ZIP contents in).
2. Open the app (local dev server, GitHub Pages, or the APK).
3. Settings → **Restore Backup** → choose your backup JSON.
4. Re-enter Supabase URL + anon key and owner email in
   Settings → Owner Authentication & Sync (these are device configuration
   and are deliberately **not** in backups), sign in, and **Sync now**.
5. Your trends, competitors, drafts, runs, settings, approvals, and
   agent job history are back.

## Keeping credentials out of backups — checklist

- The exporter strips secret-shaped keys (tested).
- Backups are still personal files: store them somewhere private.
- Never commit a backup file to git (`.gitignore` blocks `*.backup.json`
  patterns by default in this repo's local rules; check before committing).


## Engine snapshot (Rust engine)

The local Rust engine keeps its own operational store (runs, drafts,
agent jobs, approvals, usage ledger). It holds **no passwords or tokens**
— API/AI credentials live in environment variables and never enter a
snapshot.

- `GET /backup` — downloads the engine snapshot (`kind:
  "engine-snapshot"`, `schemaVersion: 2`) with counts and all sections.
- `POST /backup/import` — merges a snapshot back in, de-duplicated by
  record `id` (the incoming copy wins for the same id; nothing is
  deleted). Imported agent jobs are capped at the latest 20.
- Import is refused with **HTTP 409** while a research/agent run is in
  progress — wait for it to finish, then import.

## Rollback drill (practice this once before you need it)

1. **Export** a backup JSON from Settings (this is your known-good point).
2. Make a throwaway change: add a draft, run one agent so an approval is
   queued, or change a voice setting.
3. **Restore** the backup from step 1 (Settings → Restore Backup).
4. Verify: the throwaway change is gone; approvals/agent jobs are back
   to the exported state (or unchanged if the backup predates Phase 6).
5. For the engine: `GET /backup` to a file, `POST /backup/import` it
   back, then `GET /backup` again — counts should match (no duplicates).
6. For a database migration gone wrong: restore the pre-migration app
   backup, drop the migration's objects in the Supabase SQL Editor, and
   confirm Settings shows the previous schema version.
