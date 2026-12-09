// Service worker of the checklist at /tarkistuslista (docs/CHECKLIST.md).
// Registered with that scope only, so the rest of the site is untouched.
// - The page: network first, the saved copy when the network is gone or slow.
// - Next's static files (script, styles, fonts): saved copy first.
// components/checklist/offlineCache.ts also saves the files the first visit
// loaded, before this worker controlled the page.
const CACHE = "salko-checklist-v1";
const SLOW_MS = 4000;

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

async function pageRequest(request) {
  const cache = await caches.open(CACHE);
  const key = request.url.split("?")[0];
  const saved = await cache.match(key);
  const fromNetwork = fetch(request).then(async (response) => {
    if (response.ok) await cache.put(key, response.clone());
    // The page was withdrawn (draft flag off): don't keep serving the old copy
    else if (response.status === 404) await cache.delete(key);
    return response;
  });
  if (!saved) return fromNetwork;
  const slow = new Promise((resolve) => setTimeout(() => resolve(saved), SLOW_MS));
  return Promise.race([fromNetwork.catch(() => saved), slow]);
}

async function staticRequest(request) {
  const cache = await caches.open(CACHE);
  const saved = await cache.match(request);
  if (saved) return saved;
  const response = await fetch(request);
  if (response.ok) await cache.put(request, response.clone());
  return response;
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (request.mode === "navigate") {
    event.respondWith(pageRequest(request));
  } else if (url.pathname.startsWith("/_next/static/")) {
    event.respondWith(staticRequest(request));
  }
});
