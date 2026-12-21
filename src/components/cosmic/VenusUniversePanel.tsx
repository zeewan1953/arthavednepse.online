"use client";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";

type Sent = { symbol: string; sector: string; date: string; entry: number; ltp: number; stop: number; target1: number; target2: number; distancePct: number };
type Sell = { symbol: string; sector: string; date: string; close: number; ltp: number };
type Tracking = { id: string; symbol: string; entry: number; ltp: number; stop: number; target1: number; target2: number; qty: number; opened: string; pnlPct: number; rMultiple: number };
type Closed = { id: string; symbol: string; entry: number; exitPrice: number | null; qty: number; reason: string | null; closed: string | null };
type Resp = { asOf: string | null; universe: number; sent: Sent[]; sell: Sell[]; tracking: Tracking[]; closed: Closed[]; note?: string };

const CACHE_KEY = "venus_universe_panel_v1";
const n = (v: number) => v.toLocaleString("en-US", { maximumFractionDigits: 2 });
const panel = "rounded-2xl border border-white/10 bg-slate-950/70 p-3 text-slate-100";

function readCache(): Resp | null {
  try {
    const raw = window.localStorage.getItem(CACHE_KEY);
    return raw ? (JSON.parse(raw) as Resp) : null;
  } catch { return null; }
}
function writeCache(d: Resp) {
  try { window.localStorage.setItem(CACHE_KEY, JSON.stringify(d)); } catch {}
}

