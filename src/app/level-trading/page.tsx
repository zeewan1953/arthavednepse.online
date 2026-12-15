"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import NepseChartSection from "@/components/level/NepseChartSection";

type Zone = { low: number; high: number };
type Pick = {
  pick_id: string;
  symbol: string;
  name: string;
  sector: string | null;
  grade: "A" | "B" | "C";
  status: "experimental" | "verified";
  buy_zone: Zone;
  do_not_chase: number;
  stop_zone: Zone;
  targets: Array<{ label: "T1" | "T2"; zone: Zone; reachRatePct: number | null }>;
  reward_risk: number | null;
  hold_min_days: number;
  hold_target_days: [number, number];
  reason_one_line_ne: string;
  confidence_pct: number | null;
  confidence_note_ne: string;
  trigger: "pullback" | "breakout";
};
type Scan = {
  scan_date: string;
  generated_at: number;
  strategy_version: string;
  regime: { name: string; pass: boolean; index_close: number | null; note_ne: string };
  picks: Pick[];
  scanned: number;
  data_note_ne: string;
  backtest_summary: {
    trades: number;
    winRatePct: number | null;
    expectancyPct: number | null;
    maxDrawdownPct: number | null;
    benchmark_note_ne: string;
    negative: boolean;
    status: "insufficient" | "validated_positive" | "validated_negative";
    label_ne: string;
  } | null;
  r5_variants?: Array<{ variant: string; picks: number }>;
};
type Suggestion = { symbol: string; name: string; sector: string | null };

const fmt = (n: number | null | undefined) =>
  n === null || n === undefined || Number.isNaN(n) ? "—" : n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const signed = (n: number | null | undefined) => (n === null || n === undefined ? "—" : `${n > 0 ? "+" : ""}${n.toFixed(2)}%`);

const DISCLAIMER =
  "यो विश्लेषण मात्र हो, लगानी सल्लाह होइन। लक्ष्य भनेको विगतको आधारमा पुगेको तह हो, ग्यारेन्टी होइन।";

