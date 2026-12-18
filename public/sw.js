// Service Worker: caching + push notifications
const CACHE_NAME = "axion-nepse-v3";
const PRECACHE = ["/", "/dashboard", "/manifest.json", "/icon-192.png", "/icon-512.png"];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(PRECACHE).catch(() => null))
  );
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    )
  );
  self.clients.claim();
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  // Network-first for API calls
  if (url.pathname.startsWith("/api/")) {
    event.respondWith(
      fetch(req).catch(() => caches.match(req))
    );
    return;
  }
  // Cache-first for static assets
  event.respondWith(
    caches.match(req).then((cached) => cached || fetch(req).then((res) => {
      if (res && res.status === 200 && res.type === "basic") {
        const clone = res.clone();
        caches.open(CACHE_NAME).then((c) => c.put(req, clone));
      }
      return res;
    }).catch(() => caches.match("/")))
  );
});

// Push notifications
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
EOF
echo done