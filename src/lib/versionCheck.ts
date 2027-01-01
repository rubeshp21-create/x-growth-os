// Automatic update detection (Phase 17B).
//
// The running bundle's build id is the Vite content hash in its filename
// (index-<hash>.js). Periodically re-reading index.html (cache-busting
// fetch) reveals when a newer build has been deployed, so the UI can
// prompt the user to refresh instead of silently running a stale build.
// Pure helpers here are unit-testable; all DOM/network access is injected
// or guarded so sandboxed/file contexts degrade to "no update known".

export function extractBuildId(html: string): string | null {
  const m = html.match(/index-([A-Za-z0-9_-]+)\.js/);
  return m ? m[1] : null;
}

export function currentBuildId(doc: Document = document): string | null {
  try {
    const el = doc.querySelector("script[src*='index-']");
    const src = el?.getAttribute("src") ?? "";
    return extractBuildId(src);
  } catch {
    return null;
  }
}

export async function fetchLatestBuildId(fetcher: typeof fetch = fetch, url = "./"): Promise<string | null> {
  try {
    const res = await fetcher(url, { cache: "no-store", headers: { Accept: "text/html" } });
    if (!res.ok) return null;
    return extractBuildId(await res.text());
  } catch {
    return null;
  }
}
