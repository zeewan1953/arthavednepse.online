import "server-only";

import { queryRows } from "@/lib/charting/store";

/**
 * NEPSE benchmark reconciliation helpers.
 *
 * The same index was stored under more than one spelling by different writers
 * over time ("NEPSE" from an older writer, "NEPSE INDEX" from the index
 * backfill). There is ONE real benchmark; the spellings are aliases of it.
 *
 * This module names the canonical identifier, keeps the alias list in one
 * place, and reports what is actually stored. It never deletes or rewrites
 * historical rows: old spellings stay for audit, and callers read the alias
 * series with the newest last bar (the freshest real data).
 */

/** Canonical identifier for the benchmark used by Relative Strength. */
export const CANONICAL_BENCHMARK = "NEPSE INDEX";

/** Every spelling known to exist for the canonical benchmark. */
export const BENCHMARK_ALIASES = ["NEPSE INDEX", "NEPSE Index", "NEPSE"];

/** Map any known spelling to the canonical identifier (unknown input is returned upper-cased). */
export function canonicalBenchmarkSymbol(symbol: string): string {
  const s = String(symbol ?? "").trim().replace(/\s+/g, " ").toUpperCase();
  if (!s) return CANONICAL_BENCHMARK;
  return BENCHMARK_ALIASES.some((a) => a.toUpperCase() === s) ? CANONICAL_BENCHMARK : s;
}

export type BenchmarkSeriesInfo = {
  symbol: string;
  aliasOf: string;
  bars: number;
  firstDate: string | null;
  lastDate: string | null;
  isCanonicalName: boolean;
  freshest: boolean;
};

export type BenchmarkStatus = {
  canonical: string;
  aliases: string[];
  series: BenchmarkSeriesInfo[];
  /** Spelling whose series has the newest last bar (what ranking reads). */
  used: string | null;
  usedAsOf: string | null;
  duplicateSpellings: string[];
  staleSpellings: string[];
  gaps: Array<{ symbol: string; lastDate: string; behindDays: number }>;
};

/**
 * Read-only audit of the benchmark rows. `expectedDate` is the latest session
 * the app believes traded; it is only used to report how far a spelling lags.
 */
export async function benchmarkStatus(expectedDate?: string | null): Promise<BenchmarkStatus> {
  const rows = await queryRows(
    `SELECT symbol, COUNT(*) bars, MIN(trade_date) first, MAX(trade_date) last
     FROM ohlcv_daily
     WHERE UPPER(symbol) IN ('NEPSE', 'NEPSE INDEX')
     GROUP BY symbol`,
  );

  const lastOf = new Map<string, string>();
  for (const r of rows) lastOf.set(String(r.symbol), String(r.last));
  const newest = [...lastOf.values()].sort().pop() ?? null;

  const series: BenchmarkSeriesInfo[] = rows.map((r) => {
    const symbol = String(r.symbol);
    return {
      symbol,
      aliasOf: CANONICAL_BENCHMARK,
      bars: Number(r.bars),
      firstDate: r.first ? String(r.first) : null,
      lastDate: r.last ? String(r.last) : null,
      isCanonicalName: symbol.toUpperCase() === CANONICAL_BENCHMARK,
      freshest: String(r.last) === newest,
    };
  });

  const used = (series.find((s) => s.freshest && s.isCanonicalName)?.symbol)
    ?? (series.find((s) => s.freshest)?.symbol)
    ?? null;
  const stale = series.filter((s) => !s.freshest).map((s) => s.symbol);
  const gaps: BenchmarkStatus["gaps"] = [];
  if (expectedDate) {
    for (const s of series) {
      if (!s.lastDate) continue;
      const behind = Math.max(
        0,
        Math.round((Date.parse(`${expectedDate}T00:00:00Z`) - Date.parse(`${s.lastDate}T00:00:00Z`)) / 86400000),
      );
      if (behind > 3) gaps.push({ symbol: s.symbol, lastDate: s.lastDate, behindDays: behind });
    }
  }

  return {
    canonical: CANONICAL_BENCHMARK,
    aliases: BENCHMARK_ALIASES,
    series,
    used,
    usedAsOf: newest,
    duplicateSpellings: series.length > 1 ? series.map((s) => s.symbol) : [],
    staleSpellings: stale,
    gaps,
  };
}
