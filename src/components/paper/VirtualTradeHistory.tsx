"use client";

import { useRef } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import { npr, num } from "@/lib/format";

export type TradeHistoryRow = {
  id: number;
  executed_at: number;
  symbol: string;
  side: string;
  quantity: number;
  price: number;
  fees: number;
  realized_pnl: number | null;
};

const ROW_H = 34;
const COLS = "1.1fr 1fr 0.7fr 0.8fr 1fr 0.9fr 1.2fr";

/**
 * Windowed trade history: only the rows on screen are in the DOM.
 * A long history (hundreds of closed trades) scrolls smoothly and does not
 * slow the page down.
 */
export function VirtualTradeHistory({
  rows,
  height = 320,
}: {
  rows: TradeHistoryRow[];
  height?: number;
}) {
  const parentRef = useRef<HTMLDivElement>(null);
  const virtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => parentRef.current,
    estimateSize: () => ROW_H,
    overscan: 6,
  });

  return (
    <div className="overflow-x-auto">
      <div
        className="grid min-w-[720px] gap-2 border-b border-border bg-surface px-4 py-2 text-[9px] font-semibold uppercase text-muted"
        style={{ gridTemplateColumns: COLS }}
      >
        <span>Date</span>
        <span>Symbol</span>
        <span>Side</span>
        <span>Qty</span>
        <span>Price</span>
        <span>Fees</span>
        <span>Net P&amp;L</span>
      </div>
      <div ref={parentRef} className="overflow-y-auto" style={{ height }}>
        <div className="relative w-full" style={{ height: virtualizer.getTotalSize() }}>
          {virtualizer.getVirtualItems().map((vi) => {
            const t = rows[vi.index];
            if (!t) return null;
            return (
              <div
                key={t.id}
                className="absolute left-0 top-0 grid w-full min-w-[720px] items-center gap-2 border-b border-border px-4 text-[10px] hover:bg-surface-2"
                style={{ transform: `translateY(${vi.start}px)`, height: ROW_H, gridTemplateColumns: COLS }}
              >
                <span className="tabular-nums text-muted">{new Date(t.executed_at).toLocaleDateString("en-IN")}</span>
                <span className="font-bold text-foreground">{t.symbol}</span>
                <span className={`font-semibold ${t.side === "BUY" ? "text-up" : "text-down"}`}>{t.side}</span>
                <span className="tabular-nums text-foreground">{num(t.quantity)}</span>
                <span className="tabular-nums text-foreground">{npr(t.price)}</span>
                <span className="tabular-nums text-muted">{t.fees > 0 ? npr(t.fees) : "—"}</span>
                <span className={`tabular-nums font-semibold ${t.realized_pnl != null ? (t.realized_pnl >= 0 ? "text-up" : "text-down") : "text-muted"}`}>
                  {t.realized_pnl != null ? `${t.realized_pnl >= 0 ? "+" : ""}${npr(t.realized_pnl)}` : "—"}
                </span>
              </div>
            );
          })}
        </div>
      </div>
      <div className="border-t border-border px-4 py-1.5 text-[9px] text-muted">{rows.length} closed trades · history is permanent</div>
    </div>
  );
}
