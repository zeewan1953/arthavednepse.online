"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Chart as ChartJS,
  LinearScale,
  PointElement,
  LineElement,
  LineController,
  Tooltip,
  Legend,
} from "chart.js";
import { Scatter } from "react-chartjs-2";

ChartJS.register(LinearScale, PointElement, LineElement, LineController, Tooltip, Legend);

type Row = {
  symbol: string;
  name: string;
  sector: string | null;
  close: number;
  asOf: string;
  moneyFlow: number;
  moneyFlowPct: number;
  momentum: number;
  momentumPct: number;
  relVolume: number;
  trendStrength: number;
  trendPct: number;
  score: number;
  color: "green" | "blue" | "orange" | "red";
  label: string;
  reason: string;
  entryLow: number;
  entryHigh: number;
  stopLoss: number;
  target: number;
  riskReward: number;
};

type Resp = {
  success: boolean;
  asOf: string | null;
  universe: number;
  excludedCount: number;
  count: number;
  notes: string[];
  data: Row[];
  stale: boolean;
  error?: string;
};

const COLOR_MAP: Record<string, string> = {
  green: "#0f7a3d",
  blue: "#1d4ed8",
  orange: "#db2777", // shown as pink so it never looks like red
  red: "#b91c1c",
};

const fmt = (n: number | null | undefined, dp = 2) =>
  n == null || !Number.isFinite(n) ? "\u2014" : n.toFixed(dp);

