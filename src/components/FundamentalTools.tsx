"use client";

import { useState, useEffect, useCallback, useMemo } from "react";

type TabKey = "overview" | "reports" | "stockvsindustry" | "compare" | "dividend";

const TABS: { key: TabKey; label: string }[] = [
  { key: "overview", label: "Overview" },
  { key: "reports", label: "Reports" },
  { key: "stockvsindustry", label: "Stock vs Industry" },
  { key: "compare", label: "Compare" },
  { key: "dividend", label: "Dividend Analysis" },
];

function Metric({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg border border-border bg-surface-2 px-3 py-2">
      <div className="text-[9px] font-semibold uppercase tracking-wide text-muted">{label}</div>
      <div className="text-sm font-bold text-foreground tabular-nums">{value}</div>
    </div>
  );
}

export default function FundamentalTools({ initialTab = "overview" }: { initialTab?: TabKey }) {
  const [tab, setTab] = useState<TabKey>(initialTab);
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<string | null>(null);
  const [detail, setDetail] = useState<any>(null);
  const [external, setExternal] = useState<any>(null);
  const [companies, setCompanies] = useState<any[]>([]);
  const [searchResults, setSearchResults] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);

  // Compare state
  const [cmpQueryA, setCmpQueryA] = useState("");
  const [cmpQueryB, setCmpQueryB] = useState("");
  const [cmpResultsA, setCmpResultsA] = useState<any[]>([]);
  const [cmpResultsB, setCmpResultsB] = useState<any[]>([]);
  const [cmpA, setCmpA] = useState<string | null>(null);
  const [cmpB, setCmpB] = useState<string | null>(null);
  const [cmpDetailA, setCmpDetailA] = useState<any>(null);
  const [cmpDetailB, setCmpDetailB] = useState<any>(null);
  const [cmpLoading, setCmpLoading] = useState(false);

  useEffect(() => {
    // Load all companies for rankings/sector analysis
    const loadAll = async () => {
      const all: any[] = [];
      for (let p = 1; p <= 10; p++) {
        const r = await fetch(`/api/companies?sort=symbol&dir=asc&page=${p}`);
        if (!r.ok) break;
        const d = await r.json();
        const rows = d.rows || [];
        all.push(...rows);
        if (rows.length < 100) break;
      }
      setCompanies(all);
    };
    loadAll().catch(() => {});
  }, []);

  useEffect(() => {
    if (query.trim().length < 1) { setSearchResults([]); return; }
    let alive = true;
    fetch(`/api/company-search?q=${encodeURIComponent(query)}`)
      .then((r) => r.json())
      .then((d) => { if (alive) setSearchResults(d.results || []); })
      .catch(() => {});
    return () => { alive = false; };
  }, [query]);

  useEffect(() => {
    if (cmpQueryA.trim().length < 1) { setCmpResultsA([]); return; }
    let alive = true;
    fetch(`/api/company-search?q=${encodeURIComponent(cmpQueryA)}`)
      .then((r) => r.json())
      .then((d) => { if (alive) setCmpResultsA(d.results || []); })
      .catch(() => {});
    return () => { alive = false; };
  }, [cmpQueryA]);

  useEffect(() => {
    if (cmpQueryB.trim().length < 1) { setCmpResultsB([]); return; }
    let alive = true;
    fetch(`/api/company-search?q=${encodeURIComponent(cmpQueryB)}`)
      .then((r) => r.json())
      .then((d) => { if (alive) setCmpResultsB(d.results || []); })
      .catch(() => {});
    return () => { alive = false; };
  }, [cmpQueryB]);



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
      const dJson = dRes.ok ? await dRes.json() : null;
      setDetail(dJson?.fundamental || dJson);
      setExternal(eRes.ok ? await eRes.json() : null);
    } catch {
      setDetail(null);
      setExternal(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    // Default to ADBL in the fundamental search bar
    loadStock("ADBL").catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const dividendRows = useMemo(() => {
    return [...companies]
      .filter((c) => c.dividend_pct !== null && c.dividend_pct !== undefined)
      .sort((a, b) => (b.dividend_pct || 0) - (a.dividend_pct || 0))
      .slice(0, 30);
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
      return vals.reduce((a: number, b: number) => a + b, 0) / vals.length;
    };
    return { count: peers.length, eps: avg("eps"), pe: avg("pe_ratio"), pbv: avg("pbv"), dividend: avg("dividend_pct") };
  }, [companies, detail]);

  const num = (v: any) => (v !== null && v !== undefined ? Number(v) : null);

  const loadCompareStock = useCallback(async (symbol: string, side: "A" | "B") => {
    if (side === "A") { setCmpA(symbol); setCmpQueryA(""); } else { setCmpB(symbol); setCmpQueryB(""); }
    setCmpLoading(true);
    try {
      const r = await fetch(`/api/company-detail/${encodeURIComponent(symbol)}`);
      const d = r.ok ? await r.json() : null;
      const f = d?.fundamental || d;
      if (side === "A") setCmpDetailA(f); else setCmpDetailB(f);
    } catch {
      if (side === "A") setCmpDetailA(null); else setCmpDetailB(null);
    } finally {
      setCmpLoading(false);
    }
  }, []);

  return (
    <div className="min-w-0 space-y-4">
      <div className="scrollbar-hide flex w-full flex-wrap gap-1 overflow-x-auto rounded-full border border-border bg-surface-2 p-1 sm:w-fit">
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
              {searchResults.slice(0, 12).map((r) => (
                <button
                  key={r.symbol}
                  onClick={() => loadStock(r.symbol)}
                  className="flex items-center justify-between rounded-lg border border-border bg-surface-2 px-3 py-2 text-left hover:ring-1 hover:ring-primary transition"
                >
                  <div className="min-w-0">
                    <div className="truncate text-sm font-bold text-foreground">{r.symbol}</div>
                    <div className="truncate text-[10px] text-muted">{r.company_name}</div>
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {loading && <div className="py-8 text-center text-xs text-muted">Loading...</div>}

      {tab === "overview" && selected && detail && !loading && (
        <div className="space-y-3">
          <div>
            <h2 className="text-lg font-bold text-foreground">{detail.symbol} <span className="text-xs font-normal text-muted">{detail.name || detail.company_name}</span></h2>
            {detail.sector && <div className="text-xs text-muted">{detail.sector}</div>}
          </div>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            <Metric label="EPS" value={num(detail.eps) !== null ? `Rs ${num(detail.eps)!.toFixed(2)}` : "—"} />
            <Metric label="P/E" value={num(detail.pe_ratio) !== null ? num(detail.pe_ratio)!.toFixed(2) : "—"} />
            <Metric label="Book Value" value={num(detail.book_value) !== null ? `Rs ${num(detail.book_value)!.toFixed(2)}` : "—"} />
            <Metric label="P/BV" value={num(detail.pbv) !== null ? num(detail.pbv)!.toFixed(2) : "—"} />
          </div>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            <Metric label="Market Cap" value={detail.market_cap ? String(detail.market_cap) : "—"} />
            <Metric label="Paid-Up Cap" value={detail.paid_up_capital ? String(detail.paid_up_capital) : "—"} />
            <Metric label="Dividend" value={num(detail.dividend_pct) !== null ? `${detail.dividend_pct}%` : "—"} />
            <Metric label="52W High" value={num(detail.week52High) !== null ? num(detail.week52High)!.toFixed(2) : "—"} />
            <Metric label="52W Low" value={num(detail.week52Low) !== null ? num(detail.week52Low)!.toFixed(2) : "—"} />
          </div>
        </div>
      )}

      {tab === "reports" && selected && !loading && (
        <div className="space-y-3">
          <h2 className="text-lg font-bold text-foreground">{selected} Reports</h2>
          <div className="grid grid-cols-4 gap-2">
            <Metric label="Q1" value={num(detail?.q1_growth_pct) !== null ? `Rs ${num(detail.q1_growth_pct)!.toFixed(2)}` : "—"} />
            <Metric label="Q2" value={num(detail?.q2_growth_pct) !== null ? `Rs ${num(detail.q2_growth_pct)!.toFixed(2)}` : "—"} />
            <Metric label="Q3" value={num(detail?.q3_growth_pct) !== null ? `Rs ${num(detail.q3_growth_pct)!.toFixed(2)}` : "—"} />
            <Metric label="Q4" value={num(detail?.q4_growth_pct) !== null ? `Rs ${num(detail.q4_growth_pct)!.toFixed(2)}` : "—"} />
          </div>
          {external?.dividends && external.dividends.length > 0 && (
            <div>
              <div className="mb-2 text-xs font-semibold text-muted">Dividend History</div>
              <div className="overflow-x-auto rounded-lg border border-border">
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

      {tab === "stockvsindustry" && selected && detail && !loading && (
        <div className="space-y-3">
          <h2 className="text-lg font-bold text-foreground">{selected} vs {detail.sector || "Sector"}</h2>
          <div className="overflow-x-auto rounded-lg border border-border">
            <table className="w-full text-xs">
              <thead className="bg-surface-2 text-muted">
                <tr>
                  <th className="px-3 py-2 text-left">Metric</th>
                  <th className="px-3 py-2 text-right">{selected}</th>
                  <th className="px-3 py-2 text-right">Sector Avg</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                <tr><td className="px-3 py-2">EPS</td><td className="px-3 py-2 text-right tabular-nums">{num(detail.eps) !== null ? num(detail.eps)!.toFixed(2) : "—"}</td><td className="px-3 py-2 text-right tabular-nums">{sectorAverage?.eps !== null && sectorAverage?.eps !== undefined ? sectorAverage.eps.toFixed(2) : "—"}</td></tr>
                <tr><td className="px-3 py-2">P/E</td><td className="px-3 py-2 text-right tabular-nums">{num(detail.pe_ratio) !== null ? num(detail.pe_ratio)!.toFixed(2) : "—"}</td><td className="px-3 py-2 text-right tabular-nums">{sectorAverage?.pe !== null && sectorAverage?.pe !== undefined ? sectorAverage.pe.toFixed(2) : "—"}</td></tr>
                <tr><td className="px-3 py-2">P/BV</td><td className="px-3 py-2 text-right tabular-nums">{num(detail.pbv) !== null ? num(detail.pbv)!.toFixed(2) : "—"}</td><td className="px-3 py-2 text-right tabular-nums">{sectorAverage?.pbv !== null && sectorAverage?.pbv !== undefined ? sectorAverage.pbv.toFixed(2) : "—"}</td></tr>
                <tr><td className="px-3 py-2">Dividend %</td><td className="px-3 py-2 text-right tabular-nums">{num(detail.dividend_pct) !== null ? `${detail.dividend_pct}%` : "—"}</td><td className="px-3 py-2 text-right tabular-nums">{sectorAverage?.dividend !== null && sectorAverage?.dividend !== undefined ? `${sectorAverage.dividend.toFixed(2)}%` : "—"}</td></tr>
              </tbody>
            </table>
          </div>
          {sectorAverage && <div className="text-[10px] text-muted">Sector average from {sectorAverage.count} peers.</div>}
        </div>
      )}

      {tab === "dividend" && (
        <div className="space-y-4">
          <div>
            <h3 className="mb-2 text-sm font-semibold text-foreground">Rankings (Dividend %)</h3>
            <div className="overflow-x-auto rounded-lg border border-border">
              <table className="w-full text-xs">
                <thead className="bg-surface-2 text-muted">
                  <tr>
                    <th className="px-3 py-2 text-left">#</th>
                    <th className="px-3 py-2 text-left">Symbol</th>
                    <th className="px-3 py-2 text-left">Sector</th>
                    <th className="px-3 py-2 text-right">Dividend %</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {dividendRows.map((r, i) => (
                    <tr key={r.symbol}>
                      <td className="px-3 py-2 text-muted">{i + 1}</td>
                      <td className="px-3 py-2 font-bold text-foreground">{r.symbol}</td>
                      <td className="px-3 py-2 text-muted">{r.sector || "—"}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{r.dividend_pct}%</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
          <div>
            <h3 className="mb-2 text-sm font-semibold text-foreground">Sector Analysis</h3>
            <div className="overflow-x-auto rounded-lg border border-border">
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
          {selected && external?.dividends && external.dividends.length > 0 && (
            <div>
              <h3 className="mb-2 text-sm font-semibold text-foreground">{selected} Dividend History</h3>
              <div className="overflow-x-auto rounded-lg border border-border">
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

      {tab === "compare" && (
        <div className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            {/* Stock A */}
            <div className="space-y-2">
              <div className="text-xs font-semibold text-muted">Stock A</div>
              <div className="flex items-center gap-2 rounded-full border border-border bg-surface px-4 py-2 shadow-sm">
                <span className="text-muted">🔍</span>
                <input value={cmpQueryA} onChange={(e) => setCmpQueryA(e.target.value)} placeholder="Search stock A..." className="flex-1 bg-transparent text-sm font-medium text-foreground outline-none" />
                {cmpQueryA && <button onClick={() => setCmpQueryA("")} className="text-xs text-muted hover:text-foreground">✕</button>}
              </div>
              {cmpResultsA.length > 0 && (
                <div className="grid gap-1">
                  {cmpResultsA.slice(0, 8).map((r) => (
                    <button key={r.symbol} onClick={() => loadCompareStock(r.symbol, "A")} className="flex items-center justify-between rounded-lg border border-border bg-surface-2 px-3 py-1.5 text-left hover:ring-1 hover:ring-primary transition">
                      <span className="text-sm font-bold text-foreground">{r.symbol}</span>
                      <span className="text-[10px] text-muted">{r.company_name}</span>
                    </button>
                  ))}
                </div>
              )}
              {cmpA && <div className="text-xs font-bold text-foreground">Selected: {cmpA}</div>}
            </div>
            {/* Stock B */}
            <div className="space-y-2">
              <div className="text-xs font-semibold text-muted">Stock B</div>
              <div className="flex items-center gap-2 rounded-full border border-border bg-surface px-4 py-2 shadow-sm">
                <span className="text-muted">🔍</span>
                <input value={cmpQueryB} onChange={(e) => setCmpQueryB(e.target.value)} placeholder="Search stock B..." className="flex-1 bg-transparent text-sm font-medium text-foreground outline-none" />
                {cmpQueryB && <button onClick={() => setCmpQueryB("")} className="text-xs text-muted hover:text-foreground">✕</button>}
              </div>
              {cmpResultsB.length > 0 && (
                <div className="grid gap-1">
                  {cmpResultsB.slice(0, 8).map((r) => (
                    <button key={r.symbol} onClick={() => loadCompareStock(r.symbol, "B")} className="flex items-center justify-between rounded-lg border border-border bg-surface-2 px-3 py-1.5 text-left hover:ring-1 hover:ring-primary transition">
                      <span className="text-sm font-bold text-foreground">{r.symbol}</span>
                      <span className="text-[10px] text-muted">{r.company_name}</span>
                    </button>
                  ))}
                </div>
              )}
              {cmpB && <div className="text-xs font-bold text-foreground">Selected: {cmpB}</div>}
            </div>
          </div>

          {cmpLoading && <div className="py-4 text-center text-xs text-muted">Loading...</div>}

          {cmpDetailA && cmpDetailB && (
            <div className="overflow-x-auto rounded-lg border border-border">
              <table className="w-full text-xs">
                <thead className="bg-surface-2 text-muted">
                  <tr>
                    <th className="px-3 py-2 text-left">Metric</th>
                    <th className="px-3 py-2 text-right">{cmpA}</th>
                    <th className="px-3 py-2 text-right">{cmpB}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  <tr><td className="px-3 py-2">Sector</td><td className="px-3 py-2 text-right">{cmpDetailA.sector || "—"}</td><td className="px-3 py-2 text-right">{cmpDetailB.sector || "—"}</td></tr>
                  <tr><td className="px-3 py-2">EPS</td><td className="px-3 py-2 text-right tabular-nums">{num(cmpDetailA.eps) !== null ? num(cmpDetailA.eps)!.toFixed(2) : "—"}</td><td className="px-3 py-2 text-right tabular-nums">{num(cmpDetailB.eps) !== null ? num(cmpDetailB.eps)!.toFixed(2) : "—"}</td></tr>
                  <tr><td className="px-3 py-2">P/E</td><td className="px-3 py-2 text-right tabular-nums">{num(cmpDetailA.pe_ratio) !== null ? num(cmpDetailA.pe_ratio)!.toFixed(2) : "—"}</td><td className="px-3 py-2 text-right tabular-nums">{num(cmpDetailB.pe_ratio) !== null ? num(cmpDetailB.pe_ratio)!.toFixed(2) : "—"}</td></tr>
                  <tr><td className="px-3 py-2">Book Value</td><td className="px-3 py-2 text-right tabular-nums">{num(cmpDetailA.book_value) !== null ? num(cmpDetailA.book_value)!.toFixed(2) : "—"}</td><td className="px-3 py-2 text-right tabular-nums">{num(cmpDetailB.book_value) !== null ? num(cmpDetailB.book_value)!.toFixed(2) : "—"}</td></tr>
                  <tr><td className="px-3 py-2">P/BV</td><td className="px-3 py-2 text-right tabular-nums">{num(cmpDetailA.pbv) !== null ? num(cmpDetailA.pbv)!.toFixed(2) : "—"}</td><td className="px-3 py-2 text-right tabular-nums">{num(cmpDetailB.pbv) !== null ? num(cmpDetailB.pbv)!.toFixed(2) : "—"}</td></tr>
                  <tr><td className="px-3 py-2">Dividend %</td><td className="px-3 py-2 text-right tabular-nums">{num(cmpDetailA.dividend_pct) !== null ? `${cmpDetailA.dividend_pct}%` : "—"}</td><td className="px-3 py-2 text-right tabular-nums">{num(cmpDetailB.dividend_pct) !== null ? `${cmpDetailB.dividend_pct}%` : "—"}</td></tr>
                  <tr><td className="px-3 py-2">Market Cap</td><td className="px-3 py-2 text-right tabular-nums">{cmpDetailA.market_cap || "—"}</td><td className="px-3 py-2 text-right tabular-nums">{cmpDetailB.market_cap || "—"}</td></tr>
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {!selected && (tab === "overview" || tab === "reports" || tab === "stockvsindustry") && (
        <div className="py-8 text-center text-xs text-muted">Search and select a company.</div>
      )}
    </div>
  );
}
