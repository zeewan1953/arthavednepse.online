"use client";
import { useEffect, useState, useRef } from "react";
import PriceActionChart from "@/components/price-action/PriceActionChart";
import PriceActionTabs, { type Tab } from "@/components/price-action/PriceActionTabs";
import PriceActionScanner from "@/components/price-action/PriceActionScanner";
const TF = ["Daily", "Weekly", "Monthly"];

type Sym = { symbol: string; name: string; sector: string | null };

export default function ZonesPage() {
  const [tf, setTf] = useState("Daily");
  const [sym, setSym] = useState("NABIL");
  const [query, setQuery] = useState("");
  const [options, setOptions] = useState<Sym[]>([]);
  const [open, setOpen] = useState(false);
  const [d, setD] = useState<any>(null);
  const [l, setL] = useState(false);
  const [e, setE] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>("Dashboard");
  const [showSR, setShowSR] = useState(true);
  const [showFib, setShowFib] = useState(true);
  const [showPivot, setShowPivot] = useState(true);
  const boxRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    fetch("/api/price-action/symbols", { cache: "no-store", credentials: "include" })
      .then((r) => (r.ok ? r.json() : { symbols: [] }))
      .then((j) => setOptions((j.symbols ?? []) as Sym[]))
      .catch(() => setOptions([]));
  }, []);

  const filtered = query.trim()
    ? options.filter((s) => s.symbol.includes(query.toUpperCase())).slice(0, 40)
    : options.slice(0, 40);

  useEffect(() => {
    let a = true;
    setL(true);
    setE(null);
    (async () => {
      try {
        const r = await fetch(`/api/price-action/zones?symbol=${sym}&tf=${tf}`, { cache: "no-store", credentials: "include" });
        const j = await r.json();
        if (!a) return;
        if (!r.ok || j.s !== "ok") throw new Error(j.error || "No data");
        setD(j);
      } catch (x) {
        if (!a) return;
        setE((x as Error).message);
        setD(null);
      } finally {
        if (a) setL(false);
      }
    })();
    return () => { a = false; };
  }, [tf, sym]);

  const fmt = (v: any) => (v == null ? "—" : typeof v === "number" ? v.toFixed(2) : String(v));

  const fibLevels = (() => {
    if (!d || d.periodHigh == null || d.periodLow == null) return [];
    const hi = d.periodHigh, lo = d.periodLow, range = hi - lo;
    return [0, 23.6, 38.2, 50, 61.8, 78.6, 100].map((p) => ({ pct: p, level: +(lo + (range * p) / 100).toFixed(2) }));
  })();

  const pivots = (() => {
    if (!d || !d.lastBar) return [];
    const b = d.lastBar;
    const pp = (b.high + b.low + b.close) / 3;
    return [
      { name: "R3", value: +(b.high + 2 * (pp - b.low)).toFixed(2) },
      { name: "R2", value: +(pp + (b.high - b.low)).toFixed(2) },
      { name: "R1", value: +(2 * pp - b.low).toFixed(2) },
      { name: "PP", value: +pp.toFixed(2) },
      { name: "S1", value: +(2 * pp - b.high).toFixed(2) },
      { name: "S2", value: +(pp - (b.high - b.low)).toFixed(2) },
      { name: "S3", value: +(b.low - 2 * (b.high - pp)).toFixed(2) },
    ];
  })();

  const pick = (s: string) => { setSym(s); setQuery(""); setOpen(false); };

  const toggle = (label: string, state: boolean, set: (v: boolean) => void, color: string) => (
    <button
      onClick={() => set(!state)}
      className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-[11px] font-semibold transition ${state ? "border-transparent text-white shadow-sm" : "border-border bg-surface text-muted hover:text-foreground"}`}
      style={state ? { background: color } : undefined}
    >
      <span className={`h-2 w-2 rounded-full ${state ? "bg-white/90" : "bg-muted/40"}`} />
      {label}
    </button>
  );

  return (
    <div className="mx-auto max-w-[1200px] px-3 py-4">
      <div className="mb-4 rounded-2xl border border-border/60 bg-gradient-to-br from-surface to-surface-2 p-4 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-[20px] font-bold tracking-tight text-foreground">Zones</h1>
            <p className="text-[12px] text-muted">Price Action · Support / Resistance</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative" ref={boxRef}>
              <input
                value={query || sym}
                onChange={(e) => { setQuery(e.target.value); setOpen(true); }}
                onFocus={() => setOpen(true)}
                onBlur={() => setTimeout(() => setOpen(false), 150)}
                placeholder="Search stock..."
                className="h-9 w-44 rounded-xl border border-border bg-background px-3 text-xs shadow-inner focus:border-primary focus:outline-none"
              />
              {open && (
                <div className="absolute z-20 mt-1 max-h-64 w-60 overflow-auto rounded-xl border border-border bg-surface shadow-xl">
                  {filtered.length === 0 ? (
                    <p className="px-3 py-2 text-xs text-muted">No stock found</p>
                  ) : (
                    filtered.map((s) => (
                      <button
                        key={s.symbol}
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => pick(s.symbol)}
                        className={`flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-xs transition hover:bg-surface-2 ${s.symbol === sym ? "bg-surface-2" : ""}`}
                      >
                        <span className="font-bold text-foreground">{s.symbol}</span>
                        <span className="truncate text-[10px] text-muted">{s.name}</span>
                      </button>
                    ))
                  )}
                </div>
              )}
            </div>
            <div className="flex items-center gap-1 rounded-xl border border-border bg-surface p-0.5 shadow-sm">
              {TF.map((t) => (
                <button key={t} onClick={() => setTf(t)} className={`rounded-lg px-3 py-1.5 text-[11px] font-semibold transition ${tf === t ? "bg-primary text-white shadow-sm" : "text-muted hover:text-foreground"}`}>{t}</button>
              ))}
            </div>
          </div>
        </div>
      </div>

      <PriceActionTabs active={tab} onChange={setTab} />

      {tab === "Dashboard" && (
        <>
          <div className="mb-4 overflow-hidden rounded-2xl border border-border/60 bg-surface shadow-sm">
            <div className="border-b border-border/60 px-3 py-2 text-[11px] font-semibold text-muted">Chart</div>
            <div className="p-2">
              <PriceActionChart symbol={sym} tf={tf} height={320} system="zones" showFib={showFib} showPivot={showPivot} />
            </div>
          </div>

          {l && <div className="py-6 text-center text-[12px] text-muted">Loading…</div>}
          {e && <div className="rounded-xl border border-down/40 bg-down-bg px-4 py-3 text-center text-[12px] text-down">{e}</div>}

          {!l && !e && d && (
            <>
              <div className="mb-4 flex flex-wrap gap-2">
                {toggle("Support / Resistance", showSR, setShowSR, "#13A981")}
                {toggle("Fibonacci", showFib, setShowFib, "#8B5CF6")}
                {toggle("Pivot Points", showPivot, setShowPivot, "#F59E0B")}
              </div>

              <div className="mb-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
                {[
                  { label: "ATR", value: fmt(d.atr) },
                  { label: "Zone Width", value: fmt(d.zoneWidth) },
                  { label: "Last Close", value: fmt(d.lastClose) },
                  { label: "Bars", value: d.bars },
                ].map((m) => (
                  <div key={m.label} className="rounded-xl border border-border/60 bg-surface px-3 py-2.5 shadow-sm">
                    <div className="text-[9px] font-bold uppercase tracking-wider text-muted">{m.label}</div>
                    <div className="mt-0.5 text-[14px] font-bold tabular-nums text-foreground">{m.value}</div>
                  </div>
                ))}
              </div>

              <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
                {showSR && (
                  <div className="rounded-2xl border border-border/60 bg-surface p-4 shadow-sm">
                    <div className="mb-3 flex items-center justify-between">
                      <div className="text-[12px] font-bold text-foreground">Support / Resistance</div>
                      <span className="rounded-full bg-up/10 px-2 py-0.5 text-[9px] font-bold text-up">Zones</span>
                    </div>
                    <div className="mb-3">
                      <div className="mb-1 text-[10px] font-bold uppercase tracking-wider text-up">Supports</div>
                      {(d.supports || []).map((s: any, i: number) => (
                        <div key={i} className="flex items-center justify-between rounded-lg px-2 py-1.5 text-xs odd:bg-surface-2">
                          <span className="font-semibold text-up">{s.level}</span>
                          <span className="text-muted">touches {s.touches}</span>
                        </div>
                      ))}
                    </div>
                    <div>
                      <div className="mb-1 text-[10px] font-bold uppercase tracking-wider text-down">Resistances</div>
                      {(d.resistances || []).map((s: any, i: number) => (
                        <div key={i} className="flex items-center justify-between rounded-lg px-2 py-1.5 text-xs odd:bg-surface-2">
                          <span className="font-semibold text-down">{s.level}</span>
                          <span className="text-muted">touches {s.touches}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {showFib && (
                  <div className="rounded-2xl border border-border/60 bg-surface p-4 shadow-sm">
                    <div className="mb-3 flex items-center justify-between">
                      <div className="text-[12px] font-bold text-foreground">Fibonacci Levels</div>
                      <span className="rounded-full bg-primary/10 px-2 py-0.5 text-[9px] font-bold text-primary">Levels</span>
                    </div>
                    <div className="mb-2 text-[10px] text-muted">High {fmt(d.periodHigh)} · Low {fmt(d.periodLow)}</div>
                    {fibLevels.map((f, i) => (
                      <div key={i} className="flex items-center justify-between rounded-lg px-2 py-1.5 text-xs odd:bg-surface-2">
                        <span className="text-muted">{f.pct}%</span>
                        <span className="font-semibold tabular-nums text-foreground">{f.level}</span>
                      </div>
                    ))}
                  </div>
                )}

                {showPivot && (
                  <div className="rounded-2xl border border-border/60 bg-surface p-4 shadow-sm">
                    <div className="mb-3 flex items-center justify-between">
                      <div className="text-[12px] font-bold text-foreground">Pivot Points</div>
                      <span className="rounded-full bg-amber-500/10 px-2 py-0.5 text-[9px] font-bold text-amber-600">Pivots</span>
                    </div>
                    <div className="mb-2 text-[10px] text-muted">From last bar H/L/C</div>
                    {pivots.map((p, i) => (
                      <div key={i} className="flex items-center justify-between rounded-lg px-2 py-1.5 text-xs odd:bg-surface-2">
                        <span className="font-semibold text-foreground">{p.name}</span>
                        <span className="tabular-nums text-muted">{p.value}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </>
          )}
        </>
      )}
      {tab === "Chart" && <div className="mb-3 overflow-hidden rounded-2xl border border-border/60 bg-surface shadow-sm"><div className="p-2"><PriceActionChart symbol={sym} tf={tf} height={420} system="zones" showFib={showFib} showPivot={showPivot} /></div></div>}
      {tab === "Scanner" && <PriceActionScanner system="zones" tf={tf} />}
      {tab === "Signals" && <div className="py-4 text-[12px] text-muted">Zone signals — see Scanner tab.</div>}
    </div>
  );
}