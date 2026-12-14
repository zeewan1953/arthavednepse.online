"use client";

// ─── Probability Watchlist ──────────────────────────────────────────────────

// Simple view first: category, direction, short reason, main risk, chart.

// Advanced details (indicators, calibration, backtest) live behind expanders.

// A percentage is shown ONLY when probabilityStatus === "validated".

import { useEffect, useMemo, useState } from "react";

import Link from "next/link";

import type { ProbabilityForecast, ProbabilityOverview } from "@/lib/probability/types";

const fmt = (n: number | null | undefined) =>

  n === null || n === undefined || !Number.isFinite(n) ? "—" : n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const CAT_CLS: Record<string, string> = {

  HIGH_POTENTIAL: "border-[#1c6b4f] bg-[#0f3d2e] text-[#3bdd9a]",

  MODERATE_POTENTIAL: "border-[#2e5c3a] bg-[#123524] text-[#7be3ae]",

  EARLY_SETUP: "border-[#6b6122] bg-[#3a3312] text-[#e2c85a]",

  LOW_POTENTIAL: "border-[#2e4056] bg-[#16202c] text-[#8b9bb0]",

  NOT_ENOUGH_DATA: "border-[#2e4056] bg-[#16202c] text-[#6f8095]",

};

export default function ProbabilityPage() {

  const [overview, setOverview] = useState<ProbabilityOverview | null>(null);

  const [error, setError] = useState<string | null>(null);

  const [loading, setLoading] = useState(true);

  const [filter, setFilter] = useState<string>("ALL");

  const [query, setQuery] = useState("");

  const [openSym, setOpenSym] = useState<string | null>(null);

  // Silent refresh: the page NEVER goes blank and never shows a loading

  // block once data is on screen. First load shows the data as soon as it

  // arrives; after that every fetch runs in the background, the old data

  // stays visible, and good new data simply swaps in. Manual Refresh does

  // the same (force=1). A background failure keeps the old data quietly.

  const load = (opts?: { force?: boolean; silent?: boolean }) => {

    const silent = opts?.silent ?? false;

    if (!silent) setLoading(true);

    setError(null);

    const url = opts?.force ? "/api/probability/overview?force=1" : "/api/probability/overview";

    fetch(url, { cache: "no-store" })

      .then((r) => r.json().then((j) => ({ ok: r.ok, j })))

      .then(({ ok, j }) => {

        if (!ok) throw new Error(j?.error ?? "Watchlist could not be loaded");

        setOverview(j as ProbabilityOverview);

        setError(null);

      })

      .catch((e: Error) => {

        if (!silent) setError(e.message);

      })

      .finally(() => {

        if (!silent) setLoading(false);

      });

  };

  useEffect(() => {

    load();

    // Check for fresh data every 30 minutes in the background. The server

    // scan itself is cached, so this is cheap when nothing changed.

    const id = setInterval(() => load({ silent: true }), 30 * 60 * 1000);

    const onVisible = () => {

      if (document.visibilityState === "visible") load({ silent: true });

    };

    document.addEventListener("visibilitychange", onVisible);

    return () => {

      clearInterval(id);

      document.removeEventListener("visibilitychange", onVisible);

    };

    // eslint-disable-next-line react-hooks/exhaustive-deps

  }, []);

  const rows = useMemo(() => {

    if (!overview) return [];

    const q = query.trim().toUpperCase();

    return overview.forecasts.filter((f) => {

      if (filter !== "ALL" && f.category !== filter) return false;

      if (q && !f.symbol.includes(q) && !f.name.toUpperCase().includes(q)) return false;

      return true;

    });

  }, [overview, filter, query]);

  return (

    <main className="min-h-screen bg-[#070a0e] pb-16 text-[#e6edf5]">

      <div className="mx-auto w-full max-w-[1500px] px-2.5 pt-3 sm:px-4">

        <header className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#16202c] bg-[#0b0f14] px-3 py-2">

          <div className="min-w-0">

            <h1 className="text-lg font-black tracking-tight sm:text-xl">

              Probability <span className="text-[#3bdd9a]">Watchlist</span>

              <span className="ml-2 hidden text-[10px] font-bold uppercase tracking-[0.18em] text-[#8b9bb0] sm:inline">

                Next-session upside chances, from real data

              </span>

            </h1>

            <p className="mt-0.5 truncate text-[10px] text-[#8b9bb0]">

              Forecast from the last completed session {overview?.asOfDate ?? "—"}

              {overview?.nextSessionDate ? ` → next session ${overview.nextSessionDate}` : ""}

              {overview ? ` · scanned ${overview.scanned}, analysed ${overview.analysed}` : ""}

            </p>

          </div>

          <button

            onClick={() => load({ force: true, silent: !!overview })}

            disabled={loading && !overview}

            className="rounded-lg border border-[#2e4056] px-2.5 py-1.5 text-[11px] font-bold transition hover:bg-[#16202c] disabled:opacity-50"

          >

            {loading && !overview ? "Loading…" : "Refresh"}

          </button>

        </header>

        {overview && (

          <section className="mb-3 grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-6">

            <Stat label="Market regime" value={overview.regime.toUpperCase()} sub={overview.regimeNote} />

            <Stat label="High potential" value={String(overview.counts.high)} tone="up" />

            <Stat label="Moderate" value={String(overview.counts.moderate)} tone="up" />

            <Stat label="Early setup" value={String(overview.counts.early)} tone="warn" />

            <Stat label="Low potential" value={String(overview.counts.low)} />

            <Stat label="Not enough data" value={String(overview.notEnoughData)} />

          </section>

        )}

        {overview && (

          <details className="mb-3 rounded-xl border border-[#16202c] bg-[#0b0f14] px-3 py-2">

            <summary className="cursor-pointer list-none text-[10px] font-bold uppercase tracking-[0.14em] text-[#8b9bb0]">

              How the probability works — validation and limits

            </summary>

            <div className="mt-2 space-y-1 text-[11px] leading-snug text-[#c9d6e4]">

              <p>{overview.note}</p>

              {overview.calibration ? (

                <p>

                  Calibration: {overview.calibration.calibrationEvents} past events ({overview.calibration.calibrationFrom} →{" "}

                  {overview.calibration.calibrationTo}). Held-out test: {overview.calibration.testEvents} events (

                  {overview.calibration.testFrom} → {overview.calibration.testTo}). Test accuracy:{" "}

                  {overview.calibration.directionalAccuracyTestPct?.toFixed(1) ?? "—"}% directional, Brier{" "}

                  {overview.calibration.brierTest?.toFixed(3) ?? "—"} (lower is better), false positives{" "}

                  {overview.calibration.falsePositiveRateTestPct?.toFixed(1) ?? "—"}%.

                </p>

              ) : (

                <p>The held-out test sample is not big enough yet, so no percentage is shown as a probability. Categories use the technical score only.</p>

              )}

              <p className="text-[#8b9bb0]">

                Method: pooled walk-forward events from real daily bars. Features at each date use only bars up to that date. The last 30% of

                events are a held-out test that calibration never saw. A forecast is a probability from past patterns — not a guarantee.

              </p>

            </div>

          </details>

        )}

        {loading && !overview && <div className="mb-3 h-56 animate-pulse rounded-xl border border-[#16202c] bg-[#0b0f14]" />}

        {!loading && error && (

          <div className="mb-3 rounded-xl border border-[#5c2a2a] bg-[#2a1c1c] p-4 text-sm">

            <p className="font-bold text-[#f56565]">Watchlist could not be loaded</p>

            <p className="mt-1 text-[#c9d6e4]">{error}</p>

            <button onClick={() => load()} className="mt-3 rounded-lg bg-[#1b2a3a] px-3 py-1.5 text-xs font-bold">

              Try again

            </button>

          </div>

        )}

        {overview && (

          <>

            <div className="mb-3 flex flex-wrap items-center gap-2">

              <input

                value={query}

                onChange={(e) => setQuery(e.target.value)}

                placeholder="Search symbol or company…"

                aria-label="Search watchlist"

                className="min-w-[170px] flex-1 rounded-lg border border-[#22303f] bg-[#0f1620] px-2.5 py-1.5 text-[11px] outline-none placeholder:text-[#6f8095] focus:border-[#2e4056] sm:max-w-xs"

              />

              <div className="flex flex-wrap gap-1">

                {["ALL", "HIGH_POTENTIAL", "MODERATE_POTENTIAL", "EARLY_SETUP", "LOW_POTENTIAL", "NOT_ENOUGH_DATA"].map((c) => (

                  <button

                    key={c}

                    onClick={() => setFilter(c)}

                    className={`rounded-lg border px-2 py-1.5 text-[10px] font-bold transition ${

                      filter === c ? "border-[#1c6b4f] bg-[#0f3d2e] text-[#3bdd9a]" : "border-[#2e4056] text-[#8b9bb0] hover:bg-[#16202c]"

                    }`}

                  >

                    {c === "ALL" ? "All" : c.replace(/_/g, " ")}

                  </button>

                ))}

              </div>

            </div>

            {rows.length === 0 ? (

              <p className="rounded-xl border border-[#16202c] bg-[#0b0f14] px-4 py-10 text-center text-[12px] text-[#8b9bb0]">

                No stock matches these filters.

              </p>

            ) : (

              <div className="grid gap-2 md:grid-cols-2 xl:grid-cols-3">

                {rows.map((f) => (

                  <StockCard

                    key={f.symbol}

                    f={f}

                    open={openSym === f.symbol}

                    onToggle={() => setOpenSym(openSym === f.symbol ? null : f.symbol)}

                  />

                ))}

              </div>

            )}

            <p className="mt-4 text-[10px] leading-snug text-[#6f8095]">

              Probability Watchlist shows early chances. It does not confirm a BUY. Confirmed decisions stay in Level Trading

              (R1–R8 unchanged). End-of-day real bars only; no fake candles or forecasts. Not investment advice.

            </p>

          </>

        )}

      </div>

    </main>

  );

}

