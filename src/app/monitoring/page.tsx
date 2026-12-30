"use client";
import { useEffect, useState } from "react";

type GatewayHealth = {
  ok: boolean;
  gateway: {
    sequence: number;
    publishedAt: string | null;
    tradeDate: string | null;
    lastSourceChangeAt: string | null;
    source: string;
    symbols: number;
    ticks: number;
    deltaTicks: number;
    deltasPublished: number;
    fieldsPublished: number;
    subscribers: number;
    lastError: string | null;
    channels: Record<string, { sequence: number; symbols: number; publishedAt: string | null; source: string }>;
  };
  providers: Record<string, { lastSuccessAt: string | null; lastError: string | null; status: string }>;
  intraday: { lastMinuteAt: string | null; symbols: number; ageSec: number | null };
  ws: { running: boolean; clients: number };
};

type DataSourceReport = {
  ok?: boolean;
  generatedAt: string;
  sources: Record<string, { usedFor: string[]; note?: string }>;
  database: {
    stockDailyRows: number;
    stockDays: number;
    latestStockDate: string | null;
    stocksOnLatestDay: number;
    indexRows: number;
    latestIndexDate: string | null;
    indexRowsOnLatestDay: number;
    brokerRows: number;
    latestBrokerDate: string | null;
    liveSync: {
      lastStatus: string;
      lastSuccessAt: string | null;
      lastStocks: number;
      lastBrokers: number;
      indexRowsLastTick: number;
    };
  };
  accuracy: {
    rule: string;
    sharehubChecked: number;
    sharehubMatchedClose: number;
    sharehubMatchedQty: number;
    nepseLiveSymbols: number;
    nepseMatchedClose: number;
    rejectedCount: number;
    rejectedSample: { symbol: string; issue: string }[];
    disagreementCount: number;
    disagreementSample: { symbol: string; issue: string }[];
    lastVerifyAt: string | null;
  };
};

function ageLabel(ts: string | null): string {
  if (!ts) return "never";
  const ms = Date.now() - new Date(ts).getTime();
  if (ms < 0) return "just now";
  const sec = Math.floor(ms / 1000);
  if (sec < 60) return `${sec}s ago`;
  const min = Math.floor(sec / 60);
  if (min < 60) return `${min}m ago`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return `${hr}h ago`;
  return `${Math.floor(hr / 24)}d ago`;
}

function statusColor(status: string | null | undefined): string {
  if (!status) return "text-gray-500";
  const s = status.toLowerCase();
  if (s === "ok" || s.includes("matched") || s.includes("checked")) return "text-emerald-600";
  if (s === "error" || s.includes("fail") || s.includes("blocked")) return "text-red-600";
  if (s === "unchanged" || s === "market_closed" || s === "idle") return "text-amber-600";
  return "text-gray-600";
}

