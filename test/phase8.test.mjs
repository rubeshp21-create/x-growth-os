// Phase 8 tests: Android APK build wiring guardrails.
// The android/ platform is generated in CI (gitignored), so these assert
// the committed inputs: workflow toolchain pins, signing snippet, and
// Capacitor configuration. The end-to-end assembly itself was verified
// locally in Phase 8 (debug APK built + inspected with aapt2/apksigner).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const workflow = readFileSync(".github/workflows/android.yml", "utf8");

test("Android workflow pins the verified toolchain (JDK 21, SDK 35, Node 22)", () => {
  assert.ok(workflow.includes("java-version: 21"), "Capacitor 7.6.x needs JDK 21 (VERSION_21)");
  assert.ok(!workflow.includes("java-version: 17"), "JDK 17 cannot compile @capacitor/android 7.6.x");
  assert.ok(workflow.includes('sdkmanager "platforms;android-35" "build-tools;35.0.0"'), "SDK 35 packages must be installed explicitly");
  assert.ok(workflow.includes("node-version: 22"), "CI must use Node 22");
});

test("Android workflow installs lockfile-exact deps and generates the platform", () => {
  assert.ok(/run: npm ci/.test(workflow), "must use npm ci (lockfile-pinned)");
  assert.ok(!workflow.includes("npm install @capacitor/core"), "floating Capacitor installs would pull Node-24-only v9");
  assert.ok(workflow.includes("npx cap add android"), "CI must generate the gitignored android/ platform");
  assert.ok(workflow.includes("npx cap sync android"), "CI must sync web assets into the platform");
  assert.ok(workflow.includes("./gradlew testDebugUnitTest assembleDebug"), "debug build and Android unit tests are required");
  assert.ok(workflow.includes("./gradlew testDebugUnitTest assembleRelease"), "release build and Android unit tests are required");
  assert.ok(workflow.includes("scripts/prepare-android-update-plugin.mjs"), "generated Android project must register the secure update bridge");
});

test("release signing flows from secrets via the appended gradle snippet only", () => {
  for (const secret of ["ANDROID_KEYSTORE_BASE64", "ANDROID_KEYSTORE_PASSWORD", "ANDROID_KEY_ALIAS", "ANDROID_KEY_PASSWORD"]) {
    assert.ok(workflow.includes(secret), `workflow must consume secret ${secret}`);
  }
  assert.ok(workflow.includes("android-signing.gradle >> android/app/build.gradle"), "workflow must append the signing snippet to the generated template");
  const snippet = readFileSync(".github/android-signing.gradle", "utf8");
  assert.ok(snippet.includes('rootProject.file("keystore.properties")'), "snippet must read keystore.properties");
  assert.ok(snippet.includes("keystorePropertiesFile.exists()"), "snippet must no-op when no keystore is present");
  assert.ok(snippet.includes("signingConfig signingConfigs.release"), "snippet must wire the release signing config");
});

test("Capacitor config identities are stable for updatable installs", () => {
  const cfg = readFileSync("capacitor.config.ts", "utf8");
  assert.ok(cfg.includes('appId: "os.xgrowth.app"'), "appId must stay os.xgrowth.app (signature identity)");
  assert.ok(cfg.includes('webDir: "dist"'), "webDir must be the Vite build output");
  assert.ok(cfg.includes('androidScheme: "https"'), "WebView must use the secure https scheme");
});

test("keystores and the generated platform can never be committed", () => {
  const ignore = readFileSync(".gitignore", "utf8");
  assert.ok(/^android\/$/m.test(ignore), "generated android/ must stay gitignored");
  assert.ok(ignore.includes("*.keystore"), "keystore files must be gitignored");
  assert.ok(ignore.includes("keystore.properties"), "keystore.properties must be gitignored");
});
