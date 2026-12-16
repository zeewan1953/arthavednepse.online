"use client";
import { useEffect, useState } from "react";

type Row = {
  symbol: string;
  name: string;
  sector: string | null;
  lastClose: number;
  week52High: number;
  week52Low: number;
  bars: number;
};

export default function DataNamePage() {
  const [rows, setRows] = useState<Row[]>([]);
  const [loading, setLoading] = useState(true);
  const [q, setQ] = useState("");
  const [heat, setHeat] = useState<any[]>([]);
  const [heatLoading, setHeatLoading] = useState(true);

  useEffect(() => {
    fetch("/api/fifty-two-week")
      .then((r) => r.json())
      .then((d) => setRows(d.rows || []))
      .catch(() => setRows([]))
      .finally(() => setLoading(false));
    fetch("/api/stock-heatmap")
      .then((r) => r.json())
      .then((d) => setHeat(d.rows || []))
      .catch(() => setHeat([]))
      .finally(() => setHeatLoading(false));
  }, []);

  const filtered = q
    ? rows.filter((r) => r.symbol.toLowerCase().includes(q.toLowerCase()) || (r.name || "").toLowerCase().includes(q.toLowerCase()))
    : rows;

  return (
    <div className="space-y-4">
      <h1 className="text-xl font-bold text-foreground">Data Name — 52-Week High/Low</h1>
      <div className="flex items-center gap-2 rounded-full border border-border bg-surface px-4 py-2 shadow-sm">
        <span className="text-muted">🔍</span>
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search stock..." className="flex-1 bg-transparent text-sm font-medium text-foreground outline-none" />
      </div>
      {loading ? (
        <div className="py-8 text-center text-xs text-muted">Loading...</div>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-border">
          <table className="w-full text-xs">
            <thead className="bg-surface-2 text-muted">
              <tr>
                <th className="px-3 py-2 text-left">Symbol</th>
                <th className="px-3 py-2 text-right">Last Close</th>
                <th className="px-3 py-2 text-right">52W High</th>
                <th className="px-3 py-2 text-right">52W Low</th>
                <th className="px-3 py-2 text-right">Bars</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {filtered.map((r) => (
                <tr key={r.symbol}>
                  <td className="px-3 py-2 font-bold text-foreground">{r.symbol}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{r.lastClose.toFixed(2)}</td>
                  <td className="px-3 py-2 text-right tabular-nums text-up">{r.week52High.toFixed(2)}</td>
                  <td className="px-3 py-2 text-right tabular-nums text-down">{r.week52Low.toFixed(2)}</td>
                  <td className="px-3 py-2 text-right tabular-nums text-muted">{r.bars}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <div className="text-[10px] text-muted">Data from stored daily bars (no external scraping).</div>

      <h2 className="text-lg font-bold text-foreground">Stock Heatmap (Daily Change %)</h2>
      {heatLoading ? (
        <div className="py-4 text-center text-xs text-muted">Loading...</div>
      ) : (
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 md:grid-cols-6">
          {heat.slice(0, 120).map((r) => (
            <div
              key={r.symbol}
              className={`rounded-lg border border-border p-2 text-center ${r.changePct >= 0 ? "bg-up-bg" : "bg-down-bg"}`}
            >
              <div className="text-xs font-bold text-foreground">{r.symbol}</div>
              <div className={`text-[10px] font-semibold ${r.changePct >= 0 ? "text-up" : "text-down"}`}>{r.changePct.toFixed(2)}%</div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
