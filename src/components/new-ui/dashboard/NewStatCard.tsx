"use client";

type StatCardProps = {
  title: string;
  value: string;
  change: number;
  changePct: number;
  icon: string;
  color: string;
};

export default function NewStatCard({ title, value, change, changePct, icon, color }: StatCardProps) {
  return (
    <div className="rounded-xl border border-[#222a3a] bg-[#0f172a] p-3 shadow-lg">
      <div className="flex items-center justify-between mb-2">
        <span className={`text-[10px] font-bold ${color} uppercase tracking-wider`}>
          {icon} {title}
        </span>
        <span className={`text-[10px] font-bold ${changePct >= 0 ? "text-[#00ff87]" : "text-[#ef4444]"}`}>
          {changePct >= 0 ? "+" : ""}{changePct.toFixed(2)}%
        </span>
      </div>
      <div className="text-2xl font-black text-text-inverse tabular-nums">{value}</div>
      <div className={`text-xs font-bold mt-1 ${changePct >= 0 ? "text-[#00ff87]" : "text-[#ef4444]"}`}>
        {changePct >= 0 ? "▲" : "▼"} {Math.abs(change).toFixed(2)} ({changePct >= 0 ? "+" : ""}{changePct.toFixed(2)}%)
      </div>
    </div>
  );
}