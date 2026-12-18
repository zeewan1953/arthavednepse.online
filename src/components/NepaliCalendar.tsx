"use client";
import { useEffect, useState } from "react";
import { adToBs, bsMonthName, bsDaysInMonth, bsToNepaliDigits } from "@/lib/nepaliDate";

export default function NepaliCalendar({ open, onClose }: { open: boolean; onClose: () => void }) {
  const today = new Date();
  const todayBs = adToBs(today);
  const [viewYear, setViewYear] = useState(todayBs.year);
  const [viewMonth, setViewMonth] = useState(todayBs.month);
  const [selectedDay, setSelectedDay] = useState<number | null>(null);
  const [calData, setCalData] = useState<any>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (open) {
      const t = adToBs(new Date());
      setViewYear(t.year);
      setViewMonth(t.month);
    }
  }, [open]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    fetch(`/api/nepali-calendar/${viewYear}/${viewMonth}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => { if (!cancelled) setCalData(d); })
      .catch(() => {})
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [viewYear, viewMonth]);

  if (!open) return null;

  const daysInMonth = bsDaysInMonth(viewYear, viewMonth);
  const dayMap = new Map<number, any>();
  (calData?.days || []).forEach((d: any) => { dayMap.set(Number(d.n), d); });

  function bsToAd(y: number, m: number, d: number): Date {
    const anchor = new Date("2023-04-14T00:00:00+05:45");
    let days = 0;
    const ay = 2080, am = 1, ad0 = 1;
    if (y > ay || (y === ay && (m > am || (m === am && d >= ad0)))) {
      let yy = ay, mm = am, dd = ad0;
      while (!(yy === y && mm === m && dd === d)) {
        dd++;
        const ml = bsDaysInMonth(yy, mm);
        if (dd > ml) { dd = 1; mm++; if (mm > 12) { mm = 1; yy++; } }
        days++;
      }
    } else {
      let yy = ay, mm = am, dd = ad0;
      while (!(yy === y && mm === m && dd === d)) {
        dd--;
        if (dd < 1) { mm--; if (mm < 1) { mm = 12; yy--; } dd = bsDaysInMonth(yy, mm); }
        days--;
      }
    }
    return new Date(anchor.getTime() + days * 86400000);
  }

  const firstAd = bsToAd(viewYear, viewMonth, 1);
  const startWeekday = firstAd.getDay();
  const cells: (number | null)[] = [];
  for (let i = 0; i < startWeekday; i++) cells.push(null);
  for (let d = 1; d <= daysInMonth; d++) cells.push(d);

  const isToday = (d: number) =>
    viewYear === todayBs.year && viewMonth === todayBs.month && d === todayBs.day;

  const selectedInfo = selectedDay !== null ? dayMap.get(selectedDay) : null;

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/60 p-4" onClick={onClose}>
      <div className="relative w-full max-w-sm overflow-hidden rounded-2xl shadow-2xl" onClick={(e) => e.stopPropagation()} style={{ background: "linear-gradient(180deg, #e0f2fe 0%, #ffffff 40%)" }}>
        <div className="relative h-24 overflow-hidden" style={{ background: "linear-gradient(180deg, #1e3a8a 0%, #3b82f6 60%, #93c5fd 100%)" }}>
          <svg viewBox="0 0 400 96" className="absolute inset-0 h-full w-full" preserveAspectRatio="none">
            <polygon points="0,96 60,40 120,96" fill="#ffffff" opacity="0.9" />
            <polygon points="80,96 160,20 240,96" fill="#ffffff" opacity="0.95" />
            <polygon points="200,96 280,35 360,96" fill="#ffffff" opacity="0.9" />
            <polygon points="320,96 380,50 400,96" fill="#ffffff" opacity="0.85" />
          </svg>
          <div className="relative flex items-center justify-between gap-3 px-4 pt-4 pb-2">
            <button onClick={() => { if (viewMonth === 1) { setViewMonth(12); setViewYear(viewYear - 1); } else setViewMonth(viewMonth - 1); }} className="shrink-0 rounded-lg bg-white/20 px-3 py-1.5 text-white">‹</button>
            <div className="flex-1 text-center text-white">
              <div className="text-lg font-extrabold leading-tight">{bsMonthName(viewMonth)} {bsToNepaliDigits(viewYear)}</div>
              <div className="text-[10px] opacity-80">विक्रम संवत् {loading ? " (loading...)" : ""}</div>
            </div>
            <button onClick={() => { if (viewMonth === 12) { setViewMonth(1); setViewYear(viewYear + 1); } else setViewMonth(viewMonth + 1); }} className="shrink-0 rounded-lg bg-white/20 px-3 py-1.5 text-white">›</button>
          </div>
        </div>

        <div className="p-3">
          <div className="mb-2 grid grid-cols-7 gap-1 text-center text-[10px] font-bold text-muted">
            {["आइ", "सो", "मं", "बु", "बि", "शु", "श"].map((d) => (
              <div key={d}>{d}</div>
            ))}
          </div>
          <div className="grid grid-cols-7 gap-1">
            {cells.map((c, i) => {
              const info = c !== null ? dayMap.get(c) : null;
              const isHol = !!info?.h;
              return (
                <button
                  key={i}
                  type="button"
                  onClick={() => c !== null && setSelectedDay(c)}
                  className={`flex h-9 flex-col items-center justify-center rounded-lg text-sm font-semibold ${
                    c === null ? "" : isToday(c) ? "bg-primary text-white" : isHol ? "bg-red-100 text-red-700" : "text-foreground hover:bg-surface-2"
                  }`}
                >
                  {c !== null ? bsToNepaliDigits(c) : ""}
                  {c !== null && info?.f && <span className="mt-0.5 h-1 w-1 rounded-full bg-current opacity-70" />}
                </button>
              );
            })}
          </div>

          {/* Monthly holiFest info */}
          {calData?.holiFest && (
            <div className="mt-2 rounded-lg bg-surface-2 p-2 text-[10px] text-foreground">
              <span className="font-bold">पर्व: </span>{calData.holiFest}
            </div>
          )}

          {/* Monthly details: list days with events */}
          <div className="mt-2 max-h-40 overflow-y-auto rounded-lg bg-surface-2 p-2 text-[10px]">
            <div className="mb-1 font-bold text-foreground">{bsMonthName(viewMonth)} महिनाका घटनाहरू</div>
            {(calData?.days || []).filter((d: any) => d.f || d.h).length === 0 ? (
              <div className="text-muted">डाटा लोड हुँदै...</div>
            ) : (
              <ul className="space-y-1">
                {(calData?.days || []).filter((d: any) => d.f || d.h).map((d: any, i: number) => (
                  <li key={i} className="flex items-start gap-1">
                    <span className={`shrink-0 rounded px-1 font-bold ${d.h ? "bg-red-200 text-red-800" : "bg-blue-100 text-blue-800"}`}>{bsToNepaliDigits(Number(d.n))}</span>
                    <span className="text-foreground">{d.f || (d.h ? "बिदा" : "")}{d.t ? ` · ${d.t}` : ""}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>

          {/* Day details */}
          {selectedDay !== null && (
            <div className="mt-2 rounded-lg border border-border bg-white p-2 text-[10px]">
              <div className="mb-1 flex items-center justify-between">
                <span className="font-bold text-foreground">{bsToNepaliDigits(selectedDay)} {bsMonthName(viewMonth)} {bsToNepaliDigits(viewYear)}</span>
                <button onClick={() => setSelectedDay(null)} className="text-muted">✕</button>
              </div>
              {selectedInfo ? (
                <div className="space-y-1">
                  {selectedInfo.t && <div><span className="font-bold">तिथि:</span> {selectedInfo.t}</div>}
                  {selectedInfo.f && <div><span className="font-bold">पर्व:</span> {selectedInfo.f}</div>}
                  {selectedInfo.h && <div className="font-bold text-red-700">बिदा</div>}
                  {selectedInfo.e && <div className="text-muted">AD: {selectedInfo.e}</div>}
                </div>
              ) : (
                <div className="text-muted">कुनै विशेष घटना छैन।</div>
              )}
            </div>
          )}

          <div className="mt-3 flex items-center justify-between text-[11px] text-muted">
            <span>आज: {bsToNepaliDigits(todayBs.day)} {bsMonthName(todayBs.month)} {bsToNepaliDigits(todayBs.year)}</span>
            <button onClick={onClose} className="rounded-lg bg-surface-2 px-3 py-1 font-bold text-foreground">बन्द</button>
          </div>
        </div>
      </div>
    </div>
  );
}
