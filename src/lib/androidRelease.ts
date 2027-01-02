export const ANDROID_RELEASE_REPOSITORY = "rubeshp21-create/x-growth-os";
export const ANDROID_RELEASE_API = `https://api.github.com/repos/${ANDROID_RELEASE_REPOSITORY}/releases/latest`;
export const ANDROID_PACKAGE_ID = "os.xgrowth.app";

export interface AndroidRelease {
  version: string;
  apkUrl: string;
  apkAsset: string;
  sha256: string;
  notes: string;
}

export interface InstalledAndroidApp {
  packageId: string;
  versionName: string;
  versionCode: number;
}

interface GitHubRelease {
  draft?: unknown;
  prerelease?: unknown;
  tag_name?: unknown;
  html_url?: unknown;
  body?: unknown;
  assets?: unknown;
}

function strictVersion(value: unknown): { value: string; major: number } | null {
  if (typeof value !== "string" || !/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.test(value)) return null;
  const major = Number(value.split(".")[0]);
  return Number.isSafeInteger(major) ? { value, major } : null;
}

export function isMajorVersionUpgrade(current: string, candidate: string): boolean {
  const installed = strictVersion(current);
  const offered = strictVersion(candidate);
  return Boolean(installed && offered && offered.major > installed.major);
}

export function parseApprovedAndroidRelease(value: unknown, currentVersion: string): AndroidRelease | null {
  if (!value || typeof value !== "object") return null;
  const release = value as GitHubRelease;
  if (release.draft !== false || release.prerelease !== false) return null;
  const body = typeof release.body === "string" ? release.body : "";
  const marker = body.match(/<!--\s*XGOS_MAJOR_RELEASE\s*([\s\S]*?)\s*-->/);
  if (!marker) return null;

  let metadata: Record<string, unknown>;
  try {
    const parsed: unknown = JSON.parse(marker[1]);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
    metadata = parsed as Record<string, unknown>;
  } catch {
    return null;
  }

  const version = strictVersion(metadata.version);
  if (
    metadata.schema !== 1
    || metadata.channel !== "stable"
    || metadata.approvedMajor !== true
    || metadata.packageId !== ANDROID_PACKAGE_ID
    || !version
    || !isMajorVersionUpgrade(currentVersion, version.value)
    || release.tag_name !== `v${version.value}`
    || release.html_url !== `https://github.com/${ANDROID_RELEASE_REPOSITORY}/releases/tag/v${version.value}`
  ) return null;

  const apkAsset = `x-growth-os-v${version.value}.apk`;
  if (metadata.apkAsset !== apkAsset || typeof metadata.sha256 !== "string" || !/^[a-f0-9]{64}$/.test(metadata.sha256)) return null;
  if (typeof metadata.signingCertificateSha256 !== "string" || !/^[a-f0-9]{64}$/.test(metadata.signingCertificateSha256)) return null;
  if (!Array.isArray(release.assets)) return null;
  const asset = release.assets.find((item): item is Record<string, unknown> => Boolean(item && typeof item === "object" && (item as Record<string, unknown>).name === apkAsset));
  const expectedUrl = `https://github.com/${ANDROID_RELEASE_REPOSITORY}/releases/download/v${version.value}/${apkAsset}`;
  if (!asset || asset.state !== "uploaded" || asset.browser_download_url !== expectedUrl) return null;

  const notes = body.replace(marker[0], "").trim().slice(0, 700);
  return { version: version.value, apkUrl: expectedUrl, apkAsset, sha256: metadata.sha256, notes };
}

export async function fetchLatestApprovedAndroidRelease(
  currentVersion: string,
  fetcher: typeof fetch = fetch,
): Promise<AndroidRelease | null> {
  try {
    const response = await fetcher(ANDROID_RELEASE_API, {
      cache: "no-store",
      headers: { Accept: "application/vnd.github+json" },
      credentials: "omit",
    });
    if (!response.ok) return null;
    return parseApprovedAndroidRelease(await response.json(), currentVersion);
  } catch {
    return null;
  }
}
