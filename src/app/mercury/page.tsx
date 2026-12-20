"use client";
import { useEffect, useState, useSyncExternalStore } from "react";

type Row = {
  symbol: string; sector: string; ltp: number | null; changePct: number | null;
  detected: number; total: number; activeSignals: string[]; readiness: number;
  gate: string; status: string;
};

// Column labels: `short` fits a compact / narrow table, `full` is the
// descriptive form. The short form is the default; the toggle next to
// "Re-scan" switches between them and the choice is remembered.
const COLS = [
  { key: "symbol", full: "Symbol", short: "Sym" },
  { key: "sector", full: "Sector", short: "Sec" },
  { key: "ltp", full: "LTP", short: "LTP" },
  { key: "changePct", full: "Change %", short: "Chg%" },
  { key: "detected", full: "Detected", short: "Det" },
  { key: "readiness", full: "Readiness", short: "Ready" },
  { key: "signals", full: "Signals", short: "Sig" },
  { key: "gate", full: "Gate", short: "Gate" },
] as const;

// Short display forms for known values. Full values stay available through
// the title attribute so nothing is lost when the table is compact.
const SIGNAL_SHORT: Record<string, string> = {
  RESISTANCE_BREAKOUT: "RES_BRK",
  SUPPORT_BREAKDOWN: "SUP_BRK",
  HIGH_VOLUME_SPIKE: "VOL_SPK",
  UNUSUAL_VOLUME_EXPANSION: "VOL_EXP",
  PRICE_MOMENTUM: "MOM",
  BREAKOUT_RETEST: "RETEST",
  FAILED_BREAKOUT: "FAIL_BRK",
  LIQUIDITY_SWEEP: "LIQ_SWP",
  CONSOLIDATION_BREAKOUT: "CON_BRK",
};

const GATE_SHORT: Record<string, string> = {
  READY_ALERT: "READY",
  SHADOW_ONLY: "SHADOW",
};

const PREF_KEY = "mercury_scan_cols_short";
const PREF_EVENT = "mercury-scan-cols-change";

function subscribePref(cb: () => void) {
  window.addEventListener("storage", cb);
  window.addEventListener(PREF_EVENT, cb);
  return () => {
    window.removeEventListener("storage", cb);
    window.removeEventListener(PREF_EVENT, cb);
  };
}

function getPrefShort(): boolean {
  try { return localStorage.getItem(PREF_KEY) !== "0"; } catch { return true; }
}

function setPrefShort(short: boolean) {
  try { localStorage.setItem(PREF_KEY, short ? "1" : "0"); } catch {}
  window.dispatchEvent(new Event(PREF_EVENT));
}

export default function MercuryEnginePage() {
  const [rows, setRows] = useState<Row[]>([]);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState<string | null>(null);
  // Server snapshot is the compact table (default); the client reads the
  // remembered choice through useSyncExternalStore so hydration matches.
  const shortCols = useSyncExternalStore(subscribePref, getPrefShort, () => true);
  const toggleShort = () => setPrefShort(!shortCols);

  const load = () => {
    setLoading(true);
    setErr(null);
    fetch("/api/mercury/scan-all")
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error("scan failed"))))
      .then((d) => setRows(d.rows ?? []))
      .catch((e) => setErr(e?.message ?? "error"))
      .finally(() => setLoading(false));
  };

  useEffect(() => { load(); }, []);

  return (
    <div className="mx-auto max-w-6xl space-y-4 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-xl font-bold text-white">MERCURY Engine</h1>
        <div className="flex items-center gap-2">
          <button
            onClick={toggleShort}
            title={shortCols ? "Short labels — click for full labels" : "Full labels — click for short labels"}
            className="rounded bg-white/10 px-3 py-1 text-xs text-white/80 hover:bg-white/15"
          >
            {shortCols ? "Columns: Short" : "Columns: Full"}
          </button>
          <button onClick={load} disabled={loading} className="rounded bg-white/10 px-3 py-1 text-xs text-white/80 disabled:opacity-50">
            {loading ? "Scanning…" : "Re-scan"}
          </button>
        </div>
      </div>
      {err && <div className="text-red-400 text-xs">{err}</div>}
      {loading && rows.length === 0 && <div className="text-white/50 text-xs">Scanning all symbols…</div>}
      <div className="overflow-x-auto rounded-xl border border-white/10">
        <table className="w-full text-xs">
          <thead className="bg-white/5 text-white/70">
            <tr>
              {COLS.map((c) => (
                <th
                  key={c.key}
                  title={c.full}
                  className={`p-2 ${c.key === "symbol" || c.key === "sector" || c.key === "signals" || c.key === "gate" ? "text-left" : "text-right"} ${shortCols ? "whitespace-nowrap" : ""}`}
                >
                  {shortCols ? c.short : c.full}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => {
              const signals = r.activeSignals ?? [];
              const signalShortText = signals.map((s) => SIGNAL_SHORT[s] ?? s).join(", ");
              const signalFullText = signals.join(", ");
              const gateShort = GATE_SHORT[r.gate] ?? r.gate;
              return (
                <tr key={r.symbol} className="border-t border-white/10 hover:bg-white/5">
                  <td className="p-2 font-semibold text-white whitespace-nowrap">{r.symbol}</td>
                  <td className="p-2 text-white/60">
                    {shortCols ? <span title={r.sector} className="block max-w-[7.5rem] truncate">{r.sector}</span> : r.sector}
                  </td>
                  <td className="p-2 text-right text-white/80 tabular-nums whitespace-nowrap">{r.ltp?.toFixed(2) ?? "—"}</td>
                  <td className={`p-2 text-right tabular-nums whitespace-nowrap ${ (r.changePct ?? 0) >= 0 ? "text-emerald-400" : "text-red-400" }`}>{r.changePct ?? "—"}</td>
                  <td className="p-2 text-right text-white/80 tabular-nums whitespace-nowrap">{r.detected}/{r.total}</td>
                  <td className="p-2 text-right text-white/80 tabular-nums whitespace-nowrap">{r.readiness}%</td>
                  <td
                    className={`p-2 text-white/60 ${shortCols ? "max-w-[10rem] truncate" : ""}`}
                    title={signals.length ? signalFullText : "—"}
                  >
                    {signals.length ? (shortCols ? signalShortText : signalFullText) : "—"}
                  </td>
                  <td className="p-2 whitespace-nowrap" title={r.gate}>
                    <span className="text-white/60">{shortCols ? gateShort : r.gate}</span>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {!loading && rows.length === 0 && <div className="text-white/50 text-xs">No data</div>}
    </div>
  );
}
