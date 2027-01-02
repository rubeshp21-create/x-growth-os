import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { test } from "node:test";
import { esbuildBin } from "./esbuild.mjs";

const output = join(tmpdir(), `androidRelease-${process.pid}.mjs`);
execFileSync(esbuildBin, ["src/lib/androidRelease.ts", "--bundle", "--format=esm", `--outfile=${output}`], { stdio: "pipe" });
const policy = await import(pathToFileURL(output).href);

function release({ version = "2.0.0", draft = false, prerelease = false, repository = policy.ANDROID_RELEASE_REPOSITORY, checksum = "a".repeat(64), approvedMajor = true } = {}) {
  const apkAsset = `x-growth-os-v${version}.apk`;
  const url = `https://github.com/${repository}/releases/download/v${version}/${apkAsset}`;
  const metadata = {
    schema: 1,
    channel: "stable",
    approvedMajor,
    version,
    packageId: policy.ANDROID_PACKAGE_ID,
    apkAsset,
    sha256: checksum,
    signingCertificateSha256: "b".repeat(64),
  };
  return {
    draft,
    prerelease,
    tag_name: `v${version}`,
    html_url: `https://github.com/${policy.ANDROID_RELEASE_REPOSITORY}/releases/tag/v${version}`,
    body: `Major release notes\n\n<!-- XGOS_MAJOR_RELEASE\n${JSON.stringify(metadata)}\n-->`,
    assets: [{ name: apkAsset, state: "uploaded", browser_download_url: url }],
  };
}

test("only a strictly newer major version is an update", () => {
  assert.equal(policy.isMajorVersionUpgrade("1.0.0", "2.0.0"), true);
  assert.equal(policy.isMajorVersionUpgrade("1.4.2", "2.0.0"), true);
  assert.equal(policy.isMajorVersionUpgrade("1.0.0", "1.1.0"), false);
  assert.equal(policy.isMajorVersionUpgrade("1.0.0", "1.0.5"), false);
  assert.equal(policy.isMajorVersionUpgrade("2.0.0", "1.9.9"), false);
  assert.equal(policy.isMajorVersionUpgrade("2.0.0", "2.0.0"), false);
});

test("invalid semantic versions are ignored safely", () => {
  for (const value of ["2", "2.0", "02.0.0", "2.00.0", "2.0.0-beta.1", "2.0.0+build", "2.x.0", ""]) {
    assert.equal(policy.isMajorVersionUpgrade("1.0.0", value), false, value);
  }
  assert.equal(policy.isMajorVersionUpgrade("1.0", "2.0.0"), false);
});

test("approved official stable major metadata yields only its exact APK asset", () => {
  const parsed = policy.parseApprovedAndroidRelease(release(), "1.4.2");
  assert.equal(parsed.version, "2.0.0");
  assert.equal(parsed.apkUrl, `https://github.com/${policy.ANDROID_RELEASE_REPOSITORY}/releases/download/v2.0.0/x-growth-os-v2.0.0.apk`);
  assert.equal(parsed.sha256, "a".repeat(64));
  assert.match(parsed.notes, /Major release notes/);
  assert.equal(parsed.notes.includes("XGOS_MAJOR_RELEASE"), false);
});

test("drafts, prereleases, unapproved metadata and invalid metadata are rejected", () => {
  assert.equal(policy.parseApprovedAndroidRelease(release({ draft: true }), "1.0.0"), null);
  assert.equal(policy.parseApprovedAndroidRelease(release({ prerelease: true }), "1.0.0"), null);
  assert.equal(policy.parseApprovedAndroidRelease(release({ approvedMajor: false }), "1.0.0"), null);
  assert.equal(policy.parseApprovedAndroidRelease(release({ checksum: "bad" }), "1.0.0"), null);
  const malformed = { ...release(), body: "<!-- XGOS_MAJOR_RELEASE not-json -->" };
  assert.equal(policy.parseApprovedAndroidRelease(malformed, "1.0.0"), null);
});

test("unofficial repository, wrong release tag, wrong APK asset and downgrade are rejected", () => {
  assert.equal(policy.parseApprovedAndroidRelease(release({ repository: "untrusted/fork" }), "1.0.0"), null);
  assert.equal(policy.parseApprovedAndroidRelease({ ...release(), tag_name: "v9.0.0" }, "1.0.0"), null);
  const wrongAsset = { ...release(), assets: [{ name: "renamed.apk", state: "uploaded", browser_download_url: "https://github.com/x" }] };
  assert.equal(policy.parseApprovedAndroidRelease(wrongAsset, "1.0.0"), null);
  assert.equal(policy.parseApprovedAndroidRelease(release({ version: "1.9.9" }), "2.0.0"), null);
});

test("release lookup is public, credential-free, and uses only the official latest-release endpoint", async () => {
  let requested;
  const result = await policy.fetchLatestApprovedAndroidRelease("1.0.0", async (url, options) => {
    requested = { url, options };
    return { ok: true, json: async () => release() };
  });
  assert.equal(result.version, "2.0.0");
  assert.equal(requested.url, policy.ANDROID_RELEASE_API);
  assert.equal(requested.options.credentials, "omit");
  assert.equal(requested.options.headers.Accept, "application/vnd.github+json");
  const ignored = await policy.fetchLatestApprovedAndroidRelease("1.0.0", async () => ({ ok: false }));
  assert.equal(ignored, null);
});

test("native bridge verifies checksum, package, installed signer and version before Android install", () => {
  const plugin = readFileSync("android-update/AndroidApkUpdatePlugin.java", "utf8");
  const verifier = readFileSync("android-update/ApkArtifactVerifier.java", "utf8");
  assert.match(plugin, /ApkArtifactVerifier\.sha256\(apk\)/);
  assert.match(plugin, /signerDigests\(installed\)/);
  assert.match(plugin, /signerDigests\(archived\)/);
  assert.match(plugin, /verifyOfficialReleaseMetadata\(version, downloadUrl, checksum, cancellation\)/);
  assert.match(plugin, /XGOS_MAJOR_RELEASE/);
  assert.match(plugin, /api\.github\.com\/repos\/rubeshp21-create\/x-growth-os\/releases\/latest/);
  assert.match(plugin, /EXPECTED_PACKAGE\s*=\s*"os\.xgrowth\.app"/);
  assert.match(plugin, /isMajorUpgrade\(installed\.versionName, version\)/);
  assert.match(plugin, /Intent\.ACTION_INSTALL_PACKAGE/);
  assert.match(plugin, /Intent\.EXTRA_RETURN_RESULT/);
  assert.match(plugin, /canRequestPackageInstalls\(\)/);
  assert.match(verifier, /MessageDigest\.isEqual/);
  assert.match(verifier, /artifactVersionCode\s*<=\s*installedVersionCode/);
  assert.match(verifier, /installedSignerSha256\)\.equals\(normalize\(artifactSignerSha256\)/);
});

test("download cancellation, installer cancellation cleanup, and existing auth protections are wired", () => {
  const plugin = readFileSync("android-update/AndroidApkUpdatePlugin.java", "utf8");
  const prompt = readFileSync("src/components/AndroidMajorUpdatePrompt.tsx", "utf8");
  assert.match(plugin, /DOWNLOAD_CANCELLED/);
  assert.match(plugin, /HttpURLConnection connection = activeConnection;[\s\S]*connection\.disconnect\(\)/);
  assert.match(plugin, /private void installerResult[\s\S]*discardVerifiedApkLocked\(\)/);
  assert.match(plugin, /installerResultWasAccepted/);
  assert.match(plugin, /INSUFFICIENT_STORAGE/);
  assert.match(prompt, /state\.running \|\| state\.agentsRunning/);
  const securityTests = readFileSync("test/security-hardening.test.mjs", "utf8");
  assert.match(securityTests, /MFA/);
  assert.match(securityTests, /owner/);
});

test("official release publishing is manual, maintainer-gated, signed, and never uses debug APKs", () => {
  const workflow = readFileSync(".github/workflows/android-major-release.yml", "utf8");
  const validator = readFileSync("scripts/validate-android-major-release.mjs", "utf8");
  assert.match(workflow, /workflow_dispatch:/);
  assert.equal(workflow.includes("push:"), false);
  assert.match(workflow, /environment: official-android-major-release/);
  assert.match(workflow, /permissions:\s+contents: write/);
  assert.match(workflow, /assembleRelease/);
  assert.match(workflow, /verify --verbose --print-certs/);
  assert.match(workflow, /validate-android-apk-metadata\.mjs/);
  assert.match(workflow, /validate-android-apk-metadata\.mjs/);
  assert.match(workflow, /gh release create/);
  assert.equal(workflow.includes("app-debug.apk"), false);
  assert.match(validator, /ANDROID_RELEASE_MAINTAINERS/);
  assert.match(validator, /GITHUB_REF !== "refs\/heads\/main"/);
});

test("Android update checks run at startup and on foreground without interrupting active work", () => {
  const prompt = readFileSync("src/components/AndroidMajorUpdatePrompt.tsx", "utf8");
  const app = readFileSync("src/App.tsx", "utf8");
  assert.match(prompt, /void check\(\)/);
  assert.match(prompt, /addEventListener\("focus"/);
  assert.match(prompt, /addEventListener\("visibilitychange"/);
  assert.match(prompt, /6 \* 60 \* 60 \* 1000/);
  assert.match(prompt, /disabled=\{busy\}/);
  assert.equal(app.match(/<AndroidMajorUpdatePrompt\s*\/>/g)?.length, 3, "update prompt must run before login, on the lock screen, and in the app shell");
});
