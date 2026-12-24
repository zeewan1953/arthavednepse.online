"use client";
import { useEffect, useState } from "react";
import { useMarketStream } from "@/lib/useMarketStream";

type Row = { symbol: string; ltp: number; point_change: number; percentage_change: number };

export default function NepseIndexBadge({ inline = false }: { inline?: boolean } = {}) {
  const stream = useMarketStream();
  const [fallback, setFallback] = useState<Row | null>(null);

  const liveRow = stream.rows.get("NEPSE") ?? stream.rows.get("NEPSE INDEX") ?? null;

  // One-shot fallback only if the socket hasn't delivered NEPSE yet.
  useEffect(() => {
    if (liveRow?.ltp && liveRow.ltp > 0) return;
    let alive = true;
    fetch("/api/nepsetrading?path=" + encodeURIComponent("/market-summary/second-marquee"), { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!alive || !Array.isArray(d)) return;
        const found = (d as Row[]).find((r) => r.symbol === "NEPSE");
        if (found) setFallback(found);
      })
      .catch(() => {});
    return () => { alive = false; };
  }, [liveRow?.ltp]);

  const ltp = liveRow?.ltp && liveRow.ltp > 0 ? liveRow.ltp : fallback?.ltp ?? null;
  const pct = liveRow?.pct ?? fallback?.percentage_change ?? 0;
  const pt = fallback?.point_change ?? (ltp && pct ? (ltp * pct) / (100 + pct) : null);

  if (ltp == null || !Number.isFinite(ltp) || ltp <= 0) return null;
  const up = (pct ?? 0) >= 0;

  return (
    <div
      className={
        inline
          ? "pointer-events-none max-w-[48vw] truncate rounded-[6px] border border-[#DCE6F5] bg-[#F4F8FF] px-2 py-1 text-[10.5px] sm:max-w-none sm:px-2.5 sm:text-[11.5px]"
          : "pointer-events-none absolute right-2 top-2 z-[70] rounded-[6px] border border-[#DCE6F5] bg-white/95 px-2.5 py-1 text-[11.5px] shadow-sm backdrop-blur"
      }
    >
      <span className="font-bold text-[#10264B]">NEPSE</span>{" "}
      <span className="font-extrabold tabular-nums text-[#10264B]">
        {ltp.toLocaleString("en-IN", { maximumFractionDigits: 2 })}
      </span>{" "}
      <span
        className="font-semibold tabular-nums"
        style={{ color: up ? "var(--positive)" : "var(--negative)" }}
      >
        {pt != null && Number.isFinite(pt) ? `${up ? "+" : ""}${pt.toFixed(2)} ` : ""}
        ({up ? "+" : ""}{(pct ?? 0).toFixed(2)}%)
      </span>
    </div>
  );
}
