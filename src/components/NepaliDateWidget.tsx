"use client";
import { useEffect, useState } from "react";
import NepaliCalendar from "@/components/NepaliCalendar";
import { adToBs, bsMonthName, bsDayName, bsToNepaliDigits } from "@/lib/nepaliDate";

export default function NepaliDateWidget() {
  const [now, setNow] = useState(new Date());
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(id);
  }, []);
  const bs = adToBs(now);
  const timeStr = now.toLocaleTimeString("en-US", { timeZone: "Asia/Kathmandu", hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: true });

  return (
    <>
      <button
        onClick={() => setOpen(true)}
        className="flex h-full w-full flex-col justify-center rounded-xl border border-primary/25 bg-surface p-2 shadow-sm transition hover:shadow-md"
      >
        <span className="truncate text-[9px] font-semibold uppercase tracking-wider text-muted">📅 नेपाली मिति</span>
        <div className="mt-1 truncate text-sm font-extrabold text-foreground">
          {bsToNepaliDigits(bs.day)} {bsMonthName(bs.month)}
        </div>
        <div className="truncate text-[9px] text-muted">
          {bsToNepaliDigits(bs.year)} · {timeStr}
        </div>
      </button>
      <NepaliCalendar open={open} onClose={() => setOpen(false)} />
    </>
  );
}
