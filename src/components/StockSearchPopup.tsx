"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";

type Result = {
  symbol: string;
  name: string;
  ltp: number | null;
  pct: number | null;
  sector?: string | null;
};

type LiveResp = { data: Array<{ symbol: string; lastTradedPrice?: number; percentageChange?: number }> };

export default function StockSearchPopup() {
  const router = useRouter();
  const [isOpen, setIsOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<Result[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);
  const modalRef = useRef<HTMLDivElement>(null);

  // Fast light live quote map for the results already loaded.
  useEffect(() => {
    if (!isOpen) return;
    let alive = true;
    fetch("/api/live", { cache: "no-store" })
      .then((r) => r.json())
      .then((j: LiveResp) => {
        if (!alive || !Array.isArray(j?.data)) return;
        const map = new Map(j.data.map((r) => [r.symbol, r]));
        setResults((prev) => prev.map((p) => {
          const live = map.get(p.symbol);
          return live ? { ...p, ltp: live.lastTradedPrice ?? p.ltp, pct: live.percentageChange ?? p.pct } : p;
        }));
      })
      .catch(() => {});
    return () => { alive = false; };
  }, [isOpen]);

  // Debounced search over the full stock master (seed first, DB fallback).
  useEffect(() => {
    const q = query.trim();
    if (!q) { setResults([]); setError(""); setLoading(false); return; }
    let alive = true;
    setLoading(true);
    setError("");
    const timer = window.setTimeout(() => {
      fetch(`/api/stock-search?q=${encodeURIComponent(q)}`, { cache: "no-store" })
        .then((r) => r.json())
        .then(async (j) => {
          let rows: Result[] = Array.isArray(j?.results)
            ? j.results.map((r: any) => ({
                symbol: String(r.symbol),
                name: String(r.name ?? r.symbol),
                ltp: typeof r.ltp === "number" ? r.ltp : null,
                pct: typeof r.pct === "number" ? r.pct : null,
                sector: r.sector ?? null,
              }))
            : [];
          if (!rows.length) {
            const r2 = await fetch(`/api/stocks?q=${encodeURIComponent(q)}`, { cache: "no-store" }).then((x) => x.json()).catch(() => null);
            rows = Array.isArray(r2?.data)
              ? r2.data.map((r: any) => ({ symbol: String(r.symbol), name: String(r.name ?? r.symbol), ltp: typeof r.lastTradedPrice === "number" ? r.lastTradedPrice : null, pct: typeof r.percentageChange === "number" ? r.percentageChange : null }))
              : [];
          }
          if (!alive) return;
          const seen = new Set<string>();
          setResults(rows.filter((r) => { if (seen.has(r.symbol)) return false; seen.add(r.symbol); return true; }).slice(0, 20));
        })
        .catch(() => { if (alive) setError("Search failed. Try again."); })
        .finally(() => { if (alive) setLoading(false); });
    }, 220);
    return () => { alive = false; window.clearTimeout(timer); };
  }, [query]);

  useEffect(() => {
    if (isOpen && inputRef.current) setTimeout(() => inputRef.current?.focus(), 80);
  }, [isOpen]);

  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (modalRef.current && !modalRef.current.contains(e.target as Node)) close();
    };
    if (isOpen) document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, [isOpen]);

  useEffect(() => {
    const handler = (e: KeyboardEvent) => { if (e.key === "Escape") close(); };
    if (isOpen) document.addEventListener("keydown", handler);
    return () => document.removeEventListener("keydown", handler);
  }, [isOpen]);

  const close = () => { setIsOpen(false); setQuery(""); setResults([]); setError(""); };

  const openStock = (symbol: string) => {
    close();
    router.push(`/stock-360/${encodeURIComponent(symbol)}`);
  };

  const onSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (results[0]) openStock(results[0].symbol);
  };

  const hasQuery = query.trim().length > 0;
  const live = useMemo(() => results, [results]);

  return (
    <>
      <button
        onClick={() => setIsOpen(true)}
        className="relative grid h-8 w-8 place-items-center rounded-lg transition hover:bg-[#E7F1FF]"
        style={{ color: "#216BD0" }}
        title="Search Stocks"
        aria-label="Search Stocks"
      >
        <svg width={17} height={17} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round">
          <circle cx="11" cy="11" r="8" /><path d="m21 21-4.3-4.3" />
        </svg>
      </button>

      {isOpen && (
        <div className="fixed inset-0 z-[9999] flex items-start justify-center p-3 pt-[8vh]" onClick={close}>
          <div className="absolute inset-0" style={{ background: "rgba(18,52,90,0.22)", backdropFilter: "blur(3px)" }} />
          <div
            ref={modalRef}
            className="relative flex w-full max-w-lg flex-col overflow-hidden rounded-xl border shadow-2xl"
            style={{ borderColor: "#DCE9F7", background: "rgba(255,255,255,0.98)", maxHeight: "82vh" }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b px-3 py-2.5" style={{ borderColor: "#DCE9F7", background: "#E7F1FF" }}>
              <div>
                <div className="text-[13px] font-black" style={{ color: "#12345A" }}>🔍 Search Stocks</div>
                <div className="text-[9px]" style={{ color: "#7188A3" }}>Symbol or company name · अथर्व वेद नेप्से</div>
              </div>
              <button onClick={close} aria-label="Close" className="grid h-7 w-7 place-items-center rounded-lg hover:bg-white" style={{ color: "#216BD0" }}>
                <svg width={16} height={16} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}><path d="M18 6L6 18M6 6l12 12" /></svg>
              </button>
            </div>

            <form onSubmit={onSubmit} className="border-b px-3 py-2.5" style={{ borderColor: "#DCE9F7" }}>
              <div className="relative">
                <svg className="absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2" style={{ color: "#7188A3" }} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.3}>
                  <circle cx="11" cy="11" r="8" /><path d="m21 21-4.3-4.3" />
                </svg>
                <input
                  ref={inputRef}
                  type="text"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="NABIL, Nabil Bank, NICA…"
                  className="w-full rounded-lg border py-2.5 pl-9 pr-3 text-[12px] outline-none focus:ring-2"
                  style={{ borderColor: "#DCE9F7", background: "#F8FBFF", color: "#12345A" }}
                  autoComplete="off"
                  spellCheck={false}
                />
                {loading && <span className="absolute right-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 animate-spin rounded-full border-2 border-t-transparent" style={{ borderColor: "#216BD0", borderTopColor: "transparent" }} />}
              </div>
            </form>

            <div className="flex-1 overflow-y-auto" style={{ maxHeight: "48vh" }}>
              {!hasQuery && (
                <div className="px-3 py-5 text-center">
                  <div className="text-[11px] font-semibold" style={{ color: "#7188A3" }}>Type a stock symbol or company name.</div>
                  <div className="mt-2 flex flex-wrap justify-center gap-1.5">
                    {["NABIL", "NICA", "SHIVM", "HIDCL", "NTC"].map((s) => (
                      <button key={s} onClick={() => setQuery(s)} className="rounded-full px-2.5 py-1 text-[10px] font-bold" style={{ background: "#E7F1FF", color: "#216BD0" }}>{s}</button>
                    ))}
                  </div>
                </div>
              )}
              {hasQuery && !loading && !error && live.length === 0 && (
                <div className="px-3 py-6 text-center text-[11px]" style={{ color: "#7188A3" }}>No stocks found for “{query}”.</div>
              )}
              {error && <div className="px-3 py-6 text-center text-[11px]" style={{ color: "#E56B7C" }}>⚠️ {error}</div>}
              {live.map((r) => (
                <button
                  key={r.symbol}
                  onClick={() => openStock(r.symbol)}
                  className="flex w-full items-center justify-between gap-2 border-b px-3 py-2.5 text-left transition hover:bg-[#F1F7FF]"
                  style={{ borderColor: "#EEF4FB" }}
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="text-[12px] font-black" style={{ color: "#216BD0" }}>{r.symbol}</span>
                      {r.sector && <span className="rounded px-1 py-0.5 text-[8px] font-bold" style={{ background: "#E7F1FF", color: "#168EAE" }}>{r.sector}</span>}
                    </div>
                    <div className="truncate text-[10px]" style={{ color: "#7188A3" }}>{r.name}</div>
                  </div>
                  <div className="shrink-0 text-right">
                    <div className="text-[11px] font-bold tabular-nums" style={{ color: "#12345A" }}>{r.ltp == null ? "—" : `Rs ${r.ltp.toFixed(2)}`}</div>
                    <div className="text-[10px] font-bold tabular-nums" style={{ color: (r.pct ?? 0) >= 0 ? "#19A77B" : "#E56B7C" }}>
                      {r.pct == null ? "" : `${r.pct >= 0 ? "+" : ""}${r.pct.toFixed(2)}%`}
                    </div>
                  </div>
                </button>
              ))}
            </div>

            <div className="border-t px-3 py-1.5 text-[9px]" style={{ borderColor: "#DCE9F7", color: "#7188A3", background: "#F8FBFF" }}>
              Results open the full Stock 360° view. Data: अथर्व वेद नेप्से stock master.
            </div>
          </div>
        </div>
      )}
    </>
  );
}