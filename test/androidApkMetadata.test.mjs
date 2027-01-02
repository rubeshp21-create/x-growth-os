import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { parseApkBadging, validateApkMetadata } from "../scripts/validate-android-apk-metadata.mjs";

const badging = (packageId = "os.xgrowth.app", versionName = "2.0.0", versionCode = "2000000") =>
  `package: name='${packageId}' versionCode='${versionCode}' versionName='${versionName}' platformBuildVersionName='15'\n`;

test("actual APK metadata passes only for the exact package and requested version and code", () => {
  const metadata = parseApkBadging(badging());
  assert.deepEqual(metadata, { packageId: "os.xgrowth.app", versionName: "2.0.0", versionCode: 2000000 });
  assert.deepEqual(validateApkMetadata(metadata, "2.0.0", "1.0.0"), { ok: true, expectedVersionCode: 2000000 });
});

test("rejects incorrect APK versionName", () => {
  assert.equal(validateApkMetadata(parseApkBadging(badging("os.xgrowth.app", "2.0.1")), "2.0.0", "1.0.0").ok, false);
});

test("rejects incorrect APK versionCode", () => {
  assert.equal(validateApkMetadata(parseApkBadging(badging("os.xgrowth.app", "2.0.0", "2000001")), "2.0.0", "1.0.0").ok, false);
});

test("rejects incorrect application ID", () => {
  assert.equal(validateApkMetadata(parseApkBadging(badging("attacker.app")), "2.0.0", "1.0.0").ok, false);
});

test("rejects missing or malformed APK metadata", () => {
  for (const value of [null, {}, parseApkBadging("application-label:'X'"), parseApkBadging("package: name='os.xgrowth.app' versionCode='0' versionName='2.0.0'")]) {
    assert.equal(validateApkMetadata(value, "2.0.0", "1.0.0").ok, false);
  }
});

test("rejects lower or duplicate versionCode", () => {
  for (const code of ["1000000", "2000000"]) {
    assert.equal(validateApkMetadata(parseApkBadging(badging("os.xgrowth.app", "2.0.0", code)), "2.0.0", "2.0.0").ok, false);
  }
});

test("release workflow gates publication on validation of the built APK", () => {
  const workflow = readFileSync(".github/workflows/android-major-release.yml", "utf8");
  const build = workflow.indexOf("./gradlew testDebugUnitTest assembleRelease");
  const validation = workflow.indexOf("validate-android-apk-metadata.mjs");
  const publish = workflow.indexOf("gh release create");
  assert.ok(build >= 0 && validation > build && publish > validation, "APK build, metadata validation, and only then release publication are required");
  assert.match(workflow, /AAPT=.*validate-android-apk-metadata\.mjs/);
  assert.match(workflow, /\$APKSIGNER\" verify/);
});
