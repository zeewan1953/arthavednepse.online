import { queryRows } from "@/lib/charting/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Bar = { d: string; c: number };

function sma(vals: number[], n: number): number | null {
  if (vals.length < n) return null;
  const slice = vals.slice(vals.length - n);
  return slice.reduce((a, b) => a + b, 0) / slice.length;
}

export async function GET() {
  try {
    // NEPSE benchmark bars
    const benchRows = (await queryRows(
      `SELECT symbol, trade_date, close FROM ohlcv_daily WHERE symbol IN ('NEPSE','NEPSE INDEX') AND close IS NOT NULL ORDER BY trade_date ASC`,
      [],
    )) as any[];
    // group by symbol, pick the one with most bars / latest date
    const bySym = new Map<string, Bar[]>();
    for (const r of benchRows) {
      const s = String(r.symbol ?? "NEPSE");
      if (!bySym.has(s)) bySym.set(s, []);
      bySym.get(s)!.push({ d: String(r.trade_date), c: Number(r.close) });
    }
    let bench: Bar[] = [];
    for (const [, bars] of bySym) {
      if (!bars.length) continue;
      const lastD = bars[bars.length - 1].d;
      const benchD = bench.length ? bench[bench.length - 1].d : "";
      // Prefer the series that reaches the most recent trading day; only fall
      // back to bar count when the last dates are equal (otherwise an older,
      // longer series would win and make every sector "as of" a stale date).
      if (lastD > benchD) bench = bars;
      else if (lastD === benchD && bars.length > bench.length) bench = bars;
    }
    if (bench.length < 30) return Response.json({ s: "unavailable", message: "Benchmark bars insufficient" });

    // sector index symbols
    const symRows = (await queryRows(
      `SELECT symbol, name FROM symbols WHERE kind = 'sector_index' ORDER BY symbol`,
      [],
    )) as any[];

    const SMOOTH = 10;
    const TRAIL = 12; // weeks

    const sectors: any[] = [];
    for (const sr of symRows) {
      try {
      const secSym = String(sr.symbol);
      const secRows = (await queryRows(
        `SELECT trade_date, close FROM ohlcv_daily WHERE symbol = ? AND close IS NOT NULL ORDER BY trade_date ASC`,
        [secSym],
      )) as any[];
      const secBars: Bar[] = secRows.map((r) => ({ d: String(r.trade_date), c: Number(r.close) }));
      if (secBars.length < 30) continue;

      // align dates: only dates present in both
      const benchMap = new Map(bench.map((b) => [b.d, b.c]));
      const aligned: { d: string; sec: number; bench: number }[] = [];
      for (const sb of secBars) {
        const bc = benchMap.get(sb.d);
        if (bc != null) aligned.push({ d: sb.d, sec: sb.c, bench: bc });
      }
      if (aligned.length < 30) continue;

      // weekly sampling: take every 5th aligned bar
      const weekly: { d: string; sec: number; bench: number }[] = [];
      for (let i = 0; i < aligned.length; i += 5) weekly.push(aligned[i]);
      if (weekly[weekly.length - 1] !== aligned[aligned.length - 1]) weekly.push(aligned[aligned.length - 1]);
      if (weekly.length < SMOOTH + 2) continue;

      // RS ratio series (raw): sec/bench * 100 normalized to first = 100? Use raw ratio * 100
      const rawRS = weekly.map((w) => (w.sec / w.bench) * 100);
      // RS-Ratio = 100 * rawRS / SMA(rawRS, SMOOTH)
      const rsRatioSeries: number[] = [];
      for (let i = SMOOTH - 1; i < rawRS.length; i++) {
        const sm = sma(rawRS.slice(0, i + 1), SMOOTH);
        if (sm == null || sm === 0) { rsRatioSeries.push(100); continue; }
        rsRatioSeries.push((rawRS[i] / sm) * 100);
      }
      // RS-Momentum = 100 * RS-Ratio / SMA(RS-Ratio, SMOOTH)
      const rsMomSeries: number[] = [];
      for (let i = SMOOTH - 1; i < rsRatioSeries.length; i++) {
        const sm = sma(rsRatioSeries.slice(0, i + 1), SMOOTH);
        if (sm == null || sm === 0) { rsMomSeries.push(100); continue; }
        rsMomSeries.push((rsRatioSeries[i] / sm) * 100);
      }

      const lastRR = Number(rsRatioSeries[rsRatioSeries.length - 1]);
      const lastRM = Number(rsMomSeries[rsMomSeries.length - 1]);
      if (!isFinite(lastRR) || !isFinite(lastRM)) continue;
      const quadrant =
        lastRR >= 100 && lastRM >= 100 ? "Leading" :
        lastRR >= 100 && lastRM < 100 ? "Weakening" :
        lastRR < 100 && lastRM < 100 ? "Lagging" : "Improving";

      // trail: last TRAIL points
      const offset = rsRatioSeries.length - rsMomSeries.length;
      const trailLen = Math.min(TRAIL, rsMomSeries.length);
      const trail: { rr: number; rm: number; d: string }[] = [];
      const startIdx = rsMomSeries.length - trailLen;
      for (let i = 0; i < trailLen; i++) {
        const rrv = rsRatioSeries[startIdx + i + offset];
        const rmv = rsMomSeries[startIdx + i];
        if (rrv == null || rmv == null) continue;
        const wi = weekly[SMOOTH - 1 + startIdx + i + offset];
        trail.push({
          rr: Number(Number(rrv).toFixed(2)),
          rm: Number(Number(rmv).toFixed(2)),
          d: wi ? wi.d : "",
        });
      }

      sectors.push({
        symbol: secSym,
        name: String(sr.name ?? secSym),
        rsRatio: Number(lastRR.toFixed(2)),
        rsMomentum: Number(lastRM.toFixed(2)),
        quadrant,
        trail,
        asOf: aligned[aligned.length - 1].d,
      });
      } catch (secErr) {
        console.error("sector fail", sr?.symbol, (secErr as Error)?.message);
      }
    }

    // --- Money flow via price change (sector rotation signal) ---
    let sectorFlow: any[] = [];
    let topInflow: any[] = [];
    let topOutflow: any[] = [];
    try {
      // latest 2 distinct dates per symbol to compute % change
      const symRows = (await queryRows(
        `SELECT symbol, name, sector FROM symbols WHERE kind='stock'`,
        [],
      )) as any[];
      const symMap = new Map(symRows.map((r) => [String(r.symbol), r]));
      const dateRows = (await queryRows(
        `SELECT DISTINCT trade_date FROM ohlcv_daily ORDER BY trade_date DESC LIMIT 2`,
        [],
      )) as any[];
      const d0 = dateRows[0] ? String(dateRows[0].trade_date) : null;
      const d1 = dateRows[1] ? String(dateRows[1].trade_date) : null;
      const barRows = d0 && d1 ? (await queryRows(
        `SELECT symbol, trade_date, close FROM ohlcv_daily WHERE trade_date IN (?,?) AND close IS NOT NULL`,
        [d0, d1],
      )) as any[] : [];
      const bySym = new Map<string, { d0?: number; d1?: number }>();
      for (const r of barRows) {
        const s = String(r.symbol);
        const c = Number(r.close);
        const e = bySym.get(s) ?? {};
        if (String(r.trade_date) === d0) e.d0 = c; else e.d1 = c;
        bySym.set(s, e);
      }
      const stockChanges: { symbol: string; name: string; sector: string; pct: number; close: number }[] = [];
      for (const sr of symRows) {
        const e = bySym.get(String(sr.symbol));
        if (!e || e.d0 == null || e.d1 == null || !e.d0 || !e.d1) continue;
        const pct = ((e.d0 - e.d1) / e.d1) * 100;
        stockChanges.push({ symbol: String(sr.symbol), name: String(sr.name), sector: String(sr.sector ?? "Others"), pct, close: e.d0 });
      }
      // per sector avg % change
      const secAgg = new Map<string, { sector: string; sum: number; n: number }>();
      for (const sc of stockChanges) {
        const cur = secAgg.get(sc.sector) ?? { sector: sc.sector, sum: 0, n: 0 };
        cur.sum += sc.pct; cur.n += 1;
        secAgg.set(sc.sector, cur);
      }
      sectorFlow = [...secAgg.values()]
        .map((s) => ({ sector: s.sector, netQty: Number((s.sum / Math.max(s.n, 1)).toFixed(2)), buyQty: s.n, sellQty: 0 }))
        .sort((a, b) => b.netQty - a.netQty);
      topInflow = stockChanges.filter((s) => s.pct > 0).sort((a, b) => b.pct - a.pct).slice(0, 7).map((s) => ({ symbol: s.symbol, name: s.name, sector: s.sector, netQty: Number(s.pct.toFixed(2)), buyQty: s.close, sellQty: 0 }));
      topOutflow = stockChanges.filter((s) => s.pct < 0).sort((a, b) => a.pct - b.pct).slice(0, 7).map((s) => ({ symbol: s.symbol, name: s.name, sector: s.sector, netQty: Number(s.pct.toFixed(2)), buyQty: s.close, sellQty: 0 }));
    } catch (e) {
      console.error("sector flow fail", (e as Error)?.message);
    }

    const counts = { Leading: 0, Weakening: 0, Lagging: 0, Improving: 0 };
    for (const s of sectors) counts[s.quadrant as keyof typeof counts]++;

    return Response.json({
      s: "ok",
      benchmark: "NEPSE",
      asOf: bench[bench.length - 1].d,
      sectors: sectors.sort((a, b) => b.rsRatio - a.rsRatio),
      counts,
      sectorFlow,
      topInflow,
      topOutflow,
      flowDates: null,
      method: "RS-Ratio = 100 * (sector/benchmark) / SMA(sector/benchmark, 10); RS-Momentum = 100 * RS-Ratio / SMA(RS-Ratio, 10); weekly sampling every 5 trading days.",
    });
  } catch (e) {
    return Response.json({ s: "error", error: (e as Error)?.message ?? "Failed" }, { status: 502 });
  }
}