"use client";
import { useEffect, useState } from "react";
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
  changePct: number;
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
    fetch("/api/price-action/scan?system=overview&limit=300&tf=Daily").then(r => r.json()).then(d => {
      const list = Array.isArray(d?.rows) ? d.rows : [];
      setSymbols(list.map((x: any) => x.symbol).filter(Boolean));
    }).catch(() => {});
  }, []);

  const filtered = symbols.filter(s => s.toLowerCase().includes(q.toLowerCase()));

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
    try {
      const r = await fetch(`/api/price-action/scan?system=volatility-range&tf=${tf}&limit=200`, { cache: "no-store" });
      const d = await r.json();
      const rows = Array.isArray(d?.rows) ? d.rows : [];
      setScan(rows.map((x: any) => ({
        symbol: x.symbol,
        close: x.close ?? 0,
        changePct: 0,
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
    } catch {
      setScan([]);
    } finally {
      setScanning(false);
      setScanProgress("");
    }
  };

  const total = scan.length;
  const strong = scan.filter(r => r.score >= 85).length;
  const developing = scan.filter(r => r.score >= 50 && r.score < 85).length;
  const normal = scan.filter(r => r.score >= 30 && r.score < 50).length;
  const low = scan.filter(r => r.score < 30).length;
  const squeeze = scan.filter(r => r.nr7 === 1).length;
  const breaks = scan.filter(r => r.nr4 === 1 || r.nr7 === 1).length;

  return (
    <div style={{ background: BG, minHeight: "100vh", padding: "12px 14px", color: NAVY }}>
      <div className="flex items-center justify-between mb-3 flex-wrap gap-2">
        <div>
          <div className="text-[16px] font-bold">Volatility & Contraction Intelligence</div>
          <div className="text-[10px]" style={{ color: MUTED }}>NEPSE · ATR · BBW · Range · Real data only</div>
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

      <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-9 gap-2 mb-3">
        {[
          { label: "Scanned", val: total || symbols.length, color: NAVY },
          { label: "Strong", val: strong, color: GREEN },
          { label: "Developing", val: developing, color: BLUE },
          { label: "Normal", val: normal, color: MUTED },
          { label: "Low", val: low, color: AMBER },
          { label: "NR7", val: squeeze, color: GREEN },
          { label: "NR4/Break", val: breaks, color: BLUE },
          { label: "ATR%", val: vol?.atrPct != null ? vol.atrPct.toFixed(2) : "—", color: NAVY },
          { label: "Bars", val: vol?.bars ?? "—", color: MUTED },
        ].map(k => (
          <div key={k.label} className="rounded border p-2 text-center" style={{ background: CARD, borderColor: BORDER }}>
            <div className="text-[9px]" style={{ color: MUTED }}>{k.label}</div>
            <div className="text-[15px] font-bold" style={{ color: k.color }}>{k.val}</div>
          </div>
        ))}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-3 mb-3">
        <div className="rounded border p-3" style={{ background: CARD, borderColor: BORDER }}>
          <div className="text-[11px] font-bold mb-2" style={{ color: NAVY }}>Select Stock</div>
          <input value={q} onChange={e => setQ(e.target.value)} placeholder="Filter symbols" className="w-full px-2 py-1 rounded border text-[11px] mb-2" style={{ borderColor: BORDER, background: BG }} />
          <select value={symbol} onChange={e => setSymbol(e.target.value)} size={8} className="w-full px-2 py-1 rounded border text-[11px] mb-2" style={{ borderColor: BORDER, background: BG }}>
            {filtered.map(s => <option key={s} value={s}>{s}</option>)}
          </select>
          {volErr && <div className="text-[10px] mb-1" style={{ color: RED }}>{volErr}</div>}
          {vol && (
            <div className="text-[10px] space-y-0.5" style={{ color: MUTED }}>
              <div>Close: {vol.atr14 != null ? "—" : "—"} · ATR14: {vol.atr14?.toFixed?.(2) ?? vol.atr14 ?? "—"}</div>
              <div>ATR%: {vol.atrPct != null ? vol.atrPct.toFixed(2) + "%" : "—"} · ATR50: {vol.atr50?.toFixed?.(2) ?? "—"}</div>
              <div>Last Range: {vol.lastRange?.toFixed?.(2) ?? "—"} · NR4: {vol.nr4 ? "Yes" : "No"} · NR7: {vol.nr7 ? "Yes" : "No"}</div>
              <div>Compression: {vol.compression ? "Yes" : "No"} · Expansion: {vol.expansion ? "Yes" : "No"}</div>
            </div>
          )}
        </div>
        <div className="lg:col-span-2 rounded border p-2" style={{ background: CARD, borderColor: BORDER }}>
          <div className="text-[11px] font-bold mb-1" style={{ color: NAVY }}>Chart · {symbol}</div>
          <PriceActionChart symbol={symbol} tf={tf} height={360} system="volatility" />
        </div>
      </div>

      <div className="rounded border overflow-hidden" style={{ background: CARD, borderColor: BORDER }}>
        <div className="px-3 py-2 text-[11px] font-bold" style={{ color: NAVY, borderBottom: `1px solid ${BORDER}` }}>
          Volatility Scanner {scanProgress && `· ${scanProgress}`} {scanning && "…"}
        </div>
        <div className="overflow-auto" style={{ maxHeight: 420 }}>
          <table className="w-full text-[10px]">
            <thead>
              <tr style={{ background: "#F3F7FC" }}>
                {["Symbol","Close","ATR14","ATR%","BBW","NR4","NR7","Compression","Score","Signal"].map(h => (
                  <th key={h} className="px-2 py-1 text-left font-semibold" style={{ color: MUTED }}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {(scan.length ? scan : []).map((r, i) => (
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
              {scan.length === 0 && !scanning && (
                <tr><td colSpan={10} className="px-2 py-4 text-center" style={{ color: MUTED }}>Press "Scan All" to load data.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
