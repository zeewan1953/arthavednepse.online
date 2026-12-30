"use client";
import { useState, useMemo } from "react";
import Link from "next/link";
import type { LiveMarketData } from "@/lib/types";
import { npr, pct, compact, num } from "@/lib/format";

export type MarketAllRow = {
  symbol: string;
  name: string;
  kind: string;
  status: "live" | "stored" | "listed";
  ltp: number | null;
  closeDate: string | null;
  changePct: number | null;
  volume: number | null;
  turnover: number | null;
  open: number | null;
  high: number | null;
  low: number | null;
};

type Row = MarketAllRow;

function fromLive(r: LiveMarketData): Row {
  return {
    symbol: r.symbol,
    name: r.securityName ?? r.symbol,
    kind: "stock",
    status: "live",
    ltp: r.lastTradedPrice ?? null,
    closeDate: null,
    changePct: r.percentageChange ?? null,
    volume: r.totalTradeQuantity ?? null,
    turnover: r.totalTradeValue ?? null,
    open: r.openPrice ?? null,
    high: r.highPrice ?? null,
    low: r.lowPrice ?? null,
  };
}

const KIND_LABEL: Record<string, string> = {
  stock: "Equity",
  mutual_fund: "Mutual Fund",
  debenture: "Debenture",
};

