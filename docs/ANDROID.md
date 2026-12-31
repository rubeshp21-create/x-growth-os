# Android APK — build & signing guide

X GROWTH OS runs on Android as a Capacitor WebView app
(`appId: os.xgrowth.app`). The `android/` project is **gitignored by
design**: CI generates it fresh from the pinned `@capacitor/android`
template on every build, so there is no checked-in generated code to
drift. Customizations live in `capacitor.config.ts`,
`.github/android-signing.gradle`, and the workflow — not in `android/`.

## Toolchain (verified end-to-end in Phase 8)

| Piece | Version | Why |
|-------|---------|-----|
| Node | 22 (CI) / ≥ 20.19 locally | Vite 8 + Capacitor CLI 7 |
| JDK | **21** | `@capacitor/android` 7.6.x compiles with `VERSION_21` — JDK 17 fails (`invalid source release: 21`). Verified locally. |
| Android SDK | platform/build-tools **35** | Capacitor template compileSdk/targetSdk 35, minSdk 23 |
| Gradle / AGP | 8.11.1 / 8.7.2 | From the Capacitor template wrapper |

A locally assembled debug APK (Phase 8 verification build) is 4.2 MB,
requests **INTERNET only** (verified with `aapt2 dump permissions`),
and bundles the web build under `assets/public/`.

## Build path A — GitHub Actions (recommended)

Repo **Actions** tab → **Build Android APK** → **Run workflow**:

- `release = false` → `x-growth-os-debug.apk` artifact. No secrets
  needed. Debug-signed; fine for personal sideload testing (Android
  will warn once about installing from unknown sources — expected).
- `release = true` → `x-growth-os-release.apk`, signed with your
  keystore from GitHub secrets (setup below). Required before any
  update-over-install or Play-style distribution; for pure personal
  use the debug APK is enough, but a signed release is the durable
  artifact (updates keep app data only under the same signature).

The workflow: `npm ci` (lockfile-pinned — never float Capacitor to
latest; v9 needs Node ≥ 24) → web build → `cap add android` →
appends `.github/android-signing.gradle` → `cap sync android` →
`assembleDebug` / `assembleRelease`.

## One-time release signing setup (your PC, once)

Requires a JDK (`keytool` ships with it). Generate a keystore and
**back it up offline** — losing it means future release updates
won't install over the old APK:

```bash
keytool -genkeypair -v -keystore xgrowth-release.keystore \
  -alias xgrowth -keyalg RSA -keysize 2048 -validity 10000
```

Then base64-encode the `.keystore` file (PowerShell:
`[Convert]::ToBase64String([IO.File]::ReadAllBytes("xgrowth-release.keystore"))`;
bash: `base64 -w0 xgrowth-release.keystore`) and create four
**repository secrets** (GitHub repo → Settings → Secrets and
variables → Actions):

| Secret | Value |
|--------|-------|
| `ANDROID_KEYSTORE_BASE64` | the base64 keystore |
| `ANDROID_KEYSTORE_PASSWORD` | keystore password |
| `ANDROID_KEY_ALIAS` | `xgrowth` (or your alias) |
| `ANDROID_KEY_PASSWORD` | key password |

The keystore, `keystore.properties`, and passwords must **never**
enter git — `.gitignore` blocks `*.keystore`, `*.jks`, and
`keystore.properties`, and CI only materializes them inside the job.

## Build path B — local

Prereqs: Node ≥ 20.19, JDK 21, Android SDK 35
(`sdkmanager "platforms;android-35" "build-tools;35.0.0"`).

```bash
npm ci
npm run build
npx cap add android
cat .github/android-signing.gradle >> android/app/build.gradle   # release only
npx cap sync android
cd android && ./gradlew assembleDebug        # or assembleRelease with keystore.properties present
```

`npm run cap:sync` re-syncs web assets after rebuilding the web app;
`npm run cap:open` opens the project in Android Studio.

## Running the app on the phone — engine reachability note

The WebView origin is `https://localhost` (secure context), and the
template manifest sets **no** cleartext exception:

- Default settings point at `http://localhost:8000` — on the phone
  that is the phone itself, so the app gracefully uses the built-in
  TypeScript fallback runner (fully functional offline demo mode).
- The Rust engine on your PC over LAN (`serve --host 0.0.0.0 --port
  8000` + `XGROWTH_API_TOKEN`) is reachable from the phone **only
  over HTTPS** (e.g. an HTTPS reverse proxy) while cleartext stays
  off. Plain-HTTP LAN engine access from Android is deliberately not
  enabled by default; enabling it means shipping a
  network-security-config exception in the generated manifest —
  a conscious trade-off to revisit only if needed.

## Data on Android

App state lives in the WebView's storage on-device. Supabase sync
(Phase 5) is the mechanism that shares it with your PC; the APK
itself is stateless. Reinstalling an updated APK with the **same
signature** keeps on-device data.
