"use client";
import Link from "next/link";
import { npr } from "@/lib/format";

interface MobileStockCardProps {
  symbol: string;
  name?: string;
  ltp: number;
  change: number;
  volume?: number;
}

const changeClass = (n: number) =>
  n > 0 ? "text-up" : n < 0 ? "text-down" : "text-muted";

export default function MobileStockCard({ symbol, name, ltp, change, volume }: MobileStockCardProps) {
  return (
    <Link
      href={`/stock/${symbol}`}
      className="flex items-center justify-between gap-3 px-3 py-2.5 border-b border-border/50 hover:bg-surface-2 transition"
    >
      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-1">
          <span className="text-sm font-bold text-foreground truncate">{symbol}</span>
          {name && <span className="text-[9px] text-muted truncate">{name}</span>}
        </div>
        <div className="mt-0.5 text-[9px] text-muted">
          लाएसिए: Rs {npr(ltp)}
        </div>
      </div>
      <div className="text-right">
        <div className={`text-sm font-bold tabular-nums ${changeClass(change)}`}>
          {change >= 0 ? "+" : ""}{npr(change)} ({change >= 0 ? "+" : ""}{((change / ltp) * 100).toFixed(2)}%)
        </div>
        {volume !== undefined && (
          <div className="text-[9px] text-muted">{volume.toLocaleString()} किट्टा</div>
        )}
      </div>
    </Link>
  );
}