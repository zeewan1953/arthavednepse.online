"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";

type StockRow = { symbol: string; name?: string; securityName?: string; lastTradedPrice?: number; percentageChange?: number };

type SecurityDetail = {
  details?: {
    security?: { securityName?: string; sectorName?: string };
    securityDailyTradeDto?: {
      openPrice?: number; highPrice?: number; lowPrice?: number; lastTradedPrice?: number;
      previousClose?: number; totalTradeQuantity?: number; totalTrades?: number;
      fiftyTwoWeekHigh?: number; fiftyTwoWeekLow?: number;
    };
    marketCapitalization?: number; stockListedShares?: number;
  };
};

type Hist = { s: string; t: number[]; o: number[]; h: number[]; l: number[]; c: number[]; v: number[]; lastVerified?: string };

const TABS = ["Overview", "Basic Info", "Technical", "Fundamental", "RRG", "Broker", "Buy/Sell Vol", "Bulk Tnx", "Floorsheet", "Price Log", "Scanner", "Company", "Explore"] as const;
type Tab = (typeof TABS)[number];

// ---------- indicator helpers ----------
function sma(arr: number[], n: number): (number | null)[] {
  const out: (number | null)[] = new Array(arr.length).fill(null);
  let sum = 0;
  for (let i = 0; i < arr.length; i++) {
    sum += arr[i];
    if (i >= n) sum -= arr[i - n];
    if (i >= n - 1) out[i] = sum / n;
  }
  return out;
}
function ema(arr: number[], n: number): (number | null)[] {
  const out: (number | null)[] = new Array(arr.length).fill(null);
  const k = 2 / (n + 1);
  let prev: number | null = null;
  for (let i = 0; i < arr.length; i++) {
    if (i < n - 1) { prev = null; continue; }
    if (prev === null) {
      let s = 0;
      for (let j = i - n + 1; j <= i; j++) s += arr[j];
      prev = s / n;
    } else {
      prev = arr[i] * k + prev * (1 - k);
    }
    out[i] = prev;
  }
  return out;
}
function rsi(closes: number[], period = 14): (number | null)[] {
  const out: (number | null)[] = new Array(closes.length).fill(null);
  if (closes.length < period + 1) return out;
  let gain = 0, loss = 0;
  for (let i = 1; i <= period; i++) {
    const ch = closes[i] - closes[i - 1];
    if (ch >= 0) gain += ch; else loss -= ch;
  }
  let ag = gain / period, al = loss / period;
  out[period] = al === 0 ? 100 : 100 - 100 / (1 + ag / al);
  for (let i = period + 1; i < closes.length; i++) {
    const ch = closes[i] - closes[i - 1];
    const g = ch >= 0 ? ch : 0;
    const l = ch < 0 ? -ch : 0;
    ag = (ag * (period - 1) + g) / period;
    al = (al * (period - 1) + l) / period;
    out[i] = al === 0 ? 100 : 100 - 100 / (1 + ag / al);
  }
  return out;
}
function macd(closes: number[]) {
  const e12 = ema(closes, 12);
  const e26 = ema(closes, 26);
  const line: (number | null)[] = closes.map((_, i) => (e12[i] != null && e26[i] != null ? (e12[i] as number) - (e26[i] as number) : null));
  const macdVals = line.map((x) => (x == null ? 0 : x));
  const signal = ema(macdVals, 9);
  const hist = line.map((x, i) => (x != null && signal[i] != null ? x - (signal[i] as number) : null));
  return { line, signal, hist };
}
function bollinger(closes: number[], n = 20, k = 2) {
  const middle = sma(closes, n);
  const upper: (number | null)[] = new Array(closes.length).fill(null);
  const lower: (number | null)[] = new Array(closes.length).fill(null);
  for (let i = n - 1; i < closes.length; i++) {
    const m = middle[i] as number;
    let v = 0;
    for (let j = i - n + 1; j <= i; j++) v += (closes[j] - m) ** 2;
    const sd = Math.sqrt(v / n);
    upper[i] = m + k * sd;
    lower[i] = m - k * sd;
  }
  return { middle, upper, lower };
}
function atr(highs: number[], lows: number[], closes: number[], n = 14): (number | null)[] {
  const tr: number[] = new Array(closes.length).fill(0);
  for (let i = 0; i < closes.length; i++) {
    if (i === 0) { tr[i] = highs[i] - lows[i]; continue; }
    tr[i] = Math.max(highs[i] - lows[i], Math.abs(highs[i] - closes[i - 1]), Math.abs(lows[i] - closes[i - 1]));
  }
  const out: (number | null)[] = new Array(closes.length).fill(null);
  // Wilder
  let val = 0;
  for (let i = 0; i < n; i++) val += tr[i];
  val /= n;
  out[n - 1] = val;
  for (let i = n; i < closes.length; i++) {
    val = (val * (n - 1) + tr[i]) / n;
    out[i] = val;
  }
  return out;
}
function stochastic(highs: number[], lows: number[], closes: number[], kP = 14, dP = 3) {
  const k: (number | null)[] = new Array(closes.length).fill(null);
  for (let i = kP - 1; i < closes.length; i++) {
    let hh = -Infinity, ll = Infinity;
    for (let j = i - kP + 1; j <= i; j++) { hh = Math.max(hh, highs[j]); ll = Math.min(ll, lows[j]); }
    const range = hh - ll;
    k[i] = range === 0 ? 50 : ((closes[i] - ll) / range) * 100;
  }
  const kVals = k.map((x) => (x == null ? 0 : x));
  const d = sma(kVals, dP);
  // align d to start after kP-1
  return { k, d };
}
function mfi(highs: number[], lows: number[], closes: number[], vols: number[], n = 14): (number | null)[] {
  const out: (number | null)[] = new Array(closes.length).fill(null);
  const tp = closes.map((c, i) => (highs[i] + lows[i] + c) / 3);
  if (closes.length < n + 1) return out;
  for (let i = n; i < closes.length; i++) {
    let pos = 0, neg = 0;
    for (let j = i - n + 1; j <= i; j++) {
      const rmf = tp[j] * vols[j];
      if (tp[j] > tp[j - 1]) pos += rmf; else if (tp[j] < tp[j - 1]) neg += rmf;
    }
    const mr = neg === 0 ? Infinity : pos / neg;
    out[i] = neg === 0 ? 100 : 100 - 100 / (1 + mr);
  }
  return out;
}
function cmf(highs: number[], lows: number[], closes: number[], vols: number[], n = 20): (number | null)[] {
  const out: (number | null)[] = new Array(closes.length).fill(null);
  for (let i = n - 1; i < closes.length; i++) {
    let mfSum = 0, volSum = 0;
    for (let j = i - n + 1; j <= i; j++) {
      const hl = highs[j] - lows[j];
      const mfm = hl === 0 ? 0 : (((closes[j] - lows[j]) - (highs[j] - closes[j])) / hl);
      mfSum += mfm * vols[j];
      volSum += vols[j];
    }
    out[i] = volSum === 0 ? 0 : mfSum / volSum;
  }
  return out;
}
function obv(closes: number[], vols: number[]): number[] {
  const out: number[] = new Array(closes.length).fill(0);
  for (let i = 1; i < closes.length; i++) {
    if (closes[i] > closes[i - 1]) out[i] = out[i - 1] + vols[i];
    else if (closes[i] < closes[i - 1]) out[i] = out[i - 1] - vols[i];
    else out[i] = out[i - 1];
  }
  if (closes.length) out[0] = vols[0];
  return out;
}
function adx(highs: number[], lows: number[], closes: number[], n = 14) {
  const tr: number[] = new Array(closes.length).fill(0);
  const pdm: number[] = new Array(closes.length).fill(0);
  const mdm: number[] = new Array(closes.length).fill(0);
  for (let i = 1; i < closes.length; i++) {
    tr[i] = Math.max(highs[i]-lows[i], Math.abs(highs[i]-closes[i-1]), Math.abs(lows[i]-closes[i-1]));
    const up = highs[i]-highs[i-1];
    const down = lows[i-1]-lows[i];
    pdm[i] = up > down && up > 0 ? up : 0;
    mdm[i] = down > up && down > 0 ? down : 0;
  }
  // Wilder smooth
  const atrS: number[] = new Array(closes.length).fill(0);
  const pdmS: number[] = new Array(closes.length).fill(0);
  const mdmS: number[] = new Array(closes.length).fill(0);
  let a=0,p=0,m=0;
  for (let i=1;i<=n;i++){a+=tr[i];p+=pdm[i];m+=mdm[i];}
  atrS[n]=a; pdmS[n]=p; mdmS[n]=m;
  for (let i=n+1;i<closes.length;i++){atrS[i]=atrS[i-1]-atrS[i-1]/n+tr[i];pdmS[i]=pdmS[i-1]-pdmS[i-1]/n+pdm[i];mdmS[i]=mdmS[i-1]-mdmS[i-1]/n+mdm[i];}
  const pdi: (number|null)[] = new Array(closes.length).fill(null);
  const mdi: (number|null)[] = new Array(closes.length).fill(null);
  const dx: (number|null)[] = new Array(closes.length).fill(null);
  for (let i=n;i<closes.length;i++){
    if (atrS[i]===0) continue;
    pdi[i]=100*pdmS[i]/atrS[i]; mdi[i]=100*mdmS[i]/atrS[i];
    const s=(pdi[i] as number)+(mdi[i] as number);
    dx[i]= s===0?0:100*Math.abs((pdi[i] as number)-(mdi[i] as number))/s;
  }
  const adxArr: (number|null)[] = new Array(closes.length).fill(null);
  // first adx = avg dx over n
  let sum=0,cnt=0;
  for (let i=n;i<2*n && i<closes.length;i++){ if (dx[i]!=null){sum+=(dx[i] as number);cnt++;} }
  if (cnt) adxArr[2*n-1]=sum/cnt;
  for (let i=2*n;i<closes.length;i++){ if (dx[i]!=null && adxArr[i-1]!=null) adxArr[i]=((adxArr[i-1] as number)*(n-1)+(dx[i] as number))/n; }
  return { pdi, mdi, adx: adxArr };
}
function williamsR(highs:number[], lows:number[], closes:number[], n=14): (number|null)[] {
  const out: (number|null)[] = new Array(closes.length).fill(null);
  for (let i=n-1;i<closes.length;i++){
    let hh=-Infinity,ll=Infinity;
    for (let j=i-n+1;j<=i;j++){hh=Math.max(hh,highs[j]);ll=Math.min(ll,lows[j]);}
    const r=hh-ll;
    out[i]= r===0? -50 : ((hh-closes[i])/r)*-100;
  }
  return out;
}
function roc(closes:number[], n=12): (number|null)[] {
  const out: (number|null)[] = new Array(closes.length).fill(null);
  for (let i=n;i<closes.length;i++){ if (closes[i-n]!==0) out[i]=((closes[i]-closes[i-n])/closes[i-n])*100; }
  return out;
}
function momentum(closes:number[], n=10): (number|null)[] {
  const out: (number|null)[] = new Array(closes.length).fill(null);
  for (let i=n;i<closes.length;i++) out[i]=closes[i]-closes[i-n];
  return out;
}
function pvt(closes:number[], vols:number[]): number[] {
  const out:number[]=new Array(closes.length).fill(0);
  for (let i=1;i<closes.length;i++){ out[i]=out[i-1]+ (closes[i-1]!==0? vols[i]*(closes[i]-closes[i-1])/closes[i-1]:0); }
  if (closes.length) out[0]=0;
  return out;
}
function forceIndex(closes:number[], vols:number[], n=13): (number|null)[] {
  const fi:number[]=closes.map((c,i)=> i===0?0:(c-closes[i-1])*vols[i]);
  return ema(fi,n);
}
function easeOfMovement(highs:number[], lows:number[], vols:number[], n=14): (number|null)[] {
  const raw:number[]=new Array(highs.length).fill(0);
  for (let i=1;i<highs.length;i++){
    const dm=((highs[i]+lows[i])-(highs[i-1]+lows[i-1]))/2;
    const box=(vols[i]/1e6)/((highs[i]-lows[i])||1);
    raw[i]= box===0?0: dm/box;
  }
  return sma(raw,n);
}
function adlLine(highs:number[], lows:number[], closes:number[], vols:number[]): number[] {
  const out:number[]=new Array(closes.length).fill(0);
  for (let i=0;i<closes.length;i++){
    const hl=highs[i]-lows[i];
    const mfm= hl===0?0:(((closes[i]-lows[i])-(highs[i]-closes[i]))/hl);
    const mfv=mfm*vols[i];
    out[i]=(i===0?0:out[i-1])+mfv;
  }
  return out;
}
function volumeZScore(vols:number[], n=20): (number|null)[] {
  const out:(number|null)[]=new Array(vols.length).fill(null);
  for (let i=n-1;i<vols.length;i++){
    const slice=vols.slice(i-n+1,i+1);
    const mean=slice.reduce((a,b)=>a+b,0)/n;
    const sd=Math.sqrt(slice.reduce((a,b)=>a+(b-mean)**2,0)/n);
    out[i]= sd===0?0:(vols[i]-mean)/sd;
  }
  return out;
}
function cci(highs:number[], lows:number[], closes:number[], n=20): (number|null)[] {
  const out:(number|null)[]=new Array(closes.length).fill(null);
  for (let i=n-1;i<closes.length;i++){
    let tpSum=0; const tps:number[]=[];
    for (let j=i-n+1;j<=i;j++){ const tp=(highs[j]+lows[j]+closes[j])/3; tps.push(tp); tpSum+=tp; }
    const sma=tpSum/n;
    const md=tps.reduce((s,t)=>s+Math.abs(t-sma),0)/n;
    const tp=(highs[i]+lows[i]+closes[i])/3;
    out[i]= md===0?null:(tp-sma)/(0.015*md);
  }
  return out;
}
function parabolicSar(highs:number[], lows:number[], closes:number[]): (number|null)[] {
  const out:(number|null)[]=new Array(closes.length).fill(null);
  if (closes.length<2) return out;
  let isUp=true; let sar=lows[0]; let ep=highs[0]; let af=0.02;
  for (let i=1;i<closes.length;i++){
    const prevSar=sar;
    sar=prevSar+af*(ep-prevSar);
    if (isUp){
      if (sar>lows[i]){ isUp=false; sar=ep; ep=lows[i]; af=0.02; }
      else { if (highs[i]>ep){ ep=highs[i]; af=Math.min(af+0.02,0.2);} sar=Math.min(sar,lows[i-1],i>1?lows[i-2]:lows[i-1]); }
    } else {
      if (sar<highs[i]){ isUp=true; sar=ep; ep=highs[i]; af=0.02; }
      else { if (lows[i]<ep){ ep=lows[i]; af=Math.min(af+0.02,0.2);} sar=Math.max(sar,highs[i-1],i>1?highs[i-2]:highs[i-1]); }
    }
    out[i]=sar;
  }
  return out;
}
function histVol(closes:number[], n=20): (number|null)[] {
  const out:(number|null)[]=new Array(closes.length).fill(null);
  const ret:number[]=[];
  for (let i=1;i<closes.length;i++) ret.push(Math.log(closes[i]/closes[i-1]));
  for (let i=n;i<closes.length;i++){
    const slice=ret.slice(i-n,i);
    const mean=slice.reduce((a,b)=>a+b,0)/slice.length;
    const varr=slice.reduce((s,r)=>s+(r-mean)**2,0)/slice.length;
    out[i]=Math.sqrt(varr)*Math.sqrt(252)*100;
  }
  return out;
}
function volumeRoc(vols:number[], n=10): (number|null)[] {
  const out:(number|null)[]=new Array(vols.length).fill(null);
  for (let i=n;i<vols.length;i++){ if (vols[i-n]!==0) out[i]=((vols[i]-vols[i-n])/vols[i-n])*100; }
  return out;
}
function pivotPoints(highs:number[], lows:number[], closes:number[]) {
  const i=closes.length-1;
  const h=highs[i], l=lows[i], c=closes[i];
  const pp=(h+l+c)/3;
  const r1=2*pp-l, s1=2*pp-h, r2=pp+(h-l), s2=pp-(h-l), r3=h+2*(pp-l), s3=l-2*(h-pp);
  return { pp, r1, s1, r2, s2, r3, s3 };
}
function donchian(highs:number[], lows:number[], n=20) {
  const i=highs.length-1;
  let hh=-Infinity, ll=Infinity;
  for (let j=Math.max(0,i-n+1);j<=i;j++){ hh=Math.max(hh,highs[j]); ll=Math.min(ll,lows[j]); }
  return { upper: hh, lower: ll, middle: (hh+ll)/2 };
}
function keltner(highs:number[], lows:number[], closes:number[], n=20, mult=2) {
  const mid=sma(closes,n);
  const a=atr(highs,lows,closes,n);
  const i=closes.length-1;
  const m=mid[i]; const atrv=a[i];
  if (m==null||atrv==null) return { upper: null, middle: null, lower: null };
  return { upper: m+mult*atrv, middle: m, lower: m-mult*atrv };
}
function fibLevels(highs:number[], lows:number[]) {
  const h=Math.max(...highs.slice(-60));
  const l=Math.min(...lows.slice(-60));
  const d=h-l;
  return { h, l, f236: h-0.236*d, f382: h-0.382*d, f500: h-0.5*d, f618: h-0.618*d, f786: h-0.786*d };
}
function ichimoku(highs:number[], lows:number[], closes:number[]) {
  const tenkan = (arrH:number[], arrL:number[], n:number) => {
    const i=arrH.length-1; let hh=-Infinity, ll=Infinity;
    for (let j=Math.max(0,i-n+1);j<=i;j++){hh=Math.max(hh,arrH[j]);ll=Math.min(ll,arrL[j]);}
    return (hh+ll)/2;
  };
  const kijun = tenkan(highs,lows,26);
  const ten = tenkan(highs,lows,9);
  const spanA = (ten+kijun)/2;
  // span B = 52-period
  const spanB = tenkan(highs,lows,52);
  const chikou = closes.length>=26 ? closes[closes.length-26] : closes[closes.length-1];
  return { tenkan: ten, kijun, spanA, spanB, chikou };
}

export default function AboutStockPage() {
  const [symbol, setSymbol] = useState<string>("");
  const [selected, setSelected] = useState<string>("");
  const [searchQ, setSearchQ] = useState("");
  const [suggestions, setSuggestions] = useState<StockRow[]>([]);
  const [showSug, setShowSug] = useState(false);
  const [tab, setTab] = useState<Tab>("Overview");

  const [sec, setSec] = useState<SecurityDetail | null>(null);
  const [hist, setHist] = useState<Hist | null>(null);
  const [fund, setFund] = useState<any>(null);
  const [floor, setFloor] = useState<any>(null);
  const [scanData, setScanData] = useState<any>(null);
  const [nepseHist, setNepseHist] = useState<Hist | null>(null);
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [adjustMode, setAdjustMode] = useState<"adj" | "unadj">("adj");

  const searchTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (selected) loadStock(selected, adjustMode);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [adjustMode]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const sp = new URLSearchParams(window.location.search);
    const s = sp.get("symbol");
    if (s) { setSelected(s.toUpperCase()); setSymbol(s.toUpperCase()); loadStock(s.toUpperCase(), adjustMode); }
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!selected) return;
    const url = new URL(window.location.href);
    url.searchParams.set("symbol", selected);
    window.history.replaceState({}, "", url.toString());
  }, [selected]);

  useEffect(() => {
    if (tab !== "Scanner") return;
    fetch("/api/scan/universe", { cache: "no-store" })
      .then((r) => r.json())
      .then((j) => setScanData(j))
      .catch(() => setScanData({ error: "unavailable" }));
  }, [tab]);

  useEffect(() => {
    if (searchTimer.current) clearTimeout(searchTimer.current);
    const q = searchQ.trim();
    if (q.length < 1) { setSuggestions([]); return; }
    searchTimer.current = setTimeout(async () => {
      try {
        const res = await fetch(`/api/stocks?q=${encodeURIComponent(q)}`, { cache: "no-store" });
        const j = await res.json();
        const rows: StockRow[] = Array.isArray(j?.data) ? j.data : [];
        setSuggestions(rows.slice(0, 20));
      } catch { setSuggestions([]); }
    }, 200);
    return () => { if (searchTimer.current) clearTimeout(searchTimer.current); };
  }, [searchQ]);

  const loadStock = useCallback(async (sym: string, adjust: "adj" | "unadj" = "adj") => {
    setSelected(sym);
    setSymbol(sym);
    setLoading(true);
    setErr(null);
    setSec(null);
    setHist(null);
    setFund(null);
    setFloor(null);
    setNepseHist(null);
    try {
      const [sRes, hRes, fRes, flRes, nRes] = await Promise.all([
        fetch(`/api/security/${encodeURIComponent(sym)}`, { cache: "no-store" }),
        fetch(`/api/chart/udf/history?symbol=${encodeURIComponent(sym)}&resolution=1D&countback=250&adjust=${adjust}`, { cache: "no-store" }),
        fetch(`/api/company-detail/${encodeURIComponent(sym)}`, { cache: "no-store" }),
        fetch(`/api/about-stock/floorsheet?symbol=${encodeURIComponent(sym)}&limit=500`, { cache: "no-store" }),
        fetch(`/api/chart/udf/history?symbol=NEPSE&resolution=1D&countback=250`, { cache: "no-store" }),
      ]);
      const sJson = await sRes.json().catch(() => null);
      const hJson = await hRes.json().catch(() => null);
      const fJson = fRes.ok ? await fRes.json().catch(() => null) : null;
      const flJson = flRes.ok ? await flRes.json().catch(() => null) : null;
      const nJson = nRes.ok ? await nRes.json().catch(() => null) : null;
      if (!sRes.ok && !hJson) throw new Error(sJson?.error ?? `Failed to load ${sym}`);
      setSec(sJson);
      setHist(hJson?.s === "ok" ? hJson : null);
      setFund(fJson);
      const trades = Array.isArray(flJson?.trades) ? flJson.trades : [];
      setFloor({ trades, content: trades, data: trades });
      setNepseHist(nJson?.s === "ok" ? nJson : null);
    } catch (e) {
      setErr((e as Error)?.message ?? "Failed to load");
    } finally {
      setLoading(false);
    }
  }, []);

  const closes = useMemo(() => (hist?.c ?? []).map(Number).filter((x) => Number.isFinite(x)), [hist]);
  const highs = useMemo(() => (hist?.h ?? []).map(Number), [hist]);
  const lows = useMemo(() => (hist?.l ?? []).map(Number), [hist]);
  const vols = useMemo(() => (hist?.v ?? []).map(Number), [hist]);

  const rsiArr = useMemo(() => rsi(closes, 14), [closes]);
  const macdObj = useMemo(() => macd(closes), [closes]);
  const sma20 = useMemo(() => sma(closes, 20), [closes]);
  const sma50 = useMemo(() => sma(closes, 50), [closes]);
  const sma200 = useMemo(() => sma(closes, 200), [closes]);
  const ema9 = useMemo(() => ema(closes, 9), [closes]);
  const ema20 = useMemo(() => ema(closes, 20), [closes]);
  const bb = useMemo(() => bollinger(closes, 20, 2), [closes]);
  const atrArr = useMemo(() => atr(highs, lows, closes, 14), [highs, lows, closes]);
  const stoch = useMemo(() => stochastic(highs, lows, closes, 14, 3), [highs, lows, closes]);
  const mfiArr = useMemo(() => mfi(highs, lows, closes, vols, 14), [highs, lows, closes, vols]);
  const cmfArr = useMemo(() => cmf(highs, lows, closes, vols, 20), [highs, lows, closes, vols]);
  const obvArr = useMemo(() => obv(closes, vols), [closes, vols]);
  const volSma20 = useMemo(() => sma(vols, 20), [vols]);
  const volSma5 = useMemo(() => sma(vols, 5), [vols]);
  const volSma10 = useMemo(() => sma(vols, 10), [vols]);
  const volSma50 = useMemo(() => sma(vols, 50), [vols]);
  const adxObj = useMemo(() => adx(highs, lows, closes, 14), [highs, lows, closes]);
  const willR = useMemo(() => williamsR(highs, lows, closes, 14), [highs, lows, closes]);
  const rocArr = useMemo(() => roc(closes, 12), [closes]);
  const momArr = useMemo(() => momentum(closes, 10), [closes]);
  const pvtArr = useMemo(() => pvt(closes, vols), [closes, vols]);
  const fiArr = useMemo(() => forceIndex(closes, vols, 13), [closes, vols]);
  const eomArr = useMemo(() => easeOfMovement(highs, lows, vols, 14), [highs, lows, vols]);
  const adlArr = useMemo(() => adlLine(highs, lows, closes, vols), [highs, lows, closes, vols]);
  const vzArr = useMemo(() => volumeZScore(vols, 20), [vols]);
  const vrocArr = useMemo(() => volumeRoc(vols, 10), [vols]);
  const cciArr = useMemo(() => cci(highs, lows, closes, 20), [highs, lows, closes]);
  const psarArr = useMemo(() => parabolicSar(highs, lows, closes), [highs, lows, closes]);
  const hvArr = useMemo(() => histVol(closes, 20), [closes]);
  const vwapProxy = useMemo(() => {
    let pv = 0, vv = 0;
    for (let i = 0; i < closes.length; i++) { const tp = (highs[i] + lows[i] + closes[i]) / 3; pv += tp * vols[i]; vv += vols[i]; }
    return vv === 0 ? null : pv / vv;
  }, [highs, lows, closes, vols]);
  const pp = useMemo(() => (closes.length ? pivotPoints(highs, lows, closes) : null), [highs, lows, closes]);
  const don = useMemo(() => (highs.length ? donchian(highs, lows, 20) : null), [highs, lows]);
  const kel = useMemo(() => (closes.length ? keltner(highs, lows, closes, 20, 2) : null), [highs, lows, closes]);
  const fib = useMemo(() => (highs.length ? fibLevels(highs, lows) : null), [highs, lows]);
  const ichi = useMemo(() => (closes.length ? ichimoku(highs, lows, closes) : null), [highs, lows, closes]);

  const last = closes.length ? closes[closes.length - 1] : null;
  const prev = closes.length > 1 ? closes[closes.length - 2] : null;
  const lastIdx = closes.length - 1;

  const benchCloses = useMemo(() => (nepseHist?.c ?? []).map(Number).filter((x) => Number.isFinite(x)), [nepseHist]);

  const risk = useMemo(() => {
    const n = closes.length;
    if (n < 30) return null;
    // aligned returns: use min length
    const m = Math.min(n, benchCloses.length);
    const sR = closes.slice(n - m).map((c, i, a) => (i === 0 ? 0 : (c - a[i - 1]) / a[i - 1])).slice(1);
    const bR = benchCloses.slice(benchCloses.length - m).map((c, i, a) => (i === 0 ? 0 : (c - a[i - 1]) / a[i - 1])).slice(1);
    const len = Math.min(sR.length, bR.length);
    const sr = sR.slice(sR.length - len);
    const br = bR.slice(bR.length - len);
    // beta
    const meanS = sr.reduce((a, b) => a + b, 0) / len;
    const meanB = br.reduce((a, b) => a + b, 0) / len;
    let cov = 0, varB = 0;
    for (let i = 0; i < len; i++) { cov += (sr[i] - meanS) * (br[i] - meanB); varB += (br[i] - meanB) ** 2; }
    const beta = varB === 0 ? null : cov / varB;
    // volatility annualized
    let vSum = 0; for (const r of sr) vSum += (r - meanS) ** 2;
    const sd = Math.sqrt(vSum / len);
    const vol = sd * Math.sqrt(252) * 100;
    // max drawdown
    let peak = closes[0], mdd = 0;
    for (const c of closes) { if (c > peak) peak = c; const dd = (c - peak) / peak; if (dd < mdd) mdd = dd; }
    // VaR 95% (historical, loss-side)
    const sortedR = [...sr].sort((a, b) => a - b);
    const idx95 = Math.floor(0.05 * sortedR.length);
    const var95 = sortedR[idx95] ?? 0;
    const idx99 = Math.floor(0.01 * sortedR.length);
    const var99 = sortedR[idx99] ?? 0;
    // sharpe/sortino (rf=0 assumption)
    const sharpe = sd === 0 ? null : (meanS / sd) * Math.sqrt(252);
    let downSum = 0, downN = 0;
    for (const r of sr) { if (r < 0) { downSum += r * r; downN++; } }
    const downSd = downN ? Math.sqrt(downSum / downN) : 0;
    const sortino = downSd === 0 ? null : (meanS / downSd) * Math.sqrt(252);
    return { beta, vol, mdd: mdd * 100, var95: var95 * 100, var99: var99 * 100, sharpe, sortino };
  }, [closes, benchCloses]);

  const rrg = useMemo(() => {
    if (closes.length < 20 || benchCloses.length < 20) return null;
    const m = Math.min(closes.length, benchCloses.length);
    const sc = closes.slice(closes.length - m);
    const bc = benchCloses.slice(benchCloses.length - m);
    const rs = sc.map((c, i) => c / bc[i]);
    // normalize to 100 around mean
    const mean = rs.reduce((a, b) => a + b, 0) / rs.length;
    const rsRatio = (rs[rs.length - 1] / mean) * 100;
    // momentum = rate of change of rsRatio over last 10
    const look = Math.min(10, rs.length - 1);
    const prevRs = rs[rs.length - 1 - look];
    const prevMean = rs.slice(0, rs.length - look).reduce((a, b) => a + b, 0) / (rs.length - look);
    const prevRatio = (prevRs / prevMean) * 100;
    const rsMom = prevRatio === 0 ? 100 : (rsRatio / prevRatio) * 100;
    let quadrant = "Lagging";
    if (rsRatio >= 100 && rsMom >= 100) quadrant = "Leading";
    else if (rsRatio >= 100 && rsMom < 100) quadrant = "Weakening";
    else if (rsRatio < 100 && rsMom >= 100) quadrant = "Improving";
    return { rsRatio, rsMom, quadrant };
  }, [closes, benchCloses]);

  const signal = useMemo(() => {
    if (closes.length < 20) return null;
    const r = rsiArr[lastIdx];
    const m = mfiArr[lastIdx];
    const c = cmfArr[lastIdx];
    const macdH = macdObj.hist[lastIdx];
    let score = 0;
    const ev: string[] = [];
    if (r != null) { if (r < 30) { score += 1; ev.push("RSI oversold"); } else if (r > 70) { score -= 1; ev.push("RSI overbought"); } }
    if (m != null) { if (m < 20) { score += 1; ev.push("MFI oversold"); } else if (m > 80) { score -= 1; ev.push("MFI overbought"); } }
    if (c != null) { if (c > 0.1) { score += 1; ev.push("CMF positive"); } else if (c < -0.1) { score -= 1; ev.push("CMF negative"); } }
    if (macdH != null) { if (macdH > 0) { score += 1; ev.push("MACD bullish"); } else { score -= 1; ev.push("MACD bearish"); } }
    if (last != null && sma50[lastIdx] != null) { if (last > (sma50[lastIdx] as number)) { score += 1; ev.push("Price above SMA50"); } else { score -= 1; ev.push("Price below SMA50"); } }
    let label = "Neutral";
    if (score >= 3) label = "Strong Positive";
    else if (score >= 1) label = "Positive";
    else if (score === 0) label = "Early Watch";
    else if (score >= -2) label = "Negative";
    else label = "Negative";
    if (closes.length < 20) label = "Unavailable";
    return { score, label, evidence: ev };
  }, [closes, rsiArr, mfiArr, cmfArr, macdObj, sma50, last, lastIdx]);

  const fmt = (x: number | null | undefined) => (x != null && Number.isFinite(x) ? x.toFixed(2) : "—");

  const daily = sec?.details?.securityDailyTradeDto;
  const securityName = sec?.details?.security?.securityName ?? selected;
  const sector = sec?.details?.security?.sectorName ?? "—";

  const ltp = daily?.lastTradedPrice || last || 0;
  const prevClose = daily?.previousClose || prev || 0;
  const change = ltp - prevClose;
  const changePct = prevClose ? (change / prevClose) * 100 : 0;

  // floorsheet aggregation
  const floorItems: any[] = Array.isArray(floor?.content) ? floor.content : Array.isArray(floor?.data) ? floor.data : Array.isArray(floor) ? floor : [];
  const brokerAgg = useMemo(() => {
    const map = new Map<string, { buyQty: number; sellQty: number; buyVal: number; sellVal: number }>();
    for (const it of floorItems) {
      const b = String(it.buyerMemberId ?? it.buyerBroker ?? it.buyer ?? "—");
      const s = String(it.sellerMemberId ?? it.sellerBroker ?? it.seller ?? "—");
      const q = Number(it.contractQuantity ?? it.quantity ?? 0);
      const amt = Number(it.contractAmount ?? it.amount ?? 0);
      if (!map.has(b)) map.set(b, { buyQty: 0, sellQty: 0, buyVal: 0, sellVal: 0 });
      if (!map.has(s)) map.set(s, { buyQty: 0, sellQty: 0, buyVal: 0, sellVal: 0 });
      const bb = map.get(b)!; bb.buyQty += q; bb.buyVal += amt;
      const ss = map.get(s)!; ss.sellQty += q; ss.sellVal += amt;
    }
    return [...map.entries()]
      .map(([id, v]) => ({ id, netQty: v.buyQty - v.sellQty, netVal: v.buyVal - v.sellVal, buyQty: v.buyQty, sellQty: v.sellQty, buyVal: v.buyVal, sellVal: v.sellVal }))
      .sort((a, b) => b.netVal - a.netVal);
  }, [floorItems]);

  const totalBuyQty = floorItems.reduce((s, it) => s + Number(it.contractQuantity ?? it.quantity ?? 0), 0);
  const totalSellQty = totalBuyQty; // matched
  const totalVal = floorItems.reduce((s, it) => s + Number(it.contractAmount ?? it.amount ?? 0), 0);

  return (
    <div className="mx-auto max-w-[1280px] px-3 py-4" style={{ background: "#F3F6F9", color: "#172B3A", "--up": "#087443", "--down": "#B42332", "--profit": "#087443", "--loss": "#B42332", "--primary": "#087443", "--surface": "#FFFFFF", "--border": "#E3E9EF", "--text-primary": "#172B3A", "--text-secondary": "#64748B", "--text-muted": "#64748B", "--surface-2": "#F3F6F9", "--background": "#F3F6F9" } as React.CSSProperties}>
      <div className="mb-3">
        <h1 className="text-[18px] font-bold text-foreground">ABOUT STOCK</h1>
        <p className="text-[11px] text-muted">Complete NEPSE stock intelligence — search a stock to begin</p>
      </div>

      <div className="relative mb-4">
        <input
          value={searchQ}
          onChange={(e) => { setSearchQ(e.target.value); setShowSug(true); }}
          onFocus={() => setShowSug(true)}
          placeholder="Search symbol or company name…"
          className="h-9 w-full max-w-md rounded-md border border-border bg-background px-3 text-sm outline-none focus:border-primary"
        />
        {showSug && suggestions.length > 0 && (
          <div className="absolute z-20 mt-1 max-h-64 w-full max-w-md overflow-auto rounded-md border border-border bg-surface shadow-lg">
            {suggestions.map((s) => (
              <button
                key={s.symbol}
                type="button"
                onClick={() => { loadStock(s.symbol, adjustMode); setSearchQ(s.symbol); setShowSug(false); }}
                className="flex w-full items-center justify-between px-3 py-2 text-left text-sm hover:bg-surface-2"
              >
                <span className="font-semibold text-foreground">{s.symbol}</span>
                <span className="truncate text-xs text-muted">{s.securityName ?? s.name ?? ""}</span>
              </button>
            ))}
          </div>
        )}
      </div>

      {loading && <div className="py-6 text-center text-sm text-muted">Loading {selected}…</div>}
      {err && <div className="py-4 text-center text-sm text-down">{err}</div>}

      {selected && !loading && (
        <>
          <div className="mb-3 rounded-lg border border-border bg-surface px-3 py-3">
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div>
                <div className="text-[20px] font-bold text-foreground">{selected}</div>
                <div className="text-[12px] text-muted">{securityName} · {sector}</div>
              </div>
              <div className="text-right">
                <div className="text-[20px] font-bold tabular-nums text-foreground">{ltp ? ltp.toFixed(2) : "—"}</div>
                <div className={`text-[12px] font-semibold tabular-nums ${change >= 0 ? "text-up" : "text-down"}`}>
                  {change >= 0 ? "+" : ""}{change.toFixed(2)} ({changePct.toFixed(2)}%)
                </div>
              </div>
            </div>
            <div className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1 text-[12px] sm:grid-cols-4">
              <KV label="Open" v={daily?.openPrice ?? hist?.o?.at(-1)} />
              <KV label="High" v={daily?.highPrice ?? hist?.h?.at(-1)} />
              <KV label="Low" v={daily?.lowPrice ?? hist?.l?.at(-1)} />
              <KV label="Prev Close" v={daily?.previousClose ?? prev} />
              <KV label="Volume" v={daily?.totalTradeQuantity ?? hist?.v?.at(-1)} />
              <KV label="Trades" v={daily?.totalTrades} />
              <KV label="52W High" v={daily?.fiftyTwoWeekHigh} />
              <KV label="52W Low" v={daily?.fiftyTwoWeekLow} />
              <KV label="Market Cap" v={sec?.details?.marketCapitalization} />
              <KV label="Listed Shares" v={sec?.details?.stockListedShares} />
            </div>
          </div>

          <div className="mb-3 flex flex-wrap items-center gap-1 rounded-lg border border-border bg-surface p-1">
            <button
              type="button"
              onClick={() => setAdjustMode((m) => (m === "adj" ? "unadj" : "adj"))}
              className={`ml-auto rounded-md px-2.5 py-1 text-[11px] font-semibold transition ${adjustMode === "adj" ? "bg-primary text-white" : "bg-surface-2 text-muted hover:text-foreground"}`}
              title="Toggle adjusted / unadjusted prices"
            >
              {adjustMode === "adj" ? "Adjusted" : "Unadjusted"}
            </button>
            {TABS.map((t) => (
              <button
                key={t}
                onClick={() => setTab(t)}
                className={`rounded-md px-2.5 py-1 text-[11px] font-semibold transition ${tab === t ? "bg-primary text-white" : "text-muted hover:text-foreground"}`}
              >
                {t}
              </button>
            ))}
          </div>

          {tab === "Overview" && (
            <Panel title="Overview">
              <div className="grid gap-2 sm:grid-cols-2">
                <Info label="Symbol" value={selected} />
                <Info label="Company" value={securityName} />
                <Info label="Sector" value={sector} />
                <Info label="LTP" value={ltp ? ltp.toFixed(2) : "—"} />
                <BarMetric label="RSI 14" value={rsiArr[lastIdx]} min={0} max={100} />
                <BarMetric label="MFI 14" value={mfiArr[lastIdx]} min={0} max={100} />
                <BarMetric label="CMF 20" value={cmfArr[lastIdx]} min={-1} max={1} />
                <BarMetric label="MACD Hist" value={macdObj.hist[lastIdx]} min={-5} max={5} />
                <BarMetric label="ATR 14" value={atrArr[lastIdx]} min={0} max={Math.max(1, (atrArr[lastIdx] ?? 1) * 2)} />
                <BarMetric label="Stoch %K" value={stoch.k[lastIdx]} min={0} max={100} />
              </div>
              <div className="mt-3 grid gap-2 sm:grid-cols-2">
                <Info label="Smart Money Signal" value={signal?.label ?? "—"} />
                <Info label="Signal Score" value={signal ? String(signal.score) : "—"} />
                <Info label="RRG Quadrant" value={rrg?.quadrant ?? "—"} />
                <Info label="RS-Ratio" value={rrg ? rrg.rsRatio.toFixed(2) : "—"} />
                <Info label="RS-Momentum" value={rrg ? rrg.rsMom.toFixed(2) : "—"} />
                <Info label="Beta" value={risk ? fmt(risk.beta) : "—"} />
                <Info label="Volatility (ann.)" value={risk ? risk.vol.toFixed(2) + "%" : "—"} />
                <Info label="Max Drawdown" value={risk ? risk.mdd.toFixed(2) + "%" : "—"} />
                <Info label="VaR 95%" value={risk ? risk.var95.toFixed(2) + "%" : "—"} />
                <Info label="VaR 99%" value={risk ? risk.var99.toFixed(2) + "%" : "—"} />
                <Info label="Sharpe" value={risk && risk.sharpe != null ? risk.sharpe.toFixed(2) : "—"} />
                <Info label="Sortino" value={risk && risk.sortino != null ? risk.sortino.toFixed(2) : "—"} />
              </div>
              {signal?.evidence?.length ? (
                <p className="mt-2 text-[11px] text-muted">Evidence: {signal.evidence.join(", ")}</p>
              ) : null}
              <div className="mt-3 grid gap-2 sm:grid-cols-2">
                <Info label="Data Quality" value={hist?.s === "ok" ? "OK" : "Unavailable"} />
                <Info label="History Bars" value={hist?.t?.length ?? 0} />
                <Info label="Floorsheet Trades" value={floorItems.length} />
                <Info label="Last Verified" value={hist?.lastVerified ? new Date(hist.lastVerified).toLocaleString() : "—"} />
              </div>
              <div className="mt-3 flex flex-wrap gap-2 text-[12px]">
                <Link href={`/stock/${encodeURIComponent(selected)}`} className="rounded bg-primary px-3 py-1 font-semibold text-white">Stock Page</Link>
                <Link href={`/chart?symbol=${encodeURIComponent(selected)}`} className="rounded border border-border px-3 py-1 font-semibold">Chart</Link>
              </div>
            </Panel>
          )}

          {tab === "Basic Info" && (
            <Panel title="Basic Info">
              <div className="grid gap-2 sm:grid-cols-2">
                <Info label="Symbol" value={selected} />
                <Info label="Company" value={securityName} />
                <Info label="Sector" value={sector} />
                <Info label="Listed Shares" value={sec?.details?.stockListedShares != null ? sec.details.stockListedShares.toLocaleString() : "—"} />
                <Info label="Market Cap" value={sec?.details?.marketCapitalization != null ? sec.details.marketCapitalization.toLocaleString() : "—"} />
                <Info label="LTP" value={ltp ? ltp.toFixed(2) : "—"} />
              </div>
            </Panel>
          )}

                        {tab === "Technical" && (
            <Panel title="Technical Indicators">
              <div className="mb-2">
                <Link href={`/chart?symbol=${encodeURIComponent(selected)}&interval=1D`} className="inline-block rounded border border-border bg-white px-3 py-1 text-[12px] font-semibold text-primary">Open Advanced Chart</Link>
              </div>
              {closes.length > 0 && (
                <div className="mb-3 rounded-md border border-border bg-white p-2">
                  <div className="mb-1 text-[11px] font-semibold text-muted">Price (last 60 sessions) + Volume</div>
                  <svg width="100%" height="220" viewBox="0 0 600 220" className="w-full">
                    {(() => {
                      const bars = (hist?.t ?? []).slice(-60);
                      const o = (hist?.o ?? []).slice(-60);
                      const h = (hist?.h ?? []).slice(-60);
                      const l = (hist?.l ?? []).slice(-60);
                      const c = (hist?.c ?? []).slice(-60);
                      const v = (hist?.v ?? []).slice(-60);
                      if (!bars.length) return null;
                      const minP = Math.min(...l.map(Number));
                      const maxP = Math.max(...h.map(Number));
                      const range = maxP - minP || 1;
                      const maxV = Math.max(...v.map(Number), 1);
                      const bw = 600 / bars.length;
                      const volH = 50;
                      return (
                        <>
                          {bars.map((_, i) => {
                            const x = i * bw + bw / 2;
                            const hi = ((maxP - Number(h[i])) / range) * 160 + 10;
                            const lo = ((maxP - Number(l[i])) / range) * 160 + 10;
                            const op = ((maxP - Number(o[i])) / range) * 160 + 10;
                            const cl = ((maxP - Number(c[i])) / range) * 160 + 10;
                            const up = Number(c[i]) >= Number(o[i]);
                            const color = up ? "#087443" : "#B42332";
                            const top = Math.min(op, cl);
                            const bot = Math.max(op, cl);
                            const volHh = (Number(v[i]) / maxV) * (volH - 4);
                            return (
                              <g key={i}>
                                <line x1={x} y1={hi} x2={x} y2={lo} stroke={color} strokeWidth={1} />
                                <rect x={x - bw * 0.35} y={top} width={bw * 0.7} height={Math.max(1, bot - top)} fill={color} />
                                <rect x={x - bw * 0.35} y={215 - volHh} width={bw * 0.7} height={Math.max(1, volHh)} fill={color} opacity={0.85} />
                              </g>
                            );
                          })}
                          <line x1={0} y1={172} x2={600} y2={172} stroke="#E3E9EF" strokeWidth={1} />
                        </>
                      );
                    })()}
                  </svg>
                </div>
              )}
              <div className="grid gap-2 sm:grid-cols-3">
                <Info label="RSI 14" value={fmt(rsiArr[lastIdx])} />
                <Info label="MFI 14" value={fmt(mfiArr[lastIdx])} />
                <Info label="CMF 20" value={fmt(cmfArr[lastIdx])} />
                <Info label="MACD" value={fmt(macdObj.line[lastIdx])} />
                <Info label="Signal" value={fmt(macdObj.signal[lastIdx])} />
                <Info label="Histogram" value={fmt(macdObj.hist[lastIdx])} />
                <Info label="ATR 14" value={fmt(atrArr[lastIdx])} />
                <Info label="Stoch %K" value={fmt(stoch.k[lastIdx])} />
                <Info label="Stoch %D" value={fmt(stoch.d[lastIdx])} />
                <Info label="SMA 20" value={fmt(sma20[lastIdx])} />
                <Info label="SMA 50" value={fmt(sma50[lastIdx])} />
                <Info label="SMA 200" value={fmt(sma200[lastIdx])} />
                <Info label="EMA 9" value={fmt(ema9[lastIdx])} />
                <Info label="EMA 20" value={fmt(ema20[lastIdx])} />
                <Info label="BB Upper" value={fmt(bb.upper[lastIdx])} />
                <Info label="BB Middle" value={fmt(bb.middle[lastIdx])} />
                <Info label="BB Lower" value={fmt(bb.lower[lastIdx])} />
                <Info label="OBV" value={obvArr.length ? obvArr[obvArr.length - 1].toLocaleString() : "—"} />
                <Info label="Vol SMA20" value={fmt(volSma20[lastIdx])} />
                <Info label="Rel Volume" value={volSma20[lastIdx] ? ((vols[lastIdx] / (volSma20[lastIdx] as number)).toFixed(2)) : "—"} />
                <Info label="Vol SMA5" value={fmt(volSma5[lastIdx])} />
                <Info label="Vol SMA10" value={fmt(volSma10[lastIdx])} />
                <Info label="Vol SMA20" value={fmt(volSma20[lastIdx])} />
                <Info label="Vol SMA50" value={fmt(volSma50[lastIdx])} />
                <Info label="Volume Z-Score" value={fmt(vzArr[lastIdx])} />
                <Info label="Volume ROC" value={fmt(vrocArr[lastIdx])} />
                <Info label="ADX" value={fmt(adxObj.adx[lastIdx])} />
                <Info label="+DI" value={fmt(adxObj.pdi[lastIdx])} />
                <Info label="-DI" value={fmt(adxObj.mdi[lastIdx])} />
                <Info label="Williams %R" value={fmt(willR[lastIdx])} />
                <Info label="ROC 12" value={fmt(rocArr[lastIdx])} />
                <Info label="Momentum" value={fmt(momArr[lastIdx])} />
                <Info label="PVT" value={fmt(pvtArr[lastIdx])} />
                <Info label="Force Index" value={fmt(fiArr[lastIdx])} />
                <Info label="Ease of Movement" value={fmt(eomArr[lastIdx])} />
                <Info label="ADL" value={fmt(adlArr[lastIdx])} />
                <Info label="VWAP (proxy)" value={fmt(vwapProxy)} />
                <Info label="CCI 20" value={fmt(cciArr[lastIdx])} />
                <Info label="Parabolic SAR" value={fmt(psarArr[lastIdx])} />
                <Info label="Hist Vol (20)" value={fmt(hvArr[lastIdx])} />
                <Info label="Pivot PP" value={fmt(pp?.pp ?? null)} />
                <Info label="Pivot R1" value={fmt(pp?.r1 ?? null)} />
                <Info label="Pivot S1" value={fmt(pp?.s1 ?? null)} />
                <Info label="Pivot R2" value={fmt(pp?.r2 ?? null)} />
                <Info label="Pivot S2" value={fmt(pp?.s2 ?? null)} />
                <Info label="Donchian Upper" value={fmt(don?.upper ?? null)} />
                <Info label="Donchian Lower" value={fmt(don?.lower ?? null)} />
                <Info label="Keltner Upper" value={fmt(kel?.upper ?? null)} />
                <Info label="Keltner Lower" value={fmt(kel?.lower ?? null)} />
                <Info label="Fib 0.236" value={fmt(fib?.f236 ?? null)} />
                <Info label="Fib 0.382" value={fmt(fib?.f382 ?? null)} />
                <Info label="Fib 0.5" value={fmt(fib?.f500 ?? null)} />
                <Info label="Fib 0.618" value={fmt(fib?.f618 ?? null)} />
                <Info label="Ichimoku Tenkan" value={fmt(ichi?.tenkan ?? null)} />
                <Info label="Ichimoku Kijun" value={fmt(ichi?.kijun ?? null)} />
                <Info label="Ichimoku SpanA" value={fmt(ichi?.spanA ?? null)} />
                <Info label="Ichimoku SpanB" value={fmt(ichi?.spanB ?? null)} />
              </div>
              <div className="mt-3 grid gap-2 sm:grid-cols-3">
                <Info label="Beta" value={risk ? fmt(risk.beta) : "—"} />
                <Info label="Volatility" value={risk ? risk.vol.toFixed(2) + "%" : "—"} />
                <Info label="Max Drawdown" value={risk ? risk.mdd.toFixed(2) + "%" : "—"} />
                <Info label="VaR 95%" value={risk ? risk.var95.toFixed(2) + "%" : "—"} />
                <Info label="VaR 99%" value={risk ? risk.var99.toFixed(2) + "%" : "—"} />
                <Info label="Sharpe" value={risk && risk.sharpe != null ? risk.sharpe.toFixed(2) : "—"} />
                <Info label="Sortino" value={risk && risk.sortino != null ? risk.sortino.toFixed(2) : "—"} />
              </div>
            </Panel>
          )}

          {tab === "Fundamental" && (
            <Panel title="Fundamental">
              {fund?.fundamental ? (
                <>
                  <div className="grid gap-2 sm:grid-cols-2">
                    {(() => {
                      const f = fund.fundamental;
                      const price = Number(f.market_price ?? ltp);
                      const eps = Number(f.eps ?? f.eps_fy ?? f.eps_quarter);
                      const bv = Number(f.book_value);
                      const div = Number(f.dividend_pct);
                      const items: [string, string][] = [];
                      if (Number.isFinite(eps) && eps !== 0) items.push(["EPS", eps.toFixed(2)]);
                      if (Number.isFinite(price) && Number.isFinite(eps) && eps !== 0) items.push(["P/E (calc)", (price / eps).toFixed(2)]);
                      if (Number.isFinite(bv) && bv !== 0) items.push(["Book Value", bv.toFixed(2)]);
                      if (Number.isFinite(price) && Number.isFinite(bv) && bv !== 0) items.push(["P/B (calc)", (price / bv).toFixed(2)]);
                      if (Number.isFinite(div)) items.push(["Dividend %", div.toFixed(2)]);
                      if (Number.isFinite(price) && Number.isFinite(div) && price !== 0) items.push(["Dividend Yield", ((div / price) * 100).toFixed(2) + "%"]);
                      if (Number.isFinite(eps) && Number.isFinite(price) && price !== 0) items.push(["Earnings Yield", ((eps / price) * 100).toFixed(2) + "%"]);
                      if (f.roe != null) items.push(["ROE", Number(f.roe).toFixed(2)]);
                      if (f.debt_equity != null) items.push(["Debt/Equity", Number(f.debt_equity).toFixed(2)]);
                      if (f.net_profit != null) items.push(["Net Profit", Number(f.net_profit).toLocaleString()]);
                      if (f.paid_up_capital != null) items.push(["Paid-up Capital", Number(f.paid_up_capital).toLocaleString()]);
                      if (f.shares_outstanding != null) items.push(["Shares Outstd", Number(f.shares_outstanding).toLocaleString()]);
                      if (f.market_cap != null) items.push(["Market Cap", Number(f.market_cap).toLocaleString()]);
                      return items.map(([k, v]) => <Info key={k} label={k} value={v} />);
                    })()}
                  </div>
                  <div className="mt-3 rounded-md bg-surface-2/40 p-2 text-[11px] text-muted">
                    Sector template: {sector.toLowerCase().includes("bank") ? "Commercial Bank" : sector.toLowerCase().includes("hydro") ? "Hydropower" : sector.toLowerCase().includes("insur") ? "Insurance" : "General"}
                  </div>
                  <details className="mt-3">
                    <summary className="cursor-pointer text-[11px] text-muted">All raw fields</summary>
                    <div className="mt-2 grid gap-2 sm:grid-cols-2">
                      {Object.entries(fund.fundamental).map(([k, v]) => (
                        <Info key={k} label={k} value={typeof v === "number" ? v.toFixed(2) : String(v ?? "—")} />
                      ))}
                    </div>
                  </details>
                </>
              ) : (
                <p className="text-[12px] text-muted">No fundamental data available for this symbol.</p>
              )}
            </Panel>
          )}

          {tab === "RRG" && (
            <Panel title="RRG / Sector Rotation (vs NEPSE)">
              <div className="grid gap-2 sm:grid-cols-2">
                <Info label="RS-Ratio" value={rrg ? rrg.rsRatio.toFixed(2) : "—"} />
                <Info label="RS-Momentum" value={rrg ? rrg.rsMom.toFixed(2) : "—"} />
                <Info label="Quadrant" value={rrg?.quadrant ?? "—"} />
              </div>
              <p className="mt-2 text-[11px] text-muted">Leading: RS≥100 & Mom≥100 · Weakening: RS≥100 & Mom&lt;100 · Improving: RS&lt;100 & Mom≥100 · Lagging: both &lt;100.</p>
              <Link href="/sector-rotation" className="mt-2 inline-block rounded bg-primary px-3 py-1 text-[12px] font-semibold text-white">Open Sector Rotation</Link>
            </Panel>
          )}

          {tab === "Broker" && (
            <Panel title="Broker (from recent floorsheet)">
              {brokerAgg.length === 0 ? (
                <p className="text-[12px] text-muted">No floorsheet data.</p>
              ) : (
                <>
                  <div className="mb-3">
                    <div className="mb-1 text-[11px] font-semibold text-muted">Net Value by Broker (Cr)</div>
                    <svg width="100%" height={Math.max(120, brokerAgg.slice(0, 12).length * 20)} viewBox={`0 0 400 ${Math.max(120, brokerAgg.slice(0, 12).length * 20)}`} className="w-full">
                      {(() => {
                        const rows = brokerAgg.slice(0, 12);
                        const max = Math.max(...rows.map((r) => Math.abs(r.netVal)), 1);
                        return rows.map((r, i) => {
                          const y = i * 20 + 4;
                          const w = (Math.abs(r.netVal) / max) * 180;
                          const color = r.netVal >= 0 ? "#087443" : "#B42332";
                          const x = r.netVal >= 0 ? 200 : 200 - w;
                          return (
                            <g key={r.id}>
                              <text x={r.netVal >= 0 ? 196 : 396} y={y + 12} fontSize="9" textAnchor={r.netVal >= 0 ? "end" : "start"} fill="#94A3B8">{r.id}</text>
                              <rect x={x} y={y} width={w} height={12} fill={color} rx={2} />
                            </g>
                          );
                        });
                      })()}
                      <line x1={200} y1={0} x2={200} y2={Math.max(120, brokerAgg.slice(0, 12).length * 20)} stroke="#26364A" strokeWidth={1} />
                    </svg>
                  </div>
                  <div className="max-h-[360px] overflow-auto rounded border border-border">
                    <table className="w-full text-xs">
                      <thead className="bg-surface-2/40">
                        <tr>
                          <th className="px-2 py-1 text-left">Broker</th>
                          <th className="px-2 py-1 text-right">Buy Qty</th>
                          <th className="px-2 py-1 text-right">Sell Qty</th>
                          <th className="px-2 py-1 text-right">Net Qty</th>
                          <th className="px-2 py-1 text-right">Net Value</th>
                        </tr>
                      </thead>
                      <tbody>
                        {brokerAgg.slice(0, 30).map((b) => (
                          <tr key={b.id} className="border-t border-border/50">
                            <td className="px-2 py-1 font-semibold">{b.id}</td>
                            <td className="px-2 py-1 text-right tabular-nums">{b.buyQty.toLocaleString()}</td>
                            <td className="px-2 py-1 text-right tabular-nums">{b.sellQty.toLocaleString()}</td>
                            <td className={`px-2 py-1 text-right tabular-nums ${b.netQty >= 0 ? "text-up" : "text-down"}`}>{b.netQty.toLocaleString()}</td>
                            <td className={`px-2 py-1 text-right tabular-nums ${b.netVal >= 0 ? "text-up" : "text-down"}`}>{(b.netVal / 1e7).toFixed(2)} Cr</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </>
              )}
            </Panel>
          )}

          {tab === "Buy/Sell Vol" && (
            <Panel title="Buy/Sell Volume">
              <div className="grid gap-2 sm:grid-cols-3">
                <Info label="Total Buy Qty" value={totalBuyQty.toLocaleString()} />
                <Info label="Total Sell Qty" value={totalSellQty.toLocaleString()} />
                <Info label="Total Value" value={(totalVal / 1e7).toFixed(2) + " Cr"} />
                <Info label="Trades" value={floorItems.length} />
                <Info label="Buy/Sell Ratio" value={totalSellQty ? (totalBuyQty / totalSellQty).toFixed(2) : "—"} />
              </div>
            </Panel>
          )}

          {tab === "Bulk Tnx" && (
            <Panel title="Bulk Transactions (≥ large)">
              <div className="max-h-[360px] overflow-auto rounded border border-border">
                <table className="w-full text-xs">
                  <thead className="bg-surface-2/40">
                    <tr>
                      <th className="px-2 py-1 text-left">Buyer</th>
                      <th className="px-2 py-1 text-left">Seller</th>
                      <th className="px-2 py-1 text-right">Qty</th>
                      <th className="px-2 py-1 text-right">Amount</th>
                    </tr>
                  </thead>
                  <tbody>
                    {floorItems
                      .filter((it) => Number(it.contractQuantity ?? it.quantity ?? 0) >= 1000)
                      .slice(0, 50)
                      .map((it, i) => (
                        <tr key={i} className="border-t border-border/50">
                          <td className="px-2 py-1">{it.buyerMemberId ?? it.buyerBroker ?? "—"}</td>
                          <td className="px-2 py-1">{it.sellerMemberId ?? it.sellerBroker ?? "—"}</td>
                          <td className="px-2 py-1 text-right tabular-nums">{Number(it.contractQuantity ?? it.quantity ?? 0).toLocaleString()}</td>
                          <td className="px-2 py-1 text-right tabular-nums">{(Number(it.contractAmount ?? it.amount ?? 0) / 1e7).toFixed(2)} Cr</td>
                        </tr>
                      ))}
                  </tbody>
                </table>
              </div>
            </Panel>
          )}

          {tab === "Floorsheet" && (
            <Panel title="Floorsheet (recent)">
              <div className="max-h-[360px] overflow-auto rounded border border-border">
                <table className="w-full text-xs">
                  <thead className="bg-surface-2/40">
                    <tr>
                      <th className="px-2 py-1 text-left">Buyer</th>
                      <th className="px-2 py-1 text-left">Seller</th>
                      <th className="px-2 py-1 text-right">Qty</th>
                      <th className="px-2 py-1 text-right">Rate</th>
                      <th className="px-2 py-1 text-right">Amount</th>
                    </tr>
                  </thead>
                  <tbody>
                    {floorItems.slice(0, 50).map((it, i) => (
                      <tr key={i} className="border-t border-border/50">
                        <td className="px-2 py-1">{it.buyerMemberId ?? it.buyerBroker ?? "—"}</td>
                        <td className="px-2 py-1">{it.sellerMemberId ?? it.sellerBroker ?? "—"}</td>
                        <td className="px-2 py-1 text-right tabular-nums">{Number(it.contractQuantity ?? it.quantity ?? 0).toLocaleString()}</td>
                        <td className="px-2 py-1 text-right tabular-nums">{Number(it.contractRate ?? it.rate ?? 0).toFixed(2)}</td>
                        <td className="px-2 py-1 text-right tabular-nums">{(Number(it.contractAmount ?? it.amount ?? 0) / 1e7).toFixed(2)} Cr</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Panel>
          )}

          {tab === "Price Log" && (
            <Panel title="Price Log">
              <div className="max-h-[420px] overflow-auto rounded border border-border">
                <table className="w-full text-xs">
                  <thead className="bg-surface-2/40">
                    <tr>
                      <th className="px-2 py-1 text-left">Date</th>
                      <th className="px-2 py-1 text-right">Open</th>
                      <th className="px-2 py-1 text-right">High</th>
                      <th className="px-2 py-1 text-right">Low</th>
                      <th className="px-2 py-1 text-right">Close</th>
                      <th className="px-2 py-1 text-right">Volume</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(hist?.t ?? []).map((t, i) => (
                      <tr key={i} className="border-t border-border/50">
                        <td className="px-2 py-1">{new Date(t * 1000).toISOString().slice(0, 10)}</td>
                        <td className="px-2 py-1 text-right tabular-nums">{hist?.o?.[i]?.toFixed(2)}</td>
                        <td className="px-2 py-1 text-right tabular-nums">{hist?.h?.[i]?.toFixed(2)}</td>
                        <td className="px-2 py-1 text-right tabular-nums">{hist?.l?.[i]?.toFixed(2)}</td>
                        <td className="px-2 py-1 text-right tabular-nums">{hist?.c?.[i]?.toFixed(2)}</td>
                        <td className="px-2 py-1 text-right tabular-nums">{hist?.v?.[i]?.toLocaleString?.()}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Panel>
          )}

          {tab === "Scanner" && (
            <Panel title="Scanner">
              <p className="text-[12px] text-muted">Full-market daily/weekly/monthly signal scanner.</p>
              {scanData ? (
                <div className="mt-2 grid gap-2 sm:grid-cols-2">
                  <Info label="Total Eligible" value={scanData.totalStocks ?? "—"} />
                  <Info label="Scanned" value={scanData.stocksScanned ?? "—"} />
                  <Info label="Pending" value={scanData.stocksPending ?? "—"} />
                  <Info label="Failed" value={scanData.stocksFailed ?? "—"} />
                  <Info label="Coverage %" value={scanData.totalStocks ? (((scanData.stocksScanned ?? 0) / scanData.totalStocks) * 100).toFixed(1) + "%" : "—"} />
                  <Info label="Mercury Signals" value={scanData.mercurySignals ?? "—"} />
                  <Info label="Venus Signals" value={scanData.venusSignals ?? "—"} />
                  <Info label="Last Scan" value={scanData.lastScanTime ? new Date(scanData.lastScanTime).toLocaleString() : "—"} />
                  {Array.isArray(scanData.failedSymbols) && scanData.failedSymbols.length ? (
                    <p className="col-span-2 text-[11px] text-down">Failed: {scanData.failedSymbols.map((f: any) => f.symbol ?? f).join(", ")}</p>
                  ) : null}
                </div>
              ) : (
                <p className="text-[12px] text-muted">Loading scan data…</p>
              )}
              <Link href="/scanner" className="mt-2 inline-block rounded bg-primary px-3 py-1 text-[12px] font-semibold text-white">Open Scanner</Link>
              <Link href={`/chart?symbol=${encodeURIComponent(selected)}&interval=1D`} className="mt-2 ml-2 inline-block rounded border border-border bg-white px-3 py-1 text-[12px] font-semibold text-primary">Open Advanced Chart</Link>
            </Panel>
          )}

          {tab === "Company" && (
            <Panel title="Company">
              {fund?.news?.length ? (
                <ul className="space-y-1 text-[12px]">
                  {fund.news.slice(0, 10).map((n: any, i: number) => (
                    <li key={i} className="rounded bg-surface-2/40 px-2 py-1">{n.title ?? n.headline ?? JSON.stringify(n).slice(0, 80)}</li>
                  ))}
                </ul>
              ) : (
                <p className="text-[12px] text-muted">No company news available.</p>
              )}
            </Panel>
          )}

          {tab === "Explore" && (
            <Panel title="Explore">
              <p className="text-[12px] text-muted">Compare stocks and sectors.</p>
              <Link href="/compare" className="mt-2 inline-block rounded bg-primary px-3 py-1 text-[12px] font-semibold text-white">Open Compare</Link>
            </Panel>
          )}
        </>
      )}

      {!selected && !loading && (
        <div className="py-10 text-center text-sm text-muted">Search and select a stock to view its ABOUT STOCK intelligence.</div>
      )}
    </div>
  );
}

function Panel({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="rounded-lg border border-border bg-surface p-3">
      <h2 className="mb-2 text-[13px] font-bold text-foreground">{title}</h2>
      {children}
    </section>
  );
}

function Info({ label, value }: { label: string; value: string | number | null | undefined }) {
  return (
    <div className="flex items-center justify-between rounded-md bg-surface-2/40 px-2 py-1.5 text-[12px]">
      <span className="text-muted">{label}</span>
      <span className="font-semibold tabular-nums text-foreground">{value ?? "—"}</span>
    </div>
  );
}

// Color-coded horizontal bar for numeric indicators (replaces plain text).
function BarMetric({ label, value, min = 0, max = 100, color }: { label: string; value: number | null | undefined; min?: number; max?: number; color?: string }) {
  const v = value != null && Number.isFinite(value) ? (value as number) : null;
  const pct = v == null ? 0 : Math.max(0, Math.min(100, ((v - min) / ((max - min) || 1)) * 100));
  const c = color ?? (v == null ? "#94a3b8" : v >= 0 ? "#087443" : "#B42332");
  return (
    <div className="rounded-md bg-surface-2/40 px-2 py-1.5 text-[12px]">
      <div className="mb-1 flex items-center justify-between">
        <span className="text-muted">{label}</span>
        <span className="font-semibold tabular-nums text-foreground">{v == null ? "—" : v.toFixed(2)}</span>
      </div>
      <div className="h-1.5 w-full overflow-hidden rounded-full bg-border/60">
        <div className="h-full rounded-full transition-all" style={{ width: `${pct}%`, background: c }} />
      </div>
    </div>
  );
}

function KV({ label, v }: { label: string; v: number | undefined | null }) {
  return (
    <div className="flex justify-between">
      <span className="text-muted">{label}</span>
      <span className="font-semibold tabular-nums text-foreground">{v != null ? (typeof v === "number" ? v.toLocaleString() : v) : "—"}</span>
    </div>
  );
}