function Stat({ label, value, sub, tone = "muted" }: { label: string; value: string; sub?: string; tone?: "up" | "down" | "warn" | "muted" }) {

  const color = tone === "up" ? "text-[#3bdd9a]" : tone === "down" ? "text-[#f56565]" : tone === "warn" ? "text-[#e2c85a]" : "text-[#e6edf5]";

  return (

    <div className="rounded-lg border border-[#16202c] bg-[#0b0f14] px-2.5 py-1.5">

      <p className="text-[9px] uppercase tracking-wide text-[#8b9bb0]">{label}</p>

      <p className={`text-[13px] font-bold tabular-nums ${color}`}>{value}</p>

      {sub && <p className="truncate text-[9px] text-[#6f8095]">{sub}</p>}

    </div>

  );

}

function StockCard({ f, open, onToggle }: { f: ProbabilityForecast; open: boolean; onToggle: () => void }) {

  return (

    <article className="rounded-xl border border-[#16202c] bg-[#0b0f14] p-3">

      <div className="flex items-start justify-between gap-2">

        <div className="min-w-0">

          <div className="flex flex-wrap items-center gap-1.5">

            <span className="text-sm font-black">{f.symbol}</span>

            <span className={`rounded border px-1.5 py-0.5 text-[9px] font-bold ${CAT_CLS[f.category]}`}>{f.categoryLabel}</span>

            {f.levelTradingStatus === "BUY CONFIRMED" && (

              <span className="rounded bg-[#16202c] px-1.5 py-0.5 text-[9px] font-bold text-[#3bdd9a]">LEVEL: BUY CONFIRMED</span>

            )}

          </div>

          <p className="truncate text-[10px] text-[#8b9bb0]">

            {f.name} · {fmt(f.lastPrice)} · {f.lastDate}

          </p>

        </div>

        <div className="shrink-0 text-right">

          <p className="text-[9px] uppercase tracking-wide text-[#8b9bb0]">Forecast</p>

          <p className="text-[11px] font-bold">{f.directionLabel}</p>

          {f.probabilityStatus === "validated" && f.probabilityPct !== null ? (

            <p className="text-[13px] font-black tabular-nums text-[#3bdd9a]">{f.probabilityPct.toFixed(1)}% up</p>

          ) : f.probabilityStatus === "not_validated" ? (

            <p className="text-[9px] font-bold text-[#e2c85a]">PROBABILITY NOT VALIDATED</p>

          ) : (

            <p className="text-[9px] font-bold text-[#6f8095]">NOT ENOUGH DATA</p>

          )}

        </div>

      </div>

      <p className="mt-2 text-[11px] leading-snug text-[#c9d6e4]">

        <span className="font-bold text-[#e6edf5]">Reason:</span> {f.why.positives[0] ?? f.reasons[0] ?? "No clear positive signal."}

      </p>

      <p className="mt-1 text-[11px] leading-snug text-[#c9d6e4]">

        <span className="font-bold text-[#e6edf5]">Risk:</span> {f.mainRisk}

      </p>

      <div className="mt-2 flex flex-wrap gap-x-3 gap-y-0.5 text-[10px] tabular-nums text-[#8b9bb0]">

        <span>Setup: <span className="font-semibold text-[#e6edf5]">{f.expectedSetup}</span></span>

        <span>Support {fmt(f.support)}</span>

        <span>Resistance {fmt(f.resistance)}</span>

        <span>Data: {f.dataConfidence} ({f.bars} bars)</span>

      </div>

      <div className="mt-3 flex flex-wrap items-center gap-1.5">

        <Link

          href={`/dashboard?symbol=${encodeURIComponent(f.symbol)}`}

          className="rounded-lg border border-[#1c6b4f] bg-[#0f3d2e] px-2.5 py-1.5 text-[11px] font-bold text-[#3bdd9a] transition hover:bg-[#14532d]"

        >

          Chart ↗

        </Link>

        <Link

          href={`/level-trading/${encodeURIComponent(f.symbol)}`}

          className="rounded-lg border border-[#2e4056] px-2.5 py-1.5 text-[11px] font-bold text-[#c9d6e4] transition hover:bg-[#16202c]"

        >

          Level Trading detail →

        </Link>

        <button

          onClick={onToggle}

          aria-expanded={open}

          className="ml-auto rounded-lg border border-[#22303f] px-2.5 py-1.5 text-[11px] font-bold text-[#8b9bb0] transition hover:bg-[#16202c]"

        >

          {open ? "Hide analysis" : "Why this stock?"}

        </button>

      </div>

      {open && <Detail f={f} />}

    </article>

  );

}

function Detail({ f }: { f: ProbabilityForecast }) {

  const ind = f.indicators;

  return (

    <div className="mt-3 space-y-3 border-t border-[#16202c] pt-3 text-[11px] leading-snug">

      <section>

        <p className="text-[9px] font-bold uppercase tracking-[0.14em] text-[#8b9bb0]">Simple view</p>

        <ul className="mt-1 space-y-1 text-[#c9d6e4]">

          <li><b className="text-[#e6edf5]">Now:</b> {f.categoryLabel} · {f.directionLabel} · setup: {f.expectedSetup}</li>

          <li><b className="text-[#e6edf5]">Why selected:</b> {f.why.selected}</li>

          <li><b className="text-[#e6edf5]">Entry area:</b> {f.entryZone ? `${fmt(f.entryZone.low)}–${fmt(f.entryZone.high)}` : "— (no clear entry)"}</li>

          <li><b className="text-[#e6edf5]">Risk / stop:</b> invalidation {fmt(f.invalidation)}</li>

          <li><b className="text-[#e6edf5]">Next level:</b> resistance {fmt(f.resistance)}</li>

          <li><b className="text-[#e6edf5]">Volume:</b> {f.why.volume}</li>

          <li><b className="text-[#e6edf5]">Breakout:</b> {f.why.breakout}</li>

        </ul>

      </section>

      <details>

        <summary className="cursor-pointer text-[10px] font-bold uppercase tracking-[0.14em] text-[#5ad2e2]">

          Advanced analysis — indicators, score, validation

        </summary>

        <div className="mt-2 space-y-2 text-[#c9d6e4]">

          <div className="grid grid-cols-2 gap-1 sm:grid-cols-3">

            <Mini label="Score (−1…1)" value={f.score?.toFixed(2) ?? "—"} />

            <Mini label="Coverage" value={`${Math.round(ind.coverage * 100)}%`} />

            <Mini label="Data confidence" value={f.dataConfidence} />

            <Mini label="SMA50 / 200" value={`${fmt(ind.sma50)} / ${fmt(ind.sma200)}`} />

            <Mini label="RSI 14" value={ind.rsi14?.toFixed(1) ?? "—"} />

            <Mini label="ADX 14" value={ind.adx14?.toFixed(1) ?? "—"} />

            <Mini label="ATR % " value={ind.atrPct?.toFixed(2) ?? "—"} />

            <Mini label="Vol 5d/20d" value={ind.vol5vs20?.toFixed(2) ?? "—"} />

            <Mini label="Rel. strength 63d" value={ind.relStrength63?.toFixed(1) ?? "—"} />

          </div>

          <p>

            <b className="text-[#e6edf5]">Positive:</b> {f.why.positives.join(" ")}

          </p>

          {f.why.unconfirmed.length > 0 && (

            <p><b className="text-[#e6edf5]">Not confirmed yet:</b> {f.why.unconfirmed.join(" ")}</p>

          )}

          <p><b className="text-[#e6edf5]">Risks:</b> {f.risks.join(" ")}</p>

          <p><b className="text-[#e6edf5]">Forecast fails when:</b> {f.why.wrongWhen.join(" ")}</p>

          {f.calibration && (

            <p className="text-[#8b9bb0]">

              Calibration ({f.calibration.validated ? "validated" : "not validated"}): {f.calibration.calibrationEvents} events, test{" "}

              {f.calibration.testEvents} events, Brier {f.calibration.brierTest?.toFixed(3) ?? "—"}, directional accuracy{" "}

              {f.calibration.directionalAccuracyTestPct?.toFixed(1) ?? "—"}%.

            </p>

          )}

          <p className="text-[#8b9bb0]">

            Horizons:{" "}

            {Object.entries(f.horizons)

              .map(([h, v]) => `${h}d → ${v.targetDate ?? "—"} (${v.probabilityPct !== null ? `${v.probabilityPct.toFixed(1)}%` : "not validated"})`)

              .join(" · ")}

          </p>

        </div>

      </details>

    </div>

  );

}

function Mini({ label, value }: { label: string; value: string }) {

  return (

    <div className="rounded bg-[#0f1620] px-2 py-1">

      <p className="text-[8px] uppercase tracking-wide text-[#6f8095]">{label}</p>

      <p className="truncate text-[11px] font-bold tabular-nums text-[#e6edf5]">{value}</p>

    </div>

  );

}

