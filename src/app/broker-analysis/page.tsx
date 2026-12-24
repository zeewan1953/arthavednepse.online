"use client";
import { useState, useEffect, useMemo, useCallback, Suspense } from "react";
import { useSearchParams, useRouter } from "next/navigation";
import { BrokerPerformanceSection } from "./broker-performance";
import { StockBrokerFlow } from "./StockBrokerFlow";
import { BrokerStockPanels } from "./BrokerStockPanels";
import { BrokerStockDetail } from "./BrokerStockDetail";
import FloorsheetLiveToday from "@/components/floorsheet/FloorsheetLiveToday";
import ZeroSumFloorsheet from "@/components/broker/ZeroSumFloorsheet";
import BrokerAccumulation from "@/components/broker/BrokerAccumulation";
import { readCache, writeCache } from "@/lib/clientCache";

// ─── Types ──────────────────────────────────────────────────────────────────

type StockWiseItem = {
  symbol: string;
  ltp: number | null;
  changePercent: number | null;
  totalVolume: number;
  totalTurnover: number;
  tradeCount: number;
  avgPrice: number | null;
  brokerBuyQty: number;
  brokerSellQty: number;
  brokerBuyAmt: number;
  brokerSellAmt: number;
  brokerCount: number;
  cmf: number | null;
  mfi: number | null;
  volZ: number | null;
};

type StockWiseResp = {
  date: string;
  from?: string;
  to?: string;
  stocks: StockWiseItem[];
  source: string;
  priceSnapshotNote?: string;
  availableDates?: string[];
};

type BrokerDailyRecord = {
  tradeDate: string;
  purchaseAmt: number;
  sellAmt: number;
  netAmt: number;
  totalAmt: number;
};

type BrokerWiseResp = {
  brokerCode: string;
  brokerName: string;
  daysAvailable: number;
  history: BrokerDailyRecord[];
  totals: {
    buyAmount: number;
    sellAmount: number;
    netAmount: number;
    turnover: number;
  };
  currentStreak: { direction: "buy" | "sell"; length: number } | null;
  rollingNetFlow: number;
  source: "merolagani";
};

type BrokerOption = {
  broker: string;
  name: string;
};

type SortKey = "turnover" | "buy" | "sell" | "cmf" | "mfi" | "volz" | "avg" | "symbol" | "ltp" | "change" | "volume";
type TimeRange = "1D" | "3D" | "1W" | "1M" | "3M";

// ─── Helpers ───────────────────────────────────────────────────────────────

const MDASH = "\u2014";

function npr(n: number | null | undefined, dp = 2): string {
  if (n === null || n === undefined || Number.isNaN(n)) return MDASH;
  return n.toLocaleString("en-IN", { minimumFractionDigits: dp, maximumFractionDigits: dp });
}

function fmtInt(n: number | null | undefined): string {
  if (n === null || n === undefined || Number.isNaN(n)) return MDASH;
  return Math.round(n).toLocaleString("en-IN");
}

function compact(n: number | null | undefined): string {
  if (n === null || n === undefined || Number.isNaN(n)) return MDASH;
  const abs = Math.abs(n);
  if (abs >= 1e7) return `${(n / 1e7).toFixed(2)} Cr`;
  if (abs >= 1e5) return `${(n / 1e5).toFixed(2)} L`;
  return n.toLocaleString("en-IN");
}

function pct(n: number | null | undefined): string {
  if (n === null || n === undefined || Number.isNaN(n)) return MDASH;
  return `${n > 0 ? "+" : ""}${n.toFixed(2)}%`;
}

function cls(n: number | null | undefined): string {
  if (n === null || n === undefined || n === 0) return "text-primary";
  return n > 0 ? "text-up" : "text-down";
}

const RANGE_LABELS: Record<TimeRange, string> = {
  "1D": "1D", "3D": "3D", "1W": "1W", "1M": "1M", "3M": "3M",
};

const SORT_OPTIONS: { key: SortKey; label: string }[] = [
  { key: "symbol", label: "Symbol" },
  { key: "ltp", label: "LTP" },
  { key: "change", label: "Chg%" },
  { key: "volume", label: "Volume" },
  { key: "turnover", label: "Turnover" },
  { key: "buy", label: "Buy Qty" },
  { key: "sell", label: "Sell Qty" },
  { key: "cmf", label: "CMF" },
  { key: "mfi", label: "MFI" },
  { key: "volz", label: "Vol Z" },
  { key: "avg", label: "Avg Price" },
];

// ─── Stock Wise Table ──────────────────────────────────────────────────────

