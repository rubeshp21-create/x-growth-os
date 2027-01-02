# Supabase setup — X GROWTH OS (single owner)

Supabase provides **secure login (Supabase Auth)** and the **shared database**
for PC/Android sync. The free tier is sufficient for one owner. There is **no
public registration** in the app: you create exactly one auth user in the
Supabase dashboard, and the app's login screen maps your chosen **username**
to that user's email.

> ⚠️ Never share your **password**, a **service_role key**, or any token in
> chat, git, or screenshots. The app only needs the Project URL and the
> **anon (publishable) key** — that key is safe to paste into the app's
> Settings because Row Level Security (RLS) restricts every row to you.

## Step-by-step (10 minutes, once)

1. **Export a backup first** — in the app: Settings → Export Backup JSON.
   (Pre-migration safety; see `../docs/BACKUP_RESTORE.md`.)
2. Create a free project at https://supabase.com (name it `x-growth-os`).
3. In the project, open **SQL Editor** → paste the full contents of
   `migrations/0001_initial_schema.sql` → **Run**.
   It creates all tables, enables RLS owner-only policies, indexes, and
   records schema version 1. Safe to re-run.
   Then run `migrations/0002_settings_table.sql` the same way (Phase 5:
   settings sync; existing projects from Phase 1 only need this second file).
4. Go to **Authentication → Users → Add user**:
   - Email: the owner's real email (this is what Supabase logs in with)
   - Password: a strong unique password; tick **Auto Confirm User**
   - Do **not** enable public sign-ups for anyone else — there is only this
     one user, and the app never calls the sign-up API.
5. Go to **Project Settings → API** and copy:
   - **Project URL** (e.g. `https://abcd1234.supabase.co`)
   - **anon public key**
6. In the app → **Settings → Owner Authentication & Sync (Supabase)**:
   - Project URL and anon key
   - Owner username (your choice, e.g. `owner`)
   - Owner email (the email from step 4)
   - Click **Save**, then **Test connection**, then **Sync now**
7. Sign out and sign in on the login screen with your **username + password**.
   The same login then works in the installed PWA and the Android APK.

## How login works

- The login screen asks for **username + password** (no registration, no guest).
- Supabase Auth itself is email+password, so the app sends the configured
  owner email + your password to Supabase over HTTPS. Your password is never
  stored by the app — only a short-lived session token in this browser.
- Access and refresh tokens are stored in tab-scoped `sessionStorage` so a
  page refresh can restore the login; expired access tokens are refreshed
  using Supabase Auth. This is browser storage readable by same-origin
  JavaScript, not a secure vault: an XSS compromise could steal the tokens.
  Keep the app's XSS defenses in place and rely on Supabase Auth + RLS for
  account and data security.
- **Logout** (header button) clears local session state immediately and asks
  Supabase Auth to revoke the session. If remote revocation cannot be
  confirmed, the app reports that the session was cleared locally.

## Local offline gate (optional)

If you have no Supabase project yet, Settings can set a **local username +
password** (only a salted hash is stored on this device). This locks casual
access on that device only — it is **not** account security and cannot sync.
Configure Supabase for real protection and PC/Android sync.

## Notes

- **GitHub Pages is static hosting.** It can serve the login UI, but real
  security comes from Supabase (server-side auth + RLS), never from hiding
  code in the frontend. Do not put service-role keys or passwords in the
  repo, the APK, or GitHub Pages settings.
- Migrations are additive and versioned (`schema_versions` table). To roll
  back migration 0001: restore your Step-1 backup in the app; the Supabase
  tables can be dropped from the SQL Editor without touching app data.
