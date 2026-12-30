// ARTHAVED NEPSE service worker.
//
// Cache policy (browser cache only — this is NOT the CDN cache):
//   • /_next/static/*   → content-hashed build output: cache-first, immutable.
//   • /charting_library/* → chart assets: cache-first, so the chart opens
//                         instantly on the next visit and works offline.
//   • same-origin images → stale-while-revalidate so the shell paints fast.
//   • page documents    → network-first (current deployment, current data);
//                         offline.html is shown only when the network fails.
//   • /api/*            → never intercepted, never cached. Live market, broker
//                         analysis and every user-specific response always come
//                         from the network with its own Cache-Control headers.
//   • non-GET           → never intercepted.
//
// A new VERSION deletes every older cache in `activate`, so a deployment can
// never run with assets from an older build.
const VERSION = "v21-2026-12-30-chart-fix";
const STATIC_CACHE = `arthaved-static-${VERSION}`;
const IMAGE_CACHE = `arthaved-images-${VERSION}`;
const SHELL_CACHE = `arthaved-shell-${VERSION}`;

const SHELL_ASSETS = [
  "/offline.html",
  "/manifest.json",
  "/arthaved-nepse-market-logo.webp",
  "/arthaved-nepse-mark.webp",
  "/favicon-32.png",
  "/favicon-64.png",
  "/icon-192.png",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(SHELL_CACHE);
      // addAll fails as a whole if one asset is missing; add one by one instead.
      await Promise.all(
        SHELL_ASSETS.map((url) => cache.add(new Request(url, { cache: "reload" })).catch(() => {}))
      );
      await self.skipWaiting();
    })()
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const keep = new Set([STATIC_CACHE, IMAGE_CACHE, SHELL_CACHE]);
      const keys = await caches.keys();
      await Promise.all(
        keys
          .filter((k) => (k.startsWith("arthaved-") || k.startsWith("axion-nepse-")) && !keep.has(k))
          .map((k) => caches.delete(k))
      );
      await self.clients.claim();
    })()
  );
});

function isStatic(url) {
  return url.pathname.startsWith("/_next/static/");
}

function isChartLibrary(url) {
  return url.pathname.startsWith("/charting_library/");
}

function isImage(url, request) {
  return (
    url.origin === self.location.origin &&
    (request.destination === "image" || /\.(png|jpe?g|webp|avif|svg|ico)$/i.test(url.pathname)) &&
    !url.pathname.startsWith("/api/")
  );
}

async function cacheFirst(request, cacheName) {
  const cache = await caches.open(cacheName);
  const hit = await cache.match(request);
  if (hit) return hit;
  const response = await fetch(request);
  if (response && response.ok) cache.put(request, response.clone());
  return response;
}

async function staleWhileRevalidate(request, cacheName) {
  const cache = await caches.open(cacheName);
  const hit = await cache.match(request);
  const network = fetch(request)
    .then((response) => {
      if (response && response.ok) cache.put(request, response.clone());
      return response;
    })
    .catch(() => null);
  return hit || (await network) || Response.error();
}

async function networkFirstDocument(request) {
  try {
    const response = await fetch(request);
    return response;
  } catch {
    const cache = await caches.open(SHELL_CACHE);
    const offline = await cache.match("/offline.html");
    return offline || new Response("Offline", { status: 503, headers: { "Content-Type": "text/plain" } });
  }
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;

  let url;
  try {
    url = new URL(request.url);
  } catch {
    return;
  }

  // Live data, auth and every user-specific response: straight to the network.
  if (url.pathname.startsWith("/api/")) return;

  // Never cache-first dev chunks on localhost (next dev reuses chunk filenames).
  if ((url.hostname === "localhost" || url.hostname === "127.0.0.1") && isStatic(url)) return;

  // Cross-origin assets (fonts CDN, icons CDN): leave to the browser cache.
  if (url.origin !== self.location.origin) return;

  if (request.mode === "navigate") {
    event.respondWith(networkFirstDocument(request));
    return;
  }

  if (isStatic(url) || isChartLibrary(url)) {
    event.respondWith(cacheFirst(request, STATIC_CACHE));
    return;
  }

  if (isImage(url, request)) {
    event.respondWith(staleWhileRevalidate(request, IMAGE_CACHE));
  }
});

// ── Push notifications (unchanged behaviour) ──────────────────────────────
self.addEventListener("push", function (event) {
  if (!event.data) return;
  let data;
  try { data = event.data.json(); } catch (e) { data = { title: "NEPSE Alert", body: event.data.text() }; }
  const options = {
    body: data.body || "New alert triggered",
    icon: "/icon-192.png",
    badge: "/badge-72.png",
    tag: data.tag || "nepse-alert",
    renotify: true,
    requireInteraction: false,
    actions: [{ action: "view", title: "View Alert" }, { action: "close", title: "Dismiss" }],
    data: { url: data.url || "/dashboard", notificationId: data.notificationId },
  };
  event.waitUntil(self.registration.showNotification(data.title || "ARTHAVED NEPSE Alert", options));
});

self.addEventListener("notificationclick", function (event) {
  event.notification.close();
  if (event.action === "close") return;
  const urlToOpen = event.notification.data?.url || "/dashboard";
  event.waitUntil(
    clients.matchAll({ type: "window", includeUncontrolled: true }).then(function (clientList) {
      for (const client of clientList) {
        if (client.url.includes(urlToOpen) && "focus" in client) return client.focus();
      }
      return clients.openWindow(urlToOpen);
    })
  );
});

self.addEventListener("message", function (event) {
  if (event.data === "skip-waiting") self.skipWaiting();
});
