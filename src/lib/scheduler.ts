let started = false;
let timer: ReturnType<typeof setInterval> | null = null;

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
  // initial scan after 10s
  setTimeout(run, 10_000);
  timer = setInterval(run, 300_000);
}

export function stopScheduler() {
  if (timer) clearInterval(timer);
  timer = null;
  started = false;
}
