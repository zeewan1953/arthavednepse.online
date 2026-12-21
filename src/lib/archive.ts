import "server-only";
import fs from "node:fs/promises";
import path from "node:path";
import { getNepse, safeNepseCall, cached } from "@/lib/nepse";
import { fetchMeroLaganiSummary } from "@/lib/merolagani";
import { saveDailyOhlcv, saveDailyIndex, getArchiveStats, getIndexDaily, type IndexDailyInput } from "@/lib/db";

/**
 * Daily NEPSE archive.
 *
 * Runs after the market closes and saves today's real values into the database:
 *  - index_daily: NEPSE index and every sub-index (open, high, low, close, change)
 *  - stock_daily_ohlcv: every traded stock (open, high, low, close, volume, value)
 *
 * Both writes are idempotent (upsert by date), so the job can run many times a day.
 */

const NPT = "Asia/Kathmandu";

export function nptToday(d = new Date()): string {
  return d.toLocaleDateString("en-CA", { timeZone: NPT });
}

function normalizeDate(raw: string | undefined, fallback: string): string {
  if (!raw) return fallback;
  const head = raw.split(" ")[0].replace(/\//g, "-");
  return /^\d{4}-\d{2}-\d{2}$/.test(head) ? head : fallback;
}

type StockRow = {
  symbol: string;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
  value: number;
};

export type ArchiveResult = {
  ok: boolean;
  date: string;
  indexRows: number;
  stockRows: number;
  source: string;
  /** Folder on this computer that holds the plain JSON copies. */
  folder?: string;
  file?: string;
  error?: string;
  stats?: Awaited<ReturnType<typeof getArchiveStats>>;
};

// Plain JSON copy on the local drive. This works only on the PC, not on Vercel.
async function saveJsonToDisk(
  date: string,
  indexRows: IndexDailyInput[],
  stocks: StockRow[],
): Promise<{ folder: string; file: string } | null> {
  if (process.env.VERCEL === "1") return null;
  const folder = path.join(process.cwd(), "data", "archive");
  await fs.mkdir(folder, { recursive: true });
  const file = path.join(folder, `${date}.json`);
  await fs.writeFile(
    file,
    JSON.stringify({ date, savedAt: new Date().toISOString(), index: indexRows, stocks }, null, 0),
  );
  // One small file with every saved NEPSE index day so far.
  const history = await getIndexDaily("NEPSE Index", 1000).catch(() => []);
  await fs.writeFile(path.join(folder, "index-history.json"), JSON.stringify(history, null, 0));
  return { folder, file };
}

type IndexRaw = Record<string, number | string>;

async function fetchIndices(): Promise<{ index: IndexRaw | null; subs: IndexRaw[] }> {
  try {
    const [indexData, subs] = await cached("archive-indices", 60_000, async () =>
      Promise.all([
        safeNepseCall(() => getNepse().getNepseIndex(), "NEPSE Index"),
        safeNepseCall(() => getNepse().getNepseSubIndices(), "NEPSE Sub-indices"),
      ]),
    );
    const list = (Array.isArray(indexData) ? indexData : [indexData]) as unknown as IndexRaw[];
    const index = list.find((i) => i.index === "NEPSE Index") ?? null;
    return { index, subs: (Array.isArray(subs) ? subs : []) as unknown as IndexRaw[] };
  } catch {
    return { index: null, subs: [] };
  }
}

function toIndexRow(name: string, raw: IndexRaw): IndexDailyInput | null {
  const close = Number(raw.currentValue ?? raw.close ?? 0);
  if (!close) return null;
  const change = Number(raw.change ?? 0);
  const previousClose = Number(raw.previousClose ?? close - change);
  return {
    indexName: name,
    open: Number(raw.open ?? 0),
    high: Number(raw.high ?? 0),
    low: Number(raw.low ?? 0),
    close,
    change,
    perChange: Number(raw.perChange ?? (previousClose ? (change / previousClose) * 100 : 0)),
    volume: 0,
  };
}

export async function archiveDailyData(): Promise<ArchiveResult> {
  const today = nptToday();
  const result: ArchiveResult = { ok: false, date: today, indexRows: 0, stockRows: 0, source: "nepse" };

  try {
    // ── 1. Index and sub-indices ──────────────────────────────────────────
    const { index, subs } = await fetchIndices();
    const indexRows: IndexDailyInput[] = [];
    if (index) {
      const row = toIndexRow("NEPSE Index", index);
      if (row) indexRows.push(row);
    }
    for (const raw of subs) {
      const name = String(raw.index ?? "");
      if (!name) continue;
      const row = toIndexRow(name, raw);
      if (row) indexRows.push(row);
    }
    if (indexRows.length) result.indexRows = await saveDailyIndex(today, indexRows);

    // ── 2. Stock OHLCV from MeroLagani (real open/high/low/close) ─────────
    result.source = "merolagani";
    let stockData: StockRow[] = [];
    const mero = await fetchMeroLaganiSummary();
    if (mero?.stock?.detail?.length) {
      const tradeDate = normalizeDate(mero.stock.date ?? mero.overall?.d, today);
      result.date = tradeDate;
      const bySymbol = new Map((mero.turnover?.detail ?? []).map((t) => [t.s, t]));
      const rows: StockRow[] = mero.stock.detail
        .filter((s) => s.q > 0 && s.lp > 0)
        .map((s) => {
          const t = bySymbol.get(s.s);
          return {
            symbol: s.s,
            open: t?.op && t.op > 0 ? t.op : s.lp,
            high: t?.h && t.h > 0 ? t.h : s.lp,
            low: t?.l && t.l > 0 ? t.l : s.lp,
            close: s.lp,
            volume: s.q,
            value: t?.t ?? s.lp * s.q,
          };
        });
      if (rows.length) {
        await saveDailyOhlcv(tradeDate, rows);
        result.stockRows = rows.length;
        stockData = rows;
      }
    } else {
      // MeroLagani did not answer: use NEPSE's own live feed instead.
      result.source = "nepse";
      const live = await safeNepseCall(() => getNepse().getLiveMarket(), "Live market").catch(
        () => [] as Array<Record<string, unknown>>,
      );
      const rows: StockRow[] = (live as Array<Record<string, unknown>>)
        .map((s) => ({
          symbol: String(s.symbol ?? ""),
          open: Number(s.openPrice ?? 0),
          high: Number(s.highPrice ?? 0),
          low: Number(s.lowPrice ?? 0),
          close: Number(s.lastTradedPrice ?? 0),
          volume: Number(s.totalTradeQuantity ?? 0),
          value: Number(s.totalTradeValue ?? 0),
        }))
        .filter((r) => r.symbol && r.close > 0 && r.volume > 0)
        .map((r) => ({
          ...r,
          open: r.open > 0 ? r.open : r.close,
          high: r.high > 0 ? r.high : r.close,
          low: r.low > 0 ? r.low : r.close,
          value: r.value > 0 ? r.value : r.close * r.volume,
        }));
      if (rows.length) {
        await saveDailyOhlcv(today, rows);
        result.stockRows = rows.length;
        stockData = rows;
      }
    }

    // ── 3. Copy the same day to the PC drive as plain JSON ────────────────
    try {
      const saved = await saveJsonToDisk(result.date, indexRows, stockData);
      if (saved) {
        result.folder = saved.folder;
        result.file = saved.file;
      }
    } catch (e) {
      // The database write already succeeded; a disk copy must not fail the run.
      result.error = `JSON copy failed: ${(e as Error)?.message}`;
    }

    result.stats = await getArchiveStats();
    result.ok = result.indexRows > 0 || result.stockRows > 0;
    return result;
  } catch (e) {
    result.error = (e as Error)?.message ?? "Archive failed";
    return result;
  }
}
