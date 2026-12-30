# Backup & restore — X GROWTH OS

## What a backup contains

Settings → **Export Backup JSON** downloads a versioned file:

```json
{ "app": "x-growth-os", "schemaVersion": 2, "exportedAt": "...",
  "counts": { "trends": n, "competitors": n, "drafts": n, "runs": n },
  "data": { "trends": [...], "competitors": [...], "drafts": [...],
            "runs": [...], "settings": { ... } } }
```

- **Never included:** passwords or password hashes, session/access tokens,
  Supabase keys, X API tokens, or any credential-shaped field. Exporters
  deep-strip secret-shaped keys (`password`, `token`, `secret`, `api_key`,
  `anon_key`, …) before writing — this is covered by automated tests.
- v1 backups (flat shape exported by v1.0.0) can still be restored.

## Restore validation (before anything is applied)

Importing a backup runs `validateBackup()` first:

1. Must be a JSON object with a supported `schemaVersion` (1 or 2).
2. `trends`/`drafts` entries must have `id` (+ `topic`/`text`) fields.
3. Secret-shaped keys are stripped from restored settings.
4. Any error → restore is rejected wholesale (no partial writes) and the
   Settings page shows the reason.

Only after validation passes does the app replace trends, competitors,
drafts, runs, and settings.

## Automatic pre-migration backup

Before applying a new Supabase migration (`supabase/migrations/NNNN_*.sql`):

1. Export a backup JSON from the app (step above) and keep the file.
2. Apply the migration in the Supabase SQL Editor.
3. Confirm the new version row exists in `public.schema_versions`.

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
5. Your trends, competitors, drafts, runs, and settings are back.

## Keeping credentials out of backups — checklist

- The exporter strips secret-shaped keys (tested).
- Backups are still personal files: store them somewhere private.
- Never commit a backup file to git (`.gitignore` blocks `*.backup.json`
  patterns by default in this repo's local rules; check before committing).
