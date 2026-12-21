"use client";
import { memo, useCallback, useEffect, useState } from "react";

type Upcoming = { symbol: string; sector: string; ltp: number; low20: number; distancePct: number; atrPct: number };
type Sent = {
  symbol: string; sector: string; date: string; entry: number; ltp: number; stop: number;
  target1: number; target2: number; distancePct: number;
};
type Tracking = {
  id: string; symbol: string; entry: number; ltp: number; stop: number; target1: number; target2: number;
  qty: number; opened: string; pnlPct: number; rMultiple: number;
};
type Closed = { id: string; symbol: string; entry: number; exitPrice: number | null; qty: number; reason: string | null; closed: string | null };
type Resp = { asOf: string; universe: number; sent: Sent[]; tracking: Tracking[]; closed: Closed[]; upcoming: Upcoming[]; note?: string };

const n = (v: number) => v.toLocaleString("en-US", { maximumFractionDigits: 2 });
const panel = "rounded-2xl border border-white/10 bg-slate-950/70 p-3 text-slate-100";

function Section({ title, hint, count, children }: { title: string; hint: string; count: number; children: React.ReactNode }) {
  return (
    <section className={panel}>
      <div className="mb-2 flex items-baseline justify-between gap-2">
        <h3 className="text-sm font-bold">{title} <span className="text-slate-400">({count})</span></h3>
      </div>
      <p className="mb-2 text-[10px] text-slate-400">{hint}</p>
      <div className="max-h-72 space-y-1.5 overflow-y-auto pr-1">{children}</div>
    </section>
  );
}

function MercuryUniversePanel() {
  const [data, setData] = useState<Resp | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState(false);

  const load = useCallback(async () => {
    try {
      const r = await fetch("/api/mercury/universe", { cache: "no-store" });
      if (!r.ok) throw new Error();
      setData(await r.json());
      setError(false);
    } catch {
      setError(true);
    }
  }, []);

  const runAuto = useCallback(async () => {
    setBusy(true);
    setMessage("");
    try {
      const r = await fetch("/api/mercury/universe", { method: "POST" });
      const d = await r.json();
      if (!r.ok) throw new Error(d?.error ?? "scan failed");
      setMessage(`Auto-fill checked ${d.universe} stocks · ${d.filled} new paper position(s).`);
      await load();
    } catch (e) {
      setMessage((e as Error)?.message ?? "scan failed");
    } finally {
      setBusy(false);
    }
  }, [load]);

  useEffect(() => {
    void runAuto();
    const t = setInterval(() => {
      if (document.visibilityState === "visible") void runAuto();
    }, 300000);
    return () => clearInterval(t);
  }, [runAuto]);

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="text-[10px] font-bold tracking-widest text-cyan-300">MERCURY · ALL NEPSE STOCKS</p>
          <h2 className="text-lg font-bold text-slate-100">Sweep radar and automatic paper fills</h2>
          {data && <p className="text-xs text-slate-400">{data.universe} stocks scanned · session {data.asOf} · long only</p>}
        </div>
        <button onClick={() => void runAuto()} disabled={busy}
          className="rounded-lg border border-white/15 bg-white/5 px-3 py-2 text-xs text-slate-100 disabled:opacity-50">
          {busy ? "Scanning…" : "Scan + auto-fill"}
        </button>
      </div>
      {message && <p className="text-xs text-cyan-300">{message}</p>}
      {error && <p className="text-xs text-amber-300">Scan data is unavailable. Retrying on the next refresh.</p>}
      {!data && !error && <p className="text-xs text-slate-400">Scanning the full market…</p>}
      {data && (
        <div className="grid gap-3 lg:grid-cols-3">
          <Section title="Upcoming" hint="Trend up + price within 3% of the 20-day low. A sweep can fire here." count={data.upcoming.length}>
            {data.upcoming.length === 0 && <p className="text-xs text-slate-500">No stock is close to a sweep zone.</p>}
            {data.upcoming.map((u) => (
              <div key={u.symbol} className="rounded-lg border border-white/10 bg-white/[0.03] p-2 text-xs">
                <div className="flex justify-between"><span className="font-bold">{u.symbol}</span><span className="text-slate-400">Rs {n(u.ltp)}</span></div>
                <div className="text-[10px] text-slate-400">20d low {n(u.low20)} · {u.distancePct.toFixed(2)}% above · ATR {u.atrPct.toFixed(2)}%</div>
              </div>
            ))}
          </Section>
          <Section title="Buy signal sent" hint="A sweep closed back inside the range in the last 10 sessions. Price must stay within 3% of LTP to fill." count={data.sent.length}>
            {data.sent.length === 0 && <p className="text-xs text-slate-500">No sweep signal in the last 10 sessions.</p>}
            {data.sent.map((s) => (
              <div key={s.symbol + s.date} className="rounded-lg border border-white/10 bg-white/[0.03] p-2 text-xs">
                <div className="flex justify-between"><span className="font-bold">{s.symbol}</span><span className="text-emerald-300">BUY</span></div>
                <div className="text-[10px] text-slate-300">Entry {n(s.entry)} · LTP {n(s.ltp)} ({s.distancePct >= 0 ? "+" : ""}{s.distancePct.toFixed(2)}%)</div>
                <div className="text-[10px] text-slate-400">SL {n(s.stop)} · T1 {n(s.target1)} · T2 {n(s.target2)} · {s.date}</div>
              </div>
            ))}
          </Section>
          <Section title="Tracking" hint="Open automatic paper longs. Stop and targets move with the trailing rule." count={data.tracking.length}>
            {data.tracking.length === 0 && <p className="text-xs text-slate-500">No open paper position.</p>}
            {data.tracking.map((t) => (
              <div key={t.id} className="rounded-lg border border-white/10 bg-white/[0.03] p-2 text-xs">
                <div className="flex justify-between">
                  <span className="font-bold">{t.symbol}</span>
                  <span className={t.pnlPct >= 0 ? "text-emerald-300" : "text-rose-300"}>{t.pnlPct >= 0 ? "+" : ""}{t.pnlPct.toFixed(2)}%</span>
                </div>
                <div className="text-[10px] text-slate-300">Entry {n(t.entry)} · LTP {n(t.ltp)} · Qty {t.qty} · {t.rMultiple.toFixed(2)}R</div>
                <div className="text-[10px] text-slate-400">SL {n(t.stop)} · T1 {n(t.target1)} · T2 {n(t.target2)}</div>
              </div>
            ))}
          </Section>
        </div>
      )}
      {data && data.closed.length > 0 && (
        <section className={panel}>
          <h3 className="mb-2 text-sm font-bold">Recently closed paper trades</h3>
          <div className="space-y-1 text-xs">
            {data.closed.map((c) => (
              <div key={c.id} className="flex justify-between rounded-lg border border-white/10 bg-white/[0.03] p-2">
                <span className="font-bold">{c.symbol}</span>
                <span className="text-slate-300">{c.reason ?? "CLOSED"} · entry {n(c.entry)} · exit {c.exitPrice == null ? "—" : n(c.exitPrice)} · qty {c.qty} · {c.closed}</span>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}

export default memo(MercuryUniversePanel);
