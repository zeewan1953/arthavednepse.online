"use client";
import { use, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  sma, ema, rsi, macd, adx, atr, stochastic, cci, obv, mfi, cmf,
  roc, historicalVolatility, volumeOscillator, type Bar,
} from "@/lib/charting/indicators";

type RangeKey = "1D" | "3D" | "1W" | "1M";
const RANGES: RangeKey[] = ["1D", "3D", "1W", "1M"];
const BLUE = "#216BD0", NAVY = "#12345A", GREEN = "#19A77B", RED = "#E56B7C", PURPLE = "#8055C7", ORANGE = "#D18B20", MUTED = "#7188A3", BORDER = "#DCE9F7", PANEL = "#FFFFFF", SOFT = "#E7F1FF";

const n = (v: any, d = 2) => (typeof v === "number" && Number.isFinite(v) ? v.toFixed(d) : "—");
const num = (v: any) => (typeof v === "number" && Number.isFinite(v) ? v.toLocaleString("en-IN") : "—");
const last = (arr: any[]) => (arr?.length ? arr[arr.length - 1]?.value : null);
const colorFor = (s: string) => s === "Bullish" ? GREEN : s === "Bearish" ? RED : s === "Neutral" ? BLUE : MUTED;

function Badge({ text, tone }: { text: string; tone: string }) {
  return <span className="rounded-full px-2 py-0.5 text-[10px] font-bold" style={{ background: tone + "20", color: tone }}>{text}</span>;
}
function ScoreBar({ score, tone, label }: { score: number | null; tone: string; label?: string }) {
  return (
    <div>
      {label && <div className="flex justify-between text-[10px] font-semibold" style={{ color: MUTED }}><span>{label}</span><span>{score == null ? "N/A" : Math.round(score)}/100</span></div>}
      <div className="mt-1 h-2 w-full overflow-hidden rounded-full" style={{ background: "#E7ECF2" }}>
        <div className="h-full rounded-full transition-all" style={{ width: `${score ?? 0}%`, background: tone }} />
      </div>
    </div>
  );
}
function Metric({ label, value, tone }: { label: string; value: string; tone?: string }) {
  return <div className="rounded-lg border p-2" style={{ borderColor: BORDER, background: "#F8FBFF" }}>
    <div className="text-[9px] font-semibold uppercase tracking-wide" style={{ color: MUTED }}>{label}</div>
    <div className="mt-0.5 text-[13px] font-bold tabular-nums" style={{ color: tone ?? NAVY }}>{value}</div>
  </div>;
}
function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return <section className="rounded-xl border p-3" style={{ borderColor: BORDER, background: PANEL }}>
    <h2 className="mb-2 text-[13px] font-black" style={{ color: NAVY }}>{title}</h2>
    {children}
  </section>;
}

export default function Stock360Page({ params }: { params: Promise<{ symbol: string }> }) {
  const { symbol } = use(params);
  const sym = decodeURIComponent(symbol).toUpperCase();
  const [security, setSecurity] = useState<any>(null);
  const [fund, setFund] = useState<any>(null);
  const [range, setRange] = useState<RangeKey>("1D");
  const [broker, setBroker] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [errors, setErrors] = useState<string[]>([]);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    Promise.allSettled([
      fetch(`/api/security/${encodeURIComponent(sym)}`, { cache: "no-store" }).then((r) => r.json()),
      fetch(`/api/company-detail/${encodeURIComponent(sym)}`, { cache: "no-store" }).then((r) => r.json()),
    ]).then(([s, f]) => {
      if (!alive) return;
      const errs: string[] = [];
      if (s.status === "fulfilled" && !s.value?.error) setSecurity(s.value); else errs.push("Market data unavailable");
      if (f.status === "fulfilled" && !f.value?.error) setFund(f.value); else errs.push("Fundamental data unavailable");
      setErrors(errs);
      setLoading(false);
    });
    return () => { alive = false; };
  }, [sym]);

  useEffect(() => {
    let alive = true;
    setBroker(null);
    fetch(`/api/fs-stock?symbol=${encodeURIComponent(sym)}&range=${range}`, { cache: "no-store" })
      .then((r) => r.json())
      .then((j) => { if (alive) setBroker(j); })
      .catch(() => { if (alive) setBroker({ error: "Broker data unavailable" }); });
    return () => { alive = false; };
  }, [sym, range]);

  const details = security?.details;
  const day = details?.securityDailyTradeDto;
  const stock = details?.security;
  const raw = useMemo(() => [...(security?.history?.content ?? [])].sort((a: any, b: any) => String(a.businessDate).localeCompare(String(b.businessDate))), [security]);
  const candles = useMemo(() => raw.filter((c: any) => Number(c.closePrice) > 0), [raw]);
  const lastC = candles.at(-1);
  const prevC = candles.at(-2);
  const ltp = Number(day?.lastTradedPrice || lastC?.lastTradedPrice || lastC?.closePrice || 0);
  const prevClose = Number(day?.previousClose || prevC?.closePrice || 0);
  const change = ltp - prevClose;
  const changePct = prevClose > 0 ? (change / prevClose) * 100 : 0;
  const volume = Number(day?.totalTradeQuantity || lastC?.totalTradedQuantity || 0);
  const turnover = Number(lastC?.totalTradedValue || 0);
  const hi52 = Number(day?.fiftyTwoWeekHigh || Math.max(...candles.slice(-250).map((c: any) => Number(c.highPrice || 0)), 0));
  const lo52 = Number(day?.fiftyTwoWeekLow || Math.min(...candles.slice(-250).map((c: any) => Number(c.lowPrice || Infinity)), Infinity));
  const name = stock?.securityName || fund?.fundamental?.company_name || sym;
  const sector = stock?.companyId?.sectorMaster?.sectorDescription || fund?.fundamental?.sector || "—";
  const subSector = fund?.fundamental?.sub_sector || "—";

  const bars: Bar[] = useMemo(() => candles.map((c: any) => ({
    t: Date.parse(c.businessDate) / 1000,
    o: Number(c.openPrice) || Number(c.closePrice),
    h: Number(c.highPrice) || Number(c.closePrice),
    l: Number(c.lowPrice) || Number(c.closePrice),
    c: Number(c.closePrice),
    v: Number(c.totalTradedQuantity) || 0,
  })), [candles]);

  const tech = useMemo(() => {
    if (bars.length < 20) return null;
    const closes = bars.map((b) => b.c);
    const rsiV = last(rsi(bars, 14));
    const macdR = macd(bars);
    const macdV = macdR.macd.at(-1)?.value ?? null;
    const macdSig = macdR.signal.at(-1)?.value ?? null;
    const macdHist = macdR.hist.at(-1)?.value ?? null;
    const adxR = adx(bars, 14);
    const adxV = last(adxR.adx), pdi = last(adxR.plusDi), mdi = last(adxR.minusDi);
    const stoch = stochastic(bars, 14, 3);
    const stochK = stoch.k.at(-1)?.value ?? null;
    const cciV = last(cci(bars, 20));
    const atrV = last(atr(bars, 14));
    const sma20 = last(sma(bars, 20)), sma50 = last(sma(bars, 50)), sma100 = last(sma(bars, 100)), sma200 = last(sma(bars, 200));
    const ema20 = last(ema(bars, 20)), ema50 = last(ema(bars, 50)), ema100 = last(ema(bars, 100)), ema200 = last(ema(bars, 200));
    const obvArr = obv(bars); const obvLast = obvArr.at(-1)?.value ?? null; const obvPrev = obvArr.at(-6)?.value ?? null;
    const mfiV = last(mfi(bars, 14));
    const cmfV = last(cmf(bars, 20));
    const volOsc = last(volumeOscillator(bars, 5, 10));
    const hv = last(historicalVolatility(bars, 20));
    const rocV = last(roc(bars, 12));
    const avgVol = bars.slice(-21, -1).reduce((s, b) => s + b.v, 0) / 20;
    const relVol = avgVol > 0 ? (bars.at(-1)?.v ?? 0) / avgVol : null;
    const shortTrend = ema20 != null && sma20 != null && ltp > ema20 && ema20 > sma20;
    const medTrend = sma50 != null && sma200 != null && sma50 > sma200;
    const longTrend = sma200 != null && ltp > sma200;
    const bull = [shortTrend, medTrend, longTrend].filter(Boolean).length;
    const overall = bull >= 2 ? "Bullish" : bull === 0 ? "Bearish" : "Neutral";
    return { rsiV, macdV, macdSig, macdHist, adxV, pdi, mdi, stochK, cciV, atrV, sma20, sma50, sma100, sma200, ema20, ema50, ema100, ema200, obvLast, obvPrev, mfiV, cmfV, volOsc, hv, rocV, relVol, shortTrend, medTrend, longTrend, overall, closes };
  }, [bars, ltp]);

  const historical = useMemo(() => {
    const out: { label: string; ret: number | null; from: number | null; to: number | null; date: string | null }[] = [];
    for (const [label, days] of [["1W", 5], ["1M", 22], ["3M", 66], ["6M", 132], ["1Y", 240]] as const) {
      const idx = candles.length - 1 - days;
      const from = idx >= 0 ? Number(candles[idx].closePrice) : null;
      out.push({ label, ret: from && from > 0 ? ((ltp - from) / from) * 100 : null, from, to: ltp || null, date: idx >= 0 ? String(candles[idx].businessDate) : null });
    }
    return out;
  }, [candles, ltp]);

  const f = fund?.fundamental;
  const quality = useMemo(() => {
    if (!f) return null;
    const roe = f.roe; const pe = f.pe_ratio; const pbv = f.pbv; const div = f.dividend_pct;
    const growths = [f.q1_growth_pct, f.q2_growth_pct, f.q3_growth_pct, f.q4_growth_pct].filter((x: any) => typeof x === "number");
    const avgGrowth = growths.length ? growths.reduce((a: number, b: number) => a + b, 0) / growths.length : null;
    const profitability = roe == null ? null : roe >= 20 ? 90 : roe >= 15 ? 75 : roe >= 10 ? 60 : roe >= 5 ? 45 : 30;
    const valuation = pe == null ? null : pe <= 10 ? 90 : pe <= 20 ? 75 : pe <= 30 ? 55 : 35;
    const pbvScore = pbv == null ? null : pbv <= 1 ? 90 : pbv <= 2 ? 70 : pbv <= 3 ? 50 : 30;
    const growth = avgGrowth == null ? null : avgGrowth >= 20 ? 90 : avgGrowth >= 10 ? 70 : avgGrowth >= 0 ? 55 : 30;
    const dividend = div == null ? null : div >= 10 ? 80 : div >= 5 ? 65 : div > 0 ? 50 : 35;
    const parts = [profitability, valuation, pbvScore, growth, dividend].filter((x): x is number => x != null);
    const overall = parts.length ? parts.reduce((a, b) => a + b, 0) / parts.length : null;
    return { profitability, valuation, pbvScore, growth, dividend, overall, avgGrowth, complete: parts.length === 5 };
  }, [f]);

  const brokerRows = useMemo(() => {
    const list = broker?.stockBrokers?.[sym] ?? [];
    return [...list].sort((a: any, b: any) => (b.buyQty + b.sellQty) - (a.buyQty + a.sellQty));
  }, [broker, sym]);
  const buyRows = useMemo(() => [...brokerRows].sort((a: any, b: any) => b.buyQty - a.buyQty).slice(0, 8), [brokerRows]);
  const sellRows = useMemo(() => [...brokerRows].sort((a: any, b: any) => b.sellQty - a.sellQty).slice(0, 8), [brokerRows]);
  const netRows = useMemo(() => [...brokerRows].sort((a: any, b: any) => b.netQty - a.netQty), [brokerRows]);
  const brokerTotals = useMemo(() => {
    const buyQty = brokerRows.reduce((s: number, r: any) => s + (r.buyQty || 0), 0);
    const sellQty = brokerRows.reduce((s: number, r: any) => s + (r.sellQty || 0), 0);
    const buyAmt = brokerRows.reduce((s: number, r: any) => s + (r.buyAmt || 0), 0);
    const sellAmt = brokerRows.reduce((s: number, r: any) => s + (r.sellAmt || 0), 0);
    const top5Buy = buyRows.slice(0, 5).reduce((s: number, r: any) => s + (r.buyQty || 0), 0);
    const top10Buy = buyRows.slice(0, 10).reduce((s: number, r: any) => s + (r.buyQty || 0), 0);
    const hhi = buyQty > 0 ? buyRows.reduce((s: number, r: any) => s + ((r.buyQty / buyQty) * 100) ** 2, 0) : null;
    return { buyQty, sellQty, buyAmt, sellAmt, netQty: buyQty - sellQty, netAmt: buyAmt - sellAmt, top5Buy, top10Buy, hhi };
  }, [brokerRows, buyRows]);

  const moneyFlow = tech ? {
    mfi: tech.mfiV, cmf: tech.cmfV,
    obvTrend: tech.obvLast != null && tech.obvPrev != null ? tech.obvLast > tech.obvPrev ? "Rising" : "Falling" : "—",
    relVol: tech.relVol, volOsc: tech.volOsc,
    direction: (tech.mfiV ?? 50) >= 60 && (tech.cmfV ?? 0) > 0 ? "Accumulation" : (tech.mfiV ?? 50) <= 40 && (tech.cmfV ?? 0) < 0 ? "Distribution" : "Neutral",
  } : null;

  const momentum = tech ? {
    short: historical[0]?.ret, medium: historical[1]?.ret, long: historical[4]?.ret,
    score: [historical[0]?.ret, historical[1]?.ret, historical[4]?.ret].filter((x): x is number => x != null).reduce((a, b) => a + b, 0),
    direction: (tech.rocV ?? 0) >= 0 ? "Positive" : "Negative",
    strength: tech.adxV == null ? "—" : tech.adxV >= 25 ? "Strong" : tech.adxV >= 18 ? "Moderate" : "Weak",
    early: tech.adxV != null && tech.adxV < 20,
  } : null;

  const healthParts = [
    { label: "Company Quality", score: quality?.overall ?? null, note: quality?.complete ? "Full fundamental set" : "Partial fundamental data" },
    { label: "Technical", score: tech ? (tech.overall === "Bullish" ? 80 : tech.overall === "Bearish" ? 25 : 50) : null, note: tech ? `RSI ${n(tech.rsiV, 0)}, ADX ${n(tech.adxV, 0)}` : "No price history" },
    { label: "Momentum", score: momentum?.score == null ? null : Math.max(0, Math.min(100, 50 + momentum.score * 2)), note: momentum ? `${momentum.direction}, ${momentum.strength}` : "—" },
    { label: "Money Flow", score: moneyFlow ? (moneyFlow.direction === "Accumulation" ? 75 : moneyFlow.direction === "Distribution" ? 30 : 50) : null, note: moneyFlow ? `MFI ${n(moneyFlow.mfi, 1)}, CMF ${n(moneyFlow.cmf, 3)}` : "—" },
    { label: "Broker Activity", score: brokerRows.length ? (brokerTotals.netQty >= 0 ? 70 : 40) : null, note: brokerRows.length ? `Net ${num(brokerTotals.netQty)}` : "No broker records" },
  ];
  const healthScore = healthParts.filter((p) => p.score != null).length
    ? healthParts.filter((p) => p.score != null).reduce((s, p) => s + (p.score as number), 0) / healthParts.filter((p) => p.score != null).length
    : null;

  return (
    <div className="mx-auto max-w-6xl space-y-2.5 p-2.5" style={{ background: "#F1F7FF", color: NAVY }}>
      <div className="rounded-xl border p-3" style={{ borderColor: BORDER, background: PANEL }}>
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <Link href="/dashboard" className="text-[11px] font-bold" style={{ color: BLUE }}>← अथर्व वेद नेप्से</Link>
            <h1 className="mt-0.5 text-xl font-black" style={{ color: NAVY }}>{sym}</h1>
            <div className="text-[12px] font-semibold" style={{ color: MUTED }}>{name}</div>
            <div className="mt-1 flex flex-wrap gap-1">
              <Badge text={sector} tone={BLUE} />
              <Badge text={subSector} tone={PURPLE} />
              <Badge text={stock?.activeStatus === "A" ? "Listed" : "Status N/A"} tone={GREEN} />
            </div>
          </div>
          <div className="text-right">
            <div className="text-2xl font-black tabular-nums" style={{ color: NAVY }}>Rs {n(ltp)}</div>
            <div className="text-[12px] font-bold tabular-nums" style={{ color: change >= 0 ? GREEN : RED }}>
              {change >= 0 ? "▲ +" : "▼ "}{n(change)} ({n(changePct)}%)
            </div>
            <div className="text-[9px]" style={{ color: MUTED }}>{lastC?.businessDate ?? "—"}</div>
          </div>
        </div>
        {loading && <div className="mt-2 text-[11px]" style={{ color: MUTED }}>Loading…</div>}
        {errors.length > 0 && <div className="mt-2 text-[10px]" style={{ color: ORANGE }}>{errors.join(" · ")}</div>}
      </div>

      <Section title="Market Snapshot">
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
          <Metric label="LTP" value={`Rs ${n(ltp)}`} tone={change >= 0 ? GREEN : RED} />
          <Metric label="Change" value={`${change >= 0 ? "+" : ""}${n(change)}`} tone={change >= 0 ? GREEN : RED} />
          <Metric label="Change %" value={`${changePct >= 0 ? "+" : ""}${n(changePct)}%`} tone={changePct >= 0 ? GREEN : RED} />
          <Metric label="Volume" value={num(volume)} />
          <Metric label="Turnover" value={`Rs ${num(turnover)}`} />
          <Metric label="52W High" value={n(hi52)} tone={GREEN} />
          <Metric label="52W Low" value={n(lo52)} tone={RED} />
          <Metric label="Prev Close" value={n(prevClose)} />
          <Metric label="Open" value={n(day?.openPrice || lastC?.openPrice)} />
          <Metric label="High" value={n(day?.highPrice || lastC?.highPrice)} tone={GREEN} />
          <Metric label="Low" value={n(day?.lowPrice || lastC?.lowPrice)} tone={RED} />
          <Metric label="Trades" value={num(day?.totalTrades)} />
          <Metric label="Market Cap" value={num(details?.marketCapitalization)} />
          <Metric label="Listed Shares" value={num(details?.stockListedShares)} />
          <Metric label="Updated" value={day?.lastUpdatedDateTime || lastC?.businessDate || "—"} />
        </div>
      </Section>

      <div className="grid gap-2.5 lg:grid-cols-2">
        <Section title="Company Quality">
          {!quality ? <div className="text-[11px]" style={{ color: MUTED }}>Data Unavailable</div> : (
            <div className="space-y-2">
              {[
                ["Profitability", quality.profitability, `ROE ${n(f.roe, 1)}%`],
                ["Valuation", quality.valuation, `P/E ${n(f.pe_ratio, 1)}`],
                ["P/B Quality", quality.pbvScore, `P/B ${n(f.pbv, 2)}`],
                ["Growth", quality.growth, `Avg Q growth ${n(quality.avgGrowth, 1)}%`],
                ["Dividend", quality.dividend, `Dividend ${n(f.dividend_pct, 1)}%`],
              ].map(([label, score, note]: any) => (
                <div key={label}>
                  <div className="flex items-center justify-between text-[10px] font-semibold" style={{ color: NAVY }}>
                    <span>{label}</span><span>{score == null ? "Unavailable" : `${Math.round(score)}/100`}</span>
                  </div>
                  <ScoreBar score={score} tone={score == null ? MUTED : score >= 70 ? GREEN : score >= 45 ? BLUE : RED} />
                  <div className="text-[9px]" style={{ color: MUTED }}>{note}</div>
                </div>
              ))}
              <div className="border-t pt-2" style={{ borderColor: BORDER }}>
                <div className="flex justify-between text-[11px] font-bold" style={{ color: NAVY }}>
                  <span>Overall Company Quality</span><span>{quality.overall == null ? "N/A" : `${Math.round(quality.overall)}/100`}</span>
                </div>
                <ScoreBar score={quality.overall} tone={(quality.overall ?? 0) >= 70 ? GREEN : (quality.overall ?? 0) >= 45 ? BLUE : RED} />
                <div className="text-[9px]" style={{ color: MUTED }}>{quality.complete ? "Complete data" : "Partial data — some metrics unavailable"}</div>
              </div>
            </div>
          )}
        </Section>

        <Section title="Current Momentum">
          {!tech ? <div className="text-[11px]" style={{ color: MUTED }}>No price history</div> : (
            <div className="grid grid-cols-2 gap-2">
              <Metric label="Short-term" value={momentum?.short == null ? "—" : `${momentum.short >= 0 ? "+" : ""}${n(momentum.short)}%`} tone={(momentum?.short ?? 0) >= 0 ? GREEN : RED} />
              <Metric label="Medium-term" value={momentum?.medium == null ? "—" : `${momentum.medium >= 0 ? "+" : ""}${n(momentum.medium)}%`} tone={(momentum?.medium ?? 0) >= 0 ? GREEN : RED} />
              <Metric label="Long-term" value={momentum?.long == null ? "—" : `${momentum.long >= 0 ? "+" : ""}${n(momentum.long)}%`} tone={(momentum?.long ?? 0) >= 0 ? GREEN : RED} />
              <Metric label="Direction" value={momentum?.direction ?? "—"} tone={(tech.rocV ?? 0) >= 0 ? GREEN : RED} />
              <Metric label="Strength" value={momentum?.strength ?? "—"} tone={tech.adxV != null && tech.adxV >= 25 ? GREEN : ORANGE} />
              <Metric label="ROC 12" value={n(tech.rocV, 1)} tone={(tech.rocV ?? 0) >= 0 ? GREEN : RED} />
              <div className="col-span-2 text-[10px]" style={{ color: MUTED }}>
                {momentum?.early ? "Early momentum — not yet confirmed" : "Momentum confirmed by trend and volume filters"}
              </div>
            </div>
          )}
        </Section>
      </div>

      <Section title="Technical Analysis">
        {!tech ? <div className="text-[11px]" style={{ color: MUTED }}>Insufficient price history</div> : (
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <Badge text={tech.overall} tone={colorFor(tech.overall)} />
              <span className="text-[10px]" style={{ color: MUTED }}>Short {tech.shortTrend ? "Up" : "Down"} · Medium {tech.medTrend ? "Up" : "Down"} · Long {tech.longTrend ? "Up" : "Down"}</span>
            </div>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-6">
              <Metric label="RSI 14" value={n(tech.rsiV, 1)} tone={(tech.rsiV ?? 50) >= 55 ? GREEN : (tech.rsiV ?? 50) <= 45 ? RED : BLUE} />
              <Metric label="MACD" value={n(tech.macdV, 2)} tone={(tech.macdHist ?? 0) >= 0 ? GREEN : RED} />
              <Metric label="MACD Signal" value={n(tech.macdSig, 2)} />
              <Metric label="Histogram" value={n(tech.macdHist, 2)} tone={(tech.macdHist ?? 0) >= 0 ? GREEN : RED} />
              <Metric label="ADX 14" value={n(tech.adxV, 1)} tone={(tech.adxV ?? 0) >= 25 ? GREEN : ORANGE} />
              <Metric label="+DI / -DI" value={`${n(tech.pdi, 1)} / ${n(tech.mdi, 1)}`} />
              <Metric label="Stoch %K" value={n(tech.stochK, 1)} />
              <Metric label="CCI 20" value={n(tech.cciV, 1)} />
              <Metric label="ATR 14" value={n(tech.atrV, 2)} />
              <Metric label="Volatility" value={`${n(tech.hv, 1)}%`} />
              <Metric label="OBV Trend" value={tech.obvLast != null && tech.obvPrev != null ? (tech.obvLast > tech.obvPrev ? "Rising" : "Falling") : "—"} tone={tech.obvLast != null && tech.obvPrev != null && tech.obvLast > tech.obvPrev ? GREEN : RED} />
              <Metric label="Rel Volume" value={n(tech.relVol, 2)} />
            </div>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-8">
              <Metric label="SMA 20" value={n(tech.sma20)} /><Metric label="SMA 50" value={n(tech.sma50)} />
              <Metric label="SMA 100" value={n(tech.sma100)} /><Metric label="SMA 200" value={n(tech.sma200)} />
              <Metric label="EMA 20" value={n(tech.ema20)} /><Metric label="EMA 50" value={n(tech.ema50)} />
              <Metric label="EMA 100" value={n(tech.ema100)} /><Metric label="EMA 200" value={n(tech.ema200)} />
            </div>
            <div className="text-[10px]" style={{ color: MUTED }}>Trend: {tech.shortTrend ? "Short ↑" : "Short ↓"} · {tech.medTrend ? "Medium ↑" : "Medium ↓"} · {tech.longTrend ? "Long ↑" : "Long ↓"} · Volume {tech.relVol != null && tech.relVol > 1.2 ? "expanding" : "normal"}</div>
          </div>
        )}
      </Section>

      <div className="grid gap-2.5 lg:grid-cols-2">
        <Section title="Fundamental Analysis">
          {!f ? <div className="text-[11px]" style={{ color: MUTED }}>Fundamental data unavailable</div> : (
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              <Metric label="EPS" value={n(f.eps, 2)} /><Metric label="P/E" value={n(f.pe_ratio, 1)} />
              <Metric label="P/B" value={n(f.pbv, 2)} /><Metric label="ROE" value={`${n(f.roe, 1)}%`} />
              <Metric label="Book Value" value={n(f.book_value, 1)} /><Metric label="Dividend" value={`${n(f.dividend_pct, 1)}%`} />
              <Metric label="Market Cap" value={num(f.market_cap)} /><Metric label="Paid-up" value={num(f.paid_up_capital)} />
              <Metric label="Shares" value={num(f.shares_outstanding)} /><Metric label="Net Profit" value={num(f.net_profit)} />
              <Metric label="Debt/Equity" value={n(f.debt_equity, 2)} /><Metric label="30D Avg Vol" value={num(f.avg_30day_volume)} />
              <Metric label="Bonus" value={`${n(f.bonus_pct, 1)}%`} /><Metric label="Right Share" value={`${n(f.right_share_pct, 1)}%`} />
              <Metric label="1Y Yield" value={`${n(f.year_yield, 1)}%`} /><Metric label="EPS Period" value={f.eps_fy ? `${f.eps_fy} Q${f.eps_quarter ?? "—"}` : "—"} />
            </div>
          )}
          <div className="mt-1 text-[9px]" style={{ color: MUTED }}>Source: {f?.source ?? "—"} · Updated: {f?.last_updated ?? "—"}</div>
        </Section>

        <Section title="Money Flow & Volume">
          {!moneyFlow ? <div className="text-[11px]" style={{ color: MUTED }}>No volume history</div> : (
            <div className="grid grid-cols-2 gap-2">
              <Metric label="MFI 14" value={n(moneyFlow.mfi, 1)} tone={(moneyFlow.mfi ?? 50) >= 60 ? GREEN : (moneyFlow.mfi ?? 50) <= 40 ? RED : BLUE} />
              <Metric label="CMF 20" value={n(moneyFlow.cmf, 3)} tone={(moneyFlow.cmf ?? 0) >= 0 ? GREEN : RED} />
              <Metric label="OBV Trend" value={moneyFlow.obvTrend} tone={moneyFlow.obvTrend === "Rising" ? GREEN : RED} />
              <Metric label="Relative Volume" value={n(moneyFlow.relVol, 2)} />
              <Metric label="Volume Osc" value={n(moneyFlow.volOsc, 1)} />
              <Metric label="Flow" value={moneyFlow.direction} tone={moneyFlow.direction === "Accumulation" ? GREEN : moneyFlow.direction === "Distribution" ? RED : BLUE} />
            </div>
          )}
          <div className="mt-1 text-[9px]" style={{ color: MUTED }}>MFI, CMF and OBV use the loaded daily OHLCV history.</div>
        </Section>
      </div>

      <Section title={`Broker Activity — ${sym}`}>
        <div className="flex flex-wrap items-center gap-1.5">
          {RANGES.map((r) => <button key={r} onClick={() => setRange(r)} className="rounded-lg px-2.5 py-1 text-[11px] font-bold" style={range === r ? { background: BLUE, color: "#fff" } : { background: SOFT, color: BLUE }}>{r}</button>)}
          <span className="text-[9px]" style={{ color: MUTED }}>{broker?.from ? `${broker.from} → ${broker.to}` : broker?.message ?? ""}</span>
        </div>
        {!brokerRows.length ? <div className="mt-2 text-[11px]" style={{ color: MUTED }}>Broker data unavailable for this stock/range.</div> : (
          <div className="mt-2 space-y-2">
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              <Metric label="Total Buy Qty" value={num(brokerTotals.buyQty)} tone={GREEN} /><Metric label="Total Sell Qty" value={num(brokerTotals.sellQty)} tone={RED} />
              <Metric label="Net Quantity" value={num(brokerTotals.netQty)} tone={brokerTotals.netQty >= 0 ? GREEN : RED} /><Metric label="Net Turnover" value={`Rs ${num(brokerTotals.netAmt)}`} tone={brokerTotals.netAmt >= 0 ? GREEN : RED} />
              <Metric label="Active Buy Brokers" value={num(buyRows.filter((r: any) => r.buyQty > 0).length)} /><Metric label="Active Sell Brokers" value={num(sellRows.filter((r: any) => r.sellQty > 0).length)} />
              <Metric label="Top 5 Buy Share" value={`${n(brokerTotals.buyQty ? (brokerTotals.top5Buy / brokerTotals.buyQty) * 100 : null, 1)}%`} /><Metric label="HHI" value={n(brokerTotals.hhi, 0)} />
            </div>
            <div className="grid gap-2 lg:grid-cols-2">
              <div className="rounded-lg border p-2" style={{ borderColor: BORDER }}>
                <div className="mb-1 text-[11px] font-bold" style={{ color: GREEN }}>Top Buying Brokers</div>
                {buyRows.map((r: any) => {
                  const pct = brokerTotals.buyQty ? (r.buyQty / brokerTotals.buyQty) * 100 : 0;
                  return <div key={`b${r.id}`} className="mb-1">
                    <div className="flex justify-between text-[10px]"><span style={{ color: NAVY }}>Broker {r.id}</span><span style={{ color: MUTED }}>{num(r.buyQty)} · {n(pct, 1)}%</span></div>
                    <div className="h-1.5 rounded-full" style={{ background: "#E8F7F1" }}><div className="h-full rounded-full" style={{ width: `${Math.max(2, pct)}%`, background: GREEN }} /></div>
                  </div>;
                })}
              </div>
              <div className="rounded-lg border p-2" style={{ borderColor: BORDER }}>
                <div className="mb-1 text-[11px] font-bold" style={{ color: RED }}>Top Selling Brokers</div>
                {sellRows.map((r: any) => {
                  const pct = brokerTotals.sellQty ? (r.sellQty / brokerTotals.sellQty) * 100 : 0;
                  return <div key={`s${r.id}`} className="mb-1">
                    <div className="flex justify-between text-[10px]"><span style={{ color: NAVY }}>Broker {r.id}</span><span style={{ color: MUTED }}>{num(r.sellQty)} · {n(pct, 1)}%</span></div>
                    <div className="h-1.5 rounded-full" style={{ background: "#FDECEF" }}><div className="h-full rounded-full" style={{ width: `${Math.max(2, pct)}%`, background: RED }} /></div>
                  </div>;
                })}
              </div>
            </div>
            <div className="overflow-x-auto rounded-lg border" style={{ borderColor: BORDER }}>
              <table className="w-full text-[10px]">
                <thead style={{ background: SOFT }}><tr>{["Broker", "Buy Qty", "Sell Qty", "Net Qty", "Buy Turnover", "Sell Turnover"].map((h) => <th key={h} className="px-2 py-1 text-left font-bold" style={{ color: NAVY }}>{h}</th>)}</tr></thead>
                <tbody>{netRows.slice(0, 12).map((r: any) => <tr key={`n${r.id}`} className="border-t" style={{ borderColor: BORDER }}><td className="px-2 py-1 font-bold">{r.id}</td><td className="px-2 py-1 tabular-nums" style={{ color: GREEN }}>{num(r.buyQty)}</td><td className="px-2 py-1 tabular-nums" style={{ color: RED }}>{num(r.sellQty)}</td><td className="px-2 py-1 tabular-nums font-bold" style={{ color: r.netQty >= 0 ? GREEN : RED }}>{num(r.netQty)}</td><td className="px-2 py-1 tabular-nums">{num(r.buyAmt)}</td><td className="px-2 py-1 tabular-nums">{num(r.sellAmt)}</td></tr>)}</tbody>
              </table>
            </div>
            <div className="text-[9px]" style={{ color: MUTED }}>Aggregated broker transactions over the selected range. Broker activity shows recorded transactions, not verified investor positions.</div>
          </div>
        )}
      </Section>

      <div className="grid gap-2.5 lg:grid-cols-2">
        <Section title="Historical Performance">
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            {historical.map((h) => <Metric key={h.label} label={h.label} value={h.ret == null ? "—" : `${h.ret >= 0 ? "+" : ""}${n(h.ret)}%`} tone={(h.ret ?? 0) >= 0 ? GREEN : RED} />)}
          </div>
          <div className="mt-1 text-[9px]" style={{ color: MUTED }}>Reference dates use the stored daily close series. No adjusted-price claim.</div>
        </Section>

        <Section title="Company Information">
          <div className="grid grid-cols-2 gap-2">
            <Metric label="Company Name" value={name} /><Metric label="Symbol" value={sym} />
            <Metric label="Sector" value={sector} /><Metric label="Subsector" value={subSector} />
            <Metric label="Listed Shares" value={num(details?.stockListedShares)} /><Metric label="Paid-up Capital" value={num(f?.paid_up_capital || details?.paidUpCapital)} />
            <Metric label="Market Cap" value={num(f?.market_cap || details?.marketCapitalization)} /><Metric label="Face Value" value={n(stock?.faceValue)} />
            <Metric label="Listing Date" value={stock?.listingDate || "—"} /><Metric label="Status" value={stock?.activeStatus === "A" ? "Active" : "—"} />
            <Metric label="Latest Report" value={f?.eps_fy ? `${f.eps_fy} Q${f.eps_quarter ?? "—"}` : "—"} /><Metric label="Updated" value={f?.last_updated ?? "—"} />
            <Metric label="Website" value={stock?.companyId?.companyWebsite || "—"} /><Metric label="News" value={num(fund?.news?.length ?? 0)} />
          </div>
        </Section>
      </div>

      <Section title="Overall Stock Health">
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {healthParts.map((p) => <div key={p.label} className="rounded-lg border p-2" style={{ borderColor: BORDER }}>
            <div className="flex items-center justify-between text-[10px] font-bold" style={{ color: NAVY }}><span>{p.label}</span><span>{p.score == null ? "N/A" : `${Math.round(p.score)}/100`}</span></div>
            <ScoreBar score={p.score} tone={p.score == null ? MUTED : p.score >= 70 ? GREEN : p.score >= 45 ? BLUE : RED} />
            <div className="mt-0.5 text-[9px]" style={{ color: MUTED }}>{p.note}</div>
          </div>)}
        </div>
        <div className="mt-2 flex items-center gap-2">
          <span className="text-[11px] font-bold" style={{ color: NAVY }}>Combined Health</span>
          <Badge text={healthScore == null ? "Incomplete" : `${Math.round(healthScore)}/100`} tone={healthScore == null ? MUTED : healthScore >= 70 ? GREEN : healthScore >= 45 ? BLUE : RED} />
          <span className="text-[9px]" style={{ color: MUTED }}>Equal-weight average of available components. Not an investment recommendation.</span>
        </div>
      </Section>
    </div>
  );
}