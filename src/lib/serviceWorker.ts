export function serviceWorkerRegistration(baseUrl: string, documentUrl: string) {
  const base = new URL(baseUrl, documentUrl);
  return {
    scriptUrl: new URL("sw.js", base).toString(),
    scope: base.pathname,
  };
}
