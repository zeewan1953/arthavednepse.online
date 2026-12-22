let started = false;
let timer: ReturnType<typeof setInterval> | null = null;
let catchupTimer: ReturnType<typeof setInterval> | null = null;

export function startScheduler() {
  if (started) return;
  if (process.env.VERCEL) return; // serverless: use external cron
  if (process.env.ENABLE_SCHEDULER !== "true") return;
  started = true;
  const run = async () => {
    try {
      const base = process.env.NEXT_PUBLIC_BASE_URL || `http://127.0.0.1:${process.env.PORT || 3000}`;
      await fetch(`${base}/api/cron/scan-execute`, { headers: { "x-vercel-cron": "1" } });
    } catch { /* ignore */ }
  };
  // Daily catch-up: idempotent, so a frequent timer is safe. It only writes
  // sessions that are missing and validated, and it skips while one is running.
  const catchup = async () => {
    try {
      const base = process.env.NEXT_PUBLIC_BASE_URL || `http://127.0.0.1:${process.env.PORT || 3000}`;
      await fetch(`${base}/api/cron/daily-catchup?reason=scheduler`, {
        headers: {
          "x-vercel-cron": "1",
          ...(process.env.CRON_SECRET ? { authorization: `Bearer ${process.env.CRON_SECRET}` } : {}),
        },
      });
    } catch { /* the next run retries */ }
  };
  setTimeout(catchup, 60_000);
  catchupTimer = setInterval(catchup, 6 * 3600_000);
  // initial scan after 10s
  setTimeout(run, 10_000);
  timer = setInterval(run, 300_000);
}

export function stopScheduler() {
  if (timer) clearInterval(timer);
  timer = null;
  if (catchupTimer) clearInterval(catchupTimer);
  catchupTimer = null;
  started = false;
}
