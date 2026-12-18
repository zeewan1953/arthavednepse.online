"use client";
import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import TradeplanCard, { type TradePlanResponse } from "@/components/TradePlanCard";

const RECENT_KEY = "axion-ai-recent";
const fmt = (n: number | null | undefined) =>
  n === null || n === undefined || Number.isNaN(n) ? "—" : n.toLocaleString("en-IN", { maximumFractionDigits: 2 });
const chgCls = (n: number | null | undefined) => (n === null || n === undefined ? "text-muted" : n > 0 ? "text-up" : n < 0 ? "text-down" : "text-muted");

type Suggest = {
  symbol: string;
  name: string;
  sector?: string | null;
  price?: number | null;
  changePct?: number | null;
  tradedQty?: number | null;
};

const STEPS = ["तथ्याङ्क जाँच हुँदै", "प्राविधिक संकेत", "कारोबार दबाब", "मौलिक तथ्य", "बजारको अवस्था", "योजना बन्दै"] as const;

function AiAnalysisInner() {
  const params = useSearchParams();
  const router = useRouter();
  const initial = (params.get("symbol") ?? "").toUpperCase();

  const [query, setQuery] = useState(""); // always empty on open; ?symbol= is ignored
  const [suggestions, setSuggestions] = useState<Suggest[]>([]);
  const [exact, setExact] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [highlight, setHighlight] = useState(-1);
  const [topTraded, setTopTraded] = useState<Suggest[]>([]);
  const [allStocks, setAllStocks] = useState<Suggest[]>([]);
  const [recent, setRecent] = useState<string[]>([]);
  const [searched, setSearched] = useState(false);

  const [plan, setPlan] = useState<TradePlanResponse | null>(null);
  const [planSymbol, setPlanSymbol] = useState<string>("");
  const [loading, setLoading] = useState(false);
  const [errMsg, setErrMsg] = useState<string | null>(null);
  const [step, setStep] = useState(0);

  const inputRef = useRef<HTMLInputElement>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const cacheRef = useRef<Map<string, TradePlanResponse>>(new Map());
  const seqRef = useRef(0);

  // Recent searches (device only, real symbols the user picked).
  useEffect(() => {
    try {
      const raw = localStorage.getItem(RECENT_KEY);
      if (raw) setRecent((JSON.parse(raw) as string[]).filter(Boolean).slice(0, 5));
    } catch {}
    // Default to NEPSE index analysis on open (live data included).
    setQuery("NEPSE INDEX");
  }, []);

  const remember = useCallback((sym: string) => {
    setRecent((prev) => {
      const next = [sym, ...prev.filter((s) => s !== sym)].slice(0, 5);
      try { localStorage.setItem(RECENT_KEY, JSON.stringify(next)); } catch {}
      return next;
    });
  }, []);

  // Debounced suggestions from the real symbol list.
  useEffect(() => {
    const q = query.trim();
    if (!q) {
      setSuggestions([]);
      setExact(null);
      setSearched(false);
      if (!allStocks.length) {
        fetch("/api/ai-analysis/suggest", { cache: "no-store" })
          .then((r) => (r.ok ? r.json() : null))
          .then((j) => j?.data && setAllStocks(j.data as Suggest[]))
          .catch(() => {});
      }
      if (!topTraded.length) {
        fetch("/api/ai-analysis/suggest", { method: "POST" })
          .then((r) => (r.ok ? r.json() : null))
          .then((j) => j?.data && setTopTraded(j.data as Suggest[]))
          .catch(() => {});
      }
      return;
    }
    const t = setTimeout(() => {
      fetch(`/api/ai-analysis/suggest?q=${encodeURIComponent(q)}`, { cache: "no-store" })
        .then((r) => (r.ok ? r.json() : null))
        .then((j) => {
          if (!j) return;
          setSuggestions((j.data ?? []) as Suggest[]);
          setExact(j.exact ?? null);
          setSearched(true);
          setHighlight(j.data?.length ? 0 : -1);
        })
        .catch(() => { setSuggestions([]); setSearched(true); });
    }, 180);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query]);

  const runAnalysis = useCallback(
    async (symbol: string) => {
      const sym = symbol.trim().toUpperCase();
      if (!sym) return;
      setOpen(false);
      setQuery(sym);
      remember(sym);
      router.replace(`/ai-analysis?symbol=${encodeURIComponent(sym)}`, { scroll: false });

      // Cache per symbol per trading day (day = local date string).
      const dayKey = `${sym}@${new Date().toISOString().slice(0, 10)}`;
      const cached = cacheRef.current.get(dayKey);
      if (cached) {
        setPlan(cached);
        setPlanSymbol(sym);
        setErrMsg(null);
        return;
      }

      const seq = ++seqRef.current;
      setLoading(true);
      setErrMsg(null);
      setPlan(null);
      setPlanSymbol(sym);
      setStep(0);
      const timer = setInterval(() => setStep((s) => Math.min(s + 1, STEPS.length - 1)), 450);
      try {
        // Hard timeout so the steps never spin forever on a slow network.
        const res = await fetch(`/api/trade-plan/${encodeURIComponent(sym)}`, { cache: "no-store", signal: AbortSignal.timeout(45000) });
        const j = await res.json().catch(() => null);
        if (seq !== seqRef.current) return;
        if (!res.ok || !j?.plan) throw new Error(j?.error || "विश्लेषण असफल भयो। फेरि प्रयास गर्नुहोस्।");
        cacheRef.current.set(dayKey, j as TradePlanResponse);
        setPlan(j as TradePlanResponse);
      } catch (e) {
        if (seq !== seqRef.current) return;
        const aborted = (e as Error)?.name === "TimeoutError";
        setErrMsg(aborted ? "नेटवर्क ढिलो भयो। फेरि प्रयास गर्नुहोस्।" : ((e as Error)?.message || "विश्लेषण असफल भयो। फेरि प्रयास गर्नुहोस्।"));
      } finally {
        clearInterval(timer);
        if (seq === seqRef.current) { setStep(STEPS.length); setLoading(false); }
      }
    },
    [router, remember],
  );

  // Default to NEPSE index analysis on first open.
  useEffect(() => {
    runAnalysis("NEPSE INDEX");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Close dropdown on outside click.
  useEffect(() => {
    const h = (e: MouseEvent) => {
      if (boxRef.current && !boxRef.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", h);
    return () => document.removeEventListener("mousedown", h);
  }, []);

  // Deep-link refresh is intentionally NOT auto-run: the page always
  // opens empty. The user types or taps a symbol; runAnalysis starts then.
  // (initial is only kept for the input prefill removal below.)
  void initial;

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setOpen(true);
      setHighlight((h) => Math.min(h + 1, suggestions.length - 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setHighlight((h) => Math.max(h - 1, 0));
    } else if (e.key === "Enter") {
      e.preventDefault();
      const pick = suggestions[highlight]?.symbol ?? (exact ?? query.trim().toUpperCase());
      if (pick) runAnalysis(pick);
    } else if (e.key === "Escape") {
      setOpen(false);
    }
  };

  // Auto-run: when the typed text is exactly a real symbol, start the
  // analysis automatically (once per symbol). Picking from the list also
  // runs it immediately. No Enter key needed.
  const autoRanRef = useRef<string>("");
  useEffect(() => {
    const q = query.trim().toUpperCase();
    if (!q || loading) return;
    const hit = exact && exact.toUpperCase() === q ? exact : suggestions.find((s2) => s2.symbol.toUpperCase() === q)?.symbol;
    if (hit && autoRanRef.current !== hit) {
      autoRanRef.current = hit;
      runAnalysis(hit);
    }
  }, [query, exact, suggestions, loading, runAnalysis]);

  const showDropdown = open && (query.trim() ? true : allStocks.length > 0 || topTraded.length > 0 || recent.length > 0);
  const noResult = searched && query.trim().length > 0 && suggestions.length === 0 && !loading;

  const planNow = plan && plan.plan.symbol === planSymbol ? plan : null;

  const rowsToShow = useMemo(() => {
    if (query.trim()) return suggestions;
    return [{ symbol: "__recent__" } as Suggest];
  }, [query, suggestions]);

  return (
    <div className="mx-auto w-full max-w-[1100px] space-y-3">
      {/* Header */}
      <div className="flex flex-wrap items-center gap-2">
        <Link href="/dashboard" className="inline-flex items-center gap-1 rounded-lg border border-border bg-surface-2 px-2.5 py-1.5 text-[11px] font-bold text-foreground hover:border-[#d4af37]/60">
          ← ड्यासबोर्ड
        </Link>
        <h1 className="flex items-center gap-2 text-base font-extrabold text-foreground">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="#d4af37" aria-hidden="true"><path d="M12 2l1.8 5.2L19 9l-5.2 1.8L12 16l-1.8-5.2L5 9l5.2-1.8L12 2zM19 15l.9 2.6L22.5 18.5l-2.6.9L19 22l-.9-2.6-2.6-.9 2.6-.9L19 15zM5 14l.7 2L7.7 16.7 5.7 17.4 5 19.4 4.3 17.4 2.3 16.7 4.3 16 5 14z"/></svg>
          AI Stock Analysis
        </h1>
        <span className="text-xs text-muted">यो विश्लेषण मात्र हो, लगानी सल्लाह होइन।</span>
      </div>

      {/* Search */}
      <div ref={boxRef} className="relative">
        <div className="flex items-center gap-2 rounded-xl border border-border bg-surface px-3 shadow-sm focus-within:border-[#d4af37]/70">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" aria-hidden="true" className="shrink-0 text-muted"><circle cx="11" cy="11" r="7" /><path d="M21 21l-4.3-4.3" /></svg>
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => { setQuery(e.target.value.toUpperCase()); setOpen(true); setHighlight(-1); }}
            onFocus={() => setOpen(true)}
            onKeyDown={onKeyDown}
            placeholder="शेयर खोज्नुहोस् — प्रतीक वा नाम टाइप गर्नुहोस्"
            aria-label="शेयर प्रतीक वा कम्पनीको नाम खोज्नुहोस्"
            className="min-w-0 flex-1 bg-transparent py-3 text-base sm:text-sm text-foreground outline-none placeholder:text-muted"
          />
          {query && (
            <button
              onClick={() => { setQuery(""); setOpen(true); autoRanRef.current = ""; inputRef.current?.focus(); }}
              className="shrink-0 rounded-md px-2 py-1.5 text-xs font-bold text-muted hover:text-foreground min-h-[36px] min-w-[36px]"
              aria-label="खोज मेटाउनुहोस्"
            >
              ✕
            </button>
          )}
        </div>

        {/* Dropdown */}
        {showDropdown && (
          <div className="absolute inset-x-0 top-full z-30 mt-1.5 overflow-hidden rounded-xl border border-border bg-surface shadow-lg">
            {query.trim() ? (
              noResult ? (
                <div className="px-3 py-4 text-center text-xs text-muted">
                  “{query.trim()}” का लागि शेयर भेटिएन। हिज्जे जाँच गर्नुहोस् — वास्तविक NEPSE प्रतीक मात्र सूचीमा छन्।
                </div>
              ) : (
                <ul className="max-h-[60vh] overflow-y-auto py-1">
                  {rowsToShow.map((s, i) => (
                    <li key={s.symbol}>
                      <button
                        onMouseEnter={() => setHighlight(i)}
                        onClick={() => runAnalysis(s.symbol)}
                        className={`flex w-full items-center gap-2 px-3 py-3 text-left text-sm min-h-[44px] ${highlight === i ? "bg-surface-2" : ""}`}
                      >
                        <span className="w-20 shrink-0 font-extrabold tabular-nums text-foreground">{s.symbol}</span>
                        <span className="min-w-0 flex-1 truncate text-muted">{s.name}</span>
                        {s.sector ? <span className="hidden shrink-0 rounded border border-border px-1.5 py-0.5 text-[9px] font-bold text-muted sm:inline">{s.sector}</span> : null}
                        <span className={`shrink-0 tabular-nums font-bold ${chgCls(s.changePct)}`}>{s.price ? fmt(s.price) : "—"}</span>
                        <span className={`w-14 shrink-0 text-right tabular-nums ${chgCls(s.changePct)}`}>{s.changePct !== null && s.changePct !== undefined ? `${s.changePct > 0 ? "+" : ""}${s.changePct.toFixed(1)}%` : "—"}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              )
            ) : (
              <div className="max-h-[60vh] overflow-y-auto py-2">
                {recent.length > 0 && (
                  <div className="px-3 pb-1">
                    <div className="pb-1 text-[9px] font-bold uppercase tracking-wider text-muted">हालै खोजिएका</div>
                    <div className="flex flex-wrap gap-1">
                      {recent.map((r) => (
                        <button key={r} onClick={() => runAnalysis(r)} className="rounded-full border border-border bg-surface-2 px-3 py-1.5 text-xs min-h-[36px] font-bold text-foreground hover:border-[#d4af37]/60">
                          {r}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
                {topTraded.length > 0 && (
                  <div className="px-1">
                    <div className="px-2 pb-1 text-[9px] font-bold uppercase tracking-wider text-muted">आज सबैभन्दा बढी कारोबार</div>
                    <ul className="py-0.5">
                      {topTraded.map((s) => (
                        <li key={s.symbol}>
                          <button onClick={() => runAnalysis(s.symbol)} className="flex w-full items-center gap-2 rounded-md px-2 py-2.5 text-left text-sm min-h-[44px] hover:bg-surface-2">
                            <span className="w-20 shrink-0 font-extrabold tabular-nums text-foreground">{s.symbol}</span>
                            <span className="min-w-0 flex-1 truncate text-muted">{s.name}</span>
                            <span className={`shrink-0 tabular-nums font-bold ${chgCls(s.changePct)}`}>{s.price ? fmt(s.price) : "—"}</span>
                            <span className={`w-14 shrink-0 text-right tabular-nums ${chgCls(s.changePct)}`}>{s.changePct !== null && s.changePct !== undefined ? `${s.changePct > 0 ? "+" : ""}${s.changePct.toFixed(1)}%` : "—"}</span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
                {allStocks.length > 0 && (
                  <div className="px-1 pt-1">
                    <div className="px-2 pb-1 text-[9px] font-bold uppercase tracking-wider text-muted">सबै शेयर (A–Z) — {allStocks.length} वटा</div>
                    <ul className="py-0.5">
                      {allStocks.map((s) => (
                        <li key={s.symbol}>
                          <button onClick={() => runAnalysis(s.symbol)} className="flex w-full items-center gap-2 rounded-md px-2 py-2.5 text-left text-sm min-h-[44px] hover:bg-surface-2">
                            <span className="w-20 shrink-0 font-extrabold tabular-nums text-foreground">{s.symbol}</span>
                            <span className="min-w-0 flex-1 truncate text-muted">{s.name}</span>
                            {s.sector ? <span className="hidden shrink-0 rounded border border-border px-1.5 py-0.5 text-[9px] font-bold text-muted sm:inline">{s.sector}</span> : null}
                          </button>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
                {recent.length === 0 && topTraded.length === 0 && allStocks.length === 0 && (
                  <div className="px-3 py-3 text-center text-xs text-muted">वास्तविक NEPSE शेयर खोज्न प्रतीक वा कम्पनीको नाम टाइप गर्नुहोस्।</div>
                )}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Loading steps */}
      {loading && (
        <div className="rounded-xl border border-border bg-surface p-4 shadow-sm" aria-live="polite">
          <div className="text-sm font-bold text-foreground">{planSymbol} को विश्लेषण हुँदै…</div>
          <ol className="mt-2 space-y-2">
            {STEPS.map((label, i) => (
              <li key={label} className={`flex items-center gap-2 text-sm ${i < step ? "text-up" : i === step ? "font-bold text-foreground" : "text-muted"}`}>
                <span className="w-4 text-center">{i < step ? "✓" : i === step ? "…" : "·"}</span>
                <span>{label}</span>
                {i === step && <span className="text-[9px] uppercase tracking-wider text-muted">(अनुमान)</span>}
              </li>
            ))}
          </ol>
        </div>
      )}

      {/* Error */}
      {!loading && errMsg && (
        <div className="rounded-xl border border-down/40 bg-down-bg px-4 py-3 text-sm text-down" role="alert">
          <span className="font-bold">{planSymbol} को विश्लेषण लोड भएन।</span> {errMsg}
          <button onClick={() => planSymbol && runAnalysis(planSymbol)} className="ml-2 font-bold underline">फेरि प्रयास</button>
        </div>
      )}

      {/* No selection yet */}
      {!loading && !errMsg && !planNow && (
        <div className="rounded-xl border border-dashed border-border bg-surface-2/40 px-4 py-10 text-center">
          <div className="text-2xl leading-none">🏹</div>
          <p className="mx-auto mt-2 max-w-sm text-sm leading-relaxed text-muted">
            माथि वास्तविक NEPSE प्रतीक खोज्नुहोस्। यहाँ छोटो सारांश र विस्तृत विवरण देखिन्छ। कमजोर अवस्थामा अनुमान होइन, “कुर्नुहोस्” देखाइन्छ।
          </p>
        </div>
      )}

      {/* Result */}
      {planNow && !loading && (
        <section aria-label={`${planNow.plan.symbol} को विश्लेषण`} className="rounded-xl border border-border bg-surface p-3 shadow-sm sm:p-4">
          <TradeplanCard resp={planNow} symbol={planNow.plan.symbol} />
        </section>
      )}

      <p className="border-t border-border pt-2 text-xs leading-relaxed text-muted">
        यो विश्लेषण मात्र हो, लगानी सल्लाह होइन। तथ्याङ्क वास्तविक NEPSE मूल्यबाट मात्र लिइन्छ। नभएको मान “—” देखाइन्छ। टिक नियमबाट अनुमान गरिएका तथ्याङ्क (est.) चिन्हले देखाइन्छ।
      </p>
    </div>
  );
}

export default function AiAnalysisPage() {
  return (
    <Suspense fallback={<div className="mx-auto w-full max-w-[1100px] p-4 text-xs text-muted">लोड हुँदै…</div>}>
      <AiAnalysisInner />
    </Suspense>
  );
}
