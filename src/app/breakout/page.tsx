"use client";

// ─── BREAKOUT0 — AI Trading Terminal ───────────────────────────────────────
// Presentation only. Every number on this page comes from the existing Level
// Trading engine (/api/level-trading/*). Chart candles load only on the
// Dashboard TradingChart — this page has no chart and no indicator math.

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  STATUS_ORDER,
  boGradeLabel,
  boLights,
  boOneLine,
  fmt,
  ltStageLabel,
  ruleRows,
  signed,
  statusClass,
  statusForSkipped,
  type BreakoutStatus,
} from "@/lib/breakout0/presentation";
import BreakoutScreenerTable, { type ScreenerSignal } from "@/components/breakout/BreakoutScreenerTable";

type Zone = { low: number; high: number };
type Grade = "A" | "B" | "C";
type RuleId = "R1" | "R2" | "R3" | "R4" | "R5" | "R6" | "R7" | "R8";
type Rule = { rule: string; name: string; pass: boolean; value: string; threshold: string };
type Target = { label: string; zone: Zone; reachRatePct: number | null; reachSamples: number | null };
type Pick = {
  pick_id: string;
  scan_date: string;
  symbol: string;
  name: string;
  sector: string | null;
  strategy_version: string;
  status: "experimental" | "verified";
  grade: Grade;
  buy_zone: Zone;
  do_not_chase: number;
  stop_zone: Zone;
  targets: Target[];
  reward_risk: number | null;
  hold_min_days: number;
  hold_target_days: [number, number];
  time_stop_days: number;
  valid_until: string;
  confidence_pct: number | null;
  confidence_note_ne: string;
  reasons_ne: string[];
  risks_ne: string[];
  reason_one_line_ne: string;
  trigger: "pullback" | "breakout";
  entry_ref: number;
  ltp: number;
  atr: number | null;
  key_levels: Array<{ label_ne: string; price: number | null }>;
  scenarios: Array<{ kind: string; text_ne: string }>;
  backtest: {
    setupType: string;
    trades: number;
    winRatePct: number | null;
    expectancyPct: number | null;
    maxDrawdownPct: number | null;
  } | null;
  evidence?: { rules: Rule[] };
};
type Scan = {
  scan_date: string;
  generated_at: number;
  strategy_version: string;
  regime: { name: string; pass: boolean; index_close: number | null; sma50: number | null; sma200: number | null; note_ne: string };
  picks: Pick[];
  skipped: Array<{ symbol: string; rule: RuleId; reason_ne: string }>;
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
type HistoryInfo = {
  first_date: string | null;
  last_date: string | null;
  bars: number;
  tier: string;
  tier_label: string;
  meets_minimum: boolean;
  meets_year: boolean;
};
type RulebookEntry = { id: string; name: string; checks: string; threshold: string; implemented: boolean };
type Rulebook = {
  strategy_version: string;
  minimum_history_bars: number;
  preferred_history_bars: number;
  rules: RulebookEntry[];
};
type Analysis = {
  symbol: string;
  name: string;
  sector: string | null;
  as_of: string | null;
  history: HistoryInfo;
  quality: { pct: number; ok: boolean; bars: number; note: string };
  pick: Pick | null;
  rules: Rule[];
  confirm_groups?: Array<{ key: string; label_ne: string; available: boolean; positive: boolean; detail_ne: string }>;
  abstain_reason_ne: string | null;
  bars: Array<{ date: string; open: number; high: number; low: number; close: number; volume: number }>;
  strategy_version: string;
  disclaimer_ne: string;
};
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
type Suggestion = { symbol: string; name: string; sector: string | null };

// Prompt 1.10 §B: stored Breakout0 engine signals (structure/Fib/pivot/filter).
// Shape mirrors src/lib/breakout0/scanner.ts BreakoutSignal/Overview.
type BoSignal = {
  symbol: string;
  name?: string;
  sector?: string | null;
  state: "PRE_BREAKOUT" | "BREAKOUT" | "FAILED" | "BREAKDOWN";
  as_of: string;
  close: number | null;
  level: number | null;
  level_label_ne?: string | null;
  grade: "A" | "B" | "HIDDEN" | null;
  volume_factor: number | null;
  confluence: Array<{ price: number; members: number }>;
  assessment: { visible: boolean; grade: "A" | "B" | "HIDDEN"; checks: Array<{ key: string; pass: boolean; label_ne: string }> } | null;
  [k: string]: unknown;
};
type BoOverview = {
  as_of: string | null;
  version?: string;
  breakouts: BoSignal[];
  breakdowns: BoSignal[];
  failed: BoSignal[];
  pre_breakouts: BoSignal[];
  scanned?: number;
};

type Row = {
  symbol: string;
  name: string;
  sector: string | null;
  status: BreakoutStatus;
  grade: Grade | null;
  rule: RuleId | null;
  reason: string;
  pick: Pick | null;
};

const fmtTime = (ms: number | null | undefined) =>
  ms ? new Date(ms).toLocaleString("en-GB", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" }) : "—";

export default function BreakoutPage() {
  const [scan, setScan] = useState<Scan | null>(null);
  const [scanError, setScanError] = useState<string | null>(null);
  const [scanLoading, setScanLoading] = useState(true);
  const [quotes, setQuotes] = useState<Record<string, Quote>>({});
  const [rulebook, setRulebook] = useState<Rulebook | null>(null);
  const [breakoutSig, setBreakoutSig] = useState<BoOverview | null>(null);

  const [selected, setSelected] = useState<string | null>(null);
  const [analysis, setAnalysis] = useState<Analysis | null>(null);
  const [analysisError, setAnalysisError] = useState<string | null>(null);
  const [analysisLoading, setAnalysisLoading] = useState(false);

  const [query, setQuery] = useState("");
  const [suggestions, setSuggestions] = useState<Suggestion[]>([]);
  const [statusFilter, setStatusFilter] = useState<"ALL" | BreakoutStatus>("ALL");
  const [setupFilter, setSetupFilter] = useState<"ALL" | "pullback" | "breakout">("ALL");
  const [sortBy, setSortBy] = useState<"grade" | "rr" | "change">("grade");
  const [listOpen, setListOpen] = useState(true);

  const loadScan = useCallback(async () => {
    setScanLoading(true);
    setScanError(null);
    try {
      const res = await fetch("/api/breakout/overview", { cache: "no-store" });
      const j = await res.json();
      if (!res.ok) throw new Error(j?.error ?? "Scan could not be loaded");
      const s = (j.scan ?? null) as Scan | null;
      setScan(s);
      setRulebook((j.rulebook ?? null) as Rulebook | null);
      setBreakoutSig((j.breakout ?? null) as BoOverview | null);
      if (s && s.picks.length) {
        const q = await fetch(`/api/chart/quotes?symbols=${encodeURIComponent(s.picks.map((p) => p.symbol).join(","))}`, {
          cache: "no-store",
        });
        if (q.ok) {
          const body = (await q.json()) as { quotes: Quote[] };
          const map: Record<string, Quote> = {};
          for (const item of body.quotes ?? []) map[item.symbol] = item;
          setQuotes(map);
        }
      } else {
        setQuotes({});
      }
    } catch (e) {
      setScanError((e as Error).message);
    } finally {
      setScanLoading(false);
    }
  }, []);

  useEffect(() => {
    loadScan();
  }, [loadScan]);

  // Auto-refresh every 5 minutes to pick up new scan data.
  useEffect(() => {
    const id = setInterval(() => {
      if (document.visibilityState !== "visible") return;
      loadScan();
    }, 5 * 60_000);
    return () => clearInterval(id);
  }, [loadScan]);

  /* Search any listed symbol through the existing search API. */
  useEffect(() => {
    const term = query.trim();
    if (term.length < 2) {
      setSuggestions([]);
      return;
    }
    const t = setTimeout(() => {
      fetch(`/api/level-trading/search?q=${encodeURIComponent(term)}`, { cache: "no-store" })
        .then((r) => (r.ok ? r.json() : { data: [] }))
        .then((j) => setSuggestions((j.data ?? []) as Suggestion[]))
        .catch(() => setSuggestions([]));
    }, 200);
    return () => clearTimeout(t);
  }, [query]);

  const selectSymbol = useCallback((sym: string) => {
    const symbol = sym.trim().toUpperCase();
    if (!symbol) return;
    setSelected(symbol);
    setQuery("");
    setSuggestions([]);
  }, []);

  /* Full engine analysis for the selected stock. */
  useEffect(() => {
    if (!selected) {
      setAnalysis(null);
      return;
    }
    let alive = true;
    setAnalysisLoading(true);
    setAnalysisError(null);
    fetch(`/api/level-trading/${encodeURIComponent(selected)}`, { cache: "no-store" })
      .then((r) => r.json().then((j) => ({ ok: r.ok, j })))
      .then(({ ok, j }) => {
        if (!alive) return;
        if (!ok) {
          setAnalysis(null);
          setAnalysisError(j?.error ?? "Analysis failed");
        } else {
          setAnalysis(j as Analysis);
        }
      })
      .catch((e: Error) => alive && setAnalysisError(e.message))
      .finally(() => alive && setAnalysisLoading(false));
    return () => {
      alive = false;
    };
  }, [selected]);

  const rows: Row[] = useMemo(() => {
    if (!scan) return [];
    const confirmed: Row[] = scan.picks.map((p) => ({
      symbol: p.symbol,
      name: p.name,
      sector: p.sector,
      status: "BUY CONFIRMED",
      grade: p.grade,
      rule: null,
      reason: p.reason_one_line_ne,
      pick: p,
    }));
    const seen = new Set(confirmed.map((r) => r.symbol));
    const others: Row[] = [];
    for (const s of scan.skipped) {
      if (seen.has(s.symbol)) continue;
      seen.add(s.symbol);
      others.push({
        symbol: s.symbol,
        name: "",
        sector: null,
        status: statusForSkipped(s.rule),
        grade: null,
        rule: s.rule,
        reason: s.reason_ne,
        pick: null,
      });
    }
    return [...confirmed, ...others];
  }, [scan]);

  const visibleRows = useMemo(() => {
    const term = query.trim().toUpperCase();
    let list = rows;
    if (term) list = list.filter((r) => r.symbol.includes(term) || r.name.toUpperCase().includes(term));
    if (statusFilter !== "ALL") list = list.filter((r) => r.status === statusFilter);
    if (setupFilter !== "ALL") list = list.filter((r) => r.pick?.trigger === setupFilter);
    const gradeRank: Record<Grade, number> = { A: 0, B: 1, C: 2 };
    const sorted = [...list];
    sorted.sort((a, b) => {
      if (sortBy === "rr") return (b.pick?.reward_risk ?? -1) - (a.pick?.reward_risk ?? -1);
      if (sortBy === "change") {
        const ca = quotes[a.symbol]?.changePct ?? -999;
        const cb = quotes[b.symbol]?.changePct ?? -999;
        return cb - ca;
      }
      const ga = a.grade ? gradeRank[a.grade] : 9;
      const gb = b.grade ? gradeRank[b.grade] : 9;
      if (ga !== gb) return ga - gb;
      return (b.pick?.reward_risk ?? -1) - (a.pick?.reward_risk ?? -1);
    });
    return sorted;
  }, [rows, query, statusFilter, setupFilter, sortBy, quotes]);

  const counts = useMemo(() => {
    const c = { confirmed: 0, watch: 0, wait: 0, blocked: 0 };
    for (const r of rows) {
      if (r.status === "BUY CONFIRMED") c.confirmed++;
      else if (r.status === "WATCH") c.watch++;
      else if (r.status === "WAIT") c.wait++;
      else c.blocked++;
    }
    return c;
  }, [rows]);

  const quote = selected ? quotes[selected] : undefined;
  const lastBar = analysis?.bars?.length ? analysis.bars[analysis.bars.length - 1] : null;
  const dayChangePct =
    analysis?.bars && analysis.bars.length > 1
      ? ((analysis.bars[analysis.bars.length - 1].close - analysis.bars[analysis.bars.length - 2].close) /
          analysis.bars[analysis.bars.length - 2].close) *
        100
      : null;

  const ruleList = useMemo(() => ruleRows(analysis?.rules ?? []), [analysis]);
  const statusesPresent = useMemo(() => {
    const set = new Set(rows.map((r) => r.status));
    return STATUS_ORDER.filter((s) => set.has(s));
  }, [rows]);

  const topPicks = useMemo(() => {
    const rank: Record<Grade, number> = { A: 0, B: 1, C: 2 };
    return [...(scan?.picks ?? [])]
      .sort((a, b) => rank[a.grade] - rank[b.grade] || (b.reward_risk ?? -1) - (a.reward_risk ?? -1))
      .slice(0, 6);
  }, [scan]);

  const emptyWatchlist = !scanLoading && !scanError && scan !== null && scan.picks.length === 0;
  const noStoredScan = !scanLoading && !scanError && scan === null;

  return (
    <main className="min-h-screen bg-[#F5F7FB] pb-16 text-gray-900">
      <div className="mx-auto w-full max-w-[1680px] px-2.5 pt-3">
        {/* Top header */}
        <header className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-gray-200 bg-white px-3 py-2">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-lg font-black tracking-tight">
                BREAKOUT<span className="text-emerald-600">0</span>
                <span className="ml-2 hidden text-[10px] font-bold uppercase tracking-[0.18em] text-gray-500">Trading Terminal</span>
              </h1>
              <span
                className={`rounded-full border px-2 py-0.5 text-[10px] font-bold ${
                  scan?.regime.pass
                    ? "border-emerald-200 bg-emerald-50 text-emerald-600"
                    : "border-red-200 bg-red-50 text-red-600"
                }`}
                title={scan?.regime.note_ne ?? ""}
              >
                {scan ? (scan.regime.pass ? "MARKET FAVOURABLE" : "MARKET NOT FAVOURABLE") : "MARKET —"}
              </span>
              <span className="rounded-full border border-gray-300 px-2 py-0.5 text-[10px] font-semibold text-gray-500">
                {scan?.strategy_version ?? "lt-1.0.0"}
              </span>
            </div>
            <p className="mt-0.5 truncate text-[10px] text-gray-500">
              Scan {scan?.scan_date ?? "—"} · generated {fmtTime(scan?.generated_at)} · end-of-day data only
              {scan?.scan_date && new Date(scan.scan_date).getTime() < Date.now() - 2 * 86400000 && (
                <span className="ml-2 font-bold text-amber-600">(stale — last scan is older than 2 days)</span>
              )}
            </p>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              onClick={loadScan}
              disabled={scanLoading}
              className="rounded-lg border border-gray-300 px-2.5 py-1.5 text-[11px] font-bold text-gray-900 transition hover:bg-gray-100 disabled:opacity-50"
            >
              {scanLoading ? "Loading…" : "Refresh"}
            </button>
            <Link
              href="/level-trading"
              className="rounded-lg border border-amber-300 px-2.5 py-1.5 text-[11px] font-bold text-amber-600 transition hover:bg-amber-50"
            >
              Level Trading
            </Link>
          </div>
        </header>

        {/* Market overview */}
        <section className="mb-3 grid grid-cols-2 gap-2">
          <Stat label="Market regime" value={scan ? scan.regime.name.toUpperCase() : "—"} tone={scan?.regime.pass ? "up" : "down"} />
          <Stat label="Scanned stocks" value={scan ? String(scan.scanned) : "—"} />
          <Stat label="Confirmed picks" value={scan ? String(counts.confirmed) : "—"} tone={counts.confirmed ? "up" : "muted"} />
          <Stat label="Watch" value={scan ? String(counts.watch) : "—"} tone="warn" />
          <Stat label="Blocked" value={scan ? String(counts.blocked + counts.wait) : "—"} tone="down" />
          <Stat label="Last scan" value={scan?.scan_date ?? "—"} />
        </section>

        {/* ── Pick guide: which stock to pick today ── */}
        <section className="mb-3 rounded-2xl border border-border bg-white p-3 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-extrabold text-foreground">🎯 कुन stock pick गर्ने?</h2>
              <p className="text-[10px] text-muted">Grade A पहिले, त्यसपछि B/C confirmed pick हेर्नुहोस्। Entry zone भित्र मात्र किन्नुहोस्।</p>
            </div>
            <div className="flex flex-wrap items-center gap-1.5 text-[10px] font-bold">
              <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-emerald-700">BUY {counts.confirmed}</span>
              <span className="rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-amber-700">WATCH {counts.watch}</span>
              <span className="rounded-full border border-border bg-gray-50 px-2 py-0.5 text-gray-600">WAIT {counts.wait}</span>
              <span className="rounded-full border border-red-200 bg-red-50 px-2 py-0.5 text-red-700">BLOCKED {counts.blocked}</span>
            </div>
          </div>

          {topPicks.length > 0 ? (
            <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {topPicks.map((p) => (
                <button
                  key={p.pick_id}
                  onClick={() => selectSymbol(p.symbol)}
                  className="rounded-xl border border-emerald-200 bg-emerald-50/50 p-2.5 text-left transition hover:-translate-y-0.5 hover:border-emerald-400 hover:shadow-md"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="flex items-center gap-1.5 min-w-0">
                      <span className="truncate text-[13px] font-black text-foreground">{p.symbol}</span>
                      <span className="rounded bg-emerald-600 px-1.5 py-0.5 text-[9px] font-bold text-white">GRADE {p.grade}</span>
                      <span className="rounded bg-white px-1 py-0.5 text-[8px] font-bold text-emerald-700">{p.trigger === "breakout" ? "BREAKOUT" : "PULLBACK"}</span>
                    </span>
                    <span className="shrink-0 text-[10px] font-bold text-emerald-700">{p.reward_risk != null ? `R:R 1:${p.reward_risk.toFixed(2)}` : "—"}</span>
                  </div>
                  <p className="mt-0.5 truncate text-[9px] text-muted">{p.name}</p>
                  <div className="mt-1.5 grid grid-cols-3 gap-1 text-[9px]">
                    <div className="rounded bg-white/80 px-1.5 py-1">
                      <div className="text-[8px] uppercase text-muted">Entry</div>
                      <div className="font-bold tabular-nums text-foreground">{fmt(p.buy_zone.low)}–{fmt(p.buy_zone.high)}</div>
                    </div>
                    <div className="rounded bg-white/80 px-1.5 py-1">
                      <div className="text-[8px] uppercase text-muted">Stop</div>
                      <div className="font-bold tabular-nums text-red-600">{fmt(p.stop_zone.high)}</div>
                    </div>
                    <div className="rounded bg-white/80 px-1.5 py-1">
                      <div className="text-[8px] uppercase text-muted">Target 1</div>
                      <div className="font-bold tabular-nums text-emerald-700">{fmt(p.targets[0]?.zone?.low)}</div>
                    </div>
                  </div>
                  <p className="mt-1 line-clamp-2 text-[9px] leading-snug text-gray-600">{p.reason_one_line_ne}</p>
                  <span className="mt-1 inline-block text-[9px] font-bold text-primary">Analyze →</span>
                </button>
              ))}
            </div>
          ) : (
            <div className="mt-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] leading-snug text-amber-800">
              आज कुनै confirmed pick छैन। WATCH/WAIT भएका stock मा entry trigger आएपछि मात्र किन्नुहोस्। तलको list मा कारण हेर्नुहोस्।
            </div>
          )}
          <p className="mt-2 text-[9px] leading-snug text-muted">
            नियम: Grade A = strong setup, B = moderate, C = weak. Entry zone भन्दा माथि किन्दै नगर्नुहोस् (do not chase)। Stop zone तल गएमा बाहिर निस्कनुहोस्।
          </p>
        </section>

        {rulebook && (
          <details className="mb-3 rounded-xl border border-gray-200 bg-white px-3 py-2">
            <summary className="cursor-pointer list-none text-[10px] font-bold uppercase tracking-[0.14em] text-gray-500">
              Rulebook audit · {rulebook.strategy_version} · needs ≥ {rulebook.minimum_history_bars} real daily bars, prefers{" "}
              {rulebook.preferred_history_bars} · open to see every rule
            </summary>
            <div className="mt-2 grid gap-1">
              {rulebook.rules.map((r) => (
                <div key={r.id} className="rounded-lg bg-gray-50 px-2.5 py-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-bold text-gray-900">
                      {r.id} · {r.name}
                    </span>
                    <span
                      className={`rounded-full border px-1.5 py-0.5 text-[9px] font-bold ${
                        r.implemented
                          ? "border-emerald-200 bg-emerald-50 text-emerald-600"
                          : "border-amber-200 bg-amber-50 text-amber-600"
                      }`}
                    >
                      {r.implemented ? "ACTIVE" : "NOT IMPLEMENTED"}
                    </span>
                  </div>
                  <p className="mt-0.5 text-[10px] leading-snug text-gray-800">{r.checks}</p>
                  <p className="text-[9px] leading-snug text-gray-500">Limit: {r.threshold}</p>
                </div>
              ))}
            </div>
            <p className="mt-2 text-[10px] leading-snug text-gray-500">
              These thresholds come from the engine config, so this audit cannot drift from the scan code.
            </p>
          </details>
        )}

        {scan?.backtest_summary?.negative && (
          <p className="mb-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] font-semibold text-amber-600">
            Backtest caution: net expectancy is negative after costs. Treat this page as practice only.
          </p>
        )}

        {breakoutSig && (
          <div className="mb-3">
            <BreakoutScreenerTable
              signals={[...breakoutSig.breakouts, ...breakoutSig.pre_breakouts, ...breakoutSig.breakdowns, ...breakoutSig.failed] as unknown as ScreenerSignal[]}
              asOf={breakoutSig.as_of}
              scanned={breakoutSig.scanned}
              onPick={selectSymbol}
            />
          </div>
        )}

        {/* ── §B Breakout0 engine lists (collapsed to keep the page clean) ── */}
        {breakoutSig && (
          <details className="mb-3 rounded-xl border border-gray-200 bg-white p-3">
            <summary className="cursor-pointer text-[11px] font-bold text-foreground">
              Breakout0 structure lists — breakout / pre-breakout / breakdown ({breakoutSig.as_of ?? "—"})
            </summary>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-[11px] font-black uppercase tracking-[0.14em] text-gray-900">
                Breakout0 · संरचना ब्रेकआउट <span className="font-semibold normal-case tracking-normal text-gray-500">({breakoutSig.as_of ?? "—"})</span>
              </p>
              <p className="text-[10px] text-gray-500">
                यो फिल्टर गलत ब्रेकआउट घटाउँछ तर पूर्ण रूपमा हटाउन सक्दैन। हार्ड-फेल छाना BEFORE डिस्प्ले लुकाइन्छन्।
              </p>
            </div>
            <div className="mt-2 grid gap-2">
              <BoList title="ब्रेकआउट (दृश्य)" items={breakoutSig.breakouts} tone="up" onPick={selectSymbol} />
              <BoList title="तयारीमा (PRE_BREAKOUT)" items={breakoutSig.pre_breakouts} tone="warn" onPick={selectSymbol} />
              <BoList title="ब्रेकडाउन / सावधानी" items={breakoutSig.breakdowns} tone="down" onPick={selectSymbol} />
            </div>
            {breakoutSig.failed.length > 0 && (
              <details className="mt-2 rounded-lg bg-gray-50 px-2.5 py-1.5">
                <summary className="cursor-pointer text-[11px] font-bold text-red-600">FAILED — असफल ब्रेकआउटहरू ({breakoutSig.failed.length}) — ट्र्याक रेकर्डमा गणना गरिन्छ</summary>
                <div className="mt-1.5 grid gap-1">
                  {breakoutSig.failed.map((s) => (
                    <button key={s.symbol} onClick={() => selectSymbol(s.symbol)} className="rounded-md bg-white px-2 py-1.5 text-left text-[11px] hover:bg-gray-100">
                      <span className="font-bold">{s.symbol}</span> <span className="text-gray-500">· {s.level ? fmt(s.level) : "—"} तल बन्द</span>
                    </button>
                  ))}
                </div>
              </details>
            )}
            {breakoutSig.breakouts.length === 0 && breakoutSig.breakdowns.length === 0 && (
              <p className="mt-2 text-[11px] text-gray-500">आज कुनै दृश्य ब्रेकआउट/ब्रेकडाउन छैन। फिल्टरले सबैलाई लुकाएको हुन सक्छ — त्यो पनि परिणाम नै हो।</p>
            )}
          </details>
        )}

        {scanLoading && (
          <div className="mb-3 grid gap-3">
            <div className="h-56 animate-pulse rounded-xl border border-gray-200 bg-white" />
          </div>
        )}

        {!scanLoading && scanError && (
          <div className="mb-3 rounded-xl border border-red-200 bg-red-50 p-4 text-sm">
            <p className="font-bold text-red-600">Scan could not be loaded</p>
            <p className="mt-1 text-gray-800">{scanError}</p>
            <button onClick={loadScan} className="mt-3 rounded-lg bg-gray-100 px-3 py-1.5 text-xs font-bold">
              Try again
            </button>
          </div>
        )}

        {/* Workspace */}
        <div className="grid gap-3">
          {/* Chart + analysis */}
          <section className="min-w-0 space-y-3">
            <div className="overflow-hidden rounded-xl border border-gray-200 bg-white">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-gray-200 px-3 py-2">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <h2 className="text-base font-black tracking-tight">{selected ?? "Select a stock"}</h2>
                    {analysis && <span className="truncate text-[11px] text-gray-500">{analysis.name}</span>}
                    {analysis?.pick && (
                      <>
                        <span className="rounded bg-gray-100 px-1.5 py-0.5 text-[9px] font-bold text-gray-800">
                          GRADE {analysis.pick.grade}
                        </span>
                        <span className={`rounded border px-1.5 py-0.5 text-[9px] font-bold ${statusClass("BUY CONFIRMED")}`}>
                          BUY CONFIRMED
                        </span>
                      </>
                    )}
                    {analysis && !analysis.pick && (
                      <span className={`rounded border px-1.5 py-0.5 text-[9px] font-bold ${statusClass("NO CONFIRMED SETUP")}`}>
                        NO CONFIRMED SETUP
                      </span>
                    )}
                  </div>
                  {analysis && (
                    <p className="truncate text-[10px] text-gray-500">
                      {analysis.sector ?? "Sector —"} · last bar {analysis.as_of ?? "—"} · data {analysis.quality.pct}% (
                      {analysis.quality.bars} days)
                    </p>
                  )}
                </div>
                <div className="flex items-center gap-3 text-right text-[11px] tabular-nums">
                  {selected && (
                    <>
                      <div>
                        <p className="text-[9px] uppercase tracking-wide text-gray-500">Last price</p>
                        <p className="font-bold">
                          {lastBar ? fmt(lastBar.close) : quote?.close != null ? fmt(quote.close) : "—"}
                        </p>
                      </div>
                      <div>
                        <p className="text-[9px] uppercase tracking-wide text-gray-500">Change</p>
                        <p className={(dayChangePct ?? quote?.changePct ?? 0) >= 0 ? "font-bold text-emerald-600" : "font-bold text-red-600"}>
                          {signed(dayChangePct ?? quote?.changePct ?? null)}
                        </p>
                      </div>
                    </>
                  )}
                </div>
              </div>

              {selected ? (
                <div className="px-3 py-3">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <p className="max-w-xl text-[11px] leading-snug text-gray-500">
                      यो पेजमा चार्ट छैन — इन्जिन विश्लेषण मात्र छ। <span className="font-bold text-gray-900">{selected}</span> को
                      मुख्य चार्ट ड्यासबोर्डमा खुल्छ।
                    </p>
                    <Link
                      href={`/chart?symbol=${encodeURIComponent(selected)}`}
                      className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-[11px] font-bold text-emerald-600 transition hover:bg-emerald-100"
                    >
                      {selected} chart ↗
                    </Link>
                  </div>
                  {analysis?.pick && (
                    <div className="mt-2 flex flex-wrap gap-1 text-[9px] font-semibold text-gray-500">
                      <span className="rounded bg-gray-50 px-1.5 py-0.5">Entry {fmt(analysis.pick.buy_zone.low)}–{fmt(analysis.pick.buy_zone.high)}</span>
                      <span className="rounded bg-gray-50 px-1.5 py-0.5">Stop {fmt(analysis.pick.stop_zone.high)}</span>
                      <span className="rounded bg-gray-50 px-1.5 py-0.5">T1 {fmt(analysis.pick.targets[0]?.zone?.low)}</span>
                      <span className="rounded bg-gray-50 px-1.5 py-0.5">T2 {fmt(analysis.pick.targets[1]?.zone?.low)}</span>
                      <span className="rounded bg-gray-50 px-1.5 py-0.5">Do not chase {fmt(analysis.pick.do_not_chase)}</span>
                    </div>
                  )}
                </div>
              ) : (
                <div className="flex flex-col items-center justify-center gap-2 px-6 py-10 text-center">
                  <p className="text-sm font-bold text-gray-900">
                    {noStoredScan
                      ? "No stored scan yet"
                      : emptyWatchlist
                        ? "No confirmed setup today"
                        : "Select a stock to start"}
                  </p>
                  <p className="max-w-sm text-[11px] leading-snug text-gray-500">
                    {noStoredScan
                      ? "The Level Trading engine has not stored a scan yet. Run one on the Level Trading page; Breakout0 only presents stored results."
                      : emptyWatchlist
                        ? "The Level Trading engine confirmed no pick for this session. Breakout0 shows that result as it is; it does not invent a BUY signal."
                        : "Pick a row on the watchlist, or search any listed NEPSE symbol, to load its engine analysis here. Use its Chart button to open the dashboard chart."}
                  </p>
                  {noStoredScan && (
                    <Link href="/level-trading" className="rounded-lg border border-amber-300 px-3 py-1.5 text-[11px] font-bold text-amber-600">
                      Open Level Trading
                    </Link>
                  )}
                </div>
              )}
            </div>

            {/* Selected stock detail from the engine */}
            {selected && analysisLoading && (
              <div className="h-40 animate-pulse rounded-xl border border-gray-200 bg-white" />
            )}
            {selected && !analysisLoading && analysisError && (
              <div className="rounded-xl border border-red-200 bg-red-50 p-3 text-[12px]">
                <p className="font-bold text-red-600">Analysis failed</p>
                <p className="mt-1 text-gray-800">{analysisError}</p>
              </div>
            )}

            {selected && !analysisLoading && analysis && (
              <>
                {!analysis.pick && (
                  <div className="rounded-xl border border-amber-200 bg-amber-50 p-3">
                    <p className="text-sm font-bold text-amber-600">No confirmed setup for {analysis.symbol}</p>
                    <p className="mt-1 text-[11px] leading-snug text-amber-800">
                      {analysis.abstain_reason_ne ?? "The engine rules did not pass."}
                    </p>
                  </div>
                )}

                {analysis.pick && (
                  <div className="grid grid-cols-2 gap-2">
                    <Cell label="Entry zone" value={`${fmt(analysis.pick.buy_zone.low)}–${fmt(analysis.pick.buy_zone.high)}`} tone="up" />
                    <Cell label="Stop zone" value={`${fmt(analysis.pick.stop_zone.low)}–${fmt(analysis.pick.stop_zone.high)}`} tone="down" />
                    <Cell label="Target 1" value={fmt(analysis.pick.targets[0]?.zone?.low)} />
                    <Cell label="Target 2" value={fmt(analysis.pick.targets[1]?.zone?.low)} />
                    <Cell label="Risk / reward" value={analysis.pick.reward_risk !== null ? `1 : ${analysis.pick.reward_risk.toFixed(2)}` : "—"} />
                    <Cell label="Do not chase" value={fmt(analysis.pick.do_not_chase)} />
                    <Cell label="Setup" value={analysis.pick.trigger === "breakout" ? "Breakout" : "Pullback"} />
                    <Cell label="Valid until" value={analysis.pick.valid_until} />
                  </div>
                )}

                {/* R1–R8 */}
                <div className="rounded-xl border border-gray-200 bg-white p-3">
                  <div className="mb-2 flex items-center justify-between">
                    <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-gray-500">Rulebook R1–R8</p>
                    <Link
                      href={`/level-trading/${encodeURIComponent(analysis.symbol)}`}
                      className="text-[10px] font-semibold text-primary hover:underline"
                    >
                      Full detail page →
                    </Link>
                  </div>
                  <div className="space-y-1">
                    {ruleList.map((r) => (
                      <div key={r.rule} className="rounded-lg bg-gray-50 px-2.5 py-1.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[11px] font-bold">
                            {r.rule} · {r.name}
                          </span>
                          <span
                            className={`rounded-full border px-1.5 py-0.5 text-[9px] font-bold ${
                              r.status === "passed"
                                ? "border-emerald-200 bg-emerald-50 text-emerald-600"
                                : r.status === "failed"
                                  ? "border-red-200 bg-red-50 text-red-600"
                                  : "border-amber-200 bg-amber-50 text-amber-600"
                            }`}
                          >
                            {r.status === "passed"
                              ? "PASS"
                              : r.status === "failed"
                                ? "FAIL"
                                : r.status === "not_implemented"
                                  ? "NOT IMPLEMENTED"
                                  : "NOT EMITTED"}
                          </span>
                        </div>
                        <p className="mt-0.5 text-[10px] leading-snug text-gray-800">{r.value}</p>
                        <p className="text-[9px] leading-snug text-gray-500">Limit: {r.threshold}</p>
                      </div>
                    ))}
                  </div>
                </div>

                {/* R5 confirmation groups (why a pick is blocked) */}
                {analysis.confirm_groups && analysis.confirm_groups.length > 0 && (
                  <div className="rounded-xl border border-gray-200 bg-white p-3">
                    <p className="mb-1.5 text-[10px] font-bold uppercase tracking-[0.14em] text-gray-500">
                      R5 confirmation groups
                    </p>
                    <div className="grid gap-1">
                      {analysis.confirm_groups.map((g) => (
                        <div key={g.key} className="rounded-lg bg-gray-50 px-2 py-1.5">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[10px] font-bold">{g.label_ne}</span>
                            <span
                              className={`text-[9px] font-bold ${
                                !g.available ? "text-gray-500" : g.positive ? "text-emerald-600" : "text-red-600"
                              }`}
                            >
                              {!g.available ? "UNAVAILABLE" : g.positive ? "POSITIVE" : "NEGATIVE"}
                            </span>
                          </div>
                          <p className="text-[9px] leading-snug text-gray-500">{g.detail_ne}</p>
                        </div>
                      ))}
                    </div>
                    <p className="mt-1.5 text-[10px] leading-snug text-gray-500">
                      The rule needs at least 4 groups available and 4 positive. A group with no data counts as
                      unavailable, not negative. Breakout0 does not relax this rule.
                    </p>
                  </div>
                )}

                {analysis.pick && analysis.pick.reasons_ne.length > 0 && (
                  <div className="grid gap-2">
                    <div className="rounded-xl border border-gray-200 bg-white p-3">
                      <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-gray-500">Supporting reasons</p>
                      <ul className="mt-1 space-y-1">
                        {analysis.pick.reasons_ne.map((r, i) => (
                          <li key={i} className="text-[11px] leading-snug text-gray-900">• {r}</li>
                        ))}
                      </ul>
                    </div>
                    <div className="rounded-xl border border-gray-200 bg-white p-3">
                      <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-gray-500">Blocking reasons / risks</p>
                      <ul className="mt-1 space-y-1">
                        {(analysis.pick.risks_ne.length ? analysis.pick.risks_ne : ["No extra risk note from the engine."]).map(
                          (r, i) => (
                            <li key={i} className="text-[11px] leading-snug text-gray-800">• {r}</li>
                          ),
                        )}
                      </ul>
                    </div>
                  </div>
                )}

                <div className="rounded-xl border border-gray-200 bg-white p-3">
                  <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-gray-500">History used by the engine</p>
                  <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px]">
                    <span className="font-semibold text-gray-900">
                      {analysis.history?.first_date ?? "—"} → {analysis.history?.last_date ?? "—"}
                    </span>
                    <span className="text-gray-500">{analysis.history?.bars?.toLocaleString() ?? "0"} daily bars</span>
                    <span className={analysis.history?.meets_year ? "text-emerald-600" : "text-amber-600"}>
                      {analysis.history?.tier_label ?? "—"}
                    </span>
                  </div>
                  {analysis.history && !analysis.history.meets_year && (
                    <p className="mt-1 text-[10px] leading-snug text-gray-500">
                      Full lifetime history is loaded when it exists. With this shorter history the 200-day and 6-month
                      rules cannot pass, and the engine says so instead of guessing.
                    </p>
                  )}
                </div>

                <div className="rounded-xl border border-gray-200 bg-white p-3">
                  <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-gray-500">Data quality</p>
                  <div className="mt-1 flex flex-wrap items-center gap-3 text-[11px]">
                    <span className={analysis.quality.ok ? "text-emerald-600" : "text-red-600"}>
                      {analysis.quality.pct}% complete · {analysis.quality.bars} bars
                    </span>
                    <span className="text-gray-500">{analysis.quality.note}</span>
                    <span className="text-gray-500">Source: chart.db daily bars, last {analysis.as_of ?? "—"}</span>
                  </div>
                </div>

                {analysis.pick && (
                  <div className="rounded-xl border border-gray-200 bg-white p-3">
                    <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-gray-500">Backtest evidence</p>
                    <div className="mt-1 grid grid-cols-2 gap-2 text-[11px]">
                      <Cell label="Setup" value={analysis.pick.backtest?.setupType ?? "—"} />
                      <Cell label="Trades" value={String(analysis.pick.backtest?.trades ?? "—")} />
                      <Cell label="Win rate (historic)" value={analysis.pick.backtest?.winRatePct != null ? `${analysis.pick.backtest.winRatePct}%` : "—"} />
                      <Cell label="Expectancy" value={analysis.pick.backtest?.expectancyPct != null ? `${analysis.pick.backtest.expectancyPct}%` : "—"} />
                    </div>
                    <p className="mt-1.5 text-[10px] leading-snug text-gray-500">
                      {analysis.pick.confidence_note_ne} This is a historical win rate.
                    </p>
                  </div>
                )}

                <p className="rounded-lg border border-gray-200 bg-white px-3 py-2 text-[10px] leading-snug text-gray-500">
                  {analysis.disclaimer_ne}
                </p>
              </>
            )}
          </section>

          {/* AI Watchlist */}
          <aside className="min-w-0">
            <div className="overflow-hidden rounded-xl border border-gray-200 bg-white">
              <button
                onClick={() => setListOpen((v) => !v)}
                className="flex w-full items-center justify-between gap-2 border-b border-gray-200 px-3 py-2 text-left"
              >
                <div>
                  <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-gray-500">Watchlist</p>
                  <p className="text-[11px] font-bold">
                    {scan ? `${rows.length} stocks · ${counts.confirmed} confirmed` : "—"}
                  </p>
                </div>
                <span className="rounded border border-gray-300 px-2 py-1 text-[10px] font-bold text-gray-500">
                  {listOpen ? "Hide" : "Show"}
                </span>
              </button>

              <div className={`${listOpen ? "block" : "hidden"} lg:block`}>
                <div className="space-y-1.5 border-b border-gray-200 p-2">
                  <div className="relative">
                    <input
                      value={query}
                      onChange={(e) => setQuery(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          const first = suggestions[0];
                          selectSymbol(first ? first.symbol : query);
                        }
                      }}
                      placeholder="Search symbol or company…"
                      aria-label="Search symbol"
                      className="w-full rounded-lg border border-gray-300 bg-gray-50 px-2.5 py-1.5 text-[11px] text-gray-900 outline-none placeholder:text-gray-500 focus:border-gray-300"
                    />
                    {query.trim().length >= 2 && suggestions.length > 0 && (
                      <div className="absolute z-20 mt-1 max-h-52 w-full overflow-auto rounded-lg border border-gray-300 bg-gray-50 shadow-xl">
                        {suggestions.map((s) => (
                          <button
                            key={s.symbol}
                            onClick={() => selectSymbol(s.symbol)}
                            className="flex w-full items-center justify-between gap-2 px-2 py-1.5 text-left text-[11px] hover:bg-gray-100"
                          >
                            <span className="font-bold">{s.symbol}</span>
                            <span className="truncate text-[9px] text-gray-500">{s.name}</span>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                  <div className="grid grid-cols-3 gap-1">
                    <select
                      value={statusFilter}
                      onChange={(e) => setStatusFilter(e.target.value as "ALL" | BreakoutStatus)}
                      aria-label="Filter by status"
                      className="rounded-lg border border-gray-300 bg-gray-50 px-1.5 py-1 text-[10px] font-semibold text-gray-800 outline-none"
                    >
                      <option value="ALL">All status</option>
                      {statusesPresent.map((s) => (
                        <option key={s} value={s}>
                          {s}
                        </option>
                      ))}
                    </select>
                    <select
                      value={setupFilter}
                      onChange={(e) => setSetupFilter(e.target.value as "ALL" | "pullback" | "breakout")}
                      aria-label="Filter by setup"
                      className="rounded-lg border border-gray-300 bg-gray-50 px-1.5 py-1 text-[10px] font-semibold text-gray-800 outline-none"
                    >
                      <option value="ALL">All setup</option>
                      <option value="breakout">Breakout</option>
                      <option value="pullback">Pullback</option>
                    </select>
                    <select
                      value={sortBy}
                      onChange={(e) => setSortBy(e.target.value as "grade" | "rr" | "change")}
                      aria-label="Sort watchlist"
                      className="rounded-lg border border-gray-300 bg-gray-50 px-1.5 py-1 text-[10px] font-semibold text-gray-800 outline-none"
                    >
                      <option value="grade">Grade</option>
                      <option value="rr">Risk/Reward</option>
                      <option value="change">Change %</option>
                    </select>
                  </div>
                </div>

                <div className="max-h-[620px] overflow-auto">
                  {scanLoading && <p className="px-3 py-6 text-center text-[11px] text-gray-500">Reading the latest stored scan…</p>}
                  {noStoredScan && (
                    <div className="p-4 text-center">
                      <p className="text-[12px] font-bold text-amber-600">NO STORED SCAN</p>
                      <p className="mt-1 text-[10px] leading-snug text-gray-500">
                        Breakout0 reads stored engine results only. Open Level Trading to run a scan.
                      </p>
                    </div>
                  )}
                  {emptyWatchlist && (
                    <div className="p-4 text-center">
                      <p className="text-[12px] font-bold text-amber-600">NO CONFIRMED SETUP</p>
                      <p className="mt-1 text-[10px] leading-snug text-gray-500">
                        The engine confirmed no pick for {scan?.scan_date}. Blocked and waiting stocks are listed
                        below with the rule that stopped them.
                      </p>
                    </div>
                  )}
                  {visibleRows.length === 0 && !emptyWatchlist && !noStoredScan && !scanLoading && (
                    <p className="px-3 py-6 text-center text-[11px] text-gray-500">No stock matches these filters.</p>
                  )}
                  <ul className="divide-y divide-border">
                    {visibleRows.map((r) => {
                      const q = quotes[r.symbol];
                      const active = selected === r.symbol;
                      return (
                        <li key={`${r.symbol}-${r.rule ?? r.status}`}>
                          <div
                            className={`px-2.5 py-2 transition ${active ? "bg-gray-100" : "hover:bg-gray-50"}`}
                          >
                            <button
                              onClick={() => selectSymbol(r.symbol)}
                              aria-label={`Analyse ${r.symbol}`}
                              className="block w-full text-left"
                            >
                            <div className="flex items-center justify-between gap-2">
                              <span className="flex min-w-0 items-center gap-1.5">
                                <span className="truncate text-[12px] font-black">{r.symbol}</span>
                                {r.grade && (
                                  <span className="rounded bg-gray-100 px-1 py-0.5 text-[9px] font-bold text-gray-800">
                                    {r.grade}
                                  </span>
                                )}
                                <span className="rounded bg-gray-50 px-1 py-0.5 text-[9px] font-semibold text-gray-500">
                                  {r.pick?.trigger === "breakout" ? "BRK" : r.pick ? "PULL" : r.rule ?? "—"}
                                </span>
                              </span>
                              <span className={`shrink-0 rounded border px-1.5 py-0.5 text-[9px] font-bold ${statusClass(r.status)}`}>
                                {r.status}
                              </span>
                            </div>
                            <div className="mt-0.5 flex items-center justify-between gap-2 text-[10px] tabular-nums">
                              <span className="truncate text-gray-500">{r.name || r.reason}</span>
                              <span className="shrink-0">
                                <span className="text-gray-900">{q?.close != null ? fmt(q.close) : "—"}</span>
                                <span className={(q?.changePct ?? 0) >= 0 ? "ml-1 text-emerald-600" : "ml-1 text-red-600"}>
                                  {signed(q?.changePct ?? null)}
                                </span>
                              </span>
                            </div>
                            {r.pick && (
                              <div className="mt-1 flex items-center justify-between gap-2 text-[9px] text-gray-500">
                                <span>
                                  Entry {fmt(r.pick.buy_zone.low)}–{fmt(r.pick.buy_zone.high)} · Stop {fmt(r.pick.stop_zone.high)}
                                </span>
                                <span className="shrink-0">
                                  T1 {fmt(r.pick.targets[0]?.zone?.low)} · R:R 1:{r.pick.reward_risk?.toFixed(2) ?? "—"}
                                </span>
                              </div>
                            )}
                            </button>
                            <div className="mt-1.5 flex items-center justify-end gap-1.5">
                              <button
                                onClick={() => selectSymbol(r.symbol)}
                                className="rounded border border-gray-300 px-2 py-1 text-[10px] font-bold text-gray-800 transition hover:bg-gray-100"
                              >
                                Analysis
                              </button>
                              <Link
                                href={`/level-trading?symbol=${encodeURIComponent(r.symbol)}`}
                                aria-label={`Open ${r.symbol} chart on Dashboard`}
                                className="rounded border border-emerald-200 bg-emerald-50 px-2 py-1 text-[10px] font-bold text-emerald-600 transition hover:bg-emerald-100"
                              >
                                Chart ↗
                              </Link>
                            </div>
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                </div>

                <div className="border-t border-gray-200 px-2.5 py-2 text-[9px] leading-snug text-gray-500">
                  Status follows the engine: BUY CONFIRMED = stored pick, WATCH = R5 confirmation missing, WAIT = no
                  entry trigger, BLOCKED = another rule failed. Every stock with at least one month of real daily bars is
                  analysed, and its full lifetime history is loaded when it exists. Prices load for confirmed picks;
                  other rows load a price when you select them. This list is separate from the manual watchlist.
                </div>
              </div>
            </div>

            {scan?.backtest_summary && (
              <div className="mt-3 rounded-xl border border-gray-200 bg-white p-3">
                <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-gray-500">Engine backtest</p>
                <div className="mt-1 grid grid-cols-2 gap-2 text-[11px]">
                  <Cell label="Trades" value={String(scan.backtest_summary.trades)} />
                  <Cell label="Win rate" value={scan.backtest_summary.winRatePct != null ? `${scan.backtest_summary.winRatePct}%` : "—"} />
                  <Cell label="Expectancy" value={signed(scan.backtest_summary.expectancyPct)} tone={(scan.backtest_summary.expectancyPct ?? 0) > 0 ? "up" : "down"} />
                  <Cell label="Max drawdown" value={scan.backtest_summary.maxDrawdownPct != null ? `−${scan.backtest_summary.maxDrawdownPct}%` : "—"} />
                </div>
                <p className="mt-1.5 text-[9px] leading-snug text-gray-500">{scan.backtest_summary.label_ne}</p>
              </div>
            )}

            {scan?.r5_variants && scan.r5_variants.length > 0 && (
              <div className="mt-3 rounded-xl border border-gray-200 bg-white p-3">
                <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-gray-500">R5 rule impact today</p>
                <div className="mt-1 grid grid-cols-2 gap-1">
                  {scan.r5_variants.map((v) => (
                    <div key={v.variant} className="rounded bg-gray-50 px-2 py-1">
                      <p className="text-[9px] leading-tight text-gray-500">{v.variant}</p>
                      <p className="text-[11px] font-bold tabular-nums">{v.picks}</p>
                    </div>
                  ))}
                </div>
                <p className="mt-1.5 text-[9px] leading-snug text-gray-500">
                  Counts only. The applied rule stays unchanged; this shows why today&apos;s confirmed list is short.
                </p>
              </div>
            )}
          </aside>
        </div>

        <p className="mt-4 text-[10px] leading-snug text-gray-500">
          Breakout0 presents the existing Level Trading engine and stored NEPSE data. End-of-day data only; intraday
          timeframes stay disabled until real intraday candles exist. Not investment advice.
        </p>
      </div>
    </main>
  );
}

function BoList({ title, items, tone, onPick }: { title: string; items: BoSignal[]; tone: "up" | "warn" | "down"; onPick: (s: string) => void }) {
  const head = tone === "up" ? "text-emerald-600" : tone === "down" ? "text-red-600" : "text-amber-600";
  return (
    <div className="rounded-lg border border-gray-300 bg-gray-50 p-2.5">
      <p className={`text-[10px] font-bold uppercase tracking-[0.12em] ${head}`}>{title} <span className="text-gray-500">({items.length})</span></p>
      {items.length === 0 ? (
        <p className="mt-1 text-[11px] text-gray-500">छैन।</p>
      ) : (
        <ul className="mt-1 space-y-1">
          {items.slice(0, 12).map((s) => {
            const g = boGradeLabel(s as never);
            return (
              <li key={s.symbol}>
                <button onClick={() => onPick(s.symbol)} className="w-full rounded-md bg-white px-2 py-1.5 text-left hover:bg-gray-100">
                  <span className="flex items-center justify-between gap-2">
                    <span className="text-[12px] font-black">{s.symbol}</span>
                    <span className={`rounded border px-1.5 py-0.5 text-[9px] font-bold ${g.cls}`}>{g.text}</span>
                  </span>
                  <span className="block truncate text-[10px] text-gray-500">{boOneLine(s as never)}</span>
                  <span className="mt-0.5 flex gap-1 text-[9px]">
                    {boLights(s as never).map((l) => (
                      <span key={l.label_ne} className={`rounded px-1 py-0.5 ${l.on === true ? "bg-emerald-50 text-emerald-600" : l.on === false ? "bg-red-50 text-red-600" : "bg-gray-100 text-gray-500"}`}>{l.label_ne}</span>
                    ))}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

function Stat({ label, value, tone = "muted" }: { label: string; value: string; tone?: "up" | "down" | "warn" | "muted" }) {
  const color =
    tone === "up" ? "text-emerald-600" : tone === "down" ? "text-red-600" : tone === "warn" ? "text-amber-600" : "text-gray-900";
  return (
    <div className="rounded-lg border border-gray-200 bg-white px-2.5 py-1.5">
      <p className="text-[9px] uppercase tracking-wide text-gray-500">{label}</p>
      <p className={`text-[13px] font-bold tabular-nums ${color}`}>{value}</p>
    </div>
  );
}

function Cell({ label, value, tone = "muted" }: { label: string; value: string; tone?: "up" | "down" | "muted" }) {
  const color = tone === "up" ? "text-emerald-600" : tone === "down" ? "text-red-600" : "text-gray-900";
  return (
    <div className="min-w-0 rounded-lg border border-gray-200 bg-white px-2 py-1.5">
      <p className="text-[9px] uppercase tracking-wide text-gray-500">{label}</p>
      <p className={`truncate text-[11px] font-bold tabular-nums ${color}`}>{value}</p>
    </div>
  );
}