export default function VenusUniversePanel() {
  const [data, setData] = useState<Resp | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState(false);
  const dataRef = useRef<Resp | null>(null);
  useEffect(() => { dataRef.current = data; }, [data]);

  // Show cached scan immediately so a refresh never blanks the panel.
  useEffect(() => {
    const cached = readCache();
    if (cached) { setData(cached); dataRef.current = cached; }
  }, []);

  const applyData = useCallback((d: Resp) => {
    const prev = dataRef.current;
    const prevSent = new Set(prev?.sent.map((s) => s.symbol) ?? []);
    const hasNewStock = !prev || d.sent.some((s) => !prevSent.has(s.symbol)) || d.sent.length !== (prev?.sent.length ?? 0);
    let next: Resp;
    if (!prev || hasNewStock) {
      next = d;
    } else {
      // Keep the scanned stock list stable; refresh only tracking/closed/asOf.
      next = { ...prev, tracking: d.tracking, closed: d.closed, asOf: d.asOf, universe: d.universe };
    }
    setData(next);
    dataRef.current = next;
    writeCache(next);
  }, []);

  const load = useCallback(async () => {
    try {
      const r = await fetch("/api/venus/universe", { cache: "no-store" });
      if (!r.ok) throw new Error();
      const d = (await r.json()) as Resp;
      applyData(d);
      setError(false);
    } catch { setError(true); }
  }, [applyData]);

  const runAuto = useCallback(async () => {
    setBusy(true); setMessage("");
    try {
      const r = await fetch("/api/venus/universe", { method: "POST" });
      const d = (await r.json()) as { ok?: boolean; filled?: number; paper?: unknown[]; error?: string };
      if (!r.ok) throw new Error(d?.error ?? "scan failed");
      setMessage(`Auto-fill checked ${d.paper?.length ?? 0} paper rows · ${d.filled ?? 0} new position(s).`);
      await load();
    } catch (e) { setMessage((e as Error)?.message ?? "scan failed"); }
    finally { setBusy(false); }
  }, [load]);

  useEffect(() => { void runAuto(); const t = setInterval(() => { if (document.visibilityState === "visible") void runAuto(); }, 300000); return () => clearInterval(t); }, [runAuto]);

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="text-[10px] font-bold tracking-widest text-violet-300">VENUS · ALL NEPSE STOCKS</p>
          <h2 className="text-lg font-bold text-slate-100">Venus engine</h2>
          {data && <p className="text-xs text-slate-400">{data.universe} signals · session {data.asOf ?? "—"} · long only</p>}
        </div>
        <button onClick={() => void runAuto()} disabled={busy} className="rounded-lg border border-white/15 bg-white/5 px-3 py-2 text-xs text-slate-100 disabled:opacity-50">
          {busy ? "Scanning…" : "Scan + auto-fill"}
        </button>
      </div>
      {message && <p className="text-xs text-violet-300">{message}</p>}
      {error && <p className="text-xs text-amber-300">Scan data is unavailable.</p>}
      {!data && !error && <p className="text-xs text-slate-400">Scanning the full market…</p>}
      {data && (
        <div className="grid gap-3 lg:grid-cols-3">
          <section className={panel}>
            <h3 className="mb-2 text-sm font-bold">Buy signal sent <span className="text-slate-400">({data.sent.length})</span></h3>
            <div className="max-h-72 space-y-1.5 overflow-y-auto pr-1">
              {data.sent.length === 0 && <p className="text-xs text-slate-500">No Venus signal in the latest session.</p>}
              {data.sent.map((s) => (
                <div key={s.symbol + s.date} className="rounded-lg border border-white/10 bg-white/[0.03] p-2 text-xs">
                  <div className="flex justify-between"><Link href={"/stock/"+encodeURIComponent(s.symbol)} className="font-bold text-violet-300 underline">{s.symbol}</Link><span className="text-violet-300">BUY</span></div>
                  <div className="text-[10px] text-slate-300">Entry {n(s.entry)} · LTP {n(s.ltp)} ({s.distancePct >= 0 ? "+" : ""}{s.distancePct.toFixed(2)}%)</div>
                  <div className="text-[10px] text-slate-400">SL {n(s.stop)} · T1 {n(s.target1)} · T2 {n(s.target2)}</div>
                </div>
              ))}
            </div>
          </section>
          <section className={panel}>
            <h3 className="mb-2 text-sm font-bold">Sell signal <span className="text-slate-400">({data.sell.length})</span></h3>
            <div className="max-h-72 space-y-1.5 overflow-y-auto pr-1">
              {data.sell.length === 0 && <p className="text-xs text-slate-500">No Venus sell signal in the latest session.</p>}
              {data.sell.map((s) => (
                <div key={s.symbol + s.date} className="rounded-lg border border-white/10 bg-white/[0.03] p-2 text-xs">
                  <div className="flex justify-between"><Link href={"/stock/"+encodeURIComponent(s.symbol)} className="font-bold text-rose-300 underline">{s.symbol}</Link><span className="text-rose-300">SELL</span></div>
                  <div className="text-[10px] text-slate-300">Close {n(s.close)} · LTP {n(s.ltp)}</div>
                </div>
              ))}
            </div>
          </section>
          <section className={panel}>
            <h3 className="mb-2 text-sm font-bold">Tracking <span className="text-slate-400">({data.tracking.length})</span></h3>
            <div className="max-h-72 space-y-1.5 overflow-y-auto pr-1">
              {data.tracking.length === 0 && <p className="text-xs text-slate-500">No open paper position.</p>}
              {data.tracking.map((t) => (
                <div key={t.id} className="rounded-lg border border-white/10 bg-white/[0.03] p-2 text-xs">
                  <div className="flex justify-between">
                    <Link href={"/stock/"+encodeURIComponent(t.symbol)} className="font-bold text-violet-300 underline">{t.symbol}</Link>
                    <span className={t.pnlPct >= 0 ? "text-emerald-300" : "text-rose-300"}>{t.pnlPct >= 0 ? "+" : ""}{t.pnlPct.toFixed(2)}%</span>
                  </div>
                  <div className="text-[10px] text-slate-300">Entry {n(t.entry)} · LTP {n(t.ltp)} · Qty {t.qty} · {t.rMultiple.toFixed(2)}R</div>
                  <div className="text-[10px] text-slate-400">SL {n(t.stop)} · T1 {n(t.target1)} · T2 {n(t.target2)}</div>
                </div>
              ))}
            </div>
          </section>
        </div>
      )}
      {data && data.closed.length > 0 && (
        <section className={panel}>
          <h3 className="mb-2 text-sm font-bold">Recently closed paper trades</h3>
          <div className="space-y-1 text-xs">
            {data.closed.map((c) => (
              <div key={c.id} className="flex justify-between rounded-lg border border-white/10 bg-white/[0.03] p-2">
                <Link href={"/stock/"+encodeURIComponent(c.symbol)} className="font-bold text-violet-300 underline">{c.symbol}</Link>
                <span className="text-slate-300">{c.reason ?? "CLOSED"} · entry {n(c.entry)} · exit {c.exitPrice == null ? "—" : n(c.exitPrice)} · qty {c.qty}</span>
              </div>
            ))}
          </div>
        </section>
      )}
      <p className="text-[10px] text-slate-400">Long only. NEPSE has no short selling. A signal more than 3% above LTP is not filled. Paper trades use virtual money only.</p>
    </div>
  );
}
