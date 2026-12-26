"use client";
import { useEffect } from "react";

/**
 * Registers the service worker (static-asset cache + offline shell only; live
 * data is never cached — see public/sw.js).
 *
 * Update rules:
 *   • A new worker activates immediately (skipWaiting + clients.claim).
 *   • The open page reloads only once per deployed version, so an update can
 *     never start a reload loop and never mixes old chunks with new HTML.
 */
const RELOAD_KEY = "arthaved-sw-reload";

export default function ServiceWorkerRegister() {
  useEffect(() => {
    if (typeof window === "undefined") return;
    if (!("serviceWorker" in navigator)) return;
    // One-time cache bust for stale deployments: unregister any old worker
    // and clear old caches, then reload once.
    const BUST_KEY = "nepse-about-stock-20261226";
    try {
      if (!localStorage.getItem(BUST_KEY)) {
        localStorage.setItem(BUST_KEY, "1");
        (async () => {
          const regs = await navigator.serviceWorker.getRegistrations();
          await Promise.all(regs.map((r) => r.unregister()));
          const keys = await caches.keys();
          await Promise.all(keys.map((k) => caches.delete(k)));
          window.location.reload();
        })();
        return;
      }
    } catch {
      /* ignore */
    }

    navigator.serviceWorker
      .register("/sw.js", { updateViaCache: "none" })
      .then((reg) => {
        reg.addEventListener("updatefound", () => {
          const nw = reg.installing;
          if (!nw) return;
          nw.addEventListener("statechange", () => {
            if (nw.state !== "installed") return;
            if (!navigator.serviceWorker.controller) return; // first install
            // Reload at most once per deployed script version.
            const version = (nw as ServiceWorker & { scriptURL?: string }).scriptURL ?? "";
            const stamp = `${version}:${Date.now().toString().slice(0, 8)}`;
            try {
              if (sessionStorage.getItem(RELOAD_KEY)) return;
              sessionStorage.setItem(RELOAD_KEY, stamp);
            } catch {
              return;
            }
            window.location.reload();
          });
        });
        // Ask for a fresh check when the tab becomes visible again.
        const onVisible = () => {
          if (document.visibilityState === "visible") reg.update().catch(() => {});
        };
        document.addEventListener("visibilitychange", onVisible);
        return () => document.removeEventListener("visibilitychange", onVisible);
      })
      .catch(() => {});
  }, []);
  return null;
}