export default function LevelTradingPage() {
  const router = useRouter();
  const [scan, setScan] = useState<Scan | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [q, setQ] = useState("");
  const [options, setOptions] = useState<Suggestion[]>([]);
  const [open, setOpen] = useState(false);
  const [highlight, setHighlight] = useState(-1);
  const [searched, setSearched] = useState(false);
  const boxRef = useRef<HTMLDivElement>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/level-trading/picks", { cache: "no-store" });
      const j = await res.json();
      if (!res.ok) throw new Error(j?.error ?? "स्क्यान हुन सकेन");
      setScan(j as Scan);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  // Suggestions appear only after the user types. No preloaded list.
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

  const pickSymbol = (sym: string) => {
    setOpen(false);
    setQ(sym);
    router.push(`/level-trading/${encodeURIComponent(sym)}`);
  };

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
      else if (q.trim()) pickSymbol(q.trim().toUpperCase());
    } else if (e.key === "Escape") {
      setOpen(false);
    }
  };

  const updated = scan ? new Date(scan.generated_at).toLocaleString("en-GB", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" }) : null;

  return (
    <div className="mx-auto w-full max-w-[1100px] px-3 pb-16 pt-3 sm:px-0">
      {/* Header */}
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-xl font-black tracking-tight text-foreground sm:text-2xl">Level Trading</h1>
          <p className="text-[11px] text-muted">नियममा आधारित स्विंग सिफारिस · {scan?.strategy_version ?? "lt-1.0.0"}</p>
        </div>
        <span className="rounded-full border border-[#d4af37]/50 px-2.5 py-1 text-[10px] font-bold text-[#d4af37]">प्रयोगात्मक</span>
      </div>

      {/* NEPSE chart (nepsealpha-style): full TradingChart in a section,
          on stored data. Symbol/timeframe/indicators live in the chart. */}
      <NepseChartSection />

      {/* Market condition + last updated */}
      <div className="mb-3 rounded-xl border border-border bg-surface px-3 py-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-bold text-foreground">बजारको अवस्था</span>
            <span
              className={`rounded-full px-2 py-0.5 font-bold ${
                scan?.regime.pass ? "bg-up-bg text-up" : "bg-down-bg text-down"
              }`}
            >
              {scan ? (scan.regime.pass ? "अनुकूल" : "अनुकूल छैन") : "—"}
            </span>
            <span className="tabular-nums text-muted">सूचकाङ्क {fmt(scan?.regime.index_close)}</span>
          </div>
          <span className="text-muted">अद्यावधिक: {updated ?? "—"}</span>
        </div>
        <p className="mt-1 text-[11px] leading-snug text-muted">{scan?.regime.note_ne ?? "बजारको अवस्था जाँच हुँदैछ…"}</p>
      </div>

      {/* Backtest warning mode */}
      {scan?.backtest_summary?.negative && (
        <div className="mb-3 rounded-xl border border-warning/50 bg-warning-bg px-3 py-2 text-[11px] font-semibold text-warning">
          सावधान: विगतको परीक्षणमा खर्च घटाएपछि औसत नाफा ऋणात्मक छ। यो पृष्ठ अहिले कागजी अभ्यासका लागि मात्र हेर्नुहोस्।
        </div>
      )}

      {/* Loading / error */}
      {loading && (
        <div className="rounded-xl border border-border bg-surface p-8 text-center text-sm text-muted">
          आजका सिफारिस हेरिँदैछ…
        </div>
      )}
      {!loading && error && (
        <div className="rounded-xl border border-down/40 bg-down-bg p-4 text-sm">
          <p className="font-bold text-down">सिफारिस लोड हुन सकेन</p>
          <p className="mt-1 text-muted">{error}</p>
          <button onClick={load} className="mt-3 rounded-lg bg-primary px-3 py-1.5 text-xs font-bold text-text-inverse">
            फेरि प्रयास गर्नुहोस्
          </button>
        </div>
      )}

      {/* Picks */}
      {!loading && !error && scan && (
        <>
          {scan.picks.length === 0 ? (
            <div className="mb-4 rounded-xl border border-border bg-surface p-6 text-center">
              <p className="text-sm font-bold text-foreground">आज कुनै राम्रो सेटअप छैन</p>
              <p className="mt-1 text-[11px] leading-snug text-muted">
                नियम पूरा भएको शेयर भेटिएन। शून्य सिफारिस पनि ठीक नतिजा हो — जबरजस्ती सिफारिस बनाइँदैन।
              </p>
              <p className="mt-2 text-[10px] text-muted">{scan.data_note_ne}</p>
            </div>
          ) : (
            <div className="mb-4 grid gap-2.5 md:grid-cols-2">
              {scan.picks.map((p) => (
                <Link
                  key={p.pick_id}
                  href={`/level-trading/${encodeURIComponent(p.symbol)}`}
                  className="rounded-xl border border-border bg-surface p-3 transition hover:border-[#d4af37]/60"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="truncate text-base font-black text-foreground">{p.symbol}</span>
                        <span className="rounded-full bg-surface-2 px-1.5 py-0.5 text-[9px] font-bold text-muted">ग्रेड {p.grade}</span>
                        <span className={`rounded-full px-1.5 py-0.5 text-[9px] font-bold ${p.status === "verified" ? "bg-up-bg text-up" : "bg-[#d4af37]/15 text-[#d4af37]"}`}>
                          {p.status === "verified" ? "प्रमाणित" : "प्रयोगात्मक"}
                        </span>
                      </div>
                      <p className="truncate text-[10px] text-muted">{p.sector ?? "क्षेत्र अज्ञात"}</p>
                    </div>
                    <div className="shrink-0 text-right">
                      <p className="text-[9px] uppercase tracking-wide text-muted">जोखिम:नाफा</p>
                      <p className="text-sm font-black tabular-nums text-foreground">१:{p.reward_risk?.toFixed(2) ?? "—"}</p>
                    </div>
                  </div>

                  <div className="mt-2 grid grid-cols-3 gap-2 text-[10px]">
                    <div>
                      <p className="text-muted">किन्ने क्षेत्र</p>
                      <p className="font-bold tabular-nums text-up">{fmt(p.buy_zone.low)}–{fmt(p.buy_zone.high)}</p>
                    </div>
                    <div>
                      <p className="text-muted">स्टप क्षेत्र</p>
                      <p className="font-bold tabular-nums text-down">{fmt(p.stop_zone.low)}–{fmt(p.stop_zone.high)}</p>
                    </div>
                    <div>
                      <p className="text-muted">लक्ष्य T1</p>
                      <p className="font-bold tabular-nums text-foreground">{fmt(p.targets[0]?.zone.low)}</p>
                    </div>
                  </div>

                  <p className="mt-2 line-clamp-2 text-[11px] leading-snug text-muted">{p.reason_one_line_ne}</p>

                  <div className="mt-2 flex flex-wrap items-center justify-between gap-1 text-[9px] text-muted">
                    <span>होल्ड: {p.hold_min_days}–{p.hold_target_days[1]} कारोबार दिन · {p.trigger === "breakout" ? "ब्रेकआउट" : "झरेर फर्कने"}</span>
                    <span>{p.confidence_pct !== null ? `जित्ने दर ${p.confidence_pct}%` : "विश्वास: जाँच भएको छैन"}</span>
                  </div>
                </Link>
              ))}
            </div>
          )}

          {/* Supporting evidence */}
          {scan.backtest_summary && (
            <div className="mb-4 rounded-xl border border-border bg-surface p-3">
              <p className="text-[10px] font-bold uppercase tracking-wide text-muted">समर्थन प्रमाण — विगतको परीक्षण</p>
              <div className="mt-1.5 grid grid-cols-2 gap-2 text-[11px] sm:grid-cols-4">
                <div><p className="text-muted">कारोबार</p><p className="font-bold tabular-nums">{scan.backtest_summary.trades}</p></div>
                <div><p className="text-muted">जित्ने दर</p><p className="font-bold tabular-nums">{scan.backtest_summary.winRatePct !== null ? `${scan.backtest_summary.winRatePct}%` : "—"}</p></div>
                <div><p className="text-muted">औसत नाफा (खर्चपछि)</p><p className={`font-bold tabular-nums ${(scan.backtest_summary.expectancyPct ?? 0) > 0 ? "text-up" : "text-down"}`}>{signed(scan.backtest_summary.expectancyPct)}</p></div>
                <div><p className="text-muted">उच्च गिरावट</p><p className="font-bold tabular-nums text-down">{scan.backtest_summary.maxDrawdownPct !== null ? `−${scan.backtest_summary.maxDrawdownPct}%` : "—"}</p></div>
              </div>
              <p className="mt-1.5 text-[10px] leading-snug text-muted">{scan.backtest_summary.benchmark_note_ne} यो ग्यारेन्टी होइन।</p>
              <p className={`mt-1 text-[10px] font-semibold ${scan.backtest_summary.status === "insufficient" ? "text-muted" : scan.backtest_summary.negative ? "text-down" : "text-up"}`}>
                {scan.backtest_summary.label_ne}
              </p>
            </div>
          )}

          {/* R5 transparency: what each confirmation rule would allow today */}
          {scan.r5_variants && scan.r5_variants.length > 0 && (
            <div className="mb-4 rounded-xl border border-border bg-surface p-3">
              <p className="text-[10px] font-bold uppercase tracking-wide text-muted">पुष्टि नियम (R5) को असर — आजको स्क्यानमा</p>
              <div className="mt-1.5 grid grid-cols-2 gap-1.5 text-[11px] sm:grid-cols-4">
                {scan.r5_variants.map((v) => (
                  <div key={v.variant} className="rounded-lg bg-surface-2 px-2 py-1.5">
                    <p className="text-[9px] leading-tight text-muted">{v.variant}</p>
                    <p className="font-bold tabular-nums text-foreground">{v.picks}</p>
                  </div>
                ))}
              </div>
              <p className="mt-1.5 text-[10px] leading-snug text-muted">
                नियम नबदली कडा वा खुकुलो बनाउँदा कति सिफारिस बन्छन् भन्ने मात्र देखाइएको हो। लागू नियम अन्तिम कोठामा छ।
              </p>
            </div>
          )}
        </>
      )}

      {/* Search — below the cards, empty until the user types */}
      <div className="mb-3" ref={boxRef}>
        <p className="mb-1.5 text-[11px] font-bold text-foreground">कुनै पनि शेयरको पूर्ण विश्लेषण</p>
        <div className="relative">
          <input
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setOpen(true);
            }}
            onKeyDown={onKey}
            onFocus={() => q.trim() && setOpen(true)}
            placeholder="शेयरको नाम वा सिम्बल लेख्नुहोस्…"
            aria-label="शेयर खोज्नुहोस्"
            className="w-full rounded-xl border border-border bg-surface px-3 py-2.5 text-sm text-foreground outline-none placeholder:text-muted focus:border-[#d4af37]/60"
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
                    onClick={() => pickSymbol(o.symbol)}
                    onMouseEnter={() => setHighlight(i)}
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
      </div>

      <p className="rounded-xl border border-border bg-surface px-3 py-2 text-[10px] leading-snug text-muted">{DISCLAIMER}</p>
    </div>
  );
}
