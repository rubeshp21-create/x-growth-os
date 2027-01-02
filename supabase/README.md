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
   After TOTP is tested, run `migrations/0003_owner_mfa_aal2.sql`. This
   migration requires AAL2 in the `auth.jwt()` claim on all owner RLS policies.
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
   If no verified TOTP factor exists, the login screen opens QR/manual-secret
   enrollment and requires the 6-digit code before entering the app. If a
   verified factor exists, the login screen requires that code every time.
   The same login then works in the installed PWA and the Android APK.

## Mandatory MFA and AAL2 dashboard actions

1. Confirm **Authentication → Providers → Email** is enabled for the owner
   account and public sign-ups are disabled.
2. Create exactly one owner user in **Authentication → Users**.
3. Sign in once, scan the TOTP QR code, and verify the 6-digit code.
4. Confirm a verified `totp` factor exists for the owner user.
5. Export a backup, then run migration `0003_owner_mfa_aal2.sql`.
6. For the legacy Rust/Python backends, set these private server variables:
   - `SUPABASE_URL=https://<project>.supabase.co`
   - `SUPABASE_OWNER_ID=<owner auth.users UUID>`
   - Prefer the Supabase JWKS endpoint for current signing keys.
   - Only for a legacy HS256 project: set `SUPABASE_JWT_SECRET` in the private
     backend environment. Never put it in `VITE_*`, frontend settings, GitHub
     source, or browser storage.
7. Do not enable or expose public registration. The application never calls
   the Supabase sign-up API.

## Recovery and re-enrollment

- In the app, open **Settings → TOTP MFA** to remove a verified factor.
- Sign out, then sign in with the password. The login screen will detect no
  remaining verified factor and show a new QR/manual secret for enrollment.
- Supabase challenge sessions expire. If setup or verification reports an
  expired challenge, restart sign-in and create a fresh challenge.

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
