import { readFile } from "node:fs/promises";

const [version] = process.argv.slice(2);
const strict = (value) => {
  if (typeof value !== "string" || !/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.test(value)) return null;
  const [major, minor, patch] = value.split(".").map(Number);
  return [major, minor, patch].every(Number.isSafeInteger) ? { value, major } : null;
};

if (process.env.GITHUB_REF !== "refs/heads/main") throw new Error("Official APK releases can only be requested from main");
const maintainers = (process.env.ANDROID_RELEASE_MAINTAINERS ?? "").split(",").map((name) => name.trim()).filter(Boolean);
if (maintainers.length === 0 || !maintainers.map((name) => name.toLowerCase()).includes((process.env.GITHUB_ACTOR ?? "").toLowerCase())) {
  throw new Error("GITHUB_REPOSITORY variable ANDROID_RELEASE_MAINTAINERS must explicitly allow this maintainer");
}
const candidate = strict(version);
const packageVersion = strict(JSON.parse(await readFile("package.json", "utf8")).version);
const parts = candidate?.value.split(".").map(Number) ?? [];
const versionCode = parts.length === 3 ? parts[0] * 1_000_000 + parts[1] * 1_000 + parts[2] : 0;
if (!candidate || !packageVersion || candidate.major <= packageVersion.major || parts[1] > 999 || parts[2] > 999 || versionCode > 2_147_483_647) {
  throw new Error("Release version must be valid X.Y.Z and have a major greater than the app's current major");
}

const response = await fetch("https://api.github.com/repos/rubeshp21-create/x-growth-os/releases/latest", {
  headers: { Accept: "application/vnd.github+json" },
});
if (response.ok) {
  const release = await response.json();
  if (release.draft === false && release.prerelease === false && typeof release.body === "string") {
    const marker = release.body.match(/<!--\s*XGOS_MAJOR_RELEASE\s*([\s\S]*?)\s*-->/);
    if (marker) {
      let metadata;
      try { metadata = JSON.parse(marker[1]); } catch { throw new Error("Latest approved release metadata is malformed"); }
      const previous = strict(metadata?.version);
      if (metadata?.schema === 1 && metadata?.approvedMajor === true && metadata?.channel === "stable" && previous && candidate.major <= previous.major) {
        throw new Error("Release major must advance beyond the latest explicitly approved Android major release");
      }
    }
  }
} else if (response.status !== 404) {
  throw new Error(`Could not verify the latest official release metadata (HTTP ${response.status})`);
}

console.log(`Authorized stable Android major release validated: ${candidate.value}`);
