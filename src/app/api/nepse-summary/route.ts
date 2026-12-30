import { NextResponse } from "next/server";
import { fetchMeroLaganiSummary, calcMeroPercent } from "@/lib/merolagani";
import { getLiveSyncStatus } from "@/lib/live-sync";
import { getNepse, safeNepseCall, cached, getDailyTradeStats } from "@/lib/nepse";
import { getIndexDaily, getAllStocks } from "@/lib/db";
import { getDailyBars } from "@/lib/charting/store";
import { buildHistory } from "@/lib/charting/udf";
import { rsi as chartRsi, macd as chartMacd, atr as chartAtr } from "@/lib/charting/indicators";
import type { Bar as ChartBar } from "@/lib/charting/indicators";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Make a payload safe for NextResponse.json().
 * SQLite drivers (libsql/better-sqlite3 in bigint mode) can hand back BigInt or
 * non-finite numbers, which makes Next's serializer throw
 * "Value is not JSON serializable".
 */
function jsonSafe<T>(value: T): T {
  const json = JSON.stringify(value, (_key, v) => {
    if (typeof v === "bigint") return Number(v);
    if (typeof v === "number" && !Number.isFinite(v)) return null;
    if (v instanceof Date) return v.toISOString();
    return v;
  });
  // JSON.stringify(undefined) returns undefined (not a string) — never feed
  // that to JSON.parse.
  return (json === undefined ? undefined : JSON.parse(json)) as T;
}

type LiveStock = {
  symbol: string;
  percentageChange: number;
  totalTradeValue: number;
  totalTradeQuantity: number;
};

type IndexInfo = {
  currentValue: number;
  previousClose: number;
  change: number;
  changePct: number;
  dayHigh: number;
  dayLow: number;
  week52High: number;
  week52Low: number;
};

type Pivot = { p: number; s1: number; s2: number; r1: number; r2: number };
type Macd = { macd: number; signal: number; histogram: number };

type Summary = {
  generatedAt: number;
  nepseIndex: number;
  change: number;
  changePct: number;
  previousClose: number;
  dayHigh: number;
  dayLow: number;
  week52High: number;
  week52Low: number;
  marketStatus: "uptrend" | "downtrend" | "consolidation" | "volatile";
  trend: "Bullish" | "Bearish" | "Neutral";
  rsi: number | null;
  macd: Macd | null;
  atr: number | null;
  pivot: Pivot | null;
  sparkline: number[];
  confidence: number;
  points: string[];
  accumulation: string[];
  distribution: string[];
  recommendation: string;
  sentiment: string;
  upCount: number;
  downCount: number;
  flatCount: number;
  totalVolume: number;
  totalValue: number;
  totalTransactions: number;
  totalScripsTraded: number;
  totalMarketCap: number;
  totalFloatMarketCap: number;
  fearGreed: number | null;
  fearGreedLabel: string;
  rsiStatus: string | null;
  macdSignal: "Bullish" | "Bearish" | null;
  macdStrength: string | null;
  breadthStrength: string | null;
  momentum: string | null;
  momentumDirection: "Bullish" | "Bearish" | "Mixed" | null;
  syncOk: boolean;
  syncedAt: number | null;
  source: string;
};

const round2 = (n: number) => Math.round(n * 100) / 100;

async function fetchLive(): Promise<LiveStock[]> {
  // Prefer the checked live board from the app database (updated by the shared
  // live sync / market gateway pipeline) so the HUD tracks the same data as the
  // rest of the dashboard instead of fetching MeroLagani on its own.
  try {
    const dbStocks = await getAllStocks();
    if (dbStocks.length > 50) {
      return dbStocks.map((s) => ({
        symbol: s.symbol,
        percentageChange: s.percentageChange ?? 0,
        totalTradeValue: s.totalTradeQuantity * s.lastTradedPrice,
        totalTradeQuantity: s.totalTradeQuantity,
      }));
    }
  } catch {
    // fall through to MeroLagani
  }
  try {
    const mero = await fetchMeroLaganiSummary();
    if (mero?.stock?.detail?.length) {
      return mero.stock.detail.map((s) => ({
        symbol: s.s,
        percentageChange: calcMeroPercent(s),
        totalTradeValue: s.lp * s.q,
        totalTradeQuantity: s.q,
      }));
    }
  } catch {
    // fall through to the NEPSE feeds
  }
  const stats = await getDailyTradeStats().catch(() => []);
  return stats.map((s) => ({
    symbol: s.symbol,
    percentageChange: s.percentageChange ?? 0,
    totalTradeValue: (s.totalTradeQuantity ?? 0) * (s.lastTradedPrice ?? s.closePrice ?? 0),
    totalTradeQuantity: s.totalTradeQuantity ?? 0,
  }));
}

async function fetchIndex(): Promise<IndexInfo | null> {
  // 1) NEPSE's own feed is the authoritative value. The live-sync copy is
  // second choice: when its ShareHub candle fallback runs it can lag a
  // session behind, and an older close must never replace a newer one.
  try {
    const raw = await cached("nepse-index-direct", 8_000, () =>
      safeNepseCall(() => getNepse().getNepseIndex(), "NEPSE Index"),
    );
    const list = (Array.isArray(raw) ? raw : [raw]) as Array<Record<string, any>>;
    const idx = list.find((i) => i.index === "NEPSE Index");
    const current = Number(idx?.currentValue ?? idx?.close ?? 0);
    if (current > 0) {
      let change = Number(idx?.change ?? 0);
      let prevClose = Number(idx?.previousClose ?? 0);
      if (!Number.isFinite(prevClose) || prevClose <= 0 || Math.abs(prevClose - current) < 0.01) {
        prevClose = Number.isFinite(change) && change !== 0 ? current - change : current;
      }
      if (!Number.isFinite(change) || change === 0) change = current - prevClose;
      return {
        currentValue: current,
        previousClose: prevClose,
        change: round2(change),
        changePct: prevClose ? round2((change / prevClose) * 100) : 0,
        dayHigh: Number(idx?.high ?? 0) || current,
        dayLow: Number(idx?.low ?? 0) || current,
        week52High: Number(idx?.fiftyTwoWeekHigh ?? 0),
        week52Low: Number(idx?.fiftyTwoWeekLow ?? 0),
      };
    }
  } catch { /* try the live-sync copy next */ }

  // Prefer the shared live-sync state, which is refreshed every 5s (NEPSE
  // direct API when available, ShareHub 1-min candles otherwise). This keeps
  // the HUD on the same fresh value as the rest of the pipeline instead of
  // waiting on the slow NEPSE direct API or stale DB rows.
  try {
    const sync = getLiveSyncStatus();
    const fresh = sync.lastSuccessAt && Date.now() - sync.lastSuccessAt < 30_000 && sync.lastIndex && sync.lastIndex.current > 0;
    if (fresh && sync.lastIndex) {
      const li = sync.lastIndex;
      const change = li.change || (li.current - li.prevClose);
      const prevClose = li.prevClose > 0 ? li.prevClose : li.current - change;
      return {
        currentValue: li.current,
        previousClose: prevClose,
        change: round2(change),
        changePct: prevClose ? round2((change / prevClose) * 100) : li.changePct,
        dayHigh: li.high || li.current,
        dayLow: li.low || li.current,
        week52High: 0,
        week52Low: 0,
      };
    }
  } catch { /* fall through */ }
  try {
    const raw = await cached("nepse-index", 10_000, () =>
      safeNepseCall(() => getNepse().getNepseIndex(), "NEPSE Index"),
    );
    const list = (Array.isArray(raw) ? raw : [raw]) as Array<Record<string, any>>;
    const idx = list.find((i) => i.index === "NEPSE Index");
    if (idx) {
      const current = Number(idx.currentValue ?? idx.close ?? 0);
      if (current) {
        let rawPrev = Number(idx.previousClose ?? 0);
        let change = Number(idx.change ?? 0);
        // Some NEPSE responses return previousClose = current (or 0) while
        // still giving a real change. Rebuild prev from current - change so
        // the day-change % is accurate.
        if (!Number.isFinite(rawPrev) || rawPrev <= 0 || Math.abs(rawPrev - current) < 0.01) {
          if (Number.isFinite(change) && change !== 0) rawPrev = current - change;
          else rawPrev = current;
        }
        if (!Number.isFinite(change) || change === 0) change = current - rawPrev;
        const previousClose = rawPrev;
        return {
          currentValue: current,
          previousClose,
          change: round2(change),
          changePct: previousClose ? round2((change / previousClose) * 100) : 0,
          dayHigh: Number(idx.high ?? 0),
          dayLow: Number(idx.low ?? 0),
          week52High: Number(idx.fiftyTwoWeekHigh ?? 0),
          week52Low: Number(idx.fiftyTwoWeekLow ?? 0),
        };
      }
    }
  } catch {
    // fall through to saved DB rows
  }
  /* Fallback (real saved data only): last index_daily rows in DB. */
  try {
    const rows = await getIndexDaily("NEPSE Index", 260).catch(() => []);
    if (rows.length >= 2) {
      const last = rows[rows.length - 1];
      const prev = rows[rows.length - 2];
      let change = Number(last.change) || round2(last.close - prev.close);
      let prevClose = Number(prev.close);
      // Guard against a stored prev row equal to the latest close while a
      // real change value exists: rebuild prev = close - change.
      if (!Number.isFinite(prevClose) || prevClose <= 0 || (Math.abs(prevClose - last.close) < 0.01 && change !== 0)) {
        prevClose = last.close - change;
      }
      if (!change) change = last.close - prevClose;
      return {
        currentValue: last.close,
        previousClose: prevClose,
        change: round2(change),
        changePct: prevClose ? round2((change / prevClose) * 100) : 0,
        dayHigh: last.high || last.close,
        dayLow: last.low || last.close,
        week52High: Math.max(...rows.map((r) => r.high || r.close)),
        week52Low: Math.min(...rows.map((r) => r.low || r.close)),
      };
    }
  } catch {
    // no DB rows either
  }
  return null;
}

type Point = [number, number];

async function fetchHistory(): Promise<Point[]> {
  try {
    const raw = await cached("index-history", 300_000, () =>
      safeNepseCall(() => getNepse().getNepseIndexDailyGraph(), "NEPSE Index history"),
    );
    if (!Array.isArray(raw)) return [];
    const out: Point[] = [];
    for (const p of raw) {
      if (!Array.isArray(p) || p.length < 2) continue;
      const t = Number(p[0]);
      const v = Number(p[1]);
      if (!Number.isFinite(t) || !Number.isFinite(v) || v <= 0) continue;
      out.push([t < 1e12 ? t * 1000 : t, v]);
    }
    return out.slice(-60);
  } catch {
    return [];
  }
}

function wilderRSI(closes: number[], period = 14): number | null {
  if (closes.length < period + 1) return null;
  let gain = 0;
  let loss = 0;
  for (let i = 1; i <= period; i++) {
    const d = closes[i] - closes[i - 1];
    if (d > 0) gain += d;
    else loss -= d;
  }
  let avgGain = gain / period;
  let avgLoss = loss / period;
  for (let i = period + 1; i < closes.length; i++) {
    const d = closes[i] - closes[i - 1];
    avgGain = (avgGain * (period - 1) + Math.max(d, 0)) / period;
    avgLoss = (avgLoss * (period - 1) + Math.max(-d, 0)) / period;
  }
  if (avgLoss === 0) return avgGain > 0 ? 100 : 50;
  const rs = avgGain / avgLoss;
  return round2(100 - 100 / (1 + rs));
}

function ema(values: number[], period: number): number[] {
  if (!values.length) return [];
  const k = 2 / (period + 1);
  const out = [values[0]];
  for (let i = 1; i < values.length; i++) out.push(values[i] * k + out[i - 1] * (1 - k));
  return out;
}

function calcMacd(closes: number[]): Macd | null {
  if (closes.length < 35) return null;
  const fast = ema(closes, 12);
  const slow = ema(closes, 26);
  const line = closes.map((_, i) => fast[i] - slow[i]);
  const signal = ema(line, 9);
  const macd = round2(line[line.length - 1]);
  const sig = round2(signal[signal.length - 1]);
  return { macd, signal: sig, histogram: round2(macd - sig) };
}

function changePctLast(closes: number[]): number {
  if (closes.length < 2) return 0;
  const last = closes[closes.length - 1];
  const prev = closes[closes.length - 2];
  return prev ? ((last - prev) / prev) * 100 : 0;
}

function calcPivot(idx: IndexInfo): Pivot | null {
  const { dayHigh, dayLow, currentValue, previousClose } = idx;
  // No usable range (flat session) -> do not invent levels.
  if (!dayHigh || !dayLow || dayHigh === dayLow) return null;
  const close = currentValue || previousClose;
  const p = (dayHigh + dayLow + close) / 3;
  const range = dayHigh - dayLow;
  return {
    p: Math.round(p * 100) / 100,
    s1: Math.round((2 * p - dayHigh) * 100) / 100,
    s2: Math.round((p - range) * 100) / 100,
    r1: Math.round((2 * p - dayLow) * 100) / 100,
    r2: Math.round((p + range) * 100) / 100,
  };
}

const EMPTY_INDEX: IndexInfo = {
  currentValue: 0, previousClose: 0, change: 0, changePct: 0,
  dayHigh: 0, dayLow: 0, week52High: 0, week52Low: 0,
};

async function analyze(stocks: LiveStock[], idx: IndexInfo | null, history: Point[], atrBars: ChartBar[] = []): Promise<Summary> {
  // Overall stats (transactions, scrips, market cap) from MeroLagani.
  let totalTransactions = 0;
  let totalScripsTraded = 0;
  let totalMarketCap = 0;
  let totalFloatMarketCap = 0;
  let marketTurnover: number | null = null;
  let marketVolume: number | null = null;
  try {
    const mero = await fetchMeroLaganiSummary();
    if (mero?.overall) {
      totalTransactions = parseInt(mero.overall.tn) || 0;
      totalScripsTraded = parseInt(mero.overall.st) || 0;
      totalMarketCap = parseFloat(mero.overall.mc.replace(/,/g, "")) || 0;
      totalFloatMarketCap = parseFloat(mero.overall.fc.replace(/,/g, "")) || 0;
      const t = parseFloat(String(mero.overall.t).replace(/,/g, ""));
      const q = parseFloat(String(mero.overall.q).replace(/,/g, ""));
      if (Number.isFinite(t) && t > 0) marketTurnover = t;
      if (Number.isFinite(q) && q > 0) marketVolume = q;
    }
  } catch {
    // optional
  }

  const info = idx ?? EMPTY_INDEX;
  const up = stocks.filter((s) => s.percentageChange > 0).length;
  const down = stocks.filter((s) => s.percentageChange < 0).length;
  const flat = stocks.length - up - down;
  const upRatio = stocks.length ? up / stocks.length : 0;
  const downRatio = stocks.length ? down / stocks.length : 0;

  // Exact market totals come from MeroLagani's overall block; sums are the fallback.
  const totalValue = marketTurnover ?? stocks.reduce((sum, s) => sum + s.totalTradeValue, 0);
  const totalVolume = marketVolume ?? stocks.reduce((sum, s) => sum + s.totalTradeQuantity, 0);

  const closes = history.map(([, v]) => v);
  /* Same bars, same functions, same timeframe as the chart pane.
     closes come from the UDF daily series above (ADJ default). */
  const chartBars: ChartBar[] = history.map(([ts, v], i) => ({
    t: Math.floor(ts / 1000),
    o: v, h: v, l: v, c: v, v: 0,
  }));
  void chartBars;
  const spanDays = history.length > 1 ? (history[history.length - 1][0] - history[0][0]) / 86_400_000 : 0;
  // RSI and MACD need several sessions of history; intraday points alone are not enough.
  const hasDailyHistory = spanDays >= 5 && closes.length >= 15;
  const rsiPts = hasDailyHistory ? chartRsi(chartBars, 14) : [];
  const rsi = rsiPts.length ? rsiPts[rsiPts.length - 1].value : null;
  const macdPts = spanDays >= 10 && closes.length >= 35 ? chartMacd(chartBars, 12, 26, 9) : null;
  const macd: Macd | null = macdPts && macdPts.macd.length ? {
    macd: macdPts.macd[macdPts.macd.length - 1].value,
    signal: macdPts.signal[macdPts.signal.length - 1]?.value ?? 0,
    histogram: macdPts.hist[macdPts.hist.length - 1]?.value ?? 0,
  } : null;
  // ATR needs real high/low bars (daily index bars built above).
  const atrPts = atrBars.length >= 15 ? chartAtr(atrBars, 14) : [];
  const atr = atrPts.length ? round2(atrPts[atrPts.length - 1].value) : null;
  const pivot = idx ? calcPivot(idx) : null;
  const sparkline = closes.slice(-30);

  // Market state from real index move + breadth.
  const move = info.changePct;
  let marketStatus: Summary["marketStatus"] = "consolidation";
  if (Math.abs(move) >= 0.75) marketStatus = move > 0 ? "uptrend" : "downtrend";
  else if (upRatio > 0.6 || downRatio > 0.6) marketStatus = move >= 0 ? "uptrend" : "downtrend";
  else if (Math.abs(move) >= 0.4) marketStatus = "volatile";

  // Direction signals that we can actually measure. Unknown values are skipped.
  const signals: boolean[] = [
    move >= 0,
    upRatio >= 0.5,
    rsi === null ? null : rsi >= 50,
    macd === null ? null : macd.histogram >= 0,
  ].filter((v): v is boolean => v !== null);

  const score = signals.reduce((acc, s) => acc + (s ? 1 : -1), 0);
  const maxScore = Math.max(1, signals.length);
  // Confidence grows with both the number of signals and their agreement.
  const confidence = Math.round(35 + (maxScore / 4) * 20 + (Math.abs(score) / maxScore) * 20);

  // Full BUY/SELL needs at least three independent signals pointing one way.
  const aligned = score === maxScore && maxScore >= 3;
  const recommendation = aligned
    ? "BUY (किन्ने)"
    : score >= 2
      ? "LEAN BUY (हल्का किन्ने)"
      : score === -maxScore && maxScore >= 3
        ? "SELL (बेच्ने)"
        : score <= -2
          ? "LEAN SELL (हल्का बेच्ने)"
          : "HOLD (पर्खने)";

  const sentiment =
    upRatio >= 0.6 ? "Bullish" : upRatio >= 0.52 ? "Positive" : downRatio >= 0.6 ? "Bearish" : downRatio >= 0.52 ? "Negative" : "Neutral";

  const trend: Summary["trend"] = score >= 2 ? "Bullish" : score <= -2 ? "Bearish" : "Neutral";

  const statusNe =
    marketStatus === "uptrend" ? "बजार बढ्दो क्रममा" : marketStatus === "downtrend" ? "बजार घट्दो क्रममा" : marketStatus === "volatile" ? "बजार अस्थिर" : "बजार स्थिर (Consolidation)";

  const points: string[] = [];
  points.push(`${statusNe} · ${up} up / ${down} down / ${flat} flat`);
  if (rsi !== null) points.push(`RSI (14): ${rsi} · ${rsi >= 70 ? "Overbought" : rsi <= 30 ? "Oversold" : "Neutral"}`);
  if (macd) points.push(`MACD: ${macd.histogram >= 0 ? "Bullish" : "Bearish"} (hist ${macd.histogram >= 0 ? "+" : ""}${macd.histogram})`);
  if (pivot) points.push(`दैनिक स्तर: S1 ${pivot.s1} · P ${pivot.p} · R1 ${pivot.r1}`);

  // Heaviest volume with little price movement = accumulation candidates.
  const avgValue = stocks.length ? totalValue / stocks.length : 0;
  const accumulation = stocks
    .filter((s) => s.totalTradeValue > avgValue * 2 && Math.abs(s.percentageChange) < 2)
    .sort((a, b) => b.totalTradeValue - a.totalTradeValue)
    .slice(0, 4)
    .map((s) => s.symbol);
  const distribution = stocks
    .filter((s) => s.totalTradeValue > avgValue * 2 && s.percentageChange <= -2)
    .sort((a, b) => b.totalTradeValue - a.totalTradeValue)
    .slice(0, 4)
    .map((s) => s.symbol);

  /* Fear & Greed (0-100) from measured inputs only: index move vs its
     recent volatility, market breadth, RSI trend and MACD direction.
     No input => null, never a number made up. */
  let fearGreed: number | null = null;
  {
    const parts: number[] = [];
    if (info.currentValue > 0) {
      const rets: number[] = [];
      for (let i = 1; i < closes.length; i++) rets.push(((closes[i] - closes[i - 1]) / closes[i - 1]) * 100);
      const recent = rets.slice(-20);
      if (recent.length >= 5) {
        const mean = recent.reduce((a, b) => a + b, 0) / recent.length;
        const sd = Math.sqrt(recent.reduce((a, b) => a + (b - mean) * (b - mean), 0) / recent.length) || 1;
        const z = Math.max(-2, Math.min(2, (changePctLast(closes) - mean) / sd));
        parts.push(50 + z * 20);
      }
    }
    if (stocks.length) parts.push(upRatio * 100);
    if (rsi !== null) parts.push(rsi);
    if (macd) parts.push(macd.histogram >= 0 ? 62 : 38);
    if (parts.length >= 2) fearGreed = Math.round(Math.max(0, Math.min(100, parts.reduce((a, b) => a + b, 0) / parts.length)));
  }
  const fearGreedLabel =
    fearGreed === null ? "—" : fearGreed <= 24 ? "Extreme Fear" : fearGreed <= 44 ? "Fear" : fearGreed <= 55 ? "Neutral" : fearGreed <= 74 ? "Greed" : "Extreme Greed";

  /* Momentum & aggressiveness from measured inputs only. */
  const rsiStatus = rsi === null ? null
    : rsi < 30 ? "Oversold"
    : rsi < 40 ? "Weak Momentum"
    : rsi < 50 ? "Neutral to Weak"
    : rsi < 60 ? "Positive Momentum"
    : rsi < 70 ? "Strong Momentum"
    : "Overbought";
  const macdSignal: Summary["macdSignal"] = macd ? (macd.histogram >= 0 ? "Bullish" : "Bearish") : null;
  const macdStrength = macd ? (Math.abs(macd.histogram) >= 5 ? "Strong" : Math.abs(macd.histogram) >= 1 ? "Moderate" : "Weak") : null;
  const totalBreadth = up + down + flat;
  const advRatio = totalBreadth ? up / totalBreadth : 0;
  const decRatio = totalBreadth ? down / totalBreadth : 0;
  const breadthStrength = !stocks.length ? null
    : advRatio >= 0.65 ? "Very Strong"
    : advRatio >= 0.55 ? "Strong"
    : advRatio >= 0.45 ? "Moderate"
    : advRatio >= 0.35 ? "Weak"
    : "Very Weak";
  // Direction votes, only from data we actually have.
  const votes: Array<"Bullish" | "Bearish"> = [];
  if (stocks.length) votes.push(advRatio > decRatio ? "Bullish" : advRatio < decRatio ? "Bearish" : "Bullish");
  if (rsi !== null) votes.push(rsi >= 50 ? "Bullish" : "Bearish");
  if (macd) votes.push(macd.histogram >= 0 ? "Bullish" : "Bearish");
  const bullVotes = votes.filter((v) => v === "Bullish").length;
  const bearVotes = votes.filter((v) => v === "Bearish").length;
  const momentumDirection: Summary["momentumDirection"] = !votes.length ? null
    : bullVotes === votes.length ? "Bullish"
    : bearVotes === votes.length ? "Bearish"
    : "Mixed";
  // Aggressiveness 0-100, then map to the five labels. Missing inputs are skipped.
  let momentum: string | null = null;
  if (votes.length) {
    const partsM: number[] = [];
    if (stocks.length) partsM.push(advRatio * 100);
    if (rsi !== null) partsM.push(rsi);
    if (macd) partsM.push(macd.histogram >= 0 ? 65 : 35);
    if (fearGreed !== null) partsM.push(fearGreed);
    if (info.currentValue > 0) partsM.push(Math.max(0, Math.min(100, 50 + info.changePct * 20)));
    if (totalVolume > 0) partsM.push(50);
    const m = partsM.length ? partsM.reduce((a, b) => a + b, 0) / partsM.length : 50;
    momentum = m >= 75 ? "Very Strong" : m >= 60 ? "Strong" : m >= 45 ? "Moderate" : m >= 30 ? "Weak" : "Very Weak";
  }
  const syncedAt = history.length ? history[history.length - 1][0] : null;
  const syncOk = rsi !== null && macd !== null;

  return {
    generatedAt: Date.now(),
    nepseIndex: info.currentValue,
    change: info.change,
    changePct: info.changePct,
    previousClose: info.previousClose,
    dayHigh: info.dayHigh,
    dayLow: info.dayLow,
    week52High: info.week52High,
    week52Low: info.week52Low,
    marketStatus,
    trend,
    rsi,
    macd,
    atr,
    pivot,
    sparkline,
    confidence,
    points,
    accumulation,
    distribution,
    recommendation,
    sentiment,
    upCount: up,
    downCount: down,
    flatCount: flat,
    totalVolume,
    totalValue,
    totalTransactions,
    totalScripsTraded,
    totalMarketCap,
    totalFloatMarketCap,
    fearGreed,
    fearGreedLabel,
    rsiStatus,
    macdSignal,
    macdStrength,
    breadthStrength,
    momentum,
    momentumDirection,
    syncOk,
    syncedAt,
    source: "UDF daily 1D (ADJ) · same bars as chart",
  };
}

export async function GET() {
  try {
    const summary = await cached("nepse-summary", 10_000, async () => {
      // History for RSI/MACD/Fear&Greed: real daily NEPSE candles from DB
      // first (ohlcv_daily via UDF has years). index_daily is thin (3 days),
      // so prefer the UDF daily series when it has enough bars.
      let history: Point[] = [];
      let atrBars: ChartBar[] = [];
      try {
        // Use the same builder the chart uses (no HTTP self-fetch, which breaks
        // on serverless). Full daily series (ADJ) so the dashboard RSI/MACD/ATR
        // match the chart's indicator values.
        const payload: any = await buildHistory("NEPSE INDEX", "1D", 0, 0, 4000, "adj");
        if (payload?.s === "ok" && Array.isArray(payload.c) && payload.c.length >= 35) {
          history = payload.c.map((v: number, i: number) => [(payload.t?.[i] ?? i) * 1000, v] as Point);
          if (Array.isArray(payload.o) && Array.isArray(payload.h) && Array.isArray(payload.l)) {
            atrBars = payload.t.map((t: number, i: number) => ({
              t: Number(t), o: Number(payload.o[i]), h: Number(payload.h[i]), l: Number(payload.l[i]), c: Number(payload.c[i]), v: 0,
            })).filter((b: ChartBar) => [b.o, b.h, b.l, b.c].every((n) => Number.isFinite(n) && n > 0));
          }
        }
      } catch { /* fall through */ }
      if (history.length < 2) {
        // DB fallback: stored NEPSE INDEX daily bars (same real series the
        // chart reads). Keeps RSI/MACD alive when the self-fetch times out
        // or returns a short series.
        try {
          const rows = await getDailyBars("NEPSE INDEX", 0, 0, 4000);
          if (rows.length >= 35) {
            const valid = rows.filter((r) => {
            const o = Number(r.open), h = Number(r.high), l = Number(r.low), c = Number(r.close);
            return r.close != null && Number.isFinite(c) && c > 0 &&
              Number.isFinite(o) && o > 0 && Number.isFinite(h) && h > 0 && Number.isFinite(l) && l > 0 &&
              h >= Math.max(o, c) && l <= Math.min(o, c) && h >= l;
          });
            history = valid.map((r) => [Date.parse(`${r.tradeDate}T15:00:00+05:45`), Number(r.close)] as Point);
            atrBars = valid.map((r) => {
              const c = Number(r.close);
              return {
                t: Math.floor(Date.parse(`${r.tradeDate}T00:00:00Z`) / 1000),
                o: Number(r.open ?? c), h: Number(r.high ?? c), l: Number(r.low ?? c), c, v: 0,
              };
            });
          }
        } catch { /* fall through */ }
      }
      if (history.length < 2) {
        const dbHistory = await getIndexDaily("NEPSE Index", 2000).catch(() => []);
        history = dbHistory.map((r) => [Date.parse(`${r.tradeDate}T15:00:00+05:45`), r.close]);
      }
      if (history.length < 2) history = await fetchHistory();
      const [stocks, idx] = await Promise.all([fetchLive(), fetchIndex()]);
      return analyze(stocks, idx, history, atrBars);
    });
    // Session date of the shown index value: the HUD prints it, so a closed
    // market reads "close of 2026-12-22" instead of looking like live data.
    try {
      const rows = await getIndexDaily("NEPSE Index", 1);
      const lastRow = rows[rows.length - 1];
      if (lastRow?.tradeDate) (summary as Record<string, unknown>).sessionDate = lastRow.tradeDate;
    } catch { /* the HUD simply omits the date */ }
    // Public market data: let Vercel's edge serve it to every user for a few
    // seconds. This is not personalized, so shared caching is safe and stops
    // each tab from recomputing the same summary.
    return NextResponse.json(jsonSafe(summary), {
      headers: { "Cache-Control": "public, s-maxage=10, stale-while-revalidate=30" },
    });
  } catch (err) {
    console.error("NEPSE Summary Error:", err);
    return NextResponse.json({ error: "Analysis failed" }, { status: 500 });
  }
}
