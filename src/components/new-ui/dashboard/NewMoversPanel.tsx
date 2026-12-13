"use client";
import Link from "next/link";

type Mover = { symbol: string; ltp: number; points: number; percentage: number };

type NewMoversPanelProps = {
  title: string;
  color: string;
  movers: Mover[];
};

export default function NewMoversPanel({ title, color, movers }: NewMoversPanelProps) {
  return (
    <div className="rounded-xl border border-[#222a3a] bg-[#0f172a] p-3 shadow-lg">
      <h3 className="text-xs font-bold text-text-inverse mb-3 flex items-center gap-1">
        <span className={color}>{title === "Top Gainers" ? "▲" : "▼"}</span> {title}
      </h3>
      <div className="space-y-1.5">
        {movers.length > 0 ? movers.map((m, i) => (
          <Link
            key={i}
            href={`/new-ui/stocks/${m.symbol}`}
            className="flex items-center justify-between gap-2 px-2 py-1.5 rounded border border-transparent hover:border-[#00ff87]/30 hover:bg-[#161e2b]/50 transition"
          >
            <div className="flex items-center gap-1">
              <span className="w-5 h-5 rounded bg-[#161e2b] flex items-center justify-center text-[9px] font-bold text-text-inverse">
                #{i + 1}
              </span>
              <span className="text-xs font-semibold text-text-inverse">{m.symbol}</span>
            </div>
            <div className="text-right">
              <span className="text-xs font-mono text-[#d1d4dc]">{m.ltp.toLocaleString("en-IN")}</span>
              <span className={`text-[9px] font-bold ${m.points >= 0 ? "text-[#00ff87]" : "text-[#ef4444]"}`}>
                {m.points >= 0 ? "+" : ""}{m.points.toFixed(2)} ({m.percentage >= 0 ? "+" : ""}{m.percentage.toFixed(2)}%)
              </span>
            </div>
          </Link>
        )) : (
          <div className="text-center py-4 text-[#64748b] text-xs">No data available</div>
        )}
      </div>
    </div>
  );
}