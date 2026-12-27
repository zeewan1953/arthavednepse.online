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

type Stock = { symbol: string; close: number; change: number; changePct?: number };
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

export default function DataAnalysisPage() {
  const [symbol, setSymbol] = useState("NEPSE");
  const [tf, setTf] = useState("1d");
  const [q, setQ] = useState("");
  const [stocks, setStocks] = useState<Stock[]>([]);
  const [scan, setScan] = useState<ScanRow[]>([]);
  const [scanning, setScanning] = useState(false);
  const [scanProgress, setScanProgress] = useState("");
  const [lastUpdated, setLastUpdated] = useState("");
  const [vol, setVol] = useState<any>(null);

  useEffect(() => {
    fetch("/api/price-action/scan?limit=200").then(r => r.json()).then(d => {
      const list = Array.isArray(d) ? d : (d?.rows ?? []);
      setStocks(list.map((x: any) => ({ symbol: x.symbol, close: x.close ?? x.last ?? 0, change: x.change ?? 0, changePct: x.changePct ?? x.change_pct ?? 0 })));
    }).catch(() => {});
  }, []);

  const filtered = stocks.filter(s => s.symbol.toLowerCase().includes(q.toLowerCase()));

  const runScan = async () => {
    setScanning(true);
    setScan([]);
    const rows: ScanRow[] = [];
    const list = stocks.length ? stocks : [{ symbol, close: 0, change: 0 }];
    let i = 0;
    for (const s of list) {
      i++;
      setScanProgress(`${i}/${list.length} ${s.symbol}`);
      try {
        const r = await fetch(`/api/price-action/analyze?symbol=${encodeURIComponent(s.symbol)}&tf=${tf}&system=volatility-range`);
        const d = await r.json();
        const m = d?.metrics ?? {};
        rows.push({
          symbol: s.symbol,
          close: m.close ?? s.close ?? 0,
          changePct: s.changePct ?? 0,
          atr14: m.atr14 ?? null,
          atrPct: m.atrPct ?? null,
          bbw: m.bbw ?? null,
          nr4: m.nr4 ?? 0,
          nr7: m.nr7 ?? 0,
          compression: m.compression ?? "Normal",
          score: d?.score ?? 0,
          signal: d?.signal ?? "—",
        });
      } catch {
        rows.push({ symbol: s.symbol, close: s.close ?? 0, changePct: s.changePct ?? 0, atr14: null, atrPct: null, bbw: null, nr4: 0, nr7: 0, compression: "—", score: 0, signal: "Error" });
      }
    }
    setScan(rows);
    setScanning(false);
    setScanProgress("");
    setLastUpdated(new Date().toLocaleTimeString());
  };

  const loadVol = () => {
    fetch(`/api/price-action/analyze?symbol=${encodeURIComponent(symbol)}&tf=${tf}&system=volatility-range`).then(r => r.json()).then(d => setVol(d)).catch(() => setVol(null));
  };
  useEffect(() => { loadVol(); }, [symbol, tf]);

  const total = scan.length;
  const strong = scan.filter(r => r.score >= 85).length;
  const developing = scan.filter(r => r.score >= 50 && r.score < 85).length;
  const normal = scan.filter(r => r.score >= 30 && r.score < 50).length;
  const high = scan.filter(r => r.score < 30).length;
  const squeeze = scan.filter(r => r.nr7 === 1).length;
  const bullish = scan.filter(r => r.signal === "NR7" || r.signal === "NR4").length;

  const m = vol?.metrics ?? {};

  return (
    <div style={{ background: BG, minHeight: "100vh", padding: "12px 14px", color: NAVY }}>
      <div className="flex items-center justify-between mb-3 flex-wrap gap-2">
        <div>
          <div className="text-[16px] font-bold">Volatility & Contraction Intelligence</div>
          <div className="text-[10px]" style={{ color: MUTED }}>NEPSE · ATR · BBW · Range · Real data only</div>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <input value={q} onChange={e => setQ(e.target.value)} placeholder="Search symbol" className="px-2 py-1 rounded border text-[11px]" style={{ borderColor: BORDER, background: CARD }} />
          <select value={tf} onChange={e => setTf(e.target.value)} className="px-2 py-1 rounded border text-[11px]" style={{ borderColor: BORDER, background: CARD }}>
            <option value="1d">Daily</option>
            <option value="1w">Weekly</option>
            <option value="1mo">Monthly</option>
          </select>
          <button onClick={runScan} disabled={scanning} className="px-3 py-1 rounded text-[11px] font-semibold text-white" style={{ background: BLUE }}>
            {scanning ? "Scanning…" : "Scan All"}
          </button>
          <span className="text-[10px]" style={{ color: MUTED }}>{lastUpdated && `Updated ${lastUpdated}`}</span>
        </div>
      </div>

      {/* KPI cards */}
      <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-9 gap-2 mb-3">
        {[
          { label: "Scanned", val: total, color: NAVY },
          { label: "Strong", val: strong, color: GREEN },
          { label: "Developing", val: developing, color: BLUE },
          { label: "Normal", val: normal, color: MUTED },
          { label: "Low", val: high, color: AMBER },
          { label: "NR7", val: squeeze, color: GREEN },
          { label: "NR4/Break", val: bullish, color: BLUE },
          { label: "ATR%", val: m.atrPct ?? "—", color: NAVY },
          { label: "Score", val: vol?.score ?? "—", color: BLUE },
        ].map(k => (
          <div key={k.label} className="rounded border p-2 text-center" style={{ background: CARD, borderColor: BORDER }}>
            <div className="text-[9px]" style={{ color: MUTED }}>{k.label}</div>
            <div className="text-[15px] font-bold" style={{ color: k.color }}>{k.val}</div>
          </div>
        ))}
      </div>

      {/* Symbol selector + analysis */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-3 mb-3">
        <div className="rounded border p-3" style={{ background: CARD, borderColor: BORDER }}>
          <div className="text-[11px] font-bold mb-2" style={{ color: NAVY }}>Select Stock</div>
          <select value={symbol} onChange={e => setSymbol(e.target.value)} className="w-full px-2 py-1 rounded border text-[11px] mb-2" style={{ borderColor: BORDER, background: BG }}>
            {filtered.map(s => <option key={s.symbol} value={s.symbol}>{s.symbol}</option>)}
          </select>
          <div className="text-[10px]" style={{ color: MUTED }}>Close: {m.close ?? "—"} · ATR14: {m.atr14 ?? "—"} · ATR%: {m.atrPct ?? "—"} · BBW: {m.bbw ?? "—"}</div>
          <div className="text-[10px] mt-1" style={{ color: MUTED }}>Compression: {m.compression ?? "—"} · NR4: {m.nr4 ?? 0} · NR7: {m.nr7 ?? 0}</div>
          <div className="mt-2">
            <div className="text-[10px] mb-1" style={{ color: MUTED }}>Contraction Score</div>
            <div className="h-2 rounded-full overflow-hidden" style={{ background: "#F3F7FC" }}>
              <div className="h-full rounded-full" style={{ width: `${Math.min(100, vol?.score ?? 0)}%`, background: BLUE }} />
            </div>
            <div className="text-[11px] font-bold mt-1" style={{ color: BLUE }}>{vol?.score ?? 0}/100 · {vol?.signal ?? "—"}</div>
          </div>
        </div>
        <div className="lg:col-span-2 rounded border p-2" style={{ background: CARD, borderColor: BORDER }}>
          <div className="text-[11px] font-bold mb-1" style={{ color: NAVY }}>Chart · {symbol}</div>
          <PriceActionChart symbol={symbol} tf={tf} height={360} system="volatility-range" />
        </div>
      </div>

      {/* Scanner table */}
      <div className="rounded border overflow-hidden" style={{ background: CARD, borderColor: BORDER }}>
        <div className="px-3 py-2 text-[11px] font-bold" style={{ color: NAVY, borderBottom: `1px solid ${BORDER}` }}>
          Volatility Scanner {scanProgress && `· ${scanProgress}`}
        </div>
        <div className="overflow-auto" style={{ maxHeight: 420 }}>
          <table className="w-full text-[10px]">
            <thead>
              <tr style={{ background: "#F3F7FC" }}>
                {["Symbol","Close","Chg%","ATR14","ATR%","BBW","NR4","NR7","Compression","Score","Signal"].map(h => (
                  <th key={h} className="px-2 py-1 text-left font-semibold" style={{ color: MUTED }}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {(scan.length ? scan : filtered.slice(0, 50).map(s => ({ symbol: s.symbol, close: s.close, changePct: s.changePct, atr14: null, atrPct: null, bbw: null, nr4: 0, nr7: 0, compression: "—", score: 0, signal: "—" }))).map((r, i) => (
                <tr key={r.symbol + i} style={{ borderTop: `1px solid ${BORDER}` }} className="cursor-pointer hover:bg-blue-50" onClick={() => setSymbol(r.symbol)}>
                  <td className="px-2 py-1 font-semibold" style={{ color: NAVY }}>{r.symbol}</td>
                  <td className="px-2 py-1 tabular-nums">{r.close}</td>
                  <td className="px-2 py-1 tabular-nums" style={{ color: (r.changePct ?? 0) >= 0 ? GREEN : RED }}>{(r.changePct ?? 0).toFixed(2)}%</td>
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
            </tbody>
          </table>
        </div>
      </div>

      {scanning && <div className="mt-2 text-[10px] text-center" style={{ color: MUTED }}>Scanning {scanProgress}…</div>}
    </div>
  );
}
