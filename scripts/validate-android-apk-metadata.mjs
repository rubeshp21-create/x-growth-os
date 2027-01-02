import { spawnSync } from "node:child_process";
import { resolve } from "node:path";

const EXPECTED_PACKAGE_ID = "os.xgrowth.app";
const strictVersion = (value) => {
  if (typeof value !== "string" || !/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.test(value)) return null;
  const parts = value.split(".").map(Number);
  if (!parts.every(Number.isSafeInteger)) return null;
  return { value, major: parts[0], minor: parts[1], patch: parts[2] };
};

export function expectedAndroidVersionCode(version) {
  const parsed = strictVersion(version);
  if (!parsed || parsed.minor > 999 || parsed.patch > 999) return null;
  const code = parsed.major * 1_000_000 + parsed.minor * 1_000 + parsed.patch;
  return Number.isSafeInteger(code) && code > 0 && code <= 2_147_483_647 ? code : null;
}

export function parseApkBadging(output) {
  if (typeof output !== "string") return null;
  const line = output.split(/\r?\n/).find((entry) => entry.startsWith("package: "));
  if (!line) return null;
  const packageId = line.match(/(?:^|\s)name='([^']*)'/)?.[1];
  const versionCodeText = line.match(/(?:^|\s)versionCode='([^']*)'/)?.[1];
  const versionName = line.match(/(?:^|\s)versionName='([^']*)'/)?.[1];
  if (!packageId || !versionCodeText || !versionName || !/^[1-9]\d*$/.test(versionCodeText)) return null;
  const versionCode = Number(versionCodeText);
  if (!Number.isSafeInteger(versionCode) || versionCode > 2_147_483_647) return null;
  return { packageId, versionName, versionCode };
}

export function validateApkMetadata(metadata, requestedVersion, installedVersion = "1.0.0") {
  const expected = expectedAndroidVersionCode(requestedVersion);
  const installed = expectedAndroidVersionCode(installedVersion);
  const requested = strictVersion(requestedVersion);
  const current = strictVersion(installedVersion);
  if (!metadata || !expected || !installed || !requested || !current) {
    return { ok: false, reason: "APK or requested version metadata is missing or malformed" };
  }
  if (metadata.packageId !== EXPECTED_PACKAGE_ID) return { ok: false, reason: "APK application ID does not match os.xgrowth.app" };
  if (metadata.versionName !== requested.value) return { ok: false, reason: "APK versionName does not match the requested release version" };
  if (!Number.isSafeInteger(metadata.versionCode) || metadata.versionCode <= installed) {
    return { ok: false, reason: "APK versionCode is missing, malformed, or not higher than the installed baseline" };
  }
  if (metadata.versionCode !== expected) return { ok: false, reason: "APK versionCode does not match the derived release versionCode" };
  if (requested.major <= current.major) return { ok: false, reason: "Requested release is not a major upgrade" };
  return { ok: true, expectedVersionCode: expected };
}

function fail(message) {
  console.error(`::error::${message}`);
  process.exitCode = 1;
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(new URL(import.meta.url).pathname)) {
  const [, , apkPath, requestedVersion, installedVersion = "1.0.0"] = process.argv;
  const aapt = process.env.AAPT;
  if (!apkPath || !requestedVersion || !aapt) {
    fail("Usage: AAPT=/path/to/aapt node scripts/validate-android-apk-metadata.mjs <apk> <requested-version> [installed-version]");
  } else {
    const result = spawnSync(aapt, ["dump", "badging", apkPath], { encoding: "utf8", maxBuffer: 4 * 1024 * 1024 });
    if (result.error || result.status !== 0) {
      fail("Android SDK could not read metadata from the built APK");
    } else {
      const validation = validateApkMetadata(parseApkBadging(result.stdout), requestedVersion, installedVersion);
      if (!validation.ok) fail(validation.reason);
      else console.log(`Built APK metadata verified for ${requestedVersion}`);
    }
  }
}
