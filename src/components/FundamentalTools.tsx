"use client";

import { useState, useEffect, useCallback, useMemo } from "react";

type TabKey = "overview" | "reports" | "stockvsindustry" | "dividend";

const TABS: { key: TabKey; label: string }[] = [
  { key: "overview", label: "Fundamental: Overview" },
  { key: "reports", label: "Fundamental: Reports" },
  { key: "stockvsindustry", label: "Stock vs Industry" },
  { key: "dividend", label: "Dividend Analysis" },
];

function Metric({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl border border-border bg-surface-2 px-3 py-2.5">
      <div className="text-[9px] font-semibold uppercase tracking-wide text-muted">{label}</div>
      <div className="text-sm font-bold text-foreground tabular-nums">{value}</div>
    </div>
  );
}

export default function FundamentalTools({ initialTab = "overview" }: { initialTab?: TabKey }) {
  const [tab, setTab] = useState<TabKey>(initialTab as TabKey);
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<string | null>(null);
  const [detail, setDetail] = useState<any>(null);
  const [external, setExternal] = useState<any>(null);
  const [companies, setCompanies] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    fetch("/api/companies?sort=symbol&dir=asc&page=1")
      .then((r) => r.json())
      .then((d) => setCompanies(d.rows || []))
      .catch(() => {});
  }, []);

  const searchResults = useMemo(() => {
    if (query.trim().length < 1) return [];
    const q = query.toLowerCase();
    return companies
      .filter((c) => c.symbol.toLowerCase().includes(q) || (c.company_name || "").toLowerCase().includes(q))
      .slice(0, 20);
  }, [companies, query]);

  const loadStock = useCallback(async (symbol: string) => {
    setSelected(symbol);
    setQuery("");
    setLoading(true);
    setDetail(null);
    setExternal(null);
    try {
      const [dRes, eRes] = await Promise.all([
        fetch(`/api/company-detail/${encodeURIComponent(symbol)}`),
        fetch(`/api/fundamental-external/${encodeURIComponent(symbol)}`),
      ]);
      const d = dRes.ok ? await dRes.json() : null;
      const e = eRes.ok ? await eRes.json() : null;
      setDetail(d);
      setExternal(e);
    } catch {
      setDetail(null);
      setExternal(null);
    } finally {
      setLoading(false);
    }
  }, []);

  // Dividend rankings
  const dividendRows = useMemo(() => {
    return [...companies]
      .filter((c) => c.dividend_pct !== null && c.dividend_pct !== undefined)
      .sort((a, b) => (b.dividend_pct || 0) - (a.dividend_pct || 0))
      .slice(0, 50);
  }, [companies]);

  const sectorDividend = useMemo(() => {
    const map: Record<string, { sum: number; count: number }> = {};
    for (const c of companies) {
      if (c.dividend_pct === null || c.dividend_pct === undefined) continue;
      const sec = c.sector || "Unknown";
      if (!map[sec]) map[sec] = { sum: 0, count: 0 };
      map[sec].sum += c.dividend_pct;
      map[sec].count += 1;
    }
    return Object.entries(map)
      .map(([sector, v]) => ({ sector, avg: v.sum / v.count, count: v.count }))
      .sort((a, b) => b.avg - a.avg);
  }, [companies]);

  const sectorAverage = useMemo(() => {
    if (!detail?.sector) return null;
    const peers = companies.filter((c) => c.sector === detail.sector);
    if (peers.length === 0) return null;
    const avg = (key: string) => {
      const vals = peers.map((p) => p[key]).filter((v) => v !== null && v !== undefined);
      if (vals.length === 0) return null;
      return vals.reduce((a, b) => a + b, 0) / vals.length;
    };
    return {
      count: peers.length,
      eps: avg("eps"),
      pe: avg("pe_ratio"),
      pbv: avg("pbv"),
      dividend: avg("dividend_pct"),
      marketCap: avg("market_cap"),
    };
  }, [companies, detail]);

  return (
    <div className="space-y-4">
      {/* Tabs */}
      <div className="flex flex-wrap gap-1 rounded-full border border-border bg-surface-2 p-1 w-fit">
        {TABS.map((t) => (
          <button
            key={t.key}
            onClick={() => setTab(t.key)}
            className={`rounded-full px-3 py-1.5 text-xs font-semibold transition ${tab === t.key ? "bg-primary text-text-inverse" : "text-muted hover:text-foreground"}`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* Search (for stock-based tabs) */}
      {(tab === "overview" || tab === "reports" || tab === "stockvsindustry") && (
        <div className="space-y-2">
          <div className="flex items-center gap-2 rounded-full border border-border bg-surface px-4 py-2 shadow-sm">
            <span className="text-muted">🔍</span>
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Type company symbol or name..."
              className="flex-1 bg-transparent text-sm font-medium text-foreground outline-none"
            />
            {query && <button onClick={() => setQuery("")} className="text-xs text-muted hover:text-foreground">✕</button>}
          </div>
          {searchResults.length > 0 && (
            <div className="grid gap-2 xs:grid-cols-2 sm:grid-cols-3 lg:grid-cols-4">
              {searchResults.map((r) => (
                <button
                  key={r.symbol}
                  onClick={() => loadStock(r.symbol)}
                  className="flex items-center justify-between rounded-xl border border-border bg-surface-2 px-3 py-2.5 text-left hover:ring-1 hover:ring-primary transition"
                >
                  <div className="min-w-0">
                    <div className="truncate text-sm font-bold text-foreground">{r.symbol}</div>
                    <div className="truncate text-[10px] text-muted">{r.company_name}</div>
                  </div>
                  <div className="shrink-0 text-right text-xs text-muted">
                    {r.pe_ratio !== null ? `P/E ${Number(r.pe_ratio).toFixed(1)}` : "—"}
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {loading && <div className="py-12 text-center text-xs text-muted">Loading...</div>}

      {/* Overview */}
      {tab === "overview" && selected && detail && !loading && (
        <div className="space-y-4">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="text-xl font-bold text-foreground">{detail.symbol} <span className="text-xs font-normal text-muted">{detail.name || detail.company_name}</span></h2>
              {detail.sector && <div className="text-xs text-muted">{detail.sector}</div>}
            </div>
          </div>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            <Metric label="EPS" value={detail.eps !== null && detail.eps !== undefined ? `Rs ${Number(detail.eps).toFixed(2)}` : "—"} />
            <Metric label="P/E Ratio" value={detail.pe !== null && detail.pe !== undefined ? Number(detail.pe).toFixed(2) : detail.pe_ratio !== null ? Number(detail.pe_ratio).toFixed(2) : "—"} />
            <Metric label="Book Value" value={detail.bookValue !== null && detail.bookValue !== undefined ? `Rs ${Number(detail.bookValue).toFixed(2)}` : detail.book_value !== null ? `Rs ${Number(detail.book_value).toFixed(2)}` : "—"} />
            <Metric label="P/BV" value={detail.pbv !== null && detail.pbv !== undefined ? Number(detail.pbv).toFixed(2) : "—"} />
          </div>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            <Metric label="Market Cap" value={detail.marketCap || detail.market_cap ? String(detail.marketCap || detail.market_cap) : "—"} />
            <Metric label="Paid-Up Capital" value={detail.totalPaidup || detail.paid_up_capital ? String(detail.totalPaidup || detail.paid_up_capital) : "—"} />
            <Metric label="Dividend" value={detail.dividend_pct !== null && detail.dividend_pct !== undefined ? `${detail.dividend_pct}%` : "—"} />
            <Metric label="52W Range" value={detail.weekRange || detail.fifty_two_week_range || "—"} />
          </div>
        </div>
      )}

      {/* Reports */}
      {tab === "reports" && selected && !loading && (
        <div className="space-y-4">
          <h2 className="text-lg font-bold text-foreground">{selected} Reports</h2>
          {detail?.q1_growth_pct !== null || detail?.q2_growth_pct !== null || detail?.q3_growth_pct !== null || detail?.q4_growth_pct !== null ? (
            <div>
              <div className="mb-2 text-xs font-semibold text-muted">Quarterly EPS Growth (FY {detail?.eps_fy || "—"})</div>
              <div className="grid grid-cols-4 gap-2">
                <Metric label="Q1" value={detail?.q1_growth_pct !== null ? `Rs ${Number(detail.q1_growth_pct).toFixed(2)}` : "—"} />
                <Metric label="Q2" value={detail?.q2_growth_pct !== null ? `Rs ${Number(detail.q2_growth_pct).toFixed(2)}` : "—"} />
                <Metric label="Q3" value={detail?.q3_growth_pct !== null ? `Rs ${Number(detail.q3_growth_pct).toFixed(2)}` : "—"} />
                <Metric label="Q4" value={detail?.q4_growth_pct !== null ? `Rs ${Number(detail.q4_growth_pct).toFixed(2)}` : "—"} />
              </div>
            </div>
          ) : (
            <div className="text-xs text-muted">No quarterly EPS data available.</div>
          )}

          {external?.dividends && external.dividends.length > 0 && (
            <div>
              <div className="mb-2 text-xs font-semibold text-muted">Dividend History</div>
              <div className="overflow-x-auto rounded-xl border border-border">
                <table className="w-full text-xs">
                  <thead className="bg-surface-2 text-muted">
                    <tr>
                      <th className="px-3 py-2 text-left">Fiscal Year</th>
                      <th className="px-3 py-2 text-right">Dividend %</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {external.dividends.map((d: any, i: number) => (
                      <tr key={i}>
                        <td className="px-3 py-2">{d.fiscalYear || "—"}</td>
                        <td className="px-3 py-2 text-right tabular-nums">{d.value}%</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
          {(!external?.dividends || external.dividends.length === 0) && (
            <div className="text-xs text-muted">No dividend history available.</div>
          )}
        </div>
      )}

      {/* Stock vs Industry */}
      {tab === "stockvsindustry" && selected && detail && !loading && (
        <div className="space-y-4">
          <h2 className="text-lg font-bold text-foreground">{selected} vs {detail.sector || "Sector"}</h2>
          <div className="overflow-x-auto rounded-xl border border-border">
            <table className="w-full text-xs">
              <thead className="bg-surface-2 text-muted">
                <tr>
                  <th className="px-3 py-2 text-left">Metric</th>
                  <th className="px-3 py-2 text-right">{selected}</th>
                  <th className="px-3 py-2 text-right">Sector Avg</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                <tr>
                  <td className="px-3 py-2">EPS</td>
                  <td className="px-3 py-2 text-right tabular-nums">{detail.eps !== null && detail.eps !== undefined ? Number(detail.eps).toFixed(2) : detail.eps !== null ? Number(detail.eps).toFixed(2) : "—"}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{sectorAverage?.eps !== null && sectorAverage?.eps !== undefined ? sectorAverage.eps.toFixed(2) : "—"}</td>
                </tr>
                <tr>
                  <td className="px-3 py-2">P/E</td>
                  <td className="px-3 py-2 text-right tabular-nums">{detail.pe !== null && detail.pe !== undefined ? Number(detail.pe).toFixed(2) : detail.pe_ratio !== null ? Number(detail.pe_ratio).toFixed(2) : "—"}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{sectorAverage?.pe !== null && sectorAverage?.pe !== undefined ? sectorAverage.pe.toFixed(2) : "—"}</td>
                </tr>
                <tr>
                  <td className="px-3 py-2">P/BV</td>
                  <td className="px-3 py-2 text-right tabular-nums">{detail.pbv !== null && detail.pbv !== undefined ? Number(detail.pbv).toFixed(2) : "—"}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{sectorAverage?.pbv !== null && sectorAverage?.pbv !== undefined ? sectorAverage.pbv.toFixed(2) : "—"}</td>
                </tr>
                <tr>
                  <td className="px-3 py-2">Dividend %</td>
                  <td className="px-3 py-2 text-right tabular-nums">{detail.dividend_pct !== null && detail.dividend_pct !== undefined ? `${detail.dividend_pct}%` : "—"}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{sectorAverage?.dividend !== null && sectorAverage?.dividend !== undefined ? `${sectorAverage.dividend.toFixed(2)}%` : "—"}</td>
                </tr>
                <tr>
                  <td className="px-3 py-2">Sector Peers</td>
                  <td className="px-3 py-2 text-right tabular-nums">1</td>
                  <td className="px-3 py-2 text-right tabular-nums">{sectorAverage?.count ?? "—"}</td>
                </tr>
              </tbody>
            </table>
          </div>
          {sectorAverage && <div className="text-[10px] text-muted">Sector average from {sectorAverage.count} companies in {detail.sector}.</div>}
        </div>
      )}

      {/* Dividend Analysis */}
      {tab === "dividend" && (
        <div className="space-y-4">
          <div className="text-xs text-muted">Dividend Analysis tabs: Rankings, Yearly Comparison, Quarterly &amp; Forecast, Sector Analysis.</div>

          {/* Rankings */}
          <div>
            <h3 className="mb-2 text-sm font-semibold text-foreground">Rankings (by Dividend %)</h3>
            <div className="overflow-x-auto rounded-xl border border-border">
              <table className="w-full text-xs">
                <thead className="bg-surface-2 text-muted">
                  <tr>
                    <th className="px-3 py-2 text-left">#</th>
                    <th className="px-3 py-2 text-left">Symbol</th>
                    <th className="px-3 py-2 text-left">Sector</th>
                    <th className="px-3 py-2 text-right">Dividend %</th>
                    <th className="px-3 py-2 text-right">P/E</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {dividendRows.map((r, i) => (
                    <tr key={r.symbol}>
                      <td className="px-3 py-2 text-muted">{i + 1}</td>
                      <td className="px-3 py-2 font-bold text-foreground">{r.symbol}</td>
                      <td className="px-3 py-2 text-muted">{r.sector || "—"}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{r.dividend_pct}%</td>
                      <td className="px-3 py-2 text-right tabular-nums">{r.pe_ratio !== null && r.pe_ratio !== undefined ? Number(r.pe_ratio).toFixed(2) : "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Sector Analysis */}
          <div>
            <h3 className="mb-2 text-sm font-semibold text-foreground">Sector Analysis</h3>
            <div className="overflow-x-auto rounded-xl border border-border">
              <table className="w-full text-xs">
                <thead className="bg-surface-2 text-muted">
                  <tr>
                    <th className="px-3 py-2 text-left">Sector</th>
                    <th className="px-3 py-2 text-right">Avg Dividend %</th>
                    <th className="px-3 py-2 text-right">Companies</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {sectorDividend.map((r) => (
                    <tr key={r.sector}>
                      <td className="px-3 py-2">{r.sector}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{r.avg.toFixed(2)}%</td>
                      <td className="px-3 py-2 text-right tabular-nums">{r.count}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Yearly/Quarterly placeholders */}
          <div className="grid gap-2 sm:grid-cols-2">
            <div className="rounded-xl border border-border bg-surface-2 p-3 text-xs text-muted">
              <div className="font-semibold text-foreground mb-1">Yearly Comparison</div>
              Select a stock from search above to view its dividend history.
            </div>
            <div className="rounded-xl border border-border bg-surface-2 p-3 text-xs text-muted">
              <div className="font-semibold text-foreground mb-1">Quarterly &amp; Forecast</div>
              Select a stock from search above to view quarterly dividend data.
            </div>
          </div>

          {/* Stock dividend history when selected */}
          {selected && external?.dividends && external.dividends.length > 0 && (
            <div>
              <h3 className="mb-2 text-sm font-semibold text-foreground">{selected} Dividend History</h3>
              <div className="overflow-x-auto rounded-xl border border-border">
                <table className="w-full text-xs">
                  <thead className="bg-surface-2 text-muted">
                    <tr>
                      <th className="px-3 py-2 text-left">Fiscal Year</th>
                      <th className="px-3 py-2 text-right">Dividend %</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {external.dividends.map((d: any, i: number) => (
                      <tr key={i}>
                        <td className="px-3 py-2">{d.fiscalYear || "—"}</td>
                        <td className="px-3 py-2 text-right tabular-nums">{d.value}%</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {!selected && (tab === "overview" || tab === "reports" || tab === "stockvsindustry") && (
        <div className="py-12 text-center text-xs text-muted">Search and select a company to view data.</div>
      )}
    </div>
  );
}
