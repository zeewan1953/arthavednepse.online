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

export default function Week52Panel() {
  const [rows, setRows] = useState<Row[]>([]);
  const [loading, setLoading] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");

  useEffect(() => {
    if (!open || loaded) return;
    setLoading(true);
    fetch("/api/fifty-two-week")
      .then((r) => r.json())
      .then((d) => setRows(d.rows || []))
      .catch(() => setRows([]))
      .finally(() => { setLoading(false); setLoaded(true); });
  }, [open, loaded]);

  const filtered = q.trim()
    ? rows.filter((r) =>
        r.symbol.toLowerCase().includes(q.toLowerCase()) ||
        (r.name || "").toLowerCase().includes(q.toLowerCase()),
      )
    : rows;

  return (
    <section className="rounded-xl border border-border bg-surface shadow-sm">
      <button
        onClick={() => setOpen((v) => !v)}
        className="flex w-full items-center justify-between px-4 py-3 text-left"
      >
        <span className="font-bold text-foreground">52 Week High / Low</span>
        <span className="text-xs text-muted">{open ? "Hide" : "Show"} ({rows.length || "all"} stocks)</span>
      </button>

      {open && (
        <div className="space-y-3 border-t border-border p-4">
          <div className="flex items-center gap-2 rounded-full border border-border bg-surface-2 px-4 py-2">
            <span className="text-muted">🔍</span>
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Search stock by symbol or name..."
              className="flex-1 bg-transparent text-sm font-medium text-foreground outline-none"
            />
            {q && <button onClick={() => setQ("")} className="text-xs text-muted hover:text-foreground">✕</button>}
          </div>

          {loading ? (
            <div className="py-8 text-center text-xs text-muted">Loading...</div>
          ) : filtered.length === 0 ? (
            <div className="py-8 text-center text-xs text-muted">No stocks found.</div>
          ) : (
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5">
              {filtered.map((r) => (
                <div key={r.symbol} className="rounded-lg border border-border bg-surface-2 p-2">
                  <div className="text-sm font-bold text-foreground">{r.symbol}</div>
                  <div className="truncate text-[9px] text-muted">{r.name}</div>
                  <div className="mt-1 text-[10px] text-muted">
                    Close: <span className="font-semibold text-foreground">{r.lastClose.toFixed(2)}</span>
                  </div>
                  <div className="text-[10px] text-up">
                    High: <span className="font-semibold">{r.week52High.toFixed(2)}</span>
                  </div>
                  <div className="text-[10px] text-down">
                    Low: <span className="font-semibold">{r.week52Low.toFixed(2)}</span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </section>
  );
}