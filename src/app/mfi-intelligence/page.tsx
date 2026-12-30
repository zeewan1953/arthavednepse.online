"use client";
import { useEffect, useMemo, useState } from "react";
import Link from "next/link";

type Tf = "daily" | "weekly" | "monthly";

type Stock = {
  symbol: string;
  name: string | null;
  mfi: number | null;
  prevMfi: number | null;
  change: number | null;
  zone: "Oversold" | "Neutral" | "Overbought" | null;
  signal: string | null;
  status: string;
};

type Payload = {
  s: string;
  timeframe: Tf;
  asOf: string;
  totalEligible: number;
  scanned: number;
  insufficient: number;
  missing: number;
  stale: number;
  errors: number;
  pending: number;
  stocks: Stock[];
};

const NAVY = "#182438";
const BLUE = "#3478F6";
const GREEN = "#16A477";
const RED = "#E45B65";
const AMBER = "#E5A52B";
const MUTED = "#8491A5";
const BORDER = "#E9EDF4";
const CARD = "#FFFFFF";
const BG = "#F5F7FB";
const SOFT = "#F3F7FC";

const ZONE_COLOR: Record<string, string> = {
  Oversold: GREEN,
  Neutral: NAVY,
  Overbought: RED,
};

const SIGNAL_COLOR: Record<string, string> = {
  Recovering: GREEN,
  Strengthening: GREEN,
  "Crossed Above 20": GREEN,
  "Entered Overbought": RED,
  Weakening: RED,
  Cooling: RED,
  "Crossed Below 80": RED,
  "Entered Oversold": RED,
  Neutral: MUTED,
  Stable: MUTED,
};

