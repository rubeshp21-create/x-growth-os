/* X GROWTH OS service worker — offline app shell (cache-first for same-origin assets). */
const CACHE = "x-growth-os-v1";
const CORE = ["./", "./index.html", "./manifest.webmanifest", "./icon.svg", "./icon-192.png", "./icon-512.png"];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE).then((cache) => cache.addAll(CORE)).then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))
    ).then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return; // never cache cross-origin (fonts/APIs handled by network)
  event.respondWith(
    (async () => {
      const cached = await caches.match(request);
      const appDocument = request.mode === "navigate"
        || url.pathname.endsWith("/")
        || url.pathname.endsWith("/index.html");

      if (appDocument) {
        try {
          const response = await fetch(request, { cache: "no-store" });
          if (response && response.status === 200 && response.type === "basic") {
            const copy = response.clone();
            void caches.open(CACHE).then((cache) => cache.put(request, copy));
          }
          return response;
        } catch {
          return cached || caches.match("./index.html");
        }
      }

      const network = fetch(request).then((res) => {
        if (res && res.status === 200 && res.type === "basic") {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(request, copy));
        }
        return res;
      }).catch(() => cached || caches.match("./index.html"));
      return cached || network;
    })()
  );
});