function StockWiseTab({ range }: { range: TimeRange }) {
  const [sort, setSort] = useState<SortKey>("turnover");
  const cacheKey = `ba:stockwise:${range}:${sort}`;
  const [data, setData] = useState<StockWiseResp | null>(() => readCache<StockWiseResp>(cacheKey));
  const [loading, setLoading] = useState(() => !readCache<StockWiseResp>(cacheKey));
  const [query, setQuery] = useState("");
  const [lastFetched, setLastFetched] = useState<number | null>(null);
  const [page, setPage] = useState(0);
  const PAGE_SIZE = 50;

  const fetchWithRange = useCallback(async () => {
    const key = `ba:stockwise:${range}:${sort}`;
    const cached = readCache<StockWiseResp>(key);
    if (cached) setData(cached);
    setLoading(true);
    try {
      const bust = Date.now();
      const res = await fetch(`/api/stock-wise?range=${range}&sort=${sort}&_t=${bust}`, { cache: "no-store" });
      const d: any = await res.json();
      if (d && !d.error && d.stocks && d.stocks.length > 0) {
        const next: StockWiseResp = {
          date: d.date,
          from: d.from,
          to: d.to,
          stocks: d.stocks.map((s: any) => ({
            symbol: s.symbol,
            ltp: s.ltp,
            changePercent: s.changePercent,
            totalVolume: s.totalVolume || 0,
            totalTurnover: s.totalTurnover || 0,
            tradeCount: s.tradeCount || 0,
            avgPrice: s.avgPrice || null,
            brokerBuyQty: s.brokerBuyQty || 0,
            brokerSellQty: s.brokerSellQty || 0,
            brokerBuyAmt: s.brokerBuyAmt || 0,
            brokerSellAmt: s.brokerSellAmt || 0,
            brokerCount: s.brokerCount || 0,
            cmf: s.cmf,
            mfi: s.mfi,
            volZ: s.volumeZScore,
          })),
          source: d.source,
          priceSnapshotNote: d.priceSnapshotNote,
        };
        setData(next);
        writeCache(key, next);
        setLastFetched(Date.now());
      } else if (!cached) {
        setData((prev) => prev ?? {
          date: d?.date || range,
          stocks: [],
          source: d?.source || "database",
        });
      }
    } catch { /* keep old data */ }
    setLoading(false);
  }, [sort, range]);

  useEffect(() => {
    fetchWithRange();
  }, [range, fetchWithRange]);

  const filtered = useMemo(() => {
    if (!data?.stocks) return [];
    if (!query.trim()) return data.stocks;
    const q = query.toLowerCase();
    return data.stocks.filter((s) => s.symbol.toLowerCase().includes(q));
  }, [data, query]);

  // Client-side paging: render only one page of rows at a time so the
  // browser stays fast even with a few hundred stocks in the result.
  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages - 1);
  const visible = filtered.slice(safePage * PAGE_SIZE, (safePage + 1) * PAGE_SIZE);

  if (loading && !data) {
    return (
      <div className="flex items-center justify-center py-16">
        <div className="h-6 w-6 animate-spin rounded-full border-2 border-border border-t-primary" />
        <span className="ml-3 text-sm text-muted">Loading stock data...</span>
      </div>
    );
  }

  if (!data || !data.stocks.length) {
    return (
      <div className="py-12 text-center">
        <div className="text-3xl mb-2">📊</div>
        <div className="text-sm text-muted">No broker data available for this range ({range}).</div>
        <p className="mt-2 text-[10px] text-muted">Broker data is saved daily at 3:10 PM NPT.</p>
      </div>
    );
  }

  return (
    <div>
      {/* Controls */}
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <input
          type="text"
          value={query}
          onChange={(e) => { setQuery(e.target.value); setPage(0); }}
          placeholder="Search symbol..."
          className="h-8 w-full rounded border border-border bg-background px-2 text-[10px] outline-none focus:border-primary sm:h-7 sm:w-36"
        />
        <div className="flex items-center gap-0.5 overflow-x-auto rounded border border-border p-0.5 scrollbar-hide">
          {SORT_OPTIONS.map((o) => (
            <button
              key={o.key}
              onClick={() => setSort(o.key)}
              className={`whitespace-nowrap rounded px-1.5 py-0.5 text-[9px] font-semibold transition ${
                sort === o.key ? "bg-primary text-text-inverse" : "text-muted hover:text-foreground"
              }`}
            >
              {o.label}
            </button>
          ))}
        </div>
        <div className="ml-auto text-[10px] text-muted">
          {data?.from && data?.to ? `${data.from} → ${data.to}` : data?.date ? `Data: ${data.date}` : ""}
          {lastFetched && ` · Updated ${new Date(lastFetched).toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false })}`}
          {" · "}
          {data?.stocks.length ?? 0} stocks
        </div>
      </div>

      {/* Table */}
      <div className="overflow-x-auto">
        <table className="w-full min-w-[900px] border-collapse">
          <thead>
            <tr className="border-b border-border text-[10px] font-semibold uppercase tracking-wider text-muted">
              <th className="sticky left-0 bg-surface px-2 py-2 text-left cursor-pointer hover:text-foreground" onClick={() => setSort("symbol")}>Symbol {sort === "symbol" ? "▲" : ""}</th>
              <th className="px-2 py-2 text-right cursor-pointer hover:text-foreground" onClick={() => setSort("ltp")}>LTP {sort === "ltp" ? "▲" : ""}</th>
              <th className="px-2 py-2 text-right cursor-pointer hover:text-foreground" onClick={() => setSort("change")}>Chg% {sort === "change" ? "▲" : ""}</th>
              <th className="hidden px-2 py-2 text-right cursor-pointer hover:text-foreground sm:table-cell" onClick={() => setSort("volume")}>Volume {sort === "volume" ? "▲" : ""}</th>
              <th className="px-2 py-2 text-right cursor-pointer hover:text-foreground" onClick={() => setSort("turnover")}>Turnover {sort === "turnover" ? "▲" : ""}</th>
              <th className="px-2 py-2 text-right cursor-pointer hover:text-foreground" onClick={() => setSort("buy")}>Buy Qty {sort === "buy" ? "▲" : ""}</th>
              <th className="px-2 py-2 text-right cursor-pointer hover:text-foreground" onClick={() => setSort("sell")}>Sell Qty {sort === "sell" ? "▲" : ""}</th>
              <th className="hidden px-2 py-2 text-right cursor-pointer hover:text-foreground md:table-cell" onClick={() => setSort("avg")}>Avg Price {sort === "avg" ? "▲" : ""}</th>
            </tr>
          </thead>
          <tbody>
            {visible.map((s) => (
              <tr key={s.symbol} className="border-b border-border/50 text-xs hover:bg-surface-2/50 transition-colors">
                <td className="sticky left-0 bg-surface px-2 py-1.5 font-bold text-foreground">{s.symbol}</td>
                <td className={`px-2 py-1.5 text-right tabular-nums ${cls(s.changePercent)}`}>
                  {npr(s.ltp)}
                </td>
                <td className={`px-2 py-1.5 text-right tabular-nums font-semibold ${cls(s.changePercent)}`}>
                  {pct(s.changePercent)}
                </td>
                <td className="hidden px-2 py-1.5 text-right tabular-nums text-foreground sm:table-cell">
                  {s.totalVolume.toLocaleString("en-IN")}
                </td>
                <td className="px-2 py-1.5 text-right tabular-nums text-foreground">
                  {compact(s.totalTurnover)}
                </td>
                <td className="px-2 py-1.5 text-right tabular-nums text-up font-semibold">
                  {fmtInt(s.brokerBuyQty)}
                </td>
                <td className="px-2 py-1.5 text-right tabular-nums text-down font-semibold">
                  {fmtInt(s.brokerSellQty)}
                </td>
                <td className="hidden px-2 py-1.5 text-right tabular-nums text-foreground md:table-cell">
                  {npr(s.avgPrice)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {filtered.length > PAGE_SIZE && (
        <div className="mt-3 flex items-center justify-between text-[11px] text-muted">
          <span className="tabular-nums">
            Page {safePage + 1} of {totalPages} · {filtered.length} stocks
          </span>
          <div className="flex items-center gap-1.5">
            <button
              onClick={() => setPage((p) => Math.max(0, p - 1))}
              disabled={safePage === 0}
              className="rounded border border-border px-2 py-1 font-semibold hover:bg-surface-2 disabled:opacity-40"
            >
              ← Prev
            </button>
            <button
              onClick={() => setPage((p) => Math.min(totalPages - 1, p + 1))}
              disabled={safePage >= totalPages - 1}
              className="rounded border border-border px-2 py-1 font-semibold hover:bg-surface-2 disabled:opacity-40"
            >
              Next →
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

// ─── Bar Chart (Inline SVG) ─────────────────────────────────────────────────

function BrokerBarChart({ history }: { history: BrokerDailyRecord[] }) {
  if (!history.length) return null;

  const maxVal = Math.max(...history.map((h) => Math.max(h.purchaseAmt, h.sellAmt)), 1);
  const W = 600, H = 220, PAD = { top: 20, bottom: 40, left: 55, right: 20 };
  const chartW = W - PAD.left - PAD.right;
  const chartH = H - PAD.top - PAD.bottom;
  const barGap = 4;
  const groupW = chartW / history.length;
  const barW = Math.max((groupW - barGap * 2) / 2, 2);

  const yTicks = 5;
  const yStep = maxVal / yTicks;

  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full max-w-full" style={{ height: "auto", maxHeight: 150 }}>
      {/* Grid lines */}
      {Array.from({ length: yTicks + 1 }).map((_, i) => {
        const y = PAD.top + chartH - (i / yTicks) * chartH;
        const val = (i / yTicks) * maxVal;
        return (
          <g key={i}>
            <line x1={PAD.left} y1={y} x2={W - PAD.right} y2={y} stroke="#e5e7eb" strokeWidth={0.5} />
            <text x={PAD.left - 8} y={y + 3} textAnchor="end" className="fill-muted" fontSize="9">
              {compact(val)}
            </text>
          </g>
        );
      })}

      {/* Bars */}
      {history.map((h, i) => {
        const x = PAD.left + i * groupW + barGap;
        const buyH = (h.purchaseAmt / maxVal) * chartH;
        const sellH = (h.sellAmt / maxVal) * chartH;
        const baseY = PAD.top + chartH;
        return (
          <g key={h.tradeDate}>
            {/* Purchase bar (green) */}
            <rect
              x={x} y={baseY - buyH} width={barW} height={buyH}
              fill="#00cc44" rx={2}
            >
              <title>{`${h.tradeDate} · Buy: ${compact(h.purchaseAmt)}`}</title>
            </rect>
            {/* Sell bar (red) */}
            <rect
              x={x + barW + barGap} y={baseY - sellH} width={barW} height={sellH}
              fill="#e60000" rx={2}
            >
              <title>{`${h.tradeDate} · Sell: ${compact(h.sellAmt)}`}</title>
            </rect>
            {/* Date label below */}
            <text x={x + groupW / 2} y={baseY + 16} textAnchor="middle" className="fill-muted" fontSize="9">
              {h.tradeDate.slice(5)}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

// ─── Favorites ──────────────────────────────────────────────────────────────

const FAVS_KEY = "broker-favorites";

function loadFavs(): string[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(FAVS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}

function saveFavs(codes: string[]): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(FAVS_KEY, JSON.stringify(codes));
  } catch {
    /* ignore quota / serialization errors */
  }
}

// ─── Broker Wise Tab ────────────────────────────────────────────────────────

function BrokerWiseTab({ range }: { range: TimeRange }) {
  const [brokers, setBrokers] = useState<BrokerOption[]>([]);
  const [selected, setSelected] = useState<BrokerOption | null>(() => {
    if (typeof window === "undefined") return { broker: "1", name: "" };
    const saved = localStorage.getItem("axion_selectedBroker");
    return saved ? JSON.parse(saved) : { broker: "1", name: "" };
  });
  const bwKey = `ba:brokerwise:${selected?.broker ?? "1"}:${range}`;
  const [data, setData] = useState<BrokerWiseResp | null>(() => readCache<BrokerWiseResp>(bwKey));
  const [loading, setLoading] = useState(() => !readCache<BrokerWiseResp>(bwKey));
  const [search, setSearch] = useState("");
  const [open, setOpen] = useState(false);
  const [favs, setFavs] = useState<string[]>([]);

  // Load favorites on mount
  useEffect(() => {
    setFavs(loadFavs());
  }, []);

  const toggleFav = useCallback((code: string) => {
    setFavs((prev) => {
      const next = prev.includes(code) ? prev.filter((c) => c !== code) : [...prev, code];
      saveFavs(next);
      return next;
    });
  }, []);

  // Load brokers on mount — sort: #1 first, then numeric 2-100, then A-Z by name
  useEffect(() => {
    const cachedList = readCache<BrokerOption[]>("ba:brokers");
    if (cachedList?.length) setBrokers(cachedList);
    fetch("/api/merolagani-broker")
      .then((r) => r.json())
      .then((d) => {
        if (d.brokers && d.brokers.length) {
          const list = d.brokers.map((b: { broker: string; name: string }) => ({ broker: b.broker, name: b.name }));
          list.sort((a: { broker: string; name: string }, b: { broker: string; name: string }) => {
            const aNum = parseInt(a.broker, 10);
            const bNum = parseInt(b.broker, 10);
            if (!isNaN(aNum) && !isNaN(bNum)) return aNum - bNum;
            if (!isNaN(aNum)) return -1;
            if (!isNaN(bNum)) return 1;
            return a.name.localeCompare(b.name);
          });
          setBrokers(list);
          writeCache("ba:brokers", list);
          // Fill in broker 1 name if selected but name is empty
          setSelected((prev) => {
            if (prev?.broker === "1" && !prev.name) {
              const b1 = list.find((b: BrokerOption) => b.broker === "1");
              if (b1) { localStorage.setItem("axion_selectedBroker", JSON.stringify(b1)); return b1; }
            }
            return prev;
          });
        }
      })
      .catch(() => {});
  }, []);

  // Fetch broker-wise data when selection or range changes; keep cached/last data
  useEffect(() => {
    if (!selected) { setData(null); return; }
    const key = `ba:brokerwise:${selected.broker}:${range}`;
    const cached = readCache<BrokerWiseResp>(key);
    if (cached) setData(cached);
    const fetchData = () => {
      fetch(`/api/broker-wise/${selected.broker}?range=${range}`)
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => {
          if (d && !d.error && (d.history || d.totals)) { setData(d); writeCache(key, d); }
          setLoading(false);
        })
        .catch(() => setLoading(false));
    };
    setLoading(true);
    fetchData();
    // No polling: stored daily snapshot, refetch on range/selection change.
  }, [selected, range]);

  const filteredBrokers = useMemo(() => {
    if (!search.trim()) return brokers;
    const q = search.toLowerCase();
    return brokers.filter(
      (b) => b.broker.includes(q) || b.name.toLowerCase().includes(q)
    ).slice(0, 100);
  }, [brokers, search]);

  const handleSelect = useCallback((b: BrokerOption) => {
    setSelected(b);
    localStorage.setItem("axion_selectedBroker", JSON.stringify(b));
    setSearch("");
    setOpen(false);
  }, []);

  return (
    <div>
      {/* Broker Search */}
      <div className="relative mb-4">
        <label className="mb-1 flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-muted">
          Broker
        </label>
        <div className="relative">
          <input
            type="text"
            value={open ? search : (selected ? `${selected.broker} · ${selected.name}` : "")}
            onFocus={() => { setOpen(true); setSearch(""); }}
            onChange={(e) => { setSearch(e.target.value); setOpen(true); }}
            onBlur={() => setTimeout(() => setOpen(false), 200)}
            placeholder="Search broker by code or name..."
            className="h-9 w-full rounded-lg border border-border bg-background px-3 text-xs outline-none focus:border-primary sm:max-w-md"
          />
          {open && filteredBrokers.length > 0 && (
            <div className="absolute left-0 right-0 top-full z-50 mt-1 max-h-64 overflow-y-auto rounded-lg border border-border bg-surface shadow-xl">
              {filteredBrokers.map((b) => {
                const isFav = favs.includes(b.broker);
                return (
                  <div
                    key={b.broker}
                    className={`flex items-center px-3 py-2 text-xs transition hover:bg-surface-2 cursor-pointer ${
                      selected?.broker === b.broker ? "bg-primary/10 font-semibold" : ""
                    }`}
                    onMouseDown={() => handleSelect(b)}
                  >
                    <span className="rounded bg-surface-hover px-1.5 py-0.5 text-[10px] font-bold text-muted">{b.broker}</span>
                    <span className="ml-2 flex-1 text-foreground">{b.name}</span>
                    <button
                      onMouseDown={(e) => { e.stopPropagation(); toggleFav(b.broker); }}
                      className={`ml-auto text-sm transition ${isFav ? "text-warning" : "text-text-disabled hover:text-warning"}`}
                      title={isFav ? "Remove from favorites" : "Add to favorites"}
                    >
                      {isFav ? "\u2605" : "\u2606"}
                    </button>
                  </div>
                );
              })}
            </div>
          )}
          {open && search.trim() && filteredBrokers.length === 0 && (
            <div className="absolute left-0 right-0 top-full z-50 mt-1 rounded-lg border border-border bg-surface p-3 text-center text-xs text-muted shadow-xl">
              No brokers match &quot;{search}&quot;
            </div>
          )}
        </div>
      </div>

      {!selected && (
        <div className="py-12 text-center">
          <div className="text-3xl mb-2">🏢</div>
          <div className="text-sm text-muted">Select a broker to see their daily net-flow history.</div>
        </div>
      )}

      {loading && !data && (
        <div className="flex items-center justify-center py-12">
          <div className="h-6 w-6 animate-spin rounded-full border-2 border-border border-t-primary" />
          <span className="ml-3 text-sm text-muted">Loading broker data...</span>
        </div>
      )}

      {selected && data && (
        <div className="rounded-lg border border-border bg-surface p-3">
          {/* Compact header + inline stats */}
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
            <div className="min-w-0">
              <span className="text-xs font-bold text-foreground">{data.brokerName}</span>
              <span className="ml-2 text-[10px] text-muted">#{data.brokerCode} · {data.daysAvailable}d</span>
            </div>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] tabular-nums">
              <span className="text-muted">Buy <b className="text-up">{compact(data.totals.buyAmount)}</b></span>
              <span className="text-muted">Sell <b className="text-down">{compact(data.totals.sellAmount)}</b></span>
              <span className="text-muted">Net <b className={cls(data.totals.netAmount)}>{data.totals.netAmount >= 0 ? "+" : ""}{compact(data.totals.netAmount)}</b></span>
              <span className="text-muted">Turnover <b className="text-foreground">{compact(data.totals.turnover)}</b></span>
            </div>
          </div>

          {/* Compact bar chart */}
          <div className="mt-2 border-t border-border/60 pt-2">
            <div className="mb-1 flex items-center justify-between">
              <span className="text-[10px] font-semibold text-muted">Daily Buy/Sell</span>
              <div className="flex items-center gap-2 text-[9px]">
                <span className="flex items-center gap-1"><span className="inline-block h-2 w-2 rounded-sm bg-[#00cc44]" /><span className="text-muted">Buy</span></span>
                <span className="flex items-center gap-1"><span className="inline-block h-2 w-2 rounded-sm bg-[#e60000]" /><span className="text-muted">Sell</span></span>
              </div>
            </div>
            <BrokerBarChart history={data.history} />
          </div>

          {/* Full stock-wise detail for this broker (floorsheet): kun stock kati kitta */}
          <div className="mt-3 border-t border-border pt-3">
            <BrokerStockDetail brokerCode={data.brokerCode} brokerName={data.brokerName} range={range} />
          </div>
        </div>
      )}

      {selected && !loading && !data && (
        <div className="py-12 text-center">
          <div className="text-sm text-muted">No broker data available for this selection.</div>
        </div>
      )}
    </div>
  );
}

// ─── Summary Tab ───────────────────────────────────────────────────────────

function SummaryTab({ range }: { range: TimeRange }) {
  const cacheKey = `ba:summary:${range}`;
  const [data, setData] = useState<any>(() => readCache<any>(cacheKey));
  const [loading, setLoading] = useState(() => !readCache<any>(cacheKey));
  const [page, setPage] = useState(0);
  const PAGE_SIZE = 50;

  useEffect(() => {
    setPage(0);
    const key = `ba:summary:${range}`;
    const cached = readCache<any>(key);
    if (cached) setData(cached);
    const fetchData = () => {
      fetch(`/api/stock-summary?range=${range}`)
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => {
          if (d && !d.error && (d.stocks?.length || cached)) { setData(d); if (d.stocks?.length) writeCache(key, d); }
          else if (d && !d.error && !cached) setData(d);
          setLoading(false);
        })
        .catch(() => setLoading(false));
    };
    setLoading(true);
    fetchData();
    // No polling: stored daily snapshot, refetch on range change.
  }, [range]);

  if (loading && !data) {
    return (
      <div className="flex items-center justify-center py-16">
        <div className="h-6 w-6 animate-spin rounded-full border-2 border-border border-t-primary" />
        <span className="ml-3 text-sm text-muted">Loading summary...</span>
      </div>
    );
  }

  const stocks = data?.stocks || [];

  const totalBrokerBuy = stocks.reduce((s: number, x: any) => s + (x.brokerBuy || 0), 0);
  const totalBrokerSell = stocks.reduce((s: number, x: any) => s + (x.brokerSell || 0), 0);
  const totalBrokerNet = totalBrokerBuy - totalBrokerSell;
  const totalPages = Math.max(1, Math.ceil(stocks.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages - 1);
  const visibleStocks = stocks.slice(safePage * PAGE_SIZE, (safePage + 1) * PAGE_SIZE);

  const totalBrokerBuyQty = stocks.reduce((s: number, x: any) => s + (x.brokerBuyQty || 0), 0);
  const totalBrokerSellQty = stocks.reduce((s: number, x: any) => s + (x.brokerSellQty || 0), 0);
  const totalTurnover = stocks.reduce((s: number, x: any) => s + (x.turnover || 0), 0);

  return (
    <div>
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        <div className="rounded-lg border border-border bg-surface p-3">
          <div className="text-[10px] font-semibold uppercase tracking-wider text-muted">Range</div>
          <div className="mt-2 text-base font-bold text-foreground tabular-nums">
            {data?.from && data?.to ? `${data.from} → ${data.to}` : data?.date || "—"}
          </div>
          <div className="text-[9px] text-muted mt-0.5">{data?.daysAvailable ?? "—"} stored day(s)</div>
        </div>
        <div className="rounded-lg border border-border bg-surface p-3">
          <div className="text-[10px] font-semibold uppercase tracking-wider text-muted">Stocks</div>
          <div className="mt-2 text-base font-bold text-foreground tabular-nums">
            {stocks.length || "—"}
          </div>
        </div>
        <div className="rounded-lg border border-border bg-surface p-3">
          <div className="text-[10px] font-semibold uppercase tracking-wider text-muted">Total Qty (Kitta)</div>
          <div className="mt-2 text-base font-bold tabular-nums text-foreground">
            {totalBrokerBuyQty.toLocaleString("en-IN")}
          </div>
          <div className="text-[9px] text-muted mt-0.5">total traded qty</div>
        </div>
        <div className="rounded-lg border border-border bg-surface p-3">
          <div className="text-[10px] font-semibold uppercase tracking-wider text-muted">Total Turnover</div>
          <div className="mt-2 text-base font-bold tabular-nums text-foreground">
            {compact(totalTurnover)}
          </div>
          <div className="text-[9px] text-muted mt-0.5">floorsheet total</div>
        </div>
        <div className="rounded-lg border border-border bg-surface p-3">
          <div className="text-[10px] font-semibold uppercase tracking-wider text-muted">Trades</div>
          <div className="mt-2 text-base font-bold tabular-nums text-foreground">
            {stocks.reduce((a: number, x: any) => a + (x.trades || 0), 0).toLocaleString("en-IN")}
          </div>
          <div className="text-[9px] text-muted mt-0.5">floorsheet contracts</div>
        </div>
      </div>
      {data?.priceSnapshotNote && (
        <p className="mt-2 text-[10px] text-muted">{data.priceSnapshotNote}</p>
      )}

      {/* All Stocks — Broker Buy/Sell/Net */}
      <div className="mt-6">
        <h3 className="mb-3 text-sm font-semibold text-foreground">
          Stock Wise Broker Summary {stocks.length ? `(${stocks.length})` : ""}
        </h3>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[700px] border-collapse">
            <thead>
              <tr className="border-b border-border text-[10px] font-semibold uppercase tracking-wider text-muted">
                <th className="px-2 py-2 text-left">Symbol</th>
                <th className="px-2 py-2 text-right">LTP</th>
                <th className="px-2 py-2 text-right">Change%</th>
                <th className="px-2 py-2 text-right">Qty (Kitta)</th>
                <th className="px-2 py-2 text-right">Turnover</th>
                <th className="px-2 py-2 text-right">Avg Price</th>
                <th className="px-2 py-2 text-right">Trades</th>
              </tr>
            </thead>
            <tbody>
              {visibleStocks.map((s: any, i: number) => (
                <tr key={s.symbol} className="border-b border-border/50 text-xs hover:bg-surface-2/50">
                  <td className="px-2 py-2 font-semibold text-foreground">
                    <span className="rounded bg-surface-hover px-1.5 py-0.5 text-[10px] font-bold text-muted mr-2">{safePage * PAGE_SIZE + i + 1}</span>
                    {s.symbol}
                  </td>
                  <td className="px-2 py-2 text-right tabular-nums">₹{s.ltp?.toLocaleString("en-IN")}</td>
                  <td className={`px-2 py-2 text-right tabular-nums ${s.changePct >= 0 ? "text-up" : "text-down"}`}>
                    {s.changePct >= 0 ? "+" : ""}{s.changePct?.toFixed(2)}%
                  </td>
                  <td className="px-2 py-2 text-right tabular-nums">
                    {(s.quantity || 0).toLocaleString("en-IN")}
                  </td>
                  <td className="px-2 py-2 text-right tabular-nums">
                    {s.turnoverLabel}
                  </td>
                  <td className="px-2 py-2 text-right tabular-nums">
                    {s.avgPrice ? "₹" + s.avgPrice.toLocaleString("en-IN", { maximumFractionDigits: 2 }) : "—"}
                  </td>
                  <td className="px-2 py-2 text-right tabular-nums">
                    {(s.trades || 0).toLocaleString("en-IN")}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {stocks.length > PAGE_SIZE && (
          <div className="mt-3 flex items-center justify-between text-[11px] text-muted">
            <span className="tabular-nums">
              Page {safePage + 1} of {totalPages} · {stocks.length} stocks
            </span>
            <div className="flex items-center gap-1.5">
              <button
                onClick={() => setPage((p) => Math.max(0, p - 1))}
                disabled={safePage === 0}
                className="rounded border border-border px-2 py-1 font-semibold hover:bg-surface-2 disabled:opacity-40"
              >
                ← Prev
              </button>
              <button
                onClick={() => setPage((p) => Math.min(totalPages - 1, p + 1))}
                disabled={safePage >= totalPages - 1}
                className="rounded border border-border px-2 py-1 font-semibold hover:bg-surface-2 disabled:opacity-40"
              >
                Next →
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

// ─── Broker Favorite Tab ────────────────────────────────────────────────────

function BrokerFavoriteTab({ brokers, range }: { brokers: BrokerOption[]; range: TimeRange }) {
  const [favs, setFavs] = useState<string[]>([]);
  const [cards, setCards] = useState<Record<string, any>>({});
  const [stocks, setStocks] = useState<Record<string, any[]>>({});
  const [expandedBroker, setExpandedBroker] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [popupStock, setPopupStock] = useState<{ symbol: string; buyAmt: number; sellAmt: number; netAmt: number; brokerName: string } | null>(null);

  useEffect(() => {
    setFavs(loadFavs());
  }, []);

  useEffect(() => {
    if (!favs.length) {
      setCards({});
      setStocks({});
      return;
    }
    const cacheKey = `ba:fav:${favs.join(",")}:${range}`;
    const cached = readCache<{ cards: Record<string, any>; stocks: Record<string, any[]> }>(cacheKey);
    if (cached) { setCards(cached.cards || {}); setStocks(cached.stocks || {}); }
    const fetchData = () => {
      Promise.all(
        favs.map((code) =>
          Promise.all([
            fetch(`/api/broker-wise/${code}?range=${range}`)
              .then((r) => (r.ok ? r.json() : null))
              .catch(() => null),
            fetch(`/api/broker/${code}?range=${range}`)
              .then((r) => (r.ok ? r.json() : null))
              .catch(() => null),
          ])
        )
      ).then((results) => {
        const brokerCards: Record<string, any> = { ...(cached?.cards || {}) };
        const brokerStocks: Record<string, any[]> = { ...(cached?.stocks || {}) };
        favs.forEach((code, i) => {
          const card = results[i][0];
          if (card && !card.error) brokerCards[code] = card;
          else if (!(code in brokerCards)) brokerCards[code] = null;
          const apiStocks = results[i][1]?.stocks || [];
          if (apiStocks.length) {
            brokerStocks[code] = apiStocks
              .map((stock: any) => ({
                symbol: stock.symbol || stock.name || 'UNKNOWN',
                buyAmt: stock.buyAmt || 0,
                sellAmt: stock.sellAmt || 0,
                buyQty: stock.buyQty || 0,
                sellQty: stock.sellQty || 0,
                netAmt: stock.netAmt || 0,
              }))
              .sort((a: any, b: any) => (b.netAmt || 0) - (a.netAmt || 0))
              .slice(0, 25);
          } else if (!brokerStocks[code]) {
            brokerStocks[code] = [];
          }
        });
        setCards(brokerCards);
        setStocks(brokerStocks);
        writeCache(cacheKey, { cards: brokerCards, stocks: brokerStocks });
        setLoading(false);
      }).catch(() => setLoading(false));
    };
    setLoading(true);
    fetchData();
    // No polling: stored daily snapshot, refetch on range/favorites change.
  }, [favs, range]);

  const addAllBrokers = () => {
    const allCodes = brokers.map((b) => b.broker);
    setFavs(allCodes);
    saveFavs(allCodes);
  };

  const removeFav = (code: string) => {
    const next = favs.filter((c) => c !== code);
    setFavs(next);
    saveFavs(next);
  };

  return (
    <div className="space-y-4">
      {/* Controls */}
      <div className="flex items-center justify-between">
        <label className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-muted">
          ⭐ My Favorites ({favs.length})
          {loading && <span className="ml-1 inline-block h-3 w-3 animate-spin rounded-full border-2 border-border border-t-primary" />}
        </label>
        <button
          onClick={addAllBrokers}
          className="rounded-md bg-primary px-3 py-1.5 text-[11px] font-semibold text-text-inverse transition hover:bg-primary/90"
        >
          + Add All Brokers
        </button>
      </div>

      {/* Favorite brokers — top 5 buy & top 5 sell stocks (aggressive activity) */}
      <div>
        <h3 className="mb-1 text-xs font-bold text-foreground">⭐ Favorite Brokers — top 5 buy &amp; top 5 sell stocks</h3>
        <p className="mb-2 text-[10px] text-muted">Kun stock favorite broker le aggressive kinyo/bechyo (kitta le rank)</p>
        <BrokerStockPanels onlyBrokers={favs} range={range} />
      </div>

      {!favs.length ? (
        <div className="py-12 text-center">
          <div className="text-3xl mb-2">⭐</div>
          <div className="text-sm text-muted">Click "Add All Brokers" or star brokers in Broker Wise tab to add favorites.</div>
        </div>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-border">
          <table className="w-full min-w-[640px] text-[10px]">
            <thead>
              <tr className="bg-surface-2 border-b border-border text-muted text-[9px] font-semibold uppercase tracking-wider">
                <th className="text-left px-2 py-1.5 w-8">#</th>
                <th className="text-left px-2 py-1.5">Broker</th>
                <th className="text-right px-2 py-1.5">Buy</th>
                <th className="text-right px-2 py-1.5">Sell</th>
                <th className="text-right px-2 py-1.5">Net</th>
                <th className="text-right px-2 py-1.5">Days</th>
                <th className="text-right px-2 py-1.5">Stocks</th>
                <th className="text-right px-2 py-1.5 w-12"></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {favs.map((code, idx) => {
                const c = cards[code];
                const b = brokers.find((x) => x.broker === code);
                const brokerStockList = stocks[code] || [];
                const isExpanded = expandedBroker === code;

                return (
                  <tr key={code} className="hover:bg-surface-2 transition">
                    <td className="px-2 py-1 text-muted text-[9px]">{idx + 1}</td>
                    <td className="px-2 py-1 font-medium text-foreground truncate max-w-[160px]">
                      <span className="rounded bg-surface-hover px-1 py-0.5 text-[8px] font-bold text-muted mr-1">{code}</span>
                      <span className="text-[9px]">{b?.name || code}</span>
                    </td>
                    {c ? (
                      <>
                        <td className="px-2 py-1 text-right tabular-nums text-up font-semibold">{compact(c.totals.buyAmount)}</td>
                        <td className="px-2 py-1 text-right tabular-nums text-down font-semibold">{compact(c.totals.sellAmount)}</td>
                        <td className={`px-2 py-1 text-right tabular-nums font-semibold ${c.totals.netAmount >= 0 ? "text-up" : "text-down"}`}>
                          {c.totals.netAmount >= 0 ? "+" : ""}{compact(c.totals.netAmount)}
                        </td>
                        <td className="px-2 py-1 text-right tabular-nums">{c.daysAvailable}</td>
                      </>
                    ) : (
                      <td colSpan={4} className="px-2 py-1 text-muted text-[9px]">{loading ? "Loading..." : "No data"}</td>
                    )}
                    <td className="px-2 py-1 text-right">
                      <button
                        onClick={() => setExpandedBroker(isExpanded ? null : code)}
                        className="text-[9px] font-semibold text-muted hover:text-foreground"
                      >
                        {brokerStockList.length} {isExpanded ? "▲" : "▼"}
                      </button>
                    </td>
                    <td className="px-2 py-1 text-right">
                      <button
                        onClick={() => removeFav(code)}
                        className="text-[8px] text-loss hover:text-loss font-semibold"
                      >
                        Remove
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {/* Expanded stock details — smooth collapsible */}
          {favs.map((code) => {
            const brokerStockList = stocks[code] || [];
            const expandedB = brokers.find((x) => x.broker === code);
            const isExp = expandedBroker === code;
            return (
              <div
                key={`exp-${code}`}
                className={`border-t border-border transition-all duration-300 ease-in-out overflow-hidden ${
                  isExp ? "max-h-[5000px] opacity-100" : "max-h-0 opacity-0 border-transparent"
                }`}
              >
                {isExp && brokerStockList.length > 0 && (
                  <div className="bg-surface-2 p-2">
                                              <div className="grid grid-cols-2 gap-1 sm:grid-cols-5">

                      {brokerStockList.map((stock: any, idx: number) => (
                        <div
                          key={idx}
                          onClick={() => setPopupStock({ symbol: stock.symbol, buyAmt: stock.buyAmt || 0, sellAmt: stock.sellAmt || 0, netAmt: stock.netAmt || 0, brokerName: expandedB?.name || code })}
                          className="rounded border border-border bg-surface p-1.5 text-center hover:border-primary/50 hover:shadow-sm cursor-pointer transition"
                          title={`${stock.symbol}: Buy ${compact(stock.buyAmt)} | Sell ${compact(stock.sellAmt)}`}
                        >
                          <div className="text-[8px] font-bold text-foreground truncate">{stock.symbol}</div>
                          <div className="text-[7px] text-up font-semibold">B: {compact(stock.buyAmt || 0).replace("Rs. ", "")}</div>
                          <div className="text-[7px] text-down font-semibold">S: {compact(stock.sellAmt || 0).replace("Rs. ", "")}</div>
                          <div className={`text-[7px] font-semibold ${stock.netAmt >= 0 ? "text-up" : "text-down"}`}>
                            {stock.netAmt >= 0 ? "+" : ""}{compact(stock.netAmt || 0).replace("Rs. ", "")}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Stock popup — smooth entrance */}
      {popupStock && (
        <div className="fixed inset-0 z-[200] flex items-center justify-center bg-background/40 animate-fadeIn" onClick={() => setPopupStock(null)}>
          <div className="bg-surface rounded-xl border border-border shadow-xl w-[260px] p-4 animate-scaleIn" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between mb-3">
              <h3 className="text-sm font-bold text-foreground">{popupStock.symbol}</h3>
              <button onClick={() => setPopupStock(null)} className="text-muted hover:text-foreground text-lg leading-none">&times;</button>
            </div>
            <div className="text-[10px] text-muted mb-3">{popupStock.brokerName}</div>
            <div className="space-y-2">
              <div className="flex justify-between text-xs">
                <span className="text-up font-semibold">Buy</span>
                <span className="tabular-nums font-bold">{compact(popupStock.buyAmt)}</span>
              </div>
              <div className="flex justify-between text-xs">
                <span className="text-down font-semibold">Sell</span>
                <span className="tabular-nums font-bold">{compact(popupStock.sellAmt)}</span>
              </div>
              <div className="flex justify-between text-xs pt-2 border-t border-border">
                <span className="font-semibold text-foreground">Net</span>
                <span className={`tabular-nums font-bold ${popupStock.netAmt >= 0 ? "text-up" : "text-down"}`}>
                  {popupStock.netAmt >= 0 ? "+" : ""}{compact(popupStock.netAmt)}
                </span>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// ─── Main Page ──────────────────────────────────────────────────────────────

const TAB_DEFS: { key: "stock" | "broker" | "flow" | "summary" | "accumulation" | "floorsheet-live" | "zero-sum" | "favorite" | "performance"; label: string; desc: string }[] = [
  { key: "stock", label: "Stock Wise", desc: "Stock-level floorsheet activity — real broker buy/sell per stock over the selected range" },
  { key: "broker", label: "Broker Wise", desc: "Real broker performance with stock-level buy/sell activity" },
  { key: "flow", label: "Flow", desc: "Stock-wise broker flow" },
  { key: "summary", label: "Summary", desc: "Market overview and broker performance summary" },
  { key: "accumulation", label: "Broker Accumulation", desc: "Brokers quietly buying (accumulation) or selling (distribution) each stock — net qty, accumulation % and average rate" },
  { key: "floorsheet-live", label: "Floorsheet Live Today", desc: "Latest verified stored floorsheet contracts — buyer, seller, quantity, rate and amount" },
  { key: "zero-sum", label: "Zero-Sum Floorsheet", desc: "Per-symbol broker holding vs release — total buy always equals total sell (zero-sum)" },
  { key: "favorite", label: "Broker Favorite", desc: "Your favorite brokers and holdings" },
  { key: "performance", label: "Performance", desc: "All brokers performance with correct time-range aggregation" },
];

type BrokerTabKey = "stock" | "broker" | "flow" | "summary" | "accumulation" | "floorsheet-live" | "zero-sum" | "favorite" | "performance";
const VALID_BROKER_TABS = new Set<string>(TAB_DEFS.map((t) => t.key));

function BrokerAnalysisContent() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const rawTab = searchParams?.get("tab") ?? "";
  const initialTab: BrokerTabKey = VALID_BROKER_TABS.has(rawTab) ? (rawTab as BrokerTabKey) : "stock";
  const [tab, setTabState] = useState<BrokerTabKey>(initialTab);
  const setTab = useCallback((next: BrokerTabKey) => {
    setTabState(next);
    router.replace(`/broker-analysis?tab=${next}`, { scroll: false });
  }, [router]);
  useEffect(() => {
    if (rawTab && VALID_BROKER_TABS.has(rawTab) && rawTab !== tab) {
      setTabState(rawTab as BrokerTabKey);
    }
  }, [rawTab, tab]);
  const [range, setRange] = useState<TimeRange>("1D");
  const [mounted, setMounted] = useState(false);
  const [brokers, setBrokers] = useState<BrokerOption[]>(() => readCache<BrokerOption[]>("ba:brokers") ?? []);
  const [coverage, setCoverage] = useState<{ days: number; firstDate: string | null; lastDate: string | null; targetDays: number } | null>(() => readCache("ba:coverage"));
  // Broker data saves automatically at 3:10 PM NPT. No manual sync button.
  // No 5s polling: broker data is a daily snapshot saved at 3:10 PM NPT.
  // Tabs refetch from the DB when the range or selection changes.

  useEffect(() => setMounted(true), []);

  useEffect(() => {
    fetch("/api/broker-coverage")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => { if (d && !d.error) { setCoverage(d); writeCache("ba:coverage", d); } })
      .catch(() => {});
  }, []);

  useEffect(() => {
    fetch("/api/merolagani-broker")
      .then((r) => r.json())
      .then((d) => {
        if (d.brokers && d.brokers.length) {
          const list = d.brokers.map((b: { broker: string; name: string }) => ({ broker: b.broker, name: b.name }));
          setBrokers(list);
          writeCache("ba:brokers", list);
        }
      })
      .catch(() => {});
  }, []);

  return (
    <div className="mx-auto w-full min-w-0 max-w-[1200px] px-3">
      {/* Header card: title + notice + controls in one organised box */}
      <div className="mb-3 overflow-hidden rounded-xl border border-border bg-surface shadow-sm">
        <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2 px-3 sm:px-4 pt-3">
          <div className="min-w-0">
            <h1 className="text-base font-bold text-foreground">
              ARTHAVED NEPSE <span className="text-[11px] font-normal text-muted">· Broker Analysis</span>
            </h1>
            <p className="mt-0.5 text-[11px] text-muted">{TAB_DEFS.find((t) => t.key === tab)?.desc ?? ""}</p>
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            <span className="hidden text-[10px] text-muted sm:inline">Last saved{coverage?.lastDate ? `: ${coverage.lastDate}` : ""}</span>
          </div>
        </div>

        <div className="mx-3 sm:mx-4 mt-3 flex items-start gap-2 rounded-lg border border-warning/40 bg-warning-bg px-3 py-2">
          <span aria-hidden="true" className="mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-warning text-[9px] font-bold text-white">i</span>
          <div className="min-w-0 flex-1 truncate text-[11px] leading-snug text-foreground/80" title="Broker data saves every day at 3:10 PM NPT.">
            <span className="font-semibold text-foreground">Broker data saves daily at 3:10 PM NPT</span>.
          </div>
        </div>

        <div className="mt-3 flex flex-col gap-2 border-t border-border/60 bg-surface-2/50 px-3 py-2 md:flex-row md:flex-wrap md:items-center md:gap-x-3 md:px-4">
          <div className="min-w-0 flex-1">
            <div className="ref-tabs-scroll flex items-center gap-1.5 whitespace-nowrap pb-0.5">
              {TAB_DEFS.map((t) => (
                <button
                  key={t.key}
                  onClick={() => setTab(t.key)}
                  aria-pressed={tab === t.key}
                  className={`shrink-0 whitespace-nowrap rounded-[8px] px-3 py-1.5 text-[12px] font-semibold transition ${tab === t.key ? "bg-[#0866E8] text-white" : "bg-white text-[#10264B] border border-[#DCE6F5] hover:bg-[#EAF2FF]"}`}
                >
                  {t.label}
                </button>
              ))}
            </div>
          </div>

                     {tab !== "floorsheet-live" && tab !== "zero-sum" && tab !== "accumulation" && (
          <>
          <div className="flex w-full items-center gap-1.5 sm:w-auto">
            <span className="text-[10px] font-semibold uppercase tracking-wider text-muted">Range</span>
            <div className="flex items-center gap-0.5 rounded-full border border-border bg-surface p-0.5">
              {(Object.keys(RANGE_LABELS) as TimeRange[]).map((r) => (
                <button
                  key={r}
                  onClick={() => setRange(r)}
                  className={`rounded-full px-2 py-0.5 text-[11px] font-semibold transition ${range === r ? "bg-primary text-white" : "text-muted hover:text-foreground"}`}
                >
                  {RANGE_LABELS[r]}
                </button>
              ))}
            </div>
          </div>

          <span className="ml-auto hidden text-[10px] text-muted md:inline">
            Daily snapshot · updates 3:10 PM NPT · range uses stored trading days
          </span>
          </>
          )}
        </div>
      </div>

      {/* Tab Content */}
      <div className="rounded-xl border border-border bg-surface p-3 shadow-sm">
        {mounted && tab === "stock" && <StockWiseTab range={range} />}
        {mounted && tab === "broker" && <BrokerWiseTab range={range} />}
        {mounted && tab === "flow" && <StockBrokerFlow range={range} />}
        {mounted && tab === "summary" && <SummaryTab range={range} />}
        {mounted && tab === "accumulation" && <BrokerAccumulation />}
        {mounted && tab === "floorsheet-live" && <FloorsheetLiveToday />}
        {mounted && tab === "zero-sum" && <ZeroSumFloorsheet />}
        {mounted && tab === "favorite" && <BrokerFavoriteTab brokers={brokers} range={range} />}
        {mounted && tab === "performance" && <BrokerPerformanceSection />}
      </div>

      {/* Footer note */}
      <div className="mt-3 text-[10px] text-muted text-center">
        Broker buy/sell are real floorsheet totals over the selected range &middot; LTP/Change% are the latest price snapshot &middot; Per-broker detail: Flow tab
      </div>
    </div>
  );
}

export default function BrokerAnalysisPage() {
  return (
    <Suspense fallback={<div className="p-6 text-center text-sm text-[#7C8BA3]">Loading broker analysis...</div>}>
      <BrokerAnalysisContent />
    </Suspense>
  );
}
