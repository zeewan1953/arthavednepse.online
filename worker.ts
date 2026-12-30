// Custom Cloudflare Worker entry.
// Re-exports the generated OpenNext worker (fetch + Durable Objects) and adds a
// scheduled handler so Cloudflare cron triggers can refresh the data.
//
// Cron schedules (UTC) are set in wrangler.jsonc:
//   */2 5-9 * * 1-5  = every 2 min during NEPSE session
//   */5 5-9 * * 1-5  = every 5 min intraday candle collection
//   25 9 * * 1-5     = 15:10 NPT (after close)
//   0  13 * * 1-5    = 18:45 NPT (catch-up)
//   30 2  * * 1-5    = 08:15 NPT (morning retry)

import openNextWorker from "./.open-next/worker.js";
export { DOQueueHandler, DOShardedTagCache, BucketCachePurge } from "./.open-next/worker.js";

type Env = { CRON_SECRET?: string };

// Guard against overlapping executions.
let running = false;

function cronToJobName(cron: string): string {
  if (cron.startsWith("*/5") || cron.startsWith("0,5 9")) return "intraday-accumulate";
  if (cron.startsWith("0 13")) return "daily-catchup";
  if (cron.startsWith("30 2")) return "morning-floorsheet-sync";
  if (cron.startsWith("25 9")) return "post-close-sync";
  if (cron.startsWith("*/2") || cron.startsWith("0,2,4")) return "live-sync";
  return "unknown";
}

function cronToRoutes(cron: string): string[] {
  if (cron.startsWith("*/5") || cron.startsWith("0,5 9")) {
    return ["/api/cron/intraday-accumulate"];
  }
  if (cron.startsWith("0 13")) {
    return ["/api/cron/daily-catchup?limit=40", "/api/cron/floorsheet-sync?days=10", "/api/cron/broker-sync", "/api/cron/daily-archive", "/api/cron/signal-snapshot", "/api/cron/notify"];
  }
  if (cron.startsWith("30 2")) {
    return ["/api/cron/floorsheet-sync?days=10", "/api/cron/notify"];
  }
  if (cron.startsWith("25 9")) {
    // Post-close: no live-sync (market closed). Floorsheet, broker, EOD, signals, breakout.
    return ["/api/cron/floorsheet-sync?days=10", "/api/cron/broker-sync", "/api/cron/intraday-eod", "/api/cron/daily-archive", "/api/cron/signal-snapshot", "/api/cron/breakout-scan", "/api/cron/notify"];
  }
  // live-sync: */2 and 0,2,4,... 9 (market hours only)
  return ["/api/cron/live-sync", "/api/cron/floorsheet-sync?days=10"];
}

async function runRoute(env: Env, path: string): Promise<{ ok: boolean; status: number; error?: string }> {
  const headers: Record<string, string> = {};
  if (env.CRON_SECRET) headers.authorization = `Bearer ${env.CRON_SECRET}`;
  const start = Date.now();
  try {
    const req = new Request(`https://internal.local${path}`, { headers });
    const res = await (openNextWorker as any).fetch(req, env, {});
    const body = await res.text();
    const duration = Date.now() - start;
    if (!res.ok) {
      console.error(`[cron] ${path} FAILED status=${res.status} duration=${duration}ms body=${body.slice(0, 200)}`);
      return { ok: false, status: res.status, error: body.slice(0, 200) };
    }
    console.log(`[cron] ${path} OK status=${res.status} duration=${duration}ms`);
    return { ok: true, status: res.status };
  } catch (err) {
    const duration = Date.now() - start;
    const msg = err instanceof Error ? err.message : String(err);
    console.error(`[cron] ${path} EXCEPTION duration=${duration}ms error=${msg}`);
    return { ok: false, status: 0, error: msg };
  }
}

export default {
  fetch: (openNextWorker as any).fetch,
  async scheduled(event: { cron?: string }, env: Env, ctx: { waitUntil: (p: Promise<unknown>) => void }) {
    const cron = event?.cron ?? "";
    const jobName = cronToJobName(cron);
    const scheduledTime = new Date().toISOString();

    if (running) {
      console.warn(`[cron] ${jobName} SKIPPED — previous run still in progress (in-process). cron="${cron}" scheduledAt=${scheduledTime}`);
      return;
    }
    running = true;
    const runStart = Date.now();
    const runId = `${jobName}-${Date.now()}`;
    console.log(`[cron] START job=${jobName} cron="${cron}" scheduledAt=${scheduledTime} runId=${runId}`);

    // Distributed lock: prevent overlapping across isolates
    try {
      const lockReq = new Request("https://internal.local/api/cron/lock", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...(env.CRON_SECRET ? { authorization: `Bearer ${env.CRON_SECRET}` } : {}) },
        body: JSON.stringify({ action: "acquire", runId }),
      });
      const lockRes = await (openNextWorker as any).fetch(lockReq, env, {});
      const lockBody = await lockRes.json().catch(() => ({ ok: false }));
      if (!lockBody.ok) {
        console.warn(`[cron] ${jobName} SKIPPED — distributed lock held by another instance. runId=${runId}`);
        running = false;
        return;
      }
    } catch {
      // If lock endpoint fails, proceed (best effort)
    }

    const routes = cronToRoutes(cron);
    const results: Array<{ route: string; ok: boolean; status: number; error?: string }> = [];

    try {
      for (const r of routes) {
        const result = await runRoute(env, r);
        results.push({ route: r, ...result });
      }
    } finally {
      running = false;
      // Release distributed lock
      try {
        const releaseReq = new Request("https://internal.local/api/cron/lock", {
          method: "POST",
          headers: { "Content-Type": "application/json", ...(env.CRON_SECRET ? { authorization: `Bearer ${env.CRON_SECRET}` } : {}) },
          body: JSON.stringify({ action: "release", runId }),
        });
        await (openNextWorker as any).fetch(releaseReq, env, {});
      } catch {
        // best effort
      }
    }

    const duration = Date.now() - runStart;
    const failed = results.filter((r) => !r.ok);
    const summary = `job=${jobName} cron="${cron}" scheduledAt=${scheduledTime} duration=${duration}ms routes=${results.length} failed=${failed.length}`;
    if (failed.length > 0) {
      console.error(`[cron] FAILED ${summary} failedRoutes=${failed.map((f) => f.route).join(",")}`);
    } else {
      console.log(`[cron] SUCCESS ${summary}`);
    }
  },
};
