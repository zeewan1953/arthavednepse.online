"use client";

import { useEffect, useState } from "react";

type Pivot = { p: number; s1: number; s2: number; r1: number; r2: number };
type Summary = { nepseIndex: number; pivot: Pivot | null };

const CACHE_KEY = "ax-sr-panel-v1";
const CACHE_TTL = 60 * 60 * 1000;

export default function SupportResistancePanel() {
  const [data, setData] = useState<Summary | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let alive = true;
    try {
      const raw = localStorage.getItem(CACHE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as { at: number; data: Summary };
        if (parsed && Date.now() - parsed.at < CACHE_TTL) {
          setData(parsed.data);
          setLoading(false);
        }
      }
    } catch { /* ignore */ }

    fetch("/api/nepse-summary", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => {
        if (!alive || !j) return;
        const d: Summary = { nepseIndex: j.nepseIndex, pivot: j.pivot };
        setData(d);
        setLoading(false);
        try { localStorage.setItem(CACHE_KEY, JSON.stringify({ at: Date.now(), data: d })); } catch { /* ignore */ }
      })
      .catch(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, []);

  const p = data?.pivot;
  const idx = data?.nepseIndex ?? 0;
  const levels = p
    ? [
        { label: "R2", v: p.r2, color: "#D50000" },
        { label: "R1", v: p.r1, color: "#E53935" },
        { label: "P", v: p.p, color: "#616161" },
        { label: "S1", v: p.s1, color: "#00A83B" },
        { label: "S2", v: p.s2, color: "#00C853" },
      ]
    : [];
  const min = levels.length ? Math.min(...levels.map((l) => l.v), idx) : 0;
  const max = levels.length ? Math.max(...levels.map((l) => l.v), idx) : 1;
  const span = max - min || 1;

  return (
    <div className="overflow-hidden rounded-xl border border-border bg-surface shadow-sm">
      <div className="flex items-center justify-between border-b border-border/70 px-2.5 py-1.5">
        <h3 className="text-[10px] font-bold uppercase tracking-wider text-foreground">Support &amp; Resistance</h3>
        <span className="text-[9px] text-muted">{idx ? idx.toFixed(2) : "—"}</span>
      </div>
      {loading && !data ? (
        <div className="px-3 py-4 text-center text-[9px] text-muted">Loading…</div>
      ) : !p ? (
        <div className="px-3 py-4 text-center text-[9px] text-muted">No levels</div>
      ) : (
        <div className="p-2">
          <div className="relative h-32 w-full">
            {levels.map((l) => {
              const y = 100 - ((l.v - min) / span) * 100;
              return (
                <div key={l.label} className="absolute left-0 right-0 flex items-center gap-1" style={{ top: `${y}%` }}>
                  <span className="w-6 text-[8px] font-bold text-muted">{l.label}</span>
                  <div className="h-px flex-1" style={{ background: l.color, opacity: 0.6 }} />
                  <span className="text-[8px] tabular-nums text-muted">{l.v.toFixed(1)}</span>
                </div>
              );
            })}
            <div className="absolute left-0 right-0 flex items-center gap-1" style={{ top: `${100 - ((idx - min) / span) * 100}%` }}>
              <span className="w-6 text-[8px] font-bold text-foreground">IDX</span>
              <div className="h-0.5 flex-1 bg-foreground" />
              <span className="text-[8px] font-bold tabular-nums text-foreground">{idx.toFixed(1)}</span>
            </div>
          </div>
          <div className="mt-1 grid grid-cols-5 gap-1 text-[8px] text-muted">
            {levels.map((l) => (
              <div key={l.label} className="text-center">
                <div className="font-bold">{l.label}</div>
                <div className="tabular-nums">{l.v.toFixed(0)}</div>
              </div>
            ))}
          </div>
        </div>
      )}
      <div className="border-t border-border/40 px-2.5 py-1 text-[8px] text-muted">
        Pivot levels from own data · hourly cache
      </div>
    </div>
  );
}
