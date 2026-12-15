import "server-only";

/**
 * Runtime wiring for the agent: extraction stub, official validation gate,
 * and writes through the existing database writers.
 *
 * Reused components (unchanged):
 *  - src/lib/charting/store.ts  → upsertDailyBars  (ohlcv_daily)
 *  - src/lib/db.ts              → saveDailyIndex    (index_daily)
 *  - src/lib/dual-source.ts     → checkBar, pricesAgree (official bar gate)
 *  - src/lib/db.ts              → isRealSessionMinute (market-open guard)
 *  - src/lib/retry.ts           → retry
 *
 * Provenance: ohlcv_daily already has `source` and `fetched_at`. The source URL
 * and extraction method are written into `source`, so no schema change is
 * needed. Rows for datasets without a provenance column are not written yet.
 */

import type { AgentDeps, ExtractedRecord, SourceDefinition, ValidatedRecords, WriteMeta } from "./types";

function dailyBarRows(source: SourceDefinition, batch: ValidatedRecords, meta: WriteMeta) {
  return batch.accepted
    .filter((r) => r.dataset === "daily-bars")
    .map((r: ExtractedRecord) => ({
      symbol: String(r.values.symbol).toUpperCase(),
      tradeDate: String(r.values.tradeDate),
      open: Number(r.values.open),
      high: Number(r.values.high),
      low: Number(r.values.low),
      close: Number(r.values.close),
      prevClose: r.values.prevClose == null ? null : Number(r.values.prevClose),
      volume: Number(r.values.volume),
      turnover: r.values.turnover == null ? null : Number(r.values.turnover),
      trades: r.values.trades == null ? null : Number(r.values.trades),
      source: `agent:${source.id}:${meta.method}:${meta.sourceUrl}`,
      status: "ok" as const,
    }));
}

/** Real dependencies. Extraction itself arrives in step 2. */
export async function loadRuntimeDeps(): Promise<Omit<AgentDeps, "getState" | "saveState" | "lease">> {
  const [{ checkBar }, { upsertDailyBars }, dbModule] = await Promise.all([
    import("@/lib/dual-source"),
    import("@/lib/charting/store"),
    import("@/lib/db"),
  ]);

  return {
    now: () => Date.now(),
    loadRegistry: async () => {
      const { loadRegistry } = await import("./registry");
      return loadRegistry();
    },
    marketOpen: () => dbModule.isRealSessionMinute(Math.floor(Date.now() / 1000)),
    extract: async (source: SourceDefinition) => {
      const [{ extractForSource }, { activeConfig, mergeStrategyConfig }] = await Promise.all([
        import("./extract"),
        import("./healing/strategies"),
      ]);
      // An administrator-approved strategy may override the extraction config.
      // The registry itself is never changed here.
      const config = await activeConfig(source.id).catch(() => null);
      const out = await extractForSource(mergeStrategyConfig(source, config));
      return out.extraction;
    },
    write: async (source, batch, meta) => {
      let written = 0;
      const bars = dailyBarRows(source, batch, meta);
      if (bars.length) {
        // Official gate again, on the exact rows about to be saved.
        const good = bars.filter(
          (b) => checkBar(b.symbol, { open: b.open, high: b.high, low: b.low, close: b.close, volume: b.volume }, b.tradeDate).length === 0,
        );
        if (good.length) written += await upsertDailyBars(good);
      }
      const indexRows = batch.accepted.filter((r) => r.dataset === "index-daily");
      if (indexRows.length) {
        const rows = indexRows.map((r) => ({
          indexName: String(r.values.indexName),
          open: Number(r.values.open ?? 0),
          high: Number(r.values.high ?? 0),
          low: Number(r.values.low ?? 0),
          close: Number(r.values.close),
          change: Number(r.values.change ?? 0),
          perChange: Number(r.values.perChange ?? 0),
          volume: Number(r.values.volume ?? 0),
        }));
        written += await dbModule.saveDailyIndex(String(indexRows[0].values.tradeDate), rows);
      }
      return written;
    },
    log: async (row) => {
      await dbModule.saveSyncLog({
        attempt: 0,
        phase: row.phase,
        status: row.status,
        detail: row.detail,
        duration_ms: row.durationMs,
        error: row.error ?? null,
      });
    },
  };
}
