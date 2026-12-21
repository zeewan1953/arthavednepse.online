"use client";

export function loadJson<T>(key: string, fallback: T): T {
  if (typeof window === "undefined") return fallback;
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function saveJson(key: string, value: unknown): void {
  if (typeof window === "undefined") return;
  try { window.localStorage.setItem(key, JSON.stringify(value)); } catch { /* quota / private mode */ }
}

export const LS = {
  favorites: "ax-chart-symbol-favorites",
  recents: "ax-chart-symbol-recents",
  tfFavorites: "ax-chart-tf-favorites",
  tfRecents: "ax-chart-tf-recents",
  tfLast: "ax-chart-tf-last",
  indicatorFavorites: "ax-chart-ind-favorites",
  indicatorRecents: "ax-chart-ind-recents",
  settings: "ax-chart-settings",
  layouts: "ax-chart-layouts",
  alertsPrefs: "ax-chart-alerts-prefs",
  deviceUser: "ax-device-user-id",
  theme: "ax-chart-theme",
};

/** Stable device user id for the existing /api/alerts backend (x-user-id). */
export function deviceUserId(): string {
  if (typeof window === "undefined") return "";
  let id = window.localStorage.getItem(LS.deviceUser);
  if (!id) {
    const rnd = typeof crypto !== "undefined" && "randomUUID" in crypto
      ? crypto.randomUUID()
      : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
    id = `web-${rnd}`;
    window.localStorage.setItem(LS.deviceUser, id);
  }
  return id;
}