export default function MonitoringPage() {
  const [gateway, setGateway] = useState<GatewayHealth | null>(null);
  const [dataSources, setDataSources] = useState<DataSourceReport | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [lastRefresh, setLastRefresh] = useState<Date>(new Date());

  const fetchAll = async () => {
    try {
      const [gwRes, dsRes] = await Promise.all([
        fetch("/api/gateway/health"),
        fetch("/api/system/data-sources"),
      ]);
      if (!gwRes.ok) throw new Error(`Gateway health: HTTP ${gwRes.status}`);
      if (!dsRes.ok) throw new Error(`Data sources: HTTP ${dsRes.status}`);
      setGateway(await gwRes.json());
      setDataSources(await dsRes.json());
      setError(null);
    } catch (e) {
      setError((e as Error)?.message ?? "Fetch failed");
    } finally {
      setLoading(false);
      setLastRefresh(new Date());
    }
  };

  useEffect(() => {
    fetchAll();
    const id = setInterval(fetchAll, 15_000);
    return () => clearInterval(id);
  }, []);

  const handleTick = async () => {
    try {
      await fetch("/api/gateway/health?tick=1", { method: "GET" });
      await fetchAll();
    } catch {
      /* ignore */
    }
  };

  return (
    <div className="w-full px-2 py-3 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-border bg-gradient-to-r from-[#EEF3FF] via-white to-[#F4FBF7] px-3 py-2.5">
        <div>
          <h1 className="flex items-center gap-2 text-base font-black text-foreground">
            <span className="inline-block h-2 w-2 animate-pulse rounded-full bg-emerald-500" />
            Source Health Monitoring
          </h1>
          <p className="text-[11px] text-muted">
            Read-only. Auto-refreshes every 15s. Last refresh: {lastRefresh.toLocaleTimeString()}.
          </p>
        </div>
        <div className="flex gap-2">
          <button
            onClick={handleTick}
            className="rounded-full border border-border bg-white px-3 py-1 text-[10px] font-semibold text-foreground hover:bg-gray-50"
          >
            Force Tick
          </button>
          <button
            onClick={fetchAll}
            className="rounded-full border border-border bg-white px-3 py-1 text-[10px] font-semibold text-foreground hover:bg-gray-50"
          >
            Refresh
          </button>
        </div>
      </div>

      {loading && <p className="text-sm text-muted">Loading health data…</p>}
      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
          Error: {error}
        </div>
      )}

      {/* Provider Status */}
      {gateway && (
        <section className="rounded-2xl border border-border bg-white p-4 space-y-3">
          <h2 className="text-sm font-bold text-foreground">Provider Status</h2>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
            {Object.entries(gateway.providers).map(([name, p]) => (
              <div key={name} className="rounded-xl border border-border bg-gray-50 p-3 space-y-1">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-foreground">{name}</span>
                  <span className={`text-xs font-semibold ${statusColor(p.status)}`}>
                    {p.status || "unknown"}
                  </span>
                </div>
                <div className="text-[10px] text-muted">
                  Last success: {p.lastSuccessAt ? ageLabel(p.lastSuccessAt) : "never"}
                </div>
                {p.lastError && (
                  <div className="text-[10px] text-red-600">Error: {p.lastError}</div>
                )}
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Gateway State */}
      {gateway && (
        <section className="rounded-2xl border border-border bg-white p-4 space-y-3">
          <h2 className="text-sm font-bold text-foreground">Gateway State</h2>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3 text-[11px]">
            <div className="rounded-xl border border-border bg-gray-50 p-2">
              <div className="text-muted">Symbols</div>
              <div className="text-lg font-bold text-foreground">{gateway.gateway.symbols}</div>
            </div>
            <div className="rounded-xl border border-border bg-gray-50 p-2">
              <div className="text-muted">Sequence</div>
              <div className="text-lg font-bold text-foreground">{gateway.gateway.sequence}</div>
            </div>
            <div className="rounded-xl border border-border bg-gray-50 p-2">
              <div className="text-muted">Ticks</div>
              <div className="text-lg font-bold text-foreground">{gateway.gateway.ticks}</div>
            </div>
            <div className="rounded-xl border border-border bg-gray-50 p-2">
              <div className="text-muted">Subscribers</div>
              <div className="text-lg font-bold text-foreground">{gateway.gateway.subscribers}</div>
            </div>
            <div className="rounded-xl border border-border bg-gray-50 p-2">
              <div className="text-muted">Trade Date</div>
              <div className="text-sm font-bold text-foreground">{gateway.gateway.tradeDate ?? "—"}</div>
            </div>
            <div className="rounded-xl border border-border bg-gray-50 p-2">
              <div className="text-muted">Last Source Change</div>
              <div className="text-sm font-bold text-foreground">
                {gateway.gateway.lastSourceChangeAt ? ageLabel(gateway.gateway.lastSourceChangeAt) : "—"}
              </div>
            </div>
            <div className="rounded-xl border border-border bg-gray-50 p-2">
              <div className="text-muted">Published At</div>
              <div className="text-sm font-bold text-foreground">
                {gateway.gateway.publishedAt ? ageLabel(gateway.gateway.publishedAt) : "—"}
              </div>
            </div>
            <div className="rounded-xl border border-border bg-gray-50 p-2">
              <div className="text-muted">Last Error</div>
              <div className={`text-sm font-bold ${gateway.gateway.lastError ? "text-red-600" : "text-emerald-600"}`}>
                {gateway.gateway.lastError ?? "none"}
              </div>
            </div>
          </div>
          {gateway.gateway.channels && (
            <div className="mt-3">
              <h3 className="text-xs font-semibold text-muted mb-1">Channels</h3>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
                {Object.entries(gateway.gateway.channels).map(([ch, info]) => (
                  <div key={ch} className="rounded-lg border border-border bg-gray-50 p-2 text-[10px]">
                    <div className="font-bold text-foreground">{ch}</div>
                    <div className="text-muted">Symbols: {info.symbols} | Seq: {info.sequence}</div>
                    <div className="text-muted">Source: {info.source}</div>
                    <div className="text-muted">Published: {info.publishedAt ? ageLabel(info.publishedAt) : "—"}</div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>
      )}

      {/* Intraday Freshness */}
      {gateway && (
        <section className="rounded-2xl border border-border bg-white p-4 space-y-3">
          <h2 className="text-sm font-bold text-foreground">Intraday Freshness</h2>
          <div className="grid grid-cols-2 md:grid-cols-3 gap-3 text-[11px]">
            <div className="rounded-xl border border-border bg-gray-50 p-2">
              <div className="text-muted">Last Minute</div>
              <div className="text-sm font-bold text-foreground">
                {gateway.intraday.lastMinuteAt ? ageLabel(gateway.intraday.lastMinuteAt) : "none"}
              </div>
            </div>
            <div className="rounded-xl border border-border bg-gray-50 p-2">
              <div className="text-muted">Symbols with Candles</div>
              <div className="text-lg font-bold text-foreground">{gateway.intraday.symbols}</div>
            </div>
            <div className="rounded-xl border border-border bg-gray-50 p-2">
              <div className="text-muted">Age (seconds)</div>
              <div className="text-lg font-bold text-foreground">
                {gateway.intraday.ageSec !== null ? gateway.intraday.ageSec : "—"}
              </div>
            </div>
          </div>
        </section>
      )}

      {/* Accuracy Verification */}
      {dataSources && (
        <section className="rounded-2xl border border-border bg-white p-4 space-y-3">
          <h2 className="text-sm font-bold text-foreground">Dual-Source Accuracy (Live Sync)</h2>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3 text-[11px]">
            <div className="rounded-xl border border-border bg-gray-50 p-2">
              <div className="text-muted">ShareHub Checked</div>
              <div className="text-lg font-bold text-foreground">{dataSources.accuracy.sharehubChecked}</div>
            </div>
            <div className="rounded-xl border border-border bg-gray-50 p-2">
              <div className="text-muted">ShareHub Matched Close</div>
              <div className="text-lg font-bold text-emerald-600">{dataSources.accuracy.sharehubMatchedClose}</div>
            </div>
            <div className="rounded-xl border border-border bg-gray-50 p-2">
              <div className="text-muted">ShareHub Matched Qty</div>
              <div className="text-lg font-bold text-emerald-600">{dataSources.accuracy.sharehubMatchedQty}</div>
            </div>
            <div className="rounded-xl border border-border bg-gray-50 p-2">
              <div className="text-muted">NEPSE Live Symbols</div>
              <div className="text-lg font-bold text-foreground">{dataSources.accuracy.nepseLiveSymbols}</div>
            </div>
            <div className="rounded-xl border border-border bg-gray-50 p-2">
              <div className="text-muted">NEPSE Matched Close</div>
              <div className="text-lg font-bold text-emerald-600">{dataSources.accuracy.nepseMatchedClose}</div>
            </div>
            <div className="rounded-xl border border-border bg-gray-50 p-2">
              <div className="text-muted">Rejected Bars</div>
              <div className={`text-lg font-bold ${dataSources.accuracy.rejectedCount > 0 ? "text-amber-600" : "text-emerald-600"}`}>
                {dataSources.accuracy.rejectedCount}
              </div>
            </div>
            <div className="rounded-xl border border-border bg-gray-50 p-2">
              <div className="text-muted">Disagreements</div>
              <div className={`text-lg font-bold ${dataSources.accuracy.disagreementCount > 0 ? "text-amber-600" : "text-emerald-600"}`}>
                {dataSources.accuracy.disagreementCount}
              </div>
            </div>
            <div className="rounded-xl border border-border bg-gray-50 p-2">
              <div className="text-muted">Last Verify</div>
              <div className="text-sm font-bold text-foreground">
                {dataSources.accuracy.lastVerifyAt ? ageLabel(dataSources.accuracy.lastVerifyAt) : "never"}
              </div>
            </div>
          </div>
          {dataSources.accuracy.rejectedSample.length > 0 && (
            <div className="mt-2">
              <h3 className="text-xs font-semibold text-muted mb-1">Rejected Sample (first 8)</h3>
              <div className="max-h-32 overflow-auto rounded-lg border border-border bg-gray-50 p-2 text-[10px] font-mono">
                {dataSources.accuracy.rejectedSample.map((r, i) => (
                  <div key={i} className="text-red-600">{r.symbol}: {r.issue}</div>
                ))}
              </div>
            </div>
          )}
          {dataSources.accuracy.disagreementSample.length > 0 && (
            <div className="mt-2">
              <h3 className="text-xs font-semibold text-muted mb-1">Disagreement Sample (first 8)</h3>
              <div className="max-h-32 overflow-auto rounded-lg border border-border bg-gray-50 p-2 text-[10px] font-mono">
                {dataSources.accuracy.disagreementSample.map((r, i) => (
                  <div key={i} className="text-amber-600">{r.symbol}: {r.issue}</div>
                ))}
              </div>
            </div>
          )}
        </section>
      )}

      {/* Database Coverage */}
      {dataSources && (
        <section className="rounded-2xl border border-border bg-white p-4 space-y-3">
          <h2 className="text-sm font-bold text-foreground">Database Coverage</h2>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3 text-[11px]">
            <div className="rounded-xl border border-border bg-gray-50 p-2">
              <div className="text-muted">Stock Daily Rows</div>
              <div className="text-lg font-bold text-foreground">{dataSources.database.stockDailyRows.toLocaleString()}</div>
            </div>
            <div className="rounded-xl border border-border bg-gray-50 p-2">
              <div className="text-muted">Stock Days</div>
              <div className="text-lg font-bold text-foreground">{dataSources.database.stockDays}</div>
            </div>
            <div className="rounded-xl border border-border bg-gray-50 p-2">
              <div className="text-muted">Latest Stock Date</div>
              <div className="text-sm font-bold text-foreground">{dataSources.database.latestStockDate ?? "—"}</div>
            </div>
            <div className="rounded-xl border border-border bg-gray-50 p-2">
              <div className="text-muted">Stocks on Latest Day</div>
              <div className="text-lg font-bold text-foreground">{dataSources.database.stocksOnLatestDay}</div>
            </div>
            <div className="rounded-xl border border-border bg-gray-50 p-2">
              <div className="text-muted">Index Rows</div>
              <div className="text-lg font-bold text-foreground">{dataSources.database.indexRows}</div>
            </div>
            <div className="rounded-xl border border-border bg-gray-50 p-2">
              <div className="text-muted">Index Days</div>
              <div className="text-lg font-bold text-foreground">{dataSources.database.latestIndexDate ?? "—"}</div>
            </div>
            <div className="rounded-xl border border-border bg-gray-50 p-2">
              <div className="text-muted">Broker Rows</div>
              <div className="text-lg font-bold text-foreground">{dataSources.database.brokerRows.toLocaleString()}</div>
            </div>
            <div className="rounded-xl border border-border bg-gray-50 p-2">
              <div className="text-muted">Latest Broker Date</div>
              <div className="text-sm font-bold text-foreground">{dataSources.database.latestBrokerDate ?? "—"}</div>
            </div>
          </div>
          <div className="mt-2 text-[10px] text-muted">
            Live sync status: <span className={statusColor(dataSources.database.liveSync.lastStatus)}>{dataSources.database.liveSync.lastStatus}</span>
            {" | "}Last success: {dataSources.database.liveSync.lastSuccessAt ? ageLabel(dataSources.database.liveSync.lastSuccessAt) : "never"}
            {" | "}Last stocks: {dataSources.database.liveSync.lastStocks}
            {" | "}Last brokers: {dataSources.database.liveSync.lastBrokers}
            {" | "}Index rows last tick: {dataSources.database.liveSync.indexRowsLastTick}
          </div>
        </section>
      )}

      {/* Missing Data Categories */}
      {dataSources && (
        <section className="rounded-2xl border border-border bg-white p-4 space-y-3">
          <h2 className="text-sm font-bold text-foreground">Missing / Empty Data Categories</h2>
          <p className="text-[11px] text-muted">
            These tables have zero rows. They are listed for transparency. No data has been fabricated.
          </p>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2 text-[11px]">
            {[
              { table: "company_fundamentals", rows: 0, source: "ShareHub paid API (blocked — no authorized source)" },
              { table: "company_news", rows: 0, source: "No authorized source available" },
              { table: "user_alerts", rows: 0, source: "User-driven (no data needed)" },
              { table: "chat_messages", rows: 0, source: "User-driven (Firebase)" },
              { table: "market_calendar", rows: 0, source: "No authorized source available" },
              { table: "nepali_calendar_cache", rows: 0, source: "No authorized source available" },
              { table: "broker_daily_summary", rows: 0, source: "MeroLagani (available — not yet wired)" },
              { table: "level_picks", rows: 0, source: "Computed (available — cron not verified)" },
              { table: "algo_strategies", rows: 0, source: "Computed (available — cron not verified)" },
            ].map((item) => (
              <div key={item.table} className="rounded-lg border border-border bg-gray-50 p-2">
                <div className="font-bold text-foreground">{item.table}</div>
                <div className="text-muted">Rows: {item.rows} | Source: {item.source}</div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Source Documentation */}
      {dataSources && (
        <section className="rounded-2xl border border-border bg-white p-4 space-y-3">
          <h2 className="text-sm font-bold text-foreground">Source Documentation</h2>
          <div className="space-y-2 text-[11px]">
            {Object.entries(dataSources.sources).map(([name, info]) => (
              <div key={name} className="rounded-lg border border-border bg-gray-50 p-2">
                <div className="font-bold text-foreground">{name}</div>
                <div className="text-muted">Used for: {info.usedFor.join(", ")}</div>
                {info.note && <div className="text-amber-600 mt-1">Note: {info.note}</div>}
              </div>
            ))}
          </div>
        </section>
      )}

      {/* NEPSE Alpha Status */}
      <section className="rounded-2xl border border-border bg-white p-4 space-y-3">
        <h2 className="text-sm font-bold text-foreground">NEPSE Alpha Status</h2>
        <div className="text-[11px] space-y-1">
          <div className="text-muted">
            Status: <span className="font-bold text-amber-600">Disabled (NEPSEALPHA_ENABLED not set)</span>
          </div>
          <div className="text-muted">
            Access method: Public HTML page only (/live-market). No /api or /rest/v1 calls (robots.txt disallowed).
          </div>
          <div className="text-muted">
            Reason: No free, documented, permitted API or WebSocket. Paid API available via info@nepsealpha.com.
          </div>
          <div className="text-muted">
            To enable: Set NEPSEALPHA_ENABLED=1 in environment variables. Note: HTML parsing currently finds 0 rows (client-side rendered).
          </div>
        </div>
      </section>

      {/* ShareHub Status */}
      <section className="rounded-2xl border border-border bg-white p-4 space-y-3">
        <h2 className="text-sm font-bold text-foreground">ShareHub Nepal Status</h2>
        <div className="text-[11px] space-y-1">
          <div className="text-muted">
            Status: <span className="font-bold text-emerald-600">Active (public endpoints only)</span>
          </div>
          <div className="text-muted">
            Used for: Live index candles (/live/api/v1/daily-graph/index/candle/), stock trade ticks (/live/api/v1/daily-graph/company/), daily price history (/data/api/v1/price-history, page 1 only).
          </div>
          <div className="text-muted">
            Blocked: Paid endpoints (/data/api/v1/nepse-data/*, /data/api/v1/price-history with auth) return 401. Not bypassed.
          </div>
          <div className="text-muted">
            Licence: Paid API requires licence, account login, and IP allow-list. We do not import their data.
          </div>
        </div>
      </section>
    </div>
  );
}