"use client";
import { useState, useMemo, useRef } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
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

type Row = {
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
  compact: isCompact,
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
  const [expanded, setExpanded] = useState(false);
  const [sortKey, setSortKey] = useState<keyof Row>("symbol");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("asc");
  const [filter, setFilter] = useState<"ALL" | "EQ" | "MF" | "DB">("ALL");
  const [statusFilter, setStatusFilter] = useState<"ALL" | "live" | "stored">("ALL");
  const [search, setSearch] = useState("");

  const setSorting = (k: typeof sortKey) => {
    if (k === sortKey) setSortDir((d) => (d === "asc" ? "desc" : "asc"));
    else {
      setSortKey(k);
      setSortDir(["symbol", "kind", "name", "status"].includes(k) ? "asc" : "desc");
    }
  };

  // Rule: only rows WITH a value are shown. A symbol with no price,
  // no stored bar and no live trade is hidden (counted in the header).
  // The API already excludes it; this guard also covers the live fallback.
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
    return { live, stored, hidden: apiHidden, universe: apiUniverse || baseRows.length + apiHidden };
  }, [baseRows, apiHidden, apiUniverse]);

  const rows = useMemo(() => {
    const list = baseRows.filter((r) => {
      if (filter === "EQ" && r.kind !== "stock") return false;
      if (filter === "MF" && r.kind !== "mutual_fund") return false;
      if (filter === "DB" && r.kind !== "debenture") return false;
      if (statusFilter === "live" && r.status !== "live") return false;
      if (statusFilter === "stored" && r.status === "live") return false;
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
  }, [baseRows, filter, statusFilter, search, sortKey, sortDir]);

  const [visibleCount, setVisibleCount] = useState(0);
  const PAGE_STEP = isCompact ? 25 : 50;
  const displayed = expanded
    ? rows.slice(0, Math.max(PAGE_STEP, visibleCount))
    : rows.slice(0, isCompact ? 5 : 25);
  const ROW_H = 41;
  const scrollRef = useRef<HTMLDivElement>(null);
  const rowVirtualizer = useVirtualizer({
    count: displayed.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => ROW_H,
    overscan: 10,
  });
  const sortHeader = (key: keyof Row, label: string, className: string) => (
    <th key={key} className={className} aria-sort={sortKey === key ? sortDir === "asc" ? "ascending" : "descending" : "none"}>
      <button type="button" onClick={() => setSorting(key)} className="font-bold hover:text-foreground focus-visible:outline focus-visible:outline-2">
        {label} <span aria-hidden="true">{sortKey === key ? sortDir === "asc" ? "▲" : "▼" : "↕"}</span>
      </button>
    </th>
  );

  const virtualItems = rowVirtualizer.getVirtualItems();
  const topSpacer = virtualItems[0] ? virtualItems[0].start : 0;
  const bottomSpacer = virtualItems.length ? rowVirtualizer.getTotalSize() - virtualItems[virtualItems.length-1].end : 0;
  const upCount = rows.filter((r) => (r.changePct ?? 0) > 0).length;
  const downCount = rows.filter((r) => (r.changePct ?? 0) < 0).length;

  return (
    <section
      className={
        noOuterBorder ? "" : "rounded-xl border border-border bg-surface shadow-sm overflow-hidden"
      }
    >
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-3 py-2">
        <div className="flex items-center gap-2">
          <h2 className="text-sm font-bold text-foreground">Live Market</h2>
          <span className="text-[10px] text-muted font-medium">
            {!mounted ? "..." : (allData == null && liveData == null) ? "Loading..." : `${rows.length} shown / ${stats.universe} listed`}
          </span>
          {mounted && stats.universe > 0 && (
            <span className="hidden items-center gap-1.5 text-[10px] font-semibold">
              <span className="inline-flex items-center gap-1 rounded-full bg-up-bg px-2 py-0.5 text-up">
                <span className="h-1.5 w-1.5 rounded-full bg-up" /> {stats.live} live today
              </span>
              <span className="inline-flex items-center gap-1 rounded-full bg-surface-2 px-2 py-0.5 text-muted">
                {stats.stored} last close
              </span>
              {stats.hidden > 0 && (
                <span className="inline-flex items-center gap-1 rounded-full bg-surface-2 px-2 py-0.5 text-muted" title="Listed symbols with no price value yet. They appear automatically when a value arrives.">
                  {stats.hidden} hidden (no value)
                </span>
              )}
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <div className="flex items-center gap-0.5 rounded-lg bg-surface-2 p-0.5 text-[11px] font-semibold">
            {(["ALL", "EQ", "MF", "DB"] as const).map((t) => (
              <button
                key={t}
                onClick={() => setFilter(t)}
                className={`rounded px-2 py-1 transition ${
                  filter === t ? "bg-primary text-white shadow-sm" : "text-muted hover:text-foreground"
                }`}
              >
                {t}
              </button>
            ))}
          </div>

          <div className="hidden items-center gap-0.5 rounded-lg bg-surface-2 p-0.5 text-[11px] font-semibold">
            {(
              [
                ["ALL", "All"],
                ["live", "Live"],
                ["stored", "Last close"],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                onClick={() => setStatusFilter(key)}
                className={`rounded px-2 py-1 transition ${
                  statusFilter === key
                    ? "bg-primary text-white shadow-sm"
                    : "text-muted hover:text-foreground"
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search symbol..."
            className="w-28 rounded-lg border border-border bg-surface px-2.5 py-1.5 text-[11px] outline-none focus:border-primary focus:ring-1 focus:ring-primary/30"
          />
          <button
            onClick={() => { setExpanded(!expanded); setVisibleCount(0); }}
            className="rounded-lg bg-surface-2 px-3 py-1.5 text-[11px] font-bold text-primary hover:bg-surface-2/80 whitespace-nowrap border border-border/50"
          >
            {expanded ? "▲ Less" : mounted ? `▼ All (${rows.length})` : "All"}
          </button>
        </div>
      </div>

      {/* Summary strip */}
      {mounted && stats.universe > 0 && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-b border-border/60 bg-surface-2/50 px-3 py-2 text-[11px]">
          <span className="text-muted">
            Showing <b className="text-foreground tabular-nums">{baseRows.length}</b>
          </span>
          <span className="text-muted">
            Hidden (no value) <b className="tabular-nums text-foreground">{stats.hidden}</b>
            {hiddenByKind &&
              ` — stock ${hiddenByKind.stock ?? 0} · MF ${hiddenByKind.mutual_fund ?? 0} · debenture ${hiddenByKind.debenture ?? 0}`}
          </span>
          <span className="text-muted">
            Listed total <b className="text-foreground tabular-nums">{stats.universe}</b>
          </span>
          <span className="text-muted">
            <span className="text-up font-bold">●</span> Live today{" "}
            <b className="text-foreground tabular-nums">{liveCount ?? stats.live}</b>
          </span>
          <span className="text-muted">
            Last close <b className="text-foreground tabular-nums">{stats.stored}</b>
          </span>
          <span className="text-muted">
            Advancing <b className="text-up tabular-nums">{upCount}</b> · Declining{" "}
            <b className="text-down tabular-nums">{downCount}</b>
          </span>
          <span className="ml-auto hidden text-[10px] text-muted">
            No-value rows are hidden. A row appears as soon as a real value arrives.
          </span>
        </div>
      )}

      {/* Table — virtualized: only on-screen rows render, spacer rows keep scroll height */}
      <div ref={scrollRef} className="overflow-x-auto overflow-y-auto max-h-[560px]">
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
            {mounted && topSpacer > 0 && (
              <tr aria-hidden="true"><td colSpan={11} className="p-0 border-0" style={{ height: topSpacer }} /></tr>
            )}
            {mounted && virtualItems.map((vi) => {
              const r = displayed[vi.index];
              if (!r) return null;
              const chg = r.changePct;
              const isLive = r.status === "live";
              const priceText = r.ltp != null ? npr(r.ltp) : "—";
              return (
                <tr key={r.symbol} style={{ height: ROW_H }} className="border-t border-border/40 transition hover:bg-surface-2/70">
                  <td className="px-2 py-2"><Link href={`/stock/${encodeURIComponent(r.symbol)}`} className="font-bold text-foreground hover:underline hover:text-primary text-[11px]">{r.symbol}</Link></td>
                  <td className="hidden px-3 py-2"><span className="rounded bg-surface-2 px-1.5 py-0.5 text-[10px] font-bold uppercase text-muted">{KIND_LABEL[r.kind] ?? r.kind}</span></td>
                  <td className="hidden max-w-[220px] truncate px-3 py-2 text-foreground text-[11px]">{r.name}</td>
                  <td className="px-2 py-2 text-right font-semibold tabular-nums text-foreground text-[11px]">{priceText}</td>
                  <td className={`px-2 sm:px-3 py-2 text-right font-black tabular-nums text-[11px] sm:text-sm ${chg == null || chg === 0 ? "text-muted" : chg > 0 ? "text-up" : "text-down"}`}>{chg == null ? "—" : pct(chg)}</td>
                  <td className="hidden px-3 py-2 text-right">{isLive ? (<span className="inline-flex items-center gap-1 rounded-full bg-up-bg px-2 py-0.5 text-[10px] font-bold text-up"><span className="h-1.5 w-1.5 rounded-full bg-up" /> Live</span>) : r.status === "stored" ? (<span className="inline-flex rounded-full bg-surface-2 px-2 py-0.5 text-[10px] font-semibold text-muted" title={r.closeDate ? `Last close ${r.closeDate}` : undefined}>Last close{r.closeDate ? ` · ${r.closeDate}` : ""}</span>) : (<span className="inline-flex rounded-full bg-surface-2 px-2 py-0.5 text-[10px] font-semibold text-muted">Listed</span>)}</td>
                  <td className="hidden px-3 py-2 text-right tabular-nums text-muted text-[11px]">{r.open != null && r.open > 0 ? npr(r.open) : "—"}</td>
                  <td className="hidden px-3 py-2 text-right tabular-nums text-muted text-[11px]">{r.high != null && r.high > 0 ? npr(r.high) : "—"}</td>
                  <td className="hidden px-3 py-2 text-right tabular-nums text-muted text-[11px]">{r.low != null && r.low > 0 ? npr(r.low) : "—"}</td>
                  <td className="px-2 py-2 text-right tabular-nums text-muted text-[11px]">{r.volume != null ? num(r.volume) : "—"}</td>
                  <td className="hidden px-3 py-2 text-right tabular-nums text-muted text-[11px]">{r.turnover != null ? compact(r.turnover) : "—"}</td>
                </tr>
              );
            })}
            {mounted && bottomSpacer > 0 && (
              <tr aria-hidden="true"><td colSpan={11} className="p-0 border-0" style={{ height: bottomSpacer }} /></tr>
            )}
            {mounted && displayed.length === 0 && allData == null && liveData == null && (
              <tr><td colSpan={11} className="px-4 py-10 text-center text-sm text-muted">Loading market data...</td></tr>
            )}
            {mounted && displayed.length === 0 && (allData != null || liveData != null) && (
              <tr><td colSpan={11} className="px-4 py-10 text-center text-sm text-muted">No data found</td></tr>
            )}
          </tbody>
        </table>
      </div>

      {/* Progressive reveal: +50 rows per click instead of rendering all
          ~540 rows at once, so the browser stays fast. */}
      {expanded && displayed.length < rows.length && (
        <div className="border-t border-border/60 px-3 py-2.5 flex flex-wrap items-center gap-2">
          <span className="text-[11px] text-muted tabular-nums">
            Showing {displayed.length} of {rows.length}
          </span>
          <button
            onClick={() => setVisibleCount((c) => c + PAGE_STEP)}
            className="rounded-lg bg-surface-2 px-3 py-1.5 text-[11px] font-bold text-primary hover:bg-surface-2/80 whitespace-nowrap border border-border/50"
          >
            Show more (+{PAGE_STEP})
          </button>
        </div>
      )}
    </section>
  );
}
