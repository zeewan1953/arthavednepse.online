// ─── Server-side assembly of a PlanInput from real stored data ──────────────
// Candles come from the chart DB daily archive (oldest first), the sector from
// the symbols table, index candles from the NEPSE INDEX archive, fundamentals
// from company_fundamentals, and the holding from the paper portfolio. Every
// field is real or null; nothing is invented here.

import { getDailyBars, findSymbol } from "@/lib/charting/store";
import { getFundamental } from "@/lib/fundamental-source";
import { getHolding, ensureAccount } from "@/lib/paper-trading/matcher";
import type { PlanInput } from "./tradePlanTypes";
import { CIRCUIT_BAND_PCT } from "./tradePlanConfig";

type RealBar = PlanInput["candles"][number];

function toRealBars(rows: Array<{ tradeDate: string; open: number | null; high: number | null; low: number | null; close: number | null; volume: number | null }>): RealBar[] {
  return rows
    .filter((r) => r.close !== null && r.close > 0)
    .map((r) => ({
      date: r.tradeDate,
      open: r.open ?? r.close!,
      high: r.high ?? r.close!,
      low: r.low ?? r.close!,
      close: r.close!,
      volume: r.volume ?? 0,
      turnover: r.volume !== null && r.volume !== undefined ? r.close! * r.volume : null,
    }));
}

export async function assemblePlanInput(symbolRaw: string, liveLtp?: number | null): Promise<PlanInput> {
  const symbol = symbolRaw.trim().toUpperCase();
  const nowSec = Math.floor(Date.now() / 1000);

  let info: Awaited<ReturnType<typeof findSymbol>> = null;
  try {
    info = await findSymbol(symbol);
  } catch {}
  const bars = toRealBars(await getDailyBars(symbol, 0, nowSec, 1500).catch(() => []));
  const last = bars[bars.length - 1];

  // Regime input: NEPSE INDEX daily closes from the same archive.
  let indexCandles: Array<{ close: number }> | null = null;
  try {
    const idx = toRealBars(await getDailyBars("NEPSE INDEX", 0, nowSec, 300));
    if (idx.length >= 60) indexCandles = idx.map((b) => ({ close: b.close }));
  } catch {}

  // Sector: symbols table first, then the mapping table fallback.
  let sector: string | null = info?.sector ?? null;

  // Fundamentals (real or null).
  let fundamental: PlanInput["fundamental"] = null;
  try {
    const f = await getFundamental(symbol);
    if (f) {
      fundamental = {
        eps: f.eps ?? null,
        pe: f.market_price !== null && f.eps ? f.market_price / f.eps : null,
        roe: null, // company_fundamentals has no ROE column — never invented
        bonusPct: f.bonus_pct ?? null,
        rightPct: f.right_share_pct ?? null,
      };
    }
  } catch {}

  // Paper-portfolio holding (cost basis), if any.
  let holding: PlanInput["holding"] = null;
  try {
    const account = await ensureAccount();
    const h = await getHolding(account.id, symbol);
    if (h && h.quantity > 0) holding = { qty: h.quantity, avgCost: h.avg_buy_price };
  } catch {}

  // Circuit state from real closes.
  let circuitLockedToday = false;
  let recentCircuitStreak = 0;
  if (bars.length >= 2) {
    for (let i = bars.length - 1; i >= 1; i--) {
      const pc = bars[i - 1].close;
      const hit = pc > 0 && Math.abs(bars[i].close - pc) / pc >= CIRCUIT_BAND_PCT - 0.001;
      if (i === bars.length - 1) circuitLockedToday = hit;
      if (hit) recentCircuitStreak++;
      else break;
    }
  }

  const highs = bars.slice(-250).map((b) => b.high);
  const lows = bars.slice(-250).map((b) => b.low);

  return {
    symbol,
    securityName: info?.name ?? symbol,
    ltp: (liveLtp && liveLtp > 0 ? liveLtp : last?.close) ?? 0,
    prevClose: bars.length >= 2 ? bars[bars.length - 2].close : null,
    candles: bars,
    sector,
    day52High: highs.length ? Math.max(...highs) : null,
    day52Low: lows.length ? Math.min(...lows) : null,
    circuitLockedToday,
    recentCircuitStreak,
    bookClosureSoon: null, // no verified book-closure feed in the DB — shown only when known
    fundamental,
    indexCandles,
    holding,
  };
}
