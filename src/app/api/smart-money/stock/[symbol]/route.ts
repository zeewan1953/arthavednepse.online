import { queryRows, listStockSymbols } from "@/lib/charting/store";
import { isOrdinaryShare } from "@/lib/instrument-filter";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function mfi(bars: any[], period = 14): number | null {
  if (bars.length < period + 1) return null;
  let pos = 0, neg = 0;
  for (let i = bars.length - period; i < bars.length; i++) {
    const tp = (bars[i].high + bars[i].low + bars[i].close) / 3;
    const ptp = (bars[i - 1].high + bars[i - 1].low + bars[i - 1].close) / 3;
    const raw = tp * bars[i].volume;
    if (tp > ptp) pos += raw; else if (tp < ptp) neg += raw;
  }
  const mr = neg > 0 ? pos / neg : pos > 0 ? 100 : 0;
  if (pos === 0 && neg === 0) return 50;
  if (pos > 0 && neg === 0) return 100;
  if (pos === 0 && neg > 0) return 0;
  return 100 - 100 / (1 + mr);
}
function obv(bars: any[]): number | null {
  if (bars.length < 2) return null;
  let v = 0;
  for (let i = 1; i < bars.length; i++) {
    if (bars[i].close > bars[i - 1].close) v += bars[i].volume;
    else if (bars[i].close < bars[i - 1].close) v -= bars[i].volume;
  }
  return v;
}
function adLine(bars: any[]): number | null {
  if (bars.length < 1) return null;
  let ad = 0;
  for (const b of bars) {
    const range = b.high - b.low;
    const mfm = range > 0 ? ((b.close - b.low) - (b.high - b.close)) / range : 0;
    ad += mfm * b.volume;
  }
  return ad;
}
function vwap(bars: any[]): number | null {
  let pv = 0, vv = 0;
  for (const b of bars) { const tp = (b.high + b.low + b.close) / 3; pv += tp * b.volume; vv += b.volume; }
  return vv > 0 ? pv / vv : null;
}
function relVol(bars: any[]): number | null {
  if (bars.length < 6) return null;
  const cur = bars[bars.length - 1].volume;
  const hist = bars.slice(0, -1).reduce((s, b) => s + b.volume, 0) / (bars.length - 1);
  return hist > 0 ? cur / hist : null;
}

export async function GET(_req: Request, ctx: { params: Promise<{ symbol: string }> }) {
  const { symbol } = await ctx.params;
  const sym = symbol.toUpperCase();
  try {
    const dRows = (await queryRows(`SELECT MAX(tradeDate) AS d FROM floorsheet_trades`, [])) as any[];
    const latestDate = dRows?.[0]?.d ? String(dRows[0].d) : null;

    // floorsheet agg for this symbol
    let fs: any = null;
    if (latestDate) {
      const r = (await queryRows(
        `SELECT SUM(CASE WHEN buyerMemberId IS NOT NULL THEN contractAmount ELSE 0 END) AS buyV,
                SUM(CASE WHEN sellerMemberId IS NOT NULL THEN contractAmount ELSE 0 END) AS sellV,
                SUM(CASE WHEN buyerMemberId IS NOT NULL THEN contractQuantity ELSE 0 END) AS buyQ,
                SUM(CASE WHEN sellerMemberId IS NOT NULL THEN contractQuantity ELSE 0 END) AS sellQ
         FROM floorsheet_trades WHERE tradeDate = ? AND stockSymbol = ?`,
        [latestDate, sym],
      )) as any[];
      fs = r?.[0] ?? null;
    }

    // top buyer/seller brokers
    let topBuyers: any[] = [];
    let topSellers: any[] = [];
    if (latestDate) {
      topBuyers = (await queryRows(
        `SELECT buyerMemberId AS broker, SUM(contractAmount) AS amt, SUM(contractQuantity) AS qty
         FROM floorsheet_trades WHERE tradeDate = ? AND stockSymbol = ? AND buyerMemberId IS NOT NULL
         GROUP BY buyerMemberId ORDER BY amt DESC LIMIT 5`,
        [latestDate, sym],
      )) as any[];
      topSellers = (await queryRows(
        `SELECT sellerMemberId AS broker, SUM(contractAmount) AS amt, SUM(contractQuantity) AS qty
         FROM floorsheet_trades WHERE tradeDate = ? AND stockSymbol = ? AND sellerMemberId IS NOT NULL
         GROUP BY sellerMemberId ORDER BY amt DESC LIMIT 5`,
        [latestDate, sym],
      )) as any[];
    }

    // OHLCV
    const maxO = (await queryRows(`SELECT MAX(trade_date) AS d FROM ohlcv_daily`, [])) as any[];
    const maxODate = maxO?.[0]?.d ? String(maxO[0].d) : null;
    const cutoff = maxODate ? new Date(Date.parse(maxODate + "T00:00:00Z") - 90 * 86400000).toISOString().slice(0, 10) : "";
    const ohlcvRows = maxODate
      ? ((await queryRows(
          `SELECT trade_date, open, high, low, close, volume FROM ohlcv_daily WHERE symbol = ? AND trade_date >= ? AND trade_date <= ? ORDER BY trade_date ASC`,
          [sym, cutoff, maxODate],
        )) as any[])
      : [];
    const bars = ohlcvRows.map((r) => ({
      tradeDate: String(r.trade_date),
      open: r.open == null ? null : Number(r.open),
      high: r.high == null ? null : Number(r.high),
      low: r.low == null ? null : Number(r.low),
      close: r.close == null ? null : Number(r.close),
      volume: r.volume == null ? null : Number(r.volume),
    })).filter((b) => b.high != null && b.low != null && b.close != null && b.volume != null);

    const buyV = fs ? Number(fs.buyV ?? 0) : 0;
    const sellV = fs ? Number(fs.sellV ?? 0) : 0;
    const buyQ = fs ? Number(fs.buyQ ?? 0) : 0;
    const sellQ = fs ? Number(fs.sellQ ?? 0) : 0;
    const total = buyV + sellV;
    const buyPct = total > 0 ? (buyV / total) * 100 : null;
    const sellPct = total > 0 ? (sellV / total) * 100 : null;

    const mfiV = mfi(bars);
    const obvV = obv(bars);
    const adV = adLine(bars);
    const vwapV = vwap(bars);
    const rvV = relVol(bars);
    const brokerNetBuy = buyV - sellV;

    let signal = "Unavailable";
    let confidence = 0;
    const hasFs = !!fs && total > 0;
    const hasInd = mfiV != null;
    if (hasFs || hasInd) {
      let score = 0;
      if (mfiV != null) {
        if (mfiV >= 70) score += 2; else if (mfiV >= 55) score += 1; else if (mfiV <= 30) score -= 2; else if (mfiV <= 45) score -= 1;
      }
      if (rvV != null && rvV > 1.2) score += 1;
      if (brokerNetBuy > 0) score += 1; else if (brokerNetBuy < 0) score -= 1;
      if (buyPct != null && buyPct > 55) score += 1; else if (sellPct != null && sellPct > 55) score -= 1;
      if (score >= 4) signal = "Strong Positive";
      else if (score >= 2) signal = "Positive";
      else if (score >= 1) signal = "Early Watch";
      else if (score <= -2) signal = "Negative";
      else signal = "Neutral";
      const dq = hasFs && hasInd ? "ok" : "partial";
      if (dq === "partial") signal = "Unavailable";
      confidence = Math.min(100, Math.max(0, 50 + score * 10 + (hasFs ? 10 : 0) + (hasInd ? 10 : 0)));
    }
    const dq = hasFs && hasInd ? "ok" : hasFs || hasInd ? "partial" : "unavailable";
    if (dq === "unavailable") { signal = "Unavailable"; confidence = 0; }

    return Response.json({
      s: "ok",
      symbol: sym,
      asOf: latestDate,
      indicators: {
        mfi: mfiV != null ? Number(mfiV.toFixed(2)) : null,
        obv: obvV != null ? Number(obvV.toFixed(0)) : null,
        ad: adV != null ? Number(adV.toFixed(0)) : null,
        vwap: vwapV != null ? Number(vwapV.toFixed(2)) : null,
        relVol: rvV != null ? Number(rvV.toFixed(2)) : null,
      },
      flow: {
        buyValue: Number(buyV.toFixed(2)),
        sellValue: Number(sellV.toFixed(2)),
        buyQty: buyQ,
        sellQty: sellQ,
        brokerNetBuy: Number(brokerNetBuy.toFixed(2)),
        buyPressure: buyPct != null ? Number(buyPct.toFixed(1)) : null,
        sellPressure: sellPct != null ? Number(sellPct.toFixed(1)) : null,
      },
      signal,
      confidence,
      dataQuality: dq,
      topBuyers: topBuyers.map((r) => ({ broker: String(r.broker), amount: Number(r.amt), qty: Number(r.qty) })),
      topSellers: topSellers.map((r) => ({ broker: String(r.broker), amount: Number(r.amt), qty: Number(r.qty) })),
      lastUpdated: latestDate,
    });
  } catch (e) {
    return Response.json({ s: "error", error: (e as Error)?.message ?? "Failed" }, { status: 502 });
  }
}