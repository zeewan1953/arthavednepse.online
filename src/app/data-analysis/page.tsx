"use client";
import { useEffect, useState, useMemo } from "react";
import PriceActionChart from "@/components/price-action/PriceActionChart";

const NAVY = "#182438";
const BLUE = "#3478F6";
const GREEN = "#16A477";
const RED = "#E45B65";
const AMBER = "#E5A52B";
const MUTED = "#8491A5";
const BORDER = "#E9EDF4";
const CARD = "#FFFFFF";
const BG = "#F5F7FB";

type ScanRow = {
  symbol: string;
  close: number;
  atr14: number | null;
  atrPct: number | null;
  bbw: number | null;
  nr4: number;
  nr7: number;
  compression: string;
  score: number;
  signal: string;
};

const TFS = ["Daily", "Weekly", "Monthly"];

export default function DataAnalysisPage() {
  const [symbol, setSymbol] = useState("NABIL");
  const [tf, setTf] = useState("Daily");
  const [q, setQ] = useState("");
  const [symbols, setSymbols] = useState<string[]>([]);
  const [scan, setScan] = useState<ScanRow[]>([]);
  const [scanning, setScanning] = useState(false);
  const [scanProgress, setScanProgress] = useState("");
  const [lastUpdated, setLastUpdated] = useState("");
  const [vol, setVol] = useState<any>(null);
  const [volErr, setVolErr] = useState<string | null>(null);

  useEffect(() => {
    fetch("/api/price-action/scan?system=overview&limit=700&tf=Daily").then(r => r.json()).then(d => {
      const list = Array.isArray(d?.rows) ? d.rows : [];
      setSymbols(list.map((x: any) => x.symbol).filter(Boolean));
    }).catch(() => {});
  }, []);

  const filtered = useMemo(() => symbols.filter(s => s.toLowerCase().includes(q.toLowerCase())), [symbols, q]);

  const loadVol = () => {
    setVolErr(null);
    fetch(`/api/price-action/volatility?symbol=${encodeURIComponent(symbol)}&tf=${tf}`, { cache: "no-store" })
      .then(r => r.json()).then(d => {
        if (d?.s !== "ok") throw new Error(d?.error || "No data");
        setVol(d);
      }).catch(e => { setVol(null); setVolErr((e as Error)?.message ?? "Failed"); });
  };
  useEffect(() => { loadVol(); }, [symbol, tf]);

  const runScan = async () => {
    setScanning(true);
    setScan([]);
    setScanProgress("Starting…");
    try {
      const r = await fetch(`/api/price-action/scan?system=volatility-range&tf=${tf}&limit=700`, { cache: "no-store" });
      const d = await r.json();
      const rows = Array.isArray(d?.rows) ? d.rows : [];
      setScan(rows.map((x: any) => ({
        symbol: x.symbol,
        close: x.close ?? 0,
        atr14: x.atr14 ?? null,
        atrPct: x.atrPct ?? null,
        bbw: x.bbw ?? null,
        nr4: x.nr4 ?? 0,
        nr7: x.nr7 ?? 0,
        compression: x.compression ?? "—",
        score: x.score ?? 0,
        signal: x.signal ?? "—",
      })));
      setLastUpdated(new Date().toLocaleTimeString());
      setScanProgress(`Done · ${rows.length} stocks`);
    } catch {
      setScan([]);
      setScanProgress("Failed");
    } finally {
      setScanning(false);
    }
  };

  // Auto-scan on mount
  useEffect(() => { runScan(); }, []); // eslint-disable-line

  const total = scan.length;
  const strong = scan.filter(r => r.score >= 85).length;
  const developing = scan.filter(r => r.score >= 50 && r.score < 85).length;
  const normal = scan.filter(r => r.score >= 30 && r.score < 50).length;
  const low = scan.filter(r => r.score < 30).length;
  const squeeze = scan.filter(r => r.nr7 === 1).length;
  const breaks = scan.filter(r => r.nr4 === 1 || r.nr7 === 1).length;
  const compressed = scan.filter(r => r.compression === "Compressed").length;

  // bar chart buckets
  const scoreBuckets = useMemo(() => {
    const b = [0, 0, 0, 0, 0]; // 0-19,20-39,40-59,60-79,80-100
    for (const r of scan) {
      const s = r.score;
      if (s < 20) b[0]++; else if (s < 40) b[1]++; else if (s < 60) b[2]++; else if (s < 80) b[3]++; else b[4]++;
    }
    return b;
  }, [scan]);
  const maxBucket = Math.max(...scoreBuckets, 1);

  const m = vol?.metrics ?? {};

  const overallCondition = strong > developing ? "Strong contraction dominant" : developing > 0 ? "Developing contraction" : normal > 0 ? "Normal volatility" : "Low data";

  return (
    <div style={{ background: BG, minHeight: "100vh", padding: "12px 14px", color: NAVY }}>
      <div className="flex items-center justify-between mb-3 flex-wrap gap-2">
        <div>
          <div className="text-[16px] font-bold">Volatility & Contraction Intelligence</div>
          <div className="text-[10px]" style={{ color: MUTED }}>NEPSE · ATR · BBW · Range · Real data only · {scan.length} stocks scanned</div>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <input value={q} onChange={e => setQ(e.target.value)} placeholder="Search symbol" className="px-2 py-1 rounded border text-[11px]" style={{ borderColor: BORDER, background: CARD }} />
          <div className="flex items-center gap-1 rounded border p-0.5" style={{ borderColor: BORDER, background: CARD }}>
            {TFS.map(t => (
              <button key={t} onClick={() => setTf(t)} className="px-2 py-0.5 rounded text-[10px] font-semibold" style={{ background: tf === t ? BLUE : "transparent", color: tf === t ? "#fff" : MUTED }}>{t}</button>
            ))}
          </div>
          <button onClick={runScan} disabled={scanning} className="px-3 py-1 rounded text-[11px] font-semibold text-white" style={{ background: BLUE }}>
            {scanning ? "Scanning…" : "Scan All"}
          </button>
          <span className="text-[10px]" style={{ color: MUTED }}>{lastUpdated && `Updated ${lastUpdated}`}</span>
        </div>
      </div>

      {/* Market condition banner */}
      <div className="rounded-lg border p-2 mb-3 flex items-center justify-between flex-wrap gap-2" style={{ background: CARD, borderColor: BORDER }}>
        <div className="text-[11px] font-bold" style={{ color: NAVY }}>Market Condition: <span style={{ color: BLUE }}>{overallCondition}</span></div>
        <div className="flex gap-3 text-[10px]" style={{ color: MUTED }}>
          <span>Strong {strong}</span><span>Developing {developing}</span><span>Normal {normal}</span><span>Low {low}</span><span>NR7 {squeeze}</span><span>NR4 {breaks}</span><span>Compressed {compressed}</span>
        </div>
      </div>

      {/* KPI cards */}
      <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-9 gap-2 mb-3">
        {[
          { label: "Scanned", val: total || symbols.length, color: NAVY },
          { label: "Strong", val: strong, color: GREEN },
          { label: "Developing", val: developing, color: BLUE },
          { label: "Normal", val: normal, color: MUTED },
          { label: "Low", val: low, color: AMBER },
          { label: "NR7", val: squeeze, color: GREEN },
          { label: "NR4/Break", val: breaks, color: BLUE },
          { label: "ATR%", val: vol?.atrPct != null ? vol.atrPct.toFixed(2) : (m.atrPct ?? "—"), color: NAVY },
          { label: "Bars", val: vol?.bars ?? "—", color: MUTED },
        ].map(k => (
          <div key={k.label} className="rounded border p-2 text-center" style={{ background: CARD, borderColor: BORDER }}>
            <div className="text-[9px]" style={{ color: MUTED }}>{k.label}</div>
            <div className="text-[15px] font-bold" style={{ color: k.color }}>{k.val}</div>
          </div>
        ))}
      </div>

      {/* Stock selector + small chart */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-3 mb-3">
        <div className="rounded border p-3" style={{ background: CARD, borderColor: BORDER }}>
          <div className="text-[11px] font-bold mb-2" style={{ color: NAVY }}>Select Stock</div>
          <input value={q} onChange={e => setQ(e.target.value)} placeholder="Filter symbols" className="w-full px-2 py-1 rounded border text-[11px] mb-2" style={{ borderColor: BORDER, background: BG }} />
          <select value={symbol} onChange={e => setSymbol(e.target.value)} size={10} className="w-full px-2 py-1 rounded border text-[11px] mb-2" style={{ borderColor: BORDER, background: BG, height: 180 }}>
            {filtered.map(s => <option key={s} value={s}>{s}</option>)}
          </select>
          {volErr && <div className="text-[10px] mb-1" style={{ color: RED }}>{volErr}</div>}
          {vol && (
            <div className="text-[10px] space-y-0.5" style={{ color: MUTED }}>
              <div>Close: {vol.atr14 != null ? "—" : "—"} · ATR14: {vol.atr14?.toFixed?.(2) ?? "—"}</div>
              <div>ATR%: {vol.atrPct != null ? vol.atrPct.toFixed(2) + "%" : "—"} · ATR50: {vol.atr50?.toFixed?.(2) ?? "—"}</div>
              <div>Last Range: {vol.lastRange?.toFixed?.(2) ?? "—"} · NR4: {vol.nr4 ? "Yes" : "No"} · NR7: {vol.nr7 ? "Yes" : "No"}</div>
              <div>Compression: {vol.compression ? "Yes" : "No"} · Expansion: {vol.expansion ? "Yes" : "No"}</div>
            </div>
          )}
          <div className="mt-2">
            <div className="text-[10px] mb-1" style={{ color: MUTED }}>Contraction Score</div>
            <div className="h-2 rounded-full overflow-hidden" style={{ background: "#F3F7FC" }}>
              <div className="h-full rounded-full" style={{ width: `${Math.min(100, vol?.score ?? 0)}%`, background: BLUE }} />
            </div>
            <div className="text-[11px] font-bold mt-1" style={{ color: BLUE }}>{vol?.score ?? 0}/100 · {vol?.signal ?? "—"}</div>
          </div>
        </div>
        <div className="lg:col-span-2 rounded border p-2" style={{ background: CARD, borderColor: BORDER }}>
          <div className="text-[11px] font-bold mb-1" style={{ color: NAVY }}>Chart · {symbol} · {tf}</div>
          <PriceActionChart symbol={symbol} tf={tf} height={200} system="volatility" />
        </div>
      </div>

      {/* Score distribution bar chart */}
      <div className="rounded border p-3 mb-3" style={{ background: CARD, borderColor: BORDER }}>
        <div className="text-[11px] font-bold mb-2" style={{ color: NAVY }}>Contraction Score Distribution ({scan.length} stocks)</div>
        <div className="flex items-end gap-2 h-24">
          {scoreBuckets.map((c, i) => {
            const labels = ["0-19", "20-39", "40-59", "60-79", "80-100"];
            const colors = ["#94A3B8", AMBER, BLUE, "#7952C8", GREEN];
            return (
              <div key={i} className="flex-1 flex flex-col items-center justify-end">
                <div className="text-[9px] font-bold mb-0.5" style={{ color: NAVY }}>{c}</div>
                <div className="w-full rounded-t" style={{ height: `${(c / maxBucket) * 70}px`, background: colors[i], minHeight: c > 0 ? 2 : 0 }} />
                <div className="text-[8px] mt-1" style={{ color: MUTED }}>{labels[i]}</div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Scanner table (moved up, prominent) */}
      <div className="rounded border overflow-hidden" style={{ background: CARD, borderColor: BORDER }}>
        <div className="px-3 py-2 text-[11px] font-bold flex items-center justify-between" style={{ color: NAVY, borderBottom: `1px solid ${BORDER}` }}>
          <span>Volatility Scanner {scanProgress && `· ${scanProgress}`}</span>
          <span style={{ color: MUTED, fontWeight: 400 }}>{scan.length} stocks</span>
        </div>
        <div className="overflow-auto" style={{ maxHeight: 460 }}>
          <table className="w-full text-[10px]">
            <thead>
              <tr style={{ background: "#F3F7FC" }}>
                {["Symbol","Close","ATR14","ATR%","BBW","NR4","NR7","Compression","Score","Signal"].map(h => (
                  <th key={h} className="px-2 py-1 text-left font-semibold" style={{ color: MUTED }}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {(scanning ? [] : scan).map((r, i) => (
                <tr key={r.symbol + i} style={{ borderTop: `1px solid ${BORDER}` }} className="cursor-pointer hover:bg-blue-50" onClick={() => setSymbol(r.symbol)}>
                  <td className="px-2 py-1 font-semibold" style={{ color: NAVY }}>{r.symbol}</td>
                  <td className="px-2 py-1 tabular-nums">{r.close}</td>
                  <td className="px-2 py-1 tabular-nums">{r.atr14 ?? "—"}</td>
                  <td className="px-2 py-1 tabular-nums">{r.atrPct ?? "—"}</td>
                  <td className="px-2 py-1 tabular-nums">{r.bbw ?? "—"}</td>
                  <td className="px-2 py-1 tabular-nums">{r.nr4}</td>
                  <td className="px-2 py-1 tabular-nums">{r.nr7}</td>
                  <td className="px-2 py-1">{r.compression}</td>
                  <td className="px-2 py-1 tabular-nums font-bold" style={{ color: BLUE }}>{r.score}</td>
                  <td className="px-2 py-1">{r.signal}</td>
                </tr>
              ))}
              {scanning && (
                <tr><td colSpan={10} className="px-2 py-4 text-center" style={{ color: MUTED }}>Scanning {scanProgress}…</td></tr>
              )}
              {!scanning && scan.length === 0 && (
                <tr><td colSpan={10} className="px-2 py-4 text-center" style={{ color: MUTED }}>Press "Scan All" to load data.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
