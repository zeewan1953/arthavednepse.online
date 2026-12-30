"use client";
import { useEffect, useState } from "react";
import { useMarketStream } from "@/lib/useMarketStream";
import { getMarketSession, getNPTNow } from "@/lib/market-hours";

type Row = { symbol: string; ltp: number; point_change: number; percentage_change: number };

export default function NepseIndexBadge({ inline = false }: { inline?: boolean } = {}) {
  const stream = useMarketStream();
  const [fast, setFast] = useState<Row | null>(null);
  const [session, setSession] = useState<"pre-open" | "open" | "closed">("closed");

  useEffect(() => {
    const tick = () => setSession(getMarketSession(getNPTNow()));
    tick();
    const id = window.setInterval(tick, 1000);
    return () => window.clearInterval(id);
  }, []);

  const liveRow = stream.rows.get("NEPSE") ?? stream.rows.get("NEPSE INDEX") ?? null;

  // Fast poll: refresh the NEPSE index every second for a near-live badge.
  useEffect(() => {
    let alive = true;
    const poll = async () => {
      try {
        const r = await fetch("/api/nepse-summary", { cache: "no-store" });
        if (!r.ok) return;
        const d = await r.json();
        if (!alive) return;
        const v = Number(d?.nepseIndex);
        if (Number.isFinite(v) && v > 0) {
          setFast({ symbol: "NEPSE", ltp: v, point_change: Number(d?.change ?? 0), percentage_change: Number(d?.changePct ?? 0) });
        }
      } catch { /* ignore */ }
    };
    poll();
    const id = window.setInterval(poll, 1000);
    return () => { alive = false; window.clearInterval(id); };
  }, []);

  const ltp = fast?.ltp && fast.ltp > 0 ? fast.ltp : (liveRow?.ltp && liveRow.ltp > 0 ? liveRow.ltp : null);
  const pct = fast?.percentage_change ?? liveRow?.pct ?? 0;
  const pt = fast?.point_change ?? (ltp && pct ? (ltp * pct) / (100 + pct) : null);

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
      <span
        className="mr-1.5 rounded px-1.5 py-0.5 text-[10px] font-extrabold uppercase tracking-wider"
        style={
          session === "open"
            ? { background: "#E9F8EF", color: "#16A477" }
            : session === "pre-open"
            ? { background: "#FEF3C7", color: "#B45309" }
            : { background: "#FFF0F1", color: "#E45B65" }
        }
      >
        {session === "open" ? "LIVE" : session === "pre-open" ? "PRE-OPEN" : "MARKET CLOSED"}
      </span>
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
