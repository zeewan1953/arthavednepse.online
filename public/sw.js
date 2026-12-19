// Service Worker: push notifications only (no caching, so refreshes always
// load the current build and current data on every device).
const CACHE_NAME = "axion-nepse-nocache-v1";

self.addEventListener("install", (event) => {
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.map((k) => caches.delete(k))))
  );
  self.clients.claim();
});

self.addEventListener("fetch", (event) => {
  // Always go to the network; never serve stale cached responses.
  return;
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