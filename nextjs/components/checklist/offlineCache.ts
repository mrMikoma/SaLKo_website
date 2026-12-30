// Saves the checklist page and the files it needs, so it opens without a
// network. The worker (public/checklist-sw.js) answers from this cache; the
// page fills it itself because the first visit's files were loaded before the
// worker took control.
export const CHECKLIST_PATH = "/tarkistuslista";
export const CACHE_NAME = "salko-checklist-v1";

export type OfflineState = "unsupported" | "preparing" | "ready" | "failed";

export function offlineSupported(): boolean {
  return "serviceWorker" in navigator && "caches" in window;
}

function staticUrls(): string[] {
  const urls = new Set<string>();
  const add = (raw: string | null) => {
    if (!raw) return;
    const url = new URL(raw, location.href);
    if (url.origin === location.origin && url.pathname.startsWith("/_next/static/")) {
      urls.add(url.pathname + url.search);
    }
  };
  document
    .querySelectorAll<HTMLScriptElement>("script[src]")
    .forEach((el) => add(el.getAttribute("src")));
  document
    .querySelectorAll<HTMLLinkElement>("link[href]")
    .forEach((el) => add(el.getAttribute("href")));
  performance.getEntriesByType("resource").forEach((entry) => add(entry.name));
  return [...urls];
}

export async function prepareOffline(): Promise<OfflineState> {
  if (!offlineSupported()) return "unsupported";
  try {
    await navigator.serviceWorker.register("/checklist-sw.js", { scope: CHECKLIST_PATH });
    await navigator.serviceWorker.ready;
    const cache = await caches.open(CACHE_NAME);
    const files = staticUrls();
    const page = location.origin + CHECKLIST_PATH;

    // The page itself every time, so a new deployment's files are the ones saved
    await cache.add(new Request(page, { cache: "reload" }));
    await Promise.all(
      files.map(async (file) => {
        if (!(await cache.match(file))) await cache.add(file);
      })
    );

    // Files of earlier deployments
    const keep = new Set([page, ...files.map((file) => location.origin + file)]);
    for (const request of await cache.keys()) {
      if (!keep.has(request.url)) await cache.delete(request);
    }
    return "ready";
  } catch {
    // No network now, but an earlier visit saved the page: still ready
    try {
      const cache = await caches.open(CACHE_NAME);
      if (await cache.match(location.origin + CHECKLIST_PATH)) return "ready";
    } catch {
      // storage unavailable
    }
    return "failed";
  }
}
