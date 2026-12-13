"use client";
import { useEffect, useState } from "react";
import Link from "next/link";

// ─── Live accuracy scorecard ────────────────────────────────────────────────
// Transparent results of every issued v2 plan, including stopped and expired
// ones. Numbers come from /api/trade-plan/scorecard (real ledger rows).
// Calibration shows realized hit rate when the system claimed a confidence;
// buckets with too few plans show "—" (minimum-sample rule).

type Row = {
  id: number; symbol: string; issued_at: number; plan_version: string;
  bias: string; grade: string; confidence: number | null;
  entry: number | null; stop: number | null; t1: number | null; t2: number | null; t3: number | null;
  outcome: string; outcome_at: number | null; days_held: number | null;
};
type Card = {
  total: number; open: number; closed: number; hitRate: number | null;
  byGrade: Array<{ grade: string; n: number; hitRate: number | null }>;
  calibration: Array<{ claimed: number; realized: number | null; n: number }>;
  recent: Row[];
};

const fmt = (n: number | null | undefined) =>
  n === null || n === undefined ? "—" : n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const dstr = (t: number | null) => (t ? new Date(t).toLocaleDateString("en-IN") : "—");
const outcomeCls = (o: string) =>
  o === "open" ? "text-muted" : o === "stop" ? "text-down" : o === "expired" ? "text-warning" : "text-up";

export default function TradePlanScorecardPage() {
  const [card, setCard] = useState<Card | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    fetch("/api/trade-plan/scorecard", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error("load failed"))))
      .then((j) => alive && setCard(j as Card))
      .catch((e) => alive && setError((e as Error).message));
    return () => { alive = false; };
  }, []);

  return (
    <div className="mx-auto w-full max-w-[1100px] space-y-3 p-3">
      <div>
        <h1 className="text-base font-extrabold text-foreground">📈 Live plan accuracy scorecard</h1>
        <p className="text-[11px] text-muted">Every issued v2 plan, including stopped and expired ones. Hit rate needs ≥10 closed plans; otherwise it shows “—”.</p>
      </div>

      {error && <div className="rounded-lg border border-down/40 bg-down-bg px-3 py-2 text-xs text-down">Could not load the scorecard: {error}</div>}
      {!card && !error && <div className="text-xs text-muted">Loading…</div>}

      {card && (
        <>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {[
              ["Plans issued", String(card.total)],
              ["Open", String(card.open)],
              ["Closed", String(card.closed)],
              ["Hit rate (T1+)", card.hitRate !== null ? `${card.hitRate}%` : "—"],
            ].map(([label, value]) => (
              <div key={label} className="rounded-xl border border-border bg-surface p-3 shadow-sm">
                <div className="text-[9px] font-semibold uppercase tracking-wider text-muted">{label}</div>
                <div className="mt-1 text-lg font-extrabold tabular-nums text-foreground">{value}</div>
              </div>
            ))}
          </div>

          <div className="grid gap-3 md:grid-cols-2">
            <div className="rounded-xl border border-border bg-surface p-3 shadow-sm">
              <h2 className="text-[11px] font-bold uppercase tracking-wider text-foreground">By grade</h2>
              <div className="mt-2 space-y-1 text-xs">
                {card.byGrade.length === 0 && <div className="text-muted">No closed plans yet.</div>}
                {card.byGrade.map((g) => (
                  <div key={g.grade} className="flex items-center justify-between gap-2">
                    <span className="font-bold">Grade {g.grade}</span>
                    <span className="tabular-nums text-muted">{g.n} closed · hit {g.hitRate !== null ? `${g.hitRate}%` : "—"}</span>
                  </div>
                ))}
              </div>
            </div>
            <div className="rounded-xl border border-border bg-surface p-3 shadow-sm">
              <h2 className="text-[11px] font-bold uppercase tracking-wider text-foreground">Calibration (claimed vs realized)</h2>
              <div className="mt-2 space-y-1 text-xs">
                {card.calibration.map((b) => (
                  <div key={b.claimed} className="flex items-center justify-between gap-2">
                    <span>Claimed ~{b.claimed}%</span>
                    <span className="tabular-nums text-muted">realized {b.realized !== null ? `${b.realized}%` : "—"} (n={b.n})</span>
                  </div>
                ))}
                <div className="pt-1 text-[10px] text-muted">Buckets with fewer than 10 plans show “—”. Poorly calibrated buckets are down-weighted by the gate (expectancy must stay positive).</div>
              </div>
            </div>
          </div>

          <div className="overflow-x-auto rounded-xl border border-border bg-surface shadow-sm">
            <table className="w-full text-left text-[11px]">
              <thead>
                <tr className="border-b border-border/70 text-[9px] uppercase tracking-wider text-muted">
                  <th className="px-3 py-2">Symbol</th><th className="px-3 py-2">Issued</th><th className="px-3 py-2">Bias</th><th className="px-3 py-2">Grade</th><th className="px-3 py-2">Conf.</th><th className="px-3 py-2">Entry</th><th className="px-3 py-2">Stop</th><th className="px-3 py-2">T1/T2/T3</th><th className="px-3 py-2">Outcome</th><th className="px-3 py-2">Days</th>
                </tr>
              </thead>
              <tbody>
                {card.recent.length === 0 && (
                  <tr><td colSpan={10} className="px-3 py-6 text-center text-muted">No plans issued yet. Open a stock page and run the analysis — OK plans are recorded here.</td></tr>
                )}
                {card.recent.map((r) => (
                  <tr key={r.id} className="border-b border-border/40 last:border-0">
                    <td className="px-3 py-1.5"><Link href={`/stock/${r.symbol}`} className="font-bold text-primary hover:underline">{r.symbol}</Link></td>
                    <td className="px-3 py-1.5 tabular-nums">{dstr(r.issued_at)}</td>
                    <td className="px-3 py-1.5">{r.bias}</td>
                    <td className="px-3 py-1.5 font-bold">{r.grade}</td>
                    <td className="px-3 py-1.5 tabular-nums">{r.confidence !== null ? `${r.confidence}%` : "—"}</td>
                    <td className="px-3 py-1.5 tabular-nums">{fmt(r.entry)}</td>
                    <td className="px-3 py-1.5 tabular-nums">{fmt(r.stop)}</td>
                    <td className="px-3 py-1.5 tabular-nums">{fmt(r.t1)} / {fmt(r.t2)} / {fmt(r.t3)}</td>
                    <td className={`px-3 py-1.5 font-bold ${outcomeCls(r.outcome)}`}>{r.outcome}</td>
                    <td className="px-3 py-1.5 tabular-nums">{r.days_held ?? "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <p className="text-[10px] leading-relaxed text-muted">
            Analysis only, not investment advice. Past hit rates do not predict future results. Plans older than 60 trading days without a touch expire.
          </p>
        </>
      )}
    </div>
  );
}