export default function MfiIntelligencePage() {
  const [tf, setTf] = useState<Tf>("daily");
  const [data, setData] = useState<Payload | null>(null);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const [zoneFilter, setZoneFilter] = useState<string>("all");
  const [signalFilter, setSignalFilter] = useState<string>("all");
  const [sortKey, setSortKey] = useState<string>("symbol");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("asc");

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setErr(null);
    (async () => {
      try {
        const res = await fetch(`/api/mfi-intelligence?tf=${tf}`, { cache: "no-store" });
        const text = await res.text();
        let j: Payload;
        try { j = JSON.parse(text) as Payload; } catch { throw new Error("Server returned an invalid response. Please try again."); }
        if (!alive) return;
        if (!res.ok) throw new Error((j as any)?.error ?? `HTTP ${res.status}`);
        setData(j);
      } catch (e) {
        if (!alive) return;
        setErr((e as Error)?.message ?? "Failed to load");
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => {
      alive = false;
    };
  }, [tf]);

  const oversold = useMemo(() => data?.stocks.filter((s) => s.zone === "Oversold").length ?? 0, [data]);
  const neutral = useMemo(() => data?.stocks.filter((s) => s.zone === "Neutral").length ?? 0, [data]);
  const overbought = useMemo(() => data?.stocks.filter((s) => s.zone === "Overbought").length ?? 0, [data]);
  const total = data?.stocks.length ?? 0;

  const signals = useMemo(() => {
    const set = new Set<string>();
    (data?.stocks ?? []).forEach((s) => { if (s.signal) set.add(s.signal); });
    return Array.from(set).sort();
  }, [data]);

  const filtered = useMemo(() => {
    if (!data) return [];
    let rows = data.stocks;
    const ql = q.trim().toLowerCase();
    if (ql) {
      rows = rows.filter(
        (s) => s.symbol.toLowerCase().includes(ql) || (s.name ?? "").toLowerCase().includes(ql),
      );
    }
    if (zoneFilter !== "all") {
      rows = rows.filter((s) => s.zone === zoneFilter);
    }
    if (signalFilter !== "all") {
      rows = rows.filter((s) => s.signal === signalFilter);
    }
    const dir = sortDir === "asc" ? 1 : -1;
    rows = [...rows].sort((a, b) => {
      switch (sortKey) {
        case "mfi":
          return ((a.mfi ?? -1) - (b.mfi ?? -1)) * dir;
        case "change":
          return ((a.change ?? 0) - (b.change ?? 0)) * dir;
        case "signal":
          return (a.signal ?? "").localeCompare(b.signal ?? "") * dir;
        case "zone":
          return (a.zone ?? "").localeCompare(b.zone ?? "") * dir;
        default:
          return a.symbol.localeCompare(b.symbol) * dir;
      }
    });
    return rows;
  }, [data, q, zoneFilter, signalFilter, sortKey, sortDir]);

  const buckets = useMemo(() => {
    const b = [0, 0, 0, 0]; // 0-20, 20-50, 50-80, 80-100
    for (const s of data?.stocks ?? []) {
      const m = s.mfi;
      if (m == null) continue;
      if (m < 20) b[0]++;
      else if (m < 50) b[1]++;
      else if (m < 80) b[2]++;
      else b[3]++;
    }
    return b;
  }, [data]);
  const maxBucket = Math.max(...buckets, 1);

  const topOversold = useMemo(() => {
    return (data?.stocks ?? [])
      .filter((s) => s.zone === "Oversold")
      .sort((a, b) => (a.mfi ?? 999) - (b.mfi ?? 999))
      .slice(0, 5);
  }, [data]);

  const topOverbought = useMemo(() => {
    return (data?.stocks ?? [])
      .filter((s) => s.zone === "Overbought")
      .sort((a, b) => (b.mfi ?? -1) - (a.mfi ?? -1))
      .slice(0, 5);
  }, [data]);

  const toggleSort = (k: string) => {
    if (sortKey === k) setSortDir((d) => (d === "asc" ? "desc" : "asc"));
    else {
      setSortKey(k);
      setSortDir("asc");
    }
  };
  const sortArrow = (k: string) => (sortKey === k ? (sortDir === "asc" ? " ↑" : " ↓") : "");

  return (
    <div style={{ background: BG, minHeight: "100vh", padding: "12px 14px", color: NAVY }}>
      <div className="flex items-center justify-between mb-3 flex-wrap gap-2">
        <div>
          <div className="text-[16px] font-bold">MFI Intelligence</div>
          <div className="text-[10px]" style={{ color: MUTED }}>
            NEPSE · Money Flow Index Scanner · {total} stocks
          </div>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <div className="flex items-center gap-1 rounded border p-0.5" style={{ borderColor: BORDER, background: CARD }}>
            {(["daily", "weekly", "monthly"] as Tf[]).map((t) => (
              <button
                key={t}
                onClick={() => setTf(t)}
                disabled={loading}
                className="px-2 py-0.5 rounded text-[10px] font-semibold capitalize disabled:opacity-60"
                style={{ background: tf === t ? BLUE : "transparent", color: tf === t ? "#fff" : MUTED }}
              >
                {t}
              </button>
            ))}
          </div>
          <span className="text-[10px]" style={{ color: MUTED }}>
            {data?.asOf ? `as of ${data.asOf}` : ""}
          </span>
        </div>
      </div>

      {loading && !data && <div className="py-8 text-center text-[12px]" style={{ color: MUTED }}>Loading…</div>}
      {err && <div className="py-4 text-center text-[12px]" style={{ color: RED }}>{err}</div>}

      {data && (
        <>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 mb-3">
            {[
              { label: "Oversold (≤20)", val: oversold, color: GREEN },
              { label: "Neutral", val: neutral, color: NAVY },
              { label: "Overbought (≥80)", val: overbought, color: RED },
              { label: "Scanned", val: `${data.scanned}/${data.totalEligible}`, color: BLUE },
            ].map((k) => (
              <div key={k.label} className="rounded border p-2 text-center" style={{ background: CARD, borderColor: BORDER }}>
                <div className="text-[9px]" style={{ color: MUTED }}>{k.label}</div>
                <div className="text-[15px] font-bold tabular-nums" style={{ color: k.color }}>{k.val}</div>
              </div>
            ))}
          </div>

          <div className="rounded border p-3 mb-3" style={{ background: CARD, borderColor: BORDER }}>
            <div className="text-[11px] font-bold mb-2" style={{ color: NAVY }}>MFI Zone Distribution</div>
            <div className="flex h-3 rounded overflow-hidden" style={{ background: SOFT }}>
              {oversold > 0 && <div style={{ width: `${(oversold / (total || 1)) * 100}%`, background: GREEN }} title={`Oversold ${oversold}`} />}
              {neutral > 0 && <div style={{ width: `${(neutral / (total || 1)) * 100}%`, background: "#94A3B8" }} title={`Neutral ${neutral}`} />}
              {overbought > 0 && <div style={{ width: `${(overbought / (total || 1)) * 100}%`, background: RED }} title={`Overbought ${overbought}`} />}
            </div>
            <div className="flex items-center gap-3 mt-2 text-[9px]" style={{ color: MUTED }}>
              <span className="flex items-center gap-1"><span className="inline-block w-3 h-2 rounded" style={{ background: GREEN }} /> Oversold {oversold}</span>
              <span className="flex items-center gap-1"><span className="inline-block w-3 h-2 rounded" style={{ background: "#94A3B8" }} /> Neutral {neutral}</span>
              <span className="flex items-center gap-1"><span className="inline-block w-3 h-2 rounded" style={{ background: RED }} /> Overbought {overbought}</span>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-3 mb-3">
            <div className="rounded border p-3" style={{ background: CARD, borderColor: BORDER }}>
              <div className="text-[11px] font-bold mb-2" style={{ color: NAVY }}>MFI Distribution</div>
              <div className="flex items-end gap-2 h-24">
                {buckets.map((c, i) => {
                  const labels = ["0-20", "20-50", "50-80", "80-100"];
                  const colors = [GREEN, AMBER, BLUE, RED];
                  return (
                    <div key={i} className="flex-1 flex flex-col items-center justify-end">
                      <div className="text-[9px] font-bold mb-0.5" style={{ color: NAVY }}>{c}</div>
                      <div className="w-full rounded-t" style={{ height: `${(c / maxBucket) * 70}px`, background: colors[i], minHeight: c > 0 ? 2 : 0 }} />
                      <div className="text-[8px] mt-1" style={{ color: MUTED }}>{labels[i]}</div>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="rounded border p-3" style={{ background: CARD, borderColor: BORDER }}>
              <div className="text-[11px] font-bold mb-2" style={{ color: GREEN }}>Top Oversold (potential bounce)</div>
              <div className="space-y-1">
                {topOversold.length === 0 && <div className="text-[10px]" style={{ color: MUTED }}>None</div>}
                {topOversold.map((s) => (
                  <div key={s.symbol} className="flex items-center justify-between text-[10px]">
                    <Link href={`/smart-money/stock/${encodeURIComponent(s.symbol)}`} style={{ color: BLUE }} className="font-semibold hover:underline">
                      {s.symbol}
                    </Link>
                    <span className="tabular-nums font-bold" style={{ color: GREEN }}>{s.mfi != null ? s.mfi.toFixed(2) : "—"}</span>
                    <span style={{ color: SIGNAL_COLOR[s.signal ?? ""] ?? MUTED }}>{s.signal ?? "—"}</span>
                  </div>
                ))}
              </div>
            </div>

            <div className="rounded border p-3" style={{ background: CARD, borderColor: BORDER }}>
              <div className="text-[11px] font-bold mb-2" style={{ color: RED }}>Top Overbought (potential pullback)</div>
              <div className="space-y-1">
                {topOverbought.length === 0 && <div className="text-[10px]" style={{ color: MUTED }}>None</div>}
                {topOverbought.map((s) => (
                  <div key={s.symbol} className="flex items-center justify-between text-[10px]">
                    <Link href={`/smart-money/stock/${encodeURIComponent(s.symbol)}`} style={{ color: BLUE }} className="font-semibold hover:underline">
                      {s.symbol}
                    </Link>
                    <span className="tabular-nums font-bold" style={{ color: RED }}>{s.mfi != null ? s.mfi.toFixed(2) : "—"}</span>
                    <span style={{ color: SIGNAL_COLOR[s.signal ?? ""] ?? MUTED }}>{s.signal ?? "—"}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 mb-2">
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Search symbol or company…"
              className="h-8 w-44 rounded border px-2 text-xs outline-none focus:border-primary"
              style={{ borderColor: BORDER, background: CARD, color: NAVY }}
            />
            <select
              value={zoneFilter}
              onChange={(e) => setZoneFilter(e.target.value)}
              className="h-8 rounded border px-2 text-xs"
              style={{ borderColor: BORDER, background: CARD, color: NAVY }}
            >
              <option value="all">All zones</option>
              <option value="Oversold">Oversold</option>
              <option value="Neutral">Neutral</option>
              <option value="Overbought">Overbought</option>
            </select>
            <select
              value={signalFilter}
              onChange={(e) => setSignalFilter(e.target.value)}
              className="h-8 rounded border px-2 text-xs"
              style={{ borderColor: BORDER, background: CARD, color: NAVY }}
            >
              <option value="all">All signals</option>
              {signals.map((s) => (
                <option key={s} value={s}>{s}</option>
              ))}
            </select>
            <span className="ml-auto text-[10px]" style={{ color: MUTED }}>
              Scanned {data.scanned} / {data.totalEligible} eligible
              {data.asOf ? ` · as of ${data.asOf}` : ""}
            </span>
          </div>

          <div className="mb-2 text-[10px]" style={{ color: MUTED }}>
            Insufficient: {data.insufficient} · Missing: {data.missing} · Stale: {data.stale} · Errors: {data.errors} · Pending: {data.pending} · Status: {data.s}
          </div>

          <div className="rounded border overflow-hidden" style={{ background: CARD, borderColor: BORDER }}>
            <div className="px-3 py-2 text-[11px] font-bold flex items-center justify-between" style={{ color: NAVY, borderBottom: `1px solid ${BORDER}` }}>
              <span>MFI Scanner · {filtered.length} stocks</span>
              <span style={{ color: MUTED, fontWeight: 400 }}>Click symbol for details</span>
            </div>
            <div className="overflow-auto" style={{ maxHeight: 520 }}>
              <table className="w-full text-[10px]">
                <thead>
                  <tr style={{ background: SOFT }}>
                    <th className="cursor-pointer px-2 py-2 text-left font-semibold" style={{ color: MUTED }} onClick={() => toggleSort("symbol")}>
                      Symbol{sortArrow("symbol")}
                    </th>
                    <th className="px-2 py-2 text-left font-semibold" style={{ color: MUTED }}>Company</th>
                    <th className="cursor-pointer px-2 py-2 text-left font-semibold" style={{ color: MUTED }} onClick={() => toggleSort("signal")}>
                      Signal{sortArrow("signal")}
                    </th>
                    <th className="cursor-pointer px-2 py-2 text-right font-semibold" style={{ color: MUTED }} onClick={() => toggleSort("mfi")}>
                      MFI{sortArrow("mfi")}
                    </th>
                    <th className="cursor-pointer px-2 py-2 text-right font-semibold" style={{ color: MUTED }} onClick={() => toggleSort("change")}>
                      Change{sortArrow("change")}
                    </th>
                    <th className="cursor-pointer px-2 py-2 text-left font-semibold" style={{ color: MUTED }} onClick={() => toggleSort("zone")}>
                      Zone{sortArrow("zone")}
                    </th>
                    <th className="px-2 py-2 text-left font-semibold" style={{ color: MUTED }}>Bar</th>
                  </tr>
                </thead>
                <tbody>
                  {filtered.map((s) => {
                    const mfi = s.mfi;
                    const barColor =
                      mfi == null
                        ? MUTED
                        : mfi <= 20
                        ? GREEN
                        : mfi >= 80
                        ? RED
                        : BLUE;
                    return (
                      <tr key={s.symbol} style={{ borderTop: `1px solid ${BORDER}` }} className="hover:bg-blue-50">
                        <td className="px-2 py-1.5 font-semibold">
                          <Link href={`/smart-money/stock/${encodeURIComponent(s.symbol)}`} style={{ color: BLUE }} className="hover:underline">
                            {s.symbol}
                          </Link>
                        </td>
                        <td className="max-w-[150px] truncate px-2 py-1.5" style={{ color: MUTED }}>{s.name ?? "—"}</td>
                        <td className="px-2 py-1.5 font-semibold" style={{ color: SIGNAL_COLOR[s.signal ?? ""] ?? MUTED }}>
                          {s.signal ?? "—"}
                        </td>
                        <td className="px-2 py-1.5 text-right font-bold tabular-nums" style={{ color: NAVY }}>
                          {mfi != null ? mfi.toFixed(2) : "—"}
                        </td>
                        <td
                          className="px-2 py-1.5 text-right tabular-nums"
                          style={{ color: s.change != null ? (s.change > 0 ? GREEN : s.change < 0 ? RED : MUTED) : MUTED }}
                        >
                          {s.change != null ? `${s.change > 0 ? "+" : ""}${s.change.toFixed(2)}` : "—"}
                        </td>
                        <td className="px-2 py-1.5 font-semibold" style={{ color: ZONE_COLOR[s.zone ?? ""] ?? MUTED }}>
                          {s.zone ?? s.status}
                        </td>
                        <td className="px-2 py-1.5">
                          <div className="h-1.5 w-24 overflow-hidden rounded-full" style={{ background: SOFT }}>
                            <div
                              className="h-full rounded-full"
                              style={{
                                width: `${Math.min(100, Math.max(0, mfi ?? 0))}%`,
                                background: barColor,
                              }}
                            />
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                  {filtered.length === 0 && (
                    <tr>
                      <td colSpan={7} className="py-6 text-center text-[11px]" style={{ color: MUTED }}>
                        No stocks match.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}
    </div>
  );
}