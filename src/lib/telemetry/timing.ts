// Lightweight, dev-only timing helpers for the real-time pipeline.
// In production these are no-ops (no console noise, no perf overhead).

const isDev = process.env.NODE_ENV !== "production";

export function perfMark(label: string): () => number {
  if (!isDev) return () => 0;
  const start = (typeof performance !== "undefined" ? performance.now() : Date.now());
  return () => {
    const ms = (typeof performance !== "undefined" ? performance.now() : Date.now()) - start;
    // eslint-disable-next-line no-console
    console.debug(`[rt-timing] ${label}: ${ms.toFixed(1)}ms`);
    return ms;
  };
}

export function perfLog(label: string, ms: number, extra?: Record<string, unknown>) {
  if (!isDev) return;
  const suffix = extra ? " " + JSON.stringify(extra) : "";
  // eslint-disable-next-line no-console
  console.debug(`[rt-timing] ${label}: ${ms.toFixed(1)}ms${suffix}`);
}

export function rtTimingEnabled(): boolean {
  return isDev;
}
