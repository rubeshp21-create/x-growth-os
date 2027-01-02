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

Never generate a replacement keystore for an application that is already
installed. The signed update workflow deliberately fails unless its APK
certificate digest matches the pinned existing release certificate.

## Official major-version APK updates

The app checks GitHub's public `releases/latest` API at startup, on
foreground, and every six hours while visible. It ignores commits, ordinary
releases, drafts, prereleases, malformed metadata, same-major updates, and
downgrades. The official release workflow adds an `XGOS_MAJOR_RELEASE`
metadata marker only after a manually requested stable release passes its
build and signing checks.

The in-app update button first downloads and verifies the APK. The native
Capacitor bridge restricts downloads to this repository's versioned release
asset, verifies SHA-256, package ID, version code, and that every APK signing
certificate matches the installed app. Only then can the user open Android's
package installer and confirm the update. No app data is deleted. Temporary
APK files are removed after an installer result or dismissal, and abandoned
cache files are pruned after 24 hours.

The **Publish Official Android Major Release** workflow is manual and only
runs from `main`. Before using it, configure these repository Actions
variables using the existing release key:

| Variable | Value |
|----------|-------|
| `ANDROID_RELEASE_MAINTAINERS` | Comma-separated GitHub usernames explicitly allowed to request a release. |
| `ANDROID_SIGNING_CERT_SHA256` | The lowercase or uppercase 64-character SHA-256 digest of the existing APK signing certificate. This is public certificate data, not a keystore secret. |

Also configure the `official-android-major-release` GitHub Environment with
required reviewers. The workflow creates only a stable release after this
approval and after checking the signed APK package, version, and certificate.
It publishes the versioned APK and its `.sha256` sidecar; debug APKs are not
published. The four existing `ANDROID_*` keystore secrets remain required.

No official release currently exists, so installed apps will not receive a
major-update notification until an authorized maintainer publishes the first
approved release. Android may defer prompting for the unknown-app install
permission until the user opens the install flow. Physical Android-device
verification is still required before accepting the implementation.

## Build path B — local

Prereqs: Node ≥ 20.19, JDK 21, Android SDK 35
(`sdkmanager "platforms;android-35" "build-tools;35.0.0"`).

```bash
npm ci
npm run build
npx cap add android
cat .github/android-signing.gradle >> android/app/build.gradle   # release only
npx cap sync android
node scripts/prepare-android-update-plugin.mjs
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
