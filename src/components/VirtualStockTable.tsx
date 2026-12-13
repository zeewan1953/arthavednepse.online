"use client";
import { useRef } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import type { LiveMarketData } from "@/lib/types";
import { npr, num, pct } from "@/lib/format";

const ROW_H = 34;

/**
 * Windowed (virtualized) stock table: only the rows on screen are rendered,
 * so a 300+ row market table stays smooth while data updates.
 */
export function VirtualStockTable({
  rows,
  height = 420,
}: {
  rows: LiveMarketData[];
  height?: number;
}) {
  const parentRef = useRef<HTMLDivElement>(null);
  const virtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => parentRef.current,
    estimateSize: () => ROW_H,
    overscan: 8,
  });

  return (
    <div className="overflow-hidden rounded-xl border border-border bg-surface">
      <div className="grid grid-cols-[1.4fr_repeat(4,1fr)] gap-2 border-b border-border bg-surface-2 px-3 py-2 text-[9px] font-bold uppercase tracking-wide text-muted">
        <span>Symbol</span><span className="text-right">LTP</span><span className="text-right">% Chg</span><span className="text-right">Volume</span><span className="text-right">Value (Rs)</span>
      </div>
      <div ref={parentRef} className="overflow-y-auto" style={{ height }}>
        <div className="relative w-full" style={{ height: virtualizer.getTotalSize() }}>
          {virtualizer.getVirtualItems().map((vi) => {
            const r = rows[vi.index];
            if (!r) return null;
            return (
              <div
                key={r.symbol}
                className="absolute left-0 top-0 grid w-full grid-cols-[1.4fr_repeat(4,1fr)] items-center gap-2 border-b border-border px-3 text-[11px] hover:bg-surface-2"
                style={{ transform: `translateY(${vi.start}px)`, height: ROW_H }}
              >
                <span className="font-bold text-foreground">{r.symbol}</span>
                <span className="text-right tabular-nums text-foreground">{npr(r.lastTradedPrice)}</span>
                <span className={`text-right tabular-nums font-semibold ${(r.percentageChange ?? 0) >= 0 ? "text-up" : "text-down"}`}>{pct(r.percentageChange)}</span>
                <span className="text-right tabular-nums text-muted">{num(r.totalTradeQuantity)}</span>
                <span className="text-right tabular-nums text-muted">{num(r.totalTradeValue)}</span>
              </div>
            );
          })}
        </div>
      </div>
      <div className="border-t border-border px-3 py-1.5 text-[9px] text-muted">{rows.length} stocks</div>
    </div>
  );
}
