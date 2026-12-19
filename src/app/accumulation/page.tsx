"use client";
import { useEffect, useState } from "react";
import Link from "next/link";

export default function AccumulationPage() {
  const [items, setItems] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetch("/api/accumulation/top")
      .then((r) => r.json())
      .then((d) => setItems(Array.isArray(d.items) ? d.items : []))
      .catch(() => {})
      .finally(() => setLoading(false));
  }, []);

  return (
    <div className="mx-auto w-full max-w-[1440px] px-2 sm:px-4 py-3 sm:py-5">
      <h1 className="text-base sm:text-lg font-black text-foreground mb-3">Accumulation & Distribution</h1>
      {loading ? (
        <div className="text-xs text-muted">Loading...</div>
      ) : items.length === 0 ? (
        <div className="text-xs text-muted">No data available</div>
      ) : (
        <div className="space-y-1.5">
          {items.slice(0, 20).map((it: any) => (
            <Link
              key={it.symbol}
              href={`/accumulation/${encodeURIComponent(it.symbol)}`}
              className="flex items-center justify-between rounded-lg border border-border bg-surface px-3 py-2 hover:bg-surface-2 transition"
            >
              <span className="text-sm font-bold text-foreground">{it.symbol}</span>
              <span className="text-xs text-muted">{it.scoreBand ?? ""} · {it.status ?? ""}</span>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
