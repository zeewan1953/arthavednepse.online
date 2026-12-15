"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import dynamic from "next/dynamic";
import Link from "next/link";

// The full chart (symbol search, timeframe buttons, chart types,
// indicators, drawings, compare, zoom/pan) is the existing TradingChart.
// It is heavy, so load it lazily inside this section only.
const TradingChart = dynamic(() => import("@/components/chart/TradingChart"), {
  ssr: false,
  loading: () => (
    <div className="flex h-[420px] items-center justify-center rounded-xl border border-border bg-surface text-xs text-muted">
      चार्ट लोड हुँदैछ…
    </div>
  ),
});

type Suggestion = { symbol: string; name: string; sector: string | null };
type Quote = {
  symbol: string;
  name?: string;
  status: "ok" | "no_data" | "unknown_symbol";
  date?: string;
  close?: number;
  prevClose?: number | null;
  change?: number | null;
  changePct?: number | null;
};

const fmt = (n: number | null | undefined, dp = 2) =>
  n == null || !Number.isFinite(n)
    ? "—"
    : n.toLocaleString("en-IN", { minimumFractionDigits: dp, maximumFractionDigits: dp });

export default function NepseChartSection() {
  const router = useRouter();
  const [symbol, setSymbol] = useState("NEPSE");
  const [q, setQ] = useState("");
  const [options, setOptions] = useState<Suggestion[]>([]);
  const [open, setOpen] = useState(false);
  const [highlight, setHighlight] = useState(-1);
  const [searched, setSearched] = useState(false);
  const [quote, setQuote] = useState<Quote | null>(null);
  const [quoteErr, setQuoteErr] = useState<string | null>(null);
  const boxRef = useRef<HTMLDivElement>(null);

  // Suggestions only after the user types — same pattern as this page.
  useEffect(() => {
    const term = q.trim();
    if (!term) {
      setOptions([]);
      setSearched(false);
      return;
    }
    const t = setTimeout(() => {
      fetch(`/api/level-trading/search?q=${encodeURIComponent(term)}`, { cache: "no-store" })
        .then((r) => (r.ok ? r.json() : { data: [] }))
        .then((j) => {
          setOptions((j.data ?? []) as Suggestion[]);
          setHighlight((j.data ?? []).length ? 0 : -1);
          setSearched(true);
        })
        .catch(() => {
          setOptions([]);
          setSearched(true);
        });
    }, 180);
    return () => clearTimeout(t);
  }, [q]);

  const pickSymbol = useCallback((sym: string) => {
    const s = sym.trim().toUpperCase();
    if (!s) return;
    setOpen(false);
    setQ("");
    setSymbol(s);
  }, []);

  const onKey = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setOpen(true);
      setHighlight((h) => Math.min(options.length - 1, h + 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setHighlight((h) => Math.max(0, h - 1));
    } else if (e.key === "Enter") {
      if (highlight >= 0 && options[highlight]) pickSymbol(options[highlight].symbol);
      else if (q.trim()) pickSymbol(q.trim());
    } else if (e.key === "Escape") {
      setOpen(false);
    }
  };

  // Latest stored quote for the summary strip under the chart.
  useEffect(() => {
    let alive = true;
    setQuote(null);
    setQuoteErr(null);
    fetch(`/api/chart/quotes?symbols=${encodeURIComponent(symbol)}`, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : { quotes: [] }))
      .then((j: { quotes?: Quote[] }) => {
        if (!alive) return;
        const item = (j.quotes ?? [])[0] ?? null;
        setQuote(item);
        if (item && item.status !== "ok") setQuoteErr("यस सिम्बलको 저장 गरिएको मूल्य छैन।");
      })
      .catch(() => alive && setQuoteErr("मूल्य लोड हुन सकेन।"));
    return () => {
      alive = false;
    };
  }, [symbol]);

  const chgPct = quote?.changePct;
  const chgTone = chgPct == null ? "text-muted" : chgPct >= 0 ? "text-up" : "text-down";

  const stats = useMemo(
    () => [
      { label: "Symbol", value: symbol },
      { label: "LTP / Close", value: fmt(quote?.close) },
      { label: "अघिल्लो बन्द", value: fmt(quote?.prevClose) },
      { label: "परिवर्तन", value: quote?.change == null ? "—" : `${quote.change >= 0 ? "+" : ""}${fmt(quote.change)}` },
      { label: "Change %", value: chgPct == null ? "—" : `${chgPct >= 0 ? "+" : ""}${fmt(chgPct)}%`, tone: chgTone },
      { label: "मिति", value: quote?.date ?? "—" },
    ],
    [symbol, quote, chgPct, chgTone],
  );

  return (
    <section aria-label="NEPSE Chart" className="mb-4 rounded-xl border border-border bg-surface">
      <div ref={boxRef} className="border-b border-border px-3 py-3">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0">
            <h2 className="text-sm font-bold text-foreground">NEPSE Chart</h2>
            <p className="mt-0.5 text-[11px] text-muted">
              हाम्रो stored data बाट — symbol search, timeframe, chart type, indicators, drawing, compare सबै chart भित्र छ।
            </p>
          </div>
          <Link
            href={`/chart?symbol=${encodeURIComponent(symbol)}`}
            className="shrink-0 rounded-md border border-border px-2.5 py-1 text-[11px] font-semibold text-muted hover:bg-surface-2 hover:text-foreground"
          >
            Full screen chart →
          </Link>
        </div>

        <div className="relative mt-2 max-w-md">
          <input
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setOpen(true);
            }}
            onKeyDown={onKey}
            onFocus={() => q.trim() && setOpen(true)}
            onBlur={() => setTimeout(() => setOpen(false), 120)}
            placeholder="सिम्बल खोज्नुहोस्… e.g. NABIL, ADBL, NEPSE"
            aria-label="Symbol खोज्नुहोस्"
            className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground outline-none placeholder:text-muted focus:border-primary"
          />
          {open && q.trim() && (
            <div className="absolute z-20 mt-1 max-h-64 w-full overflow-auto rounded-xl border border-border bg-surface shadow-lg">
              {options.length === 0 && searched ? (
                <p className="px-3 py-2.5 text-xs text-muted">शेयर भेटिएन</p>
              ) : (
                options.map((o, i) => (
                  <button
                    key={o.symbol}
                    onMouseDown={(e) => e.preventDefault()}
                    onMouseEnter={() => setHighlight(i)}
                    onClick={() => pickSymbol(o.symbol)}
                    className={`flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-xs ${
                      i === highlight ? "bg-surface-2" : ""
                    }`}
                  >
                    <span className="min-w-0">
                      <span className="font-bold text-foreground">{o.symbol}</span>
                      <span className="ml-1.5 truncate text-muted">{o.name}</span>
                    </span>
                    <span className="shrink-0 text-[9px] text-muted">{o.sector ?? ""}</span>
                  </button>
                ))
              )}
            </div>
          )}
        </div>
        <p className="mt-1.5 text-[10px] text-muted">
          अहिलेको सिम्बल: <span className="font-bold text-foreground">{symbol}</span> · timeframe र indicator chart माथिको toolbar बाट बदल्नुहोस्।
        </p>
      </div>

      <div className="px-3 py-3">
        <TradingChart key={symbol} initialSymbol={symbol} />
      </div>

      <div className="border-t border-border px-3 py-3">
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
          {stats.map((s) => (
            <div key={s.label} className="rounded-lg border border-border bg-surface-2/40 px-2.5 py-2">
              <div className="text-[9px] font-semibold uppercase tracking-wider text-muted">{s.label}</div>
              <div className={`mt-0.5 text-[13px] font-bold tabular-nums ${s.tone ?? "text-foreground"}`}>{s.value}</div>
            </div>
          ))}
        </div>
        {quoteErr && <p className="mt-2 text-[11px] text-muted">{quoteErr}</p>}
        <p className="mt-2 text-[10px] text-muted">
          मूल्यहरू stored chart database बाट। नभएको मूल्य `—` देखाइन्छ, invented गरिँदैन।{" "}
          <button
            onClick={() => router.push(`/level-trading/${encodeURIComponent(symbol)}`)}
            className="font-semibold text-primary hover:underline"
          >
            {symbol} को Level Trading विश्लेषण →
          </button>
        </p>
      </div>
    </section>
  );
}
