/**
 * Runs once when the Next.js server starts.
 *
 * Two background jobs live here (local PC only — on Vercel, use vercel.json
 * crons instead, because serverless functions do not stay alive):
 *
 * 1. Live sync — while the market is open (10:30–15:00 NPT, see market-hours),
 *    fetch MeroLagani every 30 seconds and save into the D: databases.
 *    Unchanged data is detected by hash and skipped, and every table is keyed
 *    so repeats overwrite the same row instead of creating duplicates.
 *    The browser never fetches the source itself; /api/live reads the DB.
 *
 * 2. Daily archive — one save shortly after startup, then every 30 minutes
 *    after the market closes (15:00 NPT onward). Every save is an upsert.
 *
 * 3. Broker daily sync — at 15:10 NPT every trading day (10 minutes after
 *    the 15:00 close, so the floorsheet is complete): saves the completed
 *    day's NEPSE floorsheet into floorsheet_trades/broker_daily_agg and the
 *    MeroLagani broker amounts into merolagani_broker_daily, cross-checked.
 *    See src/lib/broker-daily-sync.ts. On Vercel the 09:25 UTC cron in
 *    vercel.json (/api/cron/broker-sync) does the same job.
 */
export async function register() {
  if (process.env.NEXT_RUNTIME === "edge") return;
  if (process.env.VERCEL === "1") return; // crons handle production

  const g = globalThis as unknown as { __nepseSchedulers?: boolean };
  if (g.__nepseSchedulers) return;
  g.__nepseSchedulers = true;

  const { isNepseMarketOpen, getMarketSession, getNPTNow } = await import("./lib/market-hours");
  const { syncLiveOnce, getLiveSyncStatus } = await import("./lib/live-sync");
  const { archiveDailyData } = await import("./lib/archive");
  const { syncBrokerDailyOnce } = await import("./lib/broker-daily-sync");

  // ── Market open watch: from 10:40 NPT on a trading day, confirm the
  // session is coming (pre-open) and start live collection early so the
  // 11:00 open is covered from the first minute. No watch on closed days.
  console.log("[market-watch] 10:40 NPT open-watch started");
  let marketWatchRanToday = "";
  const marketWatch = async () => {
    try {
      const now = getNPTNow();
      const dayKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
      if (marketWatchRanToday === dayKey) return;
      const session = getMarketSession(now);
      if (session === "closed") return;
      marketWatchRanToday = dayKey;
      console.log(`[market-watch] ${dayKey} session=${session} — watching for open; live sync active`);
      await syncLiveOnce("market-watch").catch(() => null);
    } catch (e) {
      console.error("[market-watch] error:", (e as Error)?.message);
    }
  };
  setTimeout(() => void marketWatch(), 8_000);
  setInterval(() => void marketWatch(), 60_000);

  console.log("[live-sync] 30s background sync started");

  const tick = async () => {
    try {
      if (!isNepseMarketOpen()) return; // market closed: do nothing, cost is zero
      const r = await syncLiveOnce("timer");
      if (r.error) console.error("[live-sync] tick failed:", r.error);
      else if (r.changed) console.log(`[live-sync] saved ${r.stocks} stocks, ${r.brokers} brokers (${r.date})`);
      else if (!r.skipped) console.log("[live-sync] unchanged, skipped");
    } catch (e) {
      console.error("[live-sync] tick error:", (e as Error)?.message);
    }
  };

  // First tick shortly after boot, then every 30 seconds. syncLiveOnce itself
  // refuses to overlap, so a slow tick can never stack up behind the next one.
  setTimeout(() => void tick(), 5_000);
  setInterval(() => void tick(), 30_000);

  // Expose status for tooling/debugging without a request.
  (g as unknown as { __liveSyncStatus: typeof getLiveSyncStatus }).__liveSyncStatus = getLiveSyncStatus;

  // ── Daily archive (existing behaviour, unchanged) ──────────────────────
  console.log("[archive] daily scheduler started");
  const runArchive = async () => {
    try {
      const r = await archiveDailyData();
      console.log(
        `[archive] ${r.date}: index rows ${r.indexRows}, stock rows ${r.stockRows}, source ${r.source}` +
          (r.error ? `, error: ${r.error}` : ""),
      );
    } catch (e) {
      console.error("[archive] failed:", (e as Error)?.message);
    }
  };

  const nptHour = () => {
    const parts = new Intl.DateTimeFormat("en-GB", {
      timeZone: "Asia/Kathmandu",
      hour: "2-digit",
      hour12: false,
    }).formatToParts(new Date());
    return Number(parts.find((p) => p.type === "hour")?.value ?? 0);
  };

  setTimeout(runArchive, 20_000);
  setInterval(() => {
    const h = nptHour();
    if (h >= 15 || h < 3) void runArchive();
  }, 30 * 60 * 1000);

  // ── Broker daily sync at 15:10 NPT ─────────────────────────────────────
  // Checked every minute; syncBrokerDailyOnce refuses to overlap and its
  // writes are upserts, so a retry later the same evening is safe. A
  // trading-day guard (Sun–Thu, not a known holiday) avoids saving a stale
  // "latest day" over a weekend — the floorsheet date is derived from the
  // trades themselves, so re-saving the same completed day is harmless,
  // but skipping non-trading days keeps logs clean.
  console.log("[broker-sync] 15:10 NPT daily scheduler started");
  const nptClock = () => {
    const parts = new Intl.DateTimeFormat("en-GB", {
      timeZone: "Asia/Kathmandu",
      weekday: "short",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    }).formatToParts(new Date());
    const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
    return { weekday: get("weekday"), hour: Number(get("hour")), minute: Number(get("minute")) };
  };
  let brokerSyncRanToday = "";
  setInterval(() => {
    const { weekday, hour, minute } = nptClock();
    if (hour !== 15 || minute < 10 || minute > 29) return;
    if (weekday === "Fri" || weekday === "Sat") return; // NEPSE closed Fri/Sat
    const todayKey = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kathmandu" });
    if (brokerSyncRanToday === todayKey) return;
    brokerSyncRanToday = todayKey;
    void syncBrokerDailyOnce("timer-1510").then((r) => {
      if (r.ok) {
        console.log(
          `[broker-sync] saved ${r.date}: ${r.trades} trades, ${r.aggRows} agg rows, ${r.brokers} brokers` +
            (r.check ? ` (check matched ${r.check.matchedBrokers}/${r.check.meroBrokers})` : "") +
            (r.historyDb && "error" in r.historyDb ? `, history-db mirror: ${r.historyDb.error}` : ""),
        );
      } else if (!r.skipped) {
        console.error("[broker-sync] failed:", r.error);
      }
    });
  }, 60_000);
}