export default function BullishScannerPage() {
  const [resp, setResp] = useState<Resp | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<Row | null>(null);
  const chartRef = useRef<any>(null);
  const tooltipRef = useRef<HTMLDivElement | null>(null);

  const load = useCallback(async (silent = false) => {
    if (!silent) { setLoading(true); setError(null); }
    try {
      const r = await fetch("/api/bullish-scanner", { cache: "no-store" });
      const d = (await r.json()) as Resp;
      if (!r.ok || !d.success) throw new Error(d.error || "HTTP " + r.status);
      setResp(d);
      setError(null);
    } catch (e) {
      setError((e as Error)?.message ?? "Load failed");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
    const id = setInterval(() => {
      if (document.visibilityState !== "visible") return;
      load(true);
    }, 5 * 60_000);
    return () => clearInterval(id);
  }, [load]);

  const rows = resp?.data ?? [];

  const chartData = useMemo(() => {
    const groups: Record<string, Row[]> = { green: [], blue: [], orange: [], red: [] };
    for (const r of rows) groups[r.color].push(r);
    const datasets = (Object.keys(groups) as Array<keyof typeof groups>).map((c) => ({
      label: groups[c][0]?.label ?? c,
      data: groups[c].map((r) => ({ x: r.moneyFlowPct, y: r.momentumPct, _row: r } as any)),
      backgroundColor: COLOR_MAP[c],
      pointRadius: 4,
      pointHoverRadius: 9,
      pointHoverBorderWidth: 2.5,
      pointHoverBorderColor: "#ffffff",
      pointHoverBackgroundColor: COLOR_MAP[c],
      borderWidth: 0,
    }));
    // Three tier lines: bottom (very low), middle (somewhat bullish), top (strong).
    const tierLines = [
      { y: 25, label: "Very low", color: "#94a3b8" },
      { y: 50, label: "Bullish", color: "#64748b" },
      { y: 75, label: "Strong", color: "#334155" },
    ].map((t) => ({
      type: "line" as const,
      label: t.label,
      data: [{ x: 0, y: t.y }, { x: 100, y: t.y }],
      borderColor: t.color,
      borderDash: [6, 4],
      borderWidth: 1.5,
      pointRadius: 0,
      fill: false,
      tension: 0,
    }));
    return { datasets: [...datasets, ...tierLines] } as any;
  }, [rows]);

  const options = useMemo(() => ({
    responsive: true,
    maintainAspectRatio: false,
    animation: { duration: 300 },
    interaction: { mode: "nearest" as const, intersect: true },
    onHover: (event: any, elements: any[]) => {
      if (event?.native?.target) event.native.target.style.cursor = elements?.length ? "pointer" : "default";
    },
    scales: {
      x: { title: { display: true, text: "Money Flow Strength" }, min: 0, max: 100, grid: { color: "#e5e7eb" } },
      y: { title: { display: true, text: "Momentum Strength" }, min: 0, max: 100, grid: { color: "#e5e7eb" } },
    },
    plugins: {
      legend: { position: "top" as const, labels: { boxWidth: 10, font: { size: 11 } } },
      tooltip: {
        enabled: false,
        external: (context: any) => {
          const el = tooltipRef.current;
          if (!el) return;
          const tt = context?.tooltip;
          if (!tt || tt.opacity === 0) {
            el.style.opacity = "0";
            return;
          }
          const raw = tt.dataPoints?.[0]?.raw as any;
          const row = raw?._row as Row | undefined;
          if (!row) {
            el.style.opacity = "0";
            return;
          }
          el.textContent = "";
          const card = document.createElement("div");
          card.style.cssText =
            "min-width:150px;max-width:230px;padding:8px 10px;border-radius:10px;background:#ffffff;border:1px solid #E7ECF2;box-shadow:0 10px 24px -6px rgba(16,24,40,.28),0 2px 6px rgba(16,24,40,.12);transform:translateY(-2px);";
          const sym = document.createElement("div");
          sym.style.cssText = `font-size:13px;font-weight:800;color:${COLOR_MAP[row.color]};display:flex;align-items:center;gap:6px;`;
          sym.textContent = row.symbol;
          const dot = document.createElement("span");
          dot.style.cssText = `display:inline-block;width:7px;height:7px;border-radius:9999px;background:${COLOR_MAP[row.color]};`;
          sym.prepend(dot);
          const name = document.createElement("div");
          name.style.cssText = "font-size:10px;color:#667085;margin-top:2px;line-height:1.25;";
          name.textContent = row.name;
          const ltp = document.createElement("div");
          ltp.style.cssText = "font-size:12px;font-weight:800;color:#1D2939;margin-top:4px;display:flex;justify-content:space-between;gap:8px;";
          const ltpLabel = document.createElement("span");
          ltpLabel.style.cssText = "font-weight:600;color:#667085;font-size:9px;text-transform:uppercase;";
          ltpLabel.textContent = "LTP";
          const ltpVal = document.createElement("span");
          ltpVal.textContent = fmt(row.close);
          ltp.append(ltpLabel, ltpVal);
          const sig = document.createElement("div");
          sig.style.cssText = `margin-top:4px;font-size:9px;font-weight:700;color:${COLOR_MAP[row.color]};`;
          sig.textContent = row.label;
          card.append(sym, name, ltp, sig);
          el.appendChild(card);
          el.style.opacity = "1";
          const w = context?.chart?.width ?? 600;
          const flip = tt.caretX > w - 190;
          const x = flip ? tt.caretX - 196 : tt.caretX + 14;
          el.style.transform = `translate(${x}px, ${tt.caretY + 12}px)`;
        },
      },
    },
    onClick: (_evt: any, elements: any[]) => {
      if (!elements || !elements.length) return;
      const el = elements[0];
      const ds = chartData.datasets[el.datasetIndex];
      const pt = ds.data[el.index] as any;
      if (pt?._row) setSelected(pt._row as Row);
    },
  }), [chartData]);

  return (
    <div className="mx-auto w-full min-w-0 max-w-[1400px] px-2 py-3">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-base font-bold text-foreground">NEPSE Advanced Bullish Stock Scanner</h1>
        <div className="text-[10px] text-muted">
          {resp?.asOf ? "Data: " + resp.asOf : ""}
          {resp?.stale ? " \u00b7 STALE" : ""}
          {resp ? " \u00b7 " + resp.count + " stocks \u00b7 universe " + resp.universe : ""}
        </div>
      </div>

      {loading && (
        <div className="flex items-center justify-center py-16">
          <div className="h-6 w-6 animate-spin rounded-full border-2 border-border border-t-primary" />
          <span className="ml-3 text-sm text-muted">Loading scanner...</span>
        </div>
      )}

      {!loading && error && (
        <div className="rounded-lg border border-down/40 bg-down-bg px-4 py-6 text-center">
          <div className="text-sm font-semibold text-down">Data load failed</div>
          <p className="mt-1 text-[11px] text-muted">{error}</p>
          <button onClick={() => load()} className="mt-3 rounded border border-border bg-surface px-3 py-1.5 text-[11px] font-semibold">Try again</button>
        </div>
      )}

      {!loading && !error && resp && (
        <>
          {resp.stale && (
            <div className="mb-2 rounded border border-amber-400 bg-amber-50 px-3 py-1.5 text-[11px] text-amber-800">
              Data is stale (older than 3 days). Values may not reflect latest market.
            </div>
          )}
          {resp.notes?.length ? (
            <div className="mb-2 text-[10px] text-muted">{resp.notes.join(" ")}</div>
          ) : null}

          <div className="relative rounded-lg border border-border bg-surface" style={{ height: "70vh", minHeight: 360 }}>
            <Scatter ref={chartRef} data={chartData} options={options as any} />
            <div
              ref={tooltipRef}
              className="pointer-events-none absolute left-0 top-0 z-20 opacity-0"
              style={{ transition: "opacity 80ms linear, transform 40ms linear", willChange: "transform" }}
            />
          </div>

          {selected && (
            <div className="mt-3 rounded-lg border border-border bg-surface p-3 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <span className="text-base font-bold text-foreground">{selected.symbol}</span>
                  <span className="ml-2 text-muted">{selected.name}{selected.sector ? " \u00b7 " + selected.sector : ""}</span>
                </div>
                <button onClick={() => setSelected(null)} className="rounded border border-border px-2 py-1 text-[10px] text-muted hover:text-foreground">Close</button>
              </div>
              <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4">
                <div><span className="text-muted">Score</span><div className="font-bold">{selected.score}/100</div></div>
                <div><span className="text-muted">Signal</span><div className="font-bold" style={{ color: COLOR_MAP[selected.color] }}>{selected.label}</div></div>
                <div><span className="text-muted">Close</span><div className="font-bold">{fmt(selected.close)}</div></div>
                <div><span className="text-muted">R/R</span><div className="font-bold">{fmt(selected.riskReward)}</div></div>
              </div>
              <p className="mt-2 text-muted">{selected.reason}</p>
              <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4">
                <div><span className="text-muted">Money Flow</span><div>{fmt(selected.moneyFlow, 3)} ({selected.moneyFlowPct})</div></div>
                <div><span className="text-muted">Momentum</span><div>{fmt(selected.momentum)}% ({selected.momentumPct})</div></div>
                <div><span className="text-muted">Rel. Volume</span><div>{fmt(selected.relVolume)}x</div></div>
                <div><span className="text-muted">Trend</span><div>{fmt(selected.trendStrength)}% ({selected.trendPct})</div></div>
              </div>
              <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4">
                <div><span className="text-muted">Entry Zone</span><div>{fmt(selected.entryLow)} \u2013 {fmt(selected.entryHigh)}</div></div>
                <div><span className="text-muted">Stop Loss</span><div className="text-down">{fmt(selected.stopLoss)}</div></div>
                <div><span className="text-muted">Target</span><div className="text-up">{fmt(selected.target)}</div></div>
                <div><span className="text-muted">As of</span><div>{selected.asOf}</div></div>
              </div>
              <p className="mt-2 text-[10px] text-muted">
                Scores are rankings based on recent price/volume data, not verified predictions. Backtesting against historical NEPSE data is required before any accuracy claim.
              </p>
            </div>
          )}
        </>
      )}
    </div>
  );
}