export default function MarketPanel({
  liveData,
  allData,
  liveCount,
  hiddenCount,
  hiddenByKind,
  universeTotal,
  noOuterBorder,
  mounted,
}: {
  liveData?: LiveMarketData[];
  allData?: MarketAllRow[];
  liveCount?: number;
  hiddenCount?: number;
  hiddenByKind?: Record<string, number>;
  universeTotal?: number;
  noOuterBorder?: boolean;
  mounted?: boolean;
  compact?: boolean;
}) {
  const [sortKey, setSortKey] = useState<keyof Row>("symbol");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("asc");
  const [filter, setFilter] = useState<"ALL" | "EQ" | "MF" | "DB">("ALL");
  const [statusFilter, setStatusFilter] = useState<"ALL" | "live" | "stored">("ALL");
  const [search, setSearch] = useState("");
  const [toneFilter, setToneFilter] = useState<"ALL" | "up" | "down" | "flat">("ALL");

  const setSorting = (k: keyof Row) => {
    if (k === sortKey) setSortDir((d) => (d === "asc" ? "desc" : "asc"));
    else {
      setSortKey(k);
      setSortDir(["symbol", "kind", "name", "status"].includes(k) ? "asc" : "desc");
    }
  };

  const hasValue = (r: Row) => r.ltp != null && r.ltp > 0;

  const baseRows = useMemo<Row[]>(() => {
    if (allData?.length) return allData.filter(hasValue);
    if (liveData?.length) return liveData.map(fromLive).filter(hasValue);
    return [];
  }, [allData, liveData]);

  const apiHidden = hiddenCount ?? 0;
  const apiUniverse = universeTotal ?? 0;

  const stats = useMemo(() => {
    const live = baseRows.filter((r) => r.status === "live").length;
    const stored = baseRows.filter((r) => r.status === "stored").length;
    const up = baseRows.filter((r) => (r.changePct ?? 0) > 0).length;
    const down = baseRows.filter((r) => (r.changePct ?? 0) < 0).length;
    const flat = baseRows.length - up - down;
    return { live, stored, up, down, flat, hidden: apiHidden, universe: apiUniverse || baseRows.length + apiHidden };
  }, [baseRows, apiHidden, apiUniverse]);

  const rows = useMemo(() => {
    const list = baseRows.filter((r) => {
      if (filter === "EQ" && r.kind !== "stock") return false;
      if (filter === "MF" && r.kind !== "mutual_fund") return false;
      if (filter === "DB" && r.kind !== "debenture") return false;
      if (statusFilter === "live" && r.status !== "live") return false;
      if (statusFilter === "stored" && r.status === "live") return false;
      if (toneFilter !== "ALL") {
        const c = r.changePct;
        const t = c == null || c === 0 ? "flat" : c > 0 ? "up" : "down";
        if (t !== toneFilter) return false;
      }
      if (search) {
        const q = search.toLowerCase();
        if (!r.symbol.toLowerCase().includes(q) && !r.name.toLowerCase().includes(q)) return false;
      }
      return true;
    });
    return [...list].sort((a, b) => {
      const av = a[sortKey], bv = b[sortKey];
      if (av == null || bv == null) return av == null && bv == null ? 0 : av == null ? 1 : -1;
      const diff = typeof av === "number" && typeof bv === "number"
        ? av - bv : String(av).localeCompare(String(bv), undefined, { numeric: true });
      return sortDir === "asc" ? diff : -diff;
    });
  }, [baseRows, filter, statusFilter, toneFilter, search, sortKey, sortDir]);

  const sortHeader = (key: keyof Row, label: string, className: string) => (
    <th key={key} className={className} aria-sort={sortKey === key ? (sortDir === "asc" ? "ascending" : "descending") : "none"}>
      <button type="button" onClick={() => setSorting(key)} className="font-bold hover:text-foreground">
        {label} <span aria-hidden="true">{sortKey === key ? (sortDir === "asc" ? "▲" : "▼") : "↕"}</span>
      </button>
    </th>
  );

  return (
    <section className={noOuterBorder ? "" : "overflow-hidden rounded-2xl border border-border bg-surface shadow-sm"}>
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-gradient-to-r from-[#EEF3FF] via-white to-[#F4FBF7] px-3 py-2.5">
        <div className="flex items-center gap-2">
          <h2 className="flex items-center gap-1.5 text-sm font-extrabold text-foreground">
            <span className="inline-block h-2 w-2 animate-pulse rounded-full bg-emerald-500" />
            Live Market
          </h2>
          <span className="text-[10px] font-medium text-muted">
            {!mounted ? "..." : (allData == null && liveData == null) ? "Loading..." : `${rows.length} shown / ${stats.universe} listed`}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <div className="flex items-center gap-0.5 rounded-lg bg-surface-2 p-0.5 text-[11px] font-semibold">
            {(["ALL", "EQ", "MF", "DB"] as const).map((t) => (
              <button key={t} onClick={() => setFilter(t)}
                className={`rounded px-2 py-1 transition ${filter === t ? "bg-primary text-white shadow-sm" : "text-muted hover:text-foreground"}`}>
                {t}
              </button>
            ))}
          </div>

          <div className="hidden items-center gap-0.5 rounded-lg bg-surface-2 p-0.5 text-[11px] font-semibold sm:flex">
            {([["ALL", "All"], ["live", "Live"], ["stored", "Last close"]] as const).map(([key, label]) => (
              <button key={key} onClick={() => setStatusFilter(key)}
                className={`rounded px-2 py-1 transition ${statusFilter === key ? "bg-primary text-white shadow-sm" : "text-muted hover:text-foreground"}`}>
                {label}
              </button>
            ))}
          </div>

          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search symbol..."
            className="w-32 rounded-lg border border-border bg-surface px-2.5 py-1.5 text-[11px] outline-none focus:border-primary focus:ring-1 focus:ring-primary/30"
          />
        </div>
      </div>

      {/* Colorful summary tiles */}
      {mounted && stats.universe > 0 && (
        <div className="grid grid-cols-2 gap-1.5 border-b border-border/60 bg-surface-2/30 px-3 py-2 sm:grid-cols-4">
          <button onClick={() => setToneFilter(toneFilter === "up" ? "ALL" : "up")}
            className={`rounded-lg border px-2 py-1.5 text-left transition ${toneFilter === "up" ? "border-emerald-500 ring-1 ring-emerald-500" : "border-emerald-200"} bg-[#E8F8EF]`}>
            <div className="text-[8px] font-bold uppercase text-emerald-700">Advancing</div>
            <div className="text-[16px] font-extrabold tabular-nums text-emerald-700">{stats.up}</div>
          </button>
          <button onClick={() => setToneFilter(toneFilter === "down" ? "ALL" : "down")}
            className={`rounded-lg border px-2 py-1.5 text-left transition ${toneFilter === "down" ? "border-red-500 ring-1 ring-red-500" : "border-red-200"} bg-[#FDEDEE]`}>
            <div className="text-[8px] font-bold uppercase text-red-700">Declining</div>
            <div className="text-[16px] font-extrabold tabular-nums text-red-700">{stats.down}</div>
          </button>
          <button onClick={() => setToneFilter(toneFilter === "flat" ? "ALL" : "flat")}
            className={`rounded-lg border px-2 py-1.5 text-left transition ${toneFilter === "flat" ? "border-orange-400 ring-1 ring-orange-400" : "border-orange-200"} bg-[#FFF4E5]`}>
            <div className="text-[8px] font-bold uppercase text-orange-700">Unchanged</div>
            <div className="text-[16px] font-extrabold tabular-nums text-orange-700">{stats.flat}</div>
          </button>
          <div className="rounded-lg border border-blue-200 bg-[#EAF2FF] px-2 py-1.5 text-left">
            <div className="text-[8px] font-bold uppercase text-blue-700">Live Today</div>
            <div className="text-[16px] font-extrabold tabular-nums text-blue-700">{liveCount ?? stats.live}</div>
          </div>
        </div>
      )}

      {/* Full table (all rows, whole-row colour by day change) */}
      <div className="overflow-x-auto">
        <table className="w-full text-xs">
          <thead className="sticky top-0 z-10 bg-surface-2 text-[10px] uppercase tracking-wider text-muted">
            <tr>
              {sortHeader("symbol", "Symbol", "px-2 sm:px-3 py-2 text-left")}
              {sortHeader("kind", "Type", "hidden sm:table-cell px-3 py-2 text-left")}
              {sortHeader("name", "Company", "hidden lg:table-cell px-3 py-2 text-left")}
              {sortHeader("ltp", "Price", "px-2 sm:px-3 py-2 text-right")}
              {sortHeader("changePct", "% Chg", "px-2 sm:px-3 py-2 text-right")}
              {sortHeader("status", "Status", "hidden sm:table-cell px-3 py-2 text-right")}
              {sortHeader("open", "Open", "hidden md:table-cell px-3 py-2 text-right")}
              {sortHeader("high", "High", "hidden md:table-cell px-3 py-2 text-right")}
              {sortHeader("low", "Low", "hidden md:table-cell px-3 py-2 text-right")}
              {sortHeader("volume", "Vol", "px-2 sm:px-3 py-2 text-right")}
              {sortHeader("turnover", "Turnover", "hidden sm:table-cell px-3 py-2 text-right")}
            </tr>
          </thead>
          <tbody>
            {!mounted && (
              <tr><td colSpan={11} className="px-4 py-10 text-center text-sm text-muted">Loading market data...</td></tr>
            )}
            {mounted && rows.map((r) => {
              const chg = r.changePct;
              const tone = chg == null || chg === 0 ? "flat" : chg > 0 ? "up" : "down";
              const rowCls =
                tone === "up" ? "bg-[#E8F8EF] hover:bg-[#DCF4E6]"
                : tone === "down" ? "bg-[#FDEDEE] hover:bg-[#FBE0E2]"
                : "bg-[#FFF4E5] hover:bg-[#FFEBD1]";
              const accent = tone === "up" ? "border-l-emerald-500" : tone === "down" ? "border-l-red-500" : "border-l-orange-400";
              const chgCls = tone === "up" ? "text-emerald-700" : tone === "down" ? "text-red-700" : "text-orange-700";
              const isLive = r.status === "live";
              return (
                <tr key={r.symbol} className={`border-t border-white/60 border-l-4 ${accent} ${rowCls} transition-colors`}>
                  <td className="px-2 py-2 sm:px-3">
                    <Link href={`/stock/${encodeURIComponent(r.symbol)}`} className="text-[11px] font-bold text-foreground hover:underline hover:text-primary">{r.symbol}</Link>
                  </td>
                  <td className="hidden px-3 py-2 sm:table-cell">
                    <span className="rounded bg-white/70 px-1.5 py-0.5 text-[10px] font-bold uppercase text-muted">{KIND_LABEL[r.kind] ?? r.kind}</span>
                  </td>
                  <td className="hidden max-w-[220px] truncate px-3 py-2 text-[11px] text-foreground lg:table-cell">{r.name}</td>
                  <td className="px-2 py-2 text-right text-[11px] font-semibold tabular-nums text-foreground sm:px-3">{r.ltp != null ? npr(r.ltp) : "—"}</td>
                  <td className={`px-2 py-2 text-right text-[11px] font-black tabular-nums sm:px-3 sm:text-sm ${chgCls}`}>
                    {chg == null ? "—" : `${chg > 0 ? "▲ " : chg < 0 ? "▼ " : ""}${pct(chg)}`}
                  </td>
                  <td className="hidden px-3 py-2 text-right sm:table-cell">
                    {isLive ? (
                      <span className="inline-flex items-center gap-1 rounded-full bg-white/70 px-2 py-0.5 text-[10px] font-bold text-emerald-700">
                        <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-500" /> Live
                      </span>
                    ) : r.status === "stored" ? (
                      <span className="inline-flex rounded-full bg-white/70 px-2 py-0.5 text-[10px] font-semibold text-muted" title={r.closeDate ? `Last close ${r.closeDate}` : undefined}>
                        Last close{r.closeDate ? ` · ${r.closeDate}` : ""}
                      </span>
                    ) : (
                      <span className="inline-flex rounded-full bg-white/70 px-2 py-0.5 text-[10px] font-semibold text-muted">Listed</span>
                    )}
                  </td>
                  <td className="hidden px-3 py-2 text-right text-[11px] tabular-nums text-muted md:table-cell">{r.open != null && r.open > 0 ? npr(r.open) : "—"}</td>
                  <td className="hidden px-3 py-2 text-right text-[11px] tabular-nums text-muted md:table-cell">{r.high != null && r.high > 0 ? npr(r.high) : "—"}</td>
                  <td className="hidden px-3 py-2 text-right text-[11px] tabular-nums text-muted md:table-cell">{r.low != null && r.low > 0 ? npr(r.low) : "—"}</td>
                  <td className="px-2 py-2 text-right text-[11px] tabular-nums text-muted sm:px-3">{r.volume != null ? num(r.volume) : "—"}</td>
                  <td className="hidden px-3 py-2 text-right text-[11px] tabular-nums text-muted sm:table-cell">{r.turnover != null ? compact(r.turnover) : "—"}</td>
                </tr>
              );
            })}
            {mounted && rows.length === 0 && (
              <tr><td colSpan={11} className="px-4 py-10 text-center text-sm text-muted">{allData == null && liveData == null ? "Loading market data..." : "No data found"}</td></tr>
            )}
          </tbody>
        </table>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/60 px-3 py-2 text-[10px] text-muted">
        <span>Hidden (no value): <b className="text-foreground">{stats.hidden}</b>{hiddenByKind ? ` — stock ${hiddenByKind.stock ?? 0} · MF ${hiddenByKind.mutual_fund ?? 0} · debenture ${hiddenByKind.debenture ?? 0}` : ""}</span>
        <span>Full row colour: <b className="text-emerald-700">green = up</b> · <b className="text-red-700">red = down</b> · <b className="text-orange-700">orange = unchanged</b></span>
      </div>
    </section>
  );
}
