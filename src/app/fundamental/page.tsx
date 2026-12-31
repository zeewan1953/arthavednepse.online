"use client";
import { useState, useEffect, useCallback, Suspense } from "react";
import Link from "next/link";
import { useSearchParams, useRouter } from "next/navigation";
import { Skeleton } from "@/components/Skeleton";

// ─── Types ────────────────────────────────────────────────────────────────

type CompanyFundamental = {
  symbol: string;
  company_name: string;
  sector: string | null;
  eps: number | null;
  pe_ratio: number | null;
  paid_up_capital: number | null;
  net_profit: number | null;
  q1_growth_pct: number | null;
  q2_growth_pct: number | null;
  q3_growth_pct: number | null;
  q4_growth_pct: number | null;
  book_value: number | null;
  dividend_pct: number | null;
  market_cap: number | null;
  shares_outstanding: number | null;
  roe: number | null;
  pbv: number | null;
  debt_equity: number | null;
  fifty_two_week_range: string | null;
  last_updated: string;
  source: string;
  bonus_pct: number | null;
  right_share_pct: number | null;
  avg_30day_volume: number | null;
  last_traded_on: string | null;
  market_price: number | null;
  change_pct: number | null;
  year_yield: number | null;
  avg_120day: number | null;
  eps_fy: string | null;
  eps_quarter: number | null;
};

type CompanyNews = {
  id: number;
  symbol: string;
  headline: string;
  published_at: string;
  url: string | null;
  source: string;
};

type SortKey =
  | "symbol" | "company_name" | "sector" | "eps" | "pe_ratio"
  | "paid_up_capital" | "book_value" | "dividend_pct" | "market_cap"
  | "last_updated" | "bonus_pct" | "right_share_pct" | "avg_30day_volume"
  | "market_price" | "change_pct" | "year_yield" | "avg_120day"
  | "eps_fy" | "eps_quarter" | "shares_outstanding" | "pbv";

const SORTABLE: SortKey[] = [
  "symbol", "company_name", "sector", "eps", "pe_ratio",
  "paid_up_capital", "book_value", "dividend_pct", "market_cap",
  "bonus_pct", "right_share_pct", "avg_30day_volume", "market_price",
  "change_pct", "year_yield", "avg_120day", "eps_fy", "eps_quarter",
  "shares_outstanding", "pbv", "last_updated",
];

const SORT_LABELS: Record<string, string> = {
  symbol: "Symbol", company_name: "Name", sector: "Sector",
  eps: "EPS", pe_ratio: "P/E", paid_up_capital: "Paid-Up Cap",
  book_value: "Book Value", dividend_pct: "Div%", market_cap: "Mkt Cap",
  bonus_pct: "Bonus%", right_share_pct: "Right%", avg_30day_volume: "30D Vol",
  market_price: "Price", change_pct: "Chg%", year_yield: "1Y Yield",
  avg_120day: "120D Avg", eps_fy: "EPS FY", eps_quarter: "EPS Q",
  shares_outstanding: "Shares", pbv: "P/BV", last_updated: "Updated",
};

function fmt(n: number | null | undefined): string {
  if (n === null || n === undefined || Number.isNaN(n)) return "\u2014";
  if (Math.abs(n) >= 1_000_000_000) return (n / 1_000_000_000).toFixed(2) + "B";
  if (Math.abs(n) >= 1_000_000) return (n / 1_000_000).toFixed(2) + "M";
  if (Math.abs(n) >= 1_000) return (n / 1_000).toFixed(2) + "K";
  return n.toFixed(2);
}

// ─── Search View ──────────────────────────────────────────────────────────

function SearchView({ onSelect }: { onSelect: (s: string) => void }) {
  const [q, setQ] = useState("");
  const [results, setResults] = useState<CompanyFundamental[]>([]);
  const [suggested, setSuggested] = useState<CompanyFundamental[]>([]);
  const [loading, setLoading] = useState(false);

  // Load real listed companies for quick access when search is empty
  useEffect(() => {
    let alive = true;
    fetch("/api/companies?sort=market_cap&dir=desc&page=1")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (alive && Array.isArray(d?.rows)) setSuggested(d.rows.slice(0, 12));
      })
      .catch(() => {});
    return () => { alive = false; };
  }, []);

  useEffect(() => {
    if (q.length < 1) { setResults([]); return; }
    let alive = true;
    setLoading(true);
    fetch(`/api/company-search?q=${encodeURIComponent(q)}`)
      .then((r) => r.json())
      .then((d) => { if (alive) setResults(d.results || []); })
      .catch(() => {})
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [q]);

  const list = q.length >= 1 ? results : suggested;

  return (
    <div className="space-y-4">
      <div className="ref-card p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-[20px] font-bold text-[#10264B]">Company Fundamentals</h1>
            <p className="text-[12.5px] text-[#526581]">
              Search any NEPSE-listed company for EPS, P/E, Book Value, Dividend, and Quarterly Financials.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Link href="/ai-analysis" className="rounded-[6px] bg-[#0866E8] px-3 py-1.5 text-[12px] font-semibold text-white hover:bg-[#0757C8]">AI Stock Analysis</Link>
            <Link href="/about-stock" className="rounded-[6px] border border-[#DCE6F5] bg-[#F4F8FF] px-3 py-1.5 text-[12px] font-semibold text-[#10264B] hover:bg-[#EAF2FF]">About Stock</Link>
          </div>
          <div className="flex w-full max-w-md items-center gap-2 rounded-[8px] border border-[#DCE6F5] bg-[#F4F8FF] px-3.5 py-2 focus-within:border-[#0866E8]">
            <svg width={16} height={16} viewBox="0 0 24 24" fill="none" stroke="#526581" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M11 11m-7 0a7 7 0 1014 0 7 7 0 10-14 0M21 21l-4.3-4.3" />
            </svg>
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Search company name or symbol (e.g. NABIL, HRL)..."
              className="flex-1 bg-transparent text-[13.5px] font-medium text-[#10264B] placeholder-[#7C8BA3] outline-none"
            />
            {q && (
              <button type="button" onClick={() => setQ("")} className="text-xs font-semibold text-[#526581] hover:text-[#10264B]">
                Clear
              </button>
            )}
          </div>
        </div>
      </div>

      {loading && (
        <div className="grid gap-3">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="ref-card p-4 space-y-2">
              <Skeleton className="h-4 w-20" />
              <Skeleton className="h-3 w-40" />
            </div>
          ))}
        </div>
      )}

      {!loading && list.length > 0 && (
        <div>
          <div className="mb-2.5 text-[12.5px] font-semibold text-[#526581]">
            {q.length >= 1 ? `Search results for "${q}"` : "Top Companies by Market Cap"}
          </div>
          <div className="grid gap-3">
            {list.map((r) => (
              <button
                key={r.symbol}
                type="button"
                onClick={() => onSelect(r.symbol)}
                className="ref-card flex items-start justify-between gap-3 p-4 text-left transition-colors hover:border-[#0866E8] hover:bg-[#F4F8FF]"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-[8px] bg-[#EAF2FF] text-[10.5px] font-extrabold text-[#0757C8]">
                      {r.symbol.slice(0, 3)}
                    </span>
                    <div className="min-w-0">
                      <div className="truncate text-[14.5px] font-bold text-[#10264B]">{r.symbol}</div>
                      <div className="truncate text-[11.5px] text-[#526581]">{r.company_name}</div>
                    </div>
                  </div>
                  {r.sector && (
                    <div className="mt-2 inline-block rounded bg-[#F4F8FF] px-2 py-0.5 text-[10.5px] font-medium text-[#526581]">
                      {r.sector}
                    </div>
                  )}
                </div>
                <div className="shrink-0 text-right tabular-nums">
                  <div className="text-[11px] text-[#7C8BA3]">P/E</div>
                  <div className="text-[13.5px] font-bold text-[#0866E8]">
                    {r.pe_ratio !== null ? r.pe_ratio.toFixed(1) : "\u2014"}
                  </div>
                  {r.eps !== null && (
                    <div className="mt-1 text-[10.5px] text-[#526581]">EPS {r.eps.toFixed(1)}</div>
                  )}
                </div>
              </button>
            ))}
          </div>
        </div>
      )}

      {q.length >= 1 && !loading && results.length === 0 && (
        <div className="ref-card py-12 text-center text-sm text-[#7C8BA3]">
          No companies match &ldquo;{q}&rdquo;. Try another symbol or name.
        </div>
      )}
    </div>
  );
}

// ─── Detail Panel (matches Fundamental Reference Layout) ─────────────────

function DetailPanel({ symbol, onBack }: { symbol: string; onBack: () => void }) {
  const [data, setData] = useState<{ fundamental: CompanyFundamental; news: CompanyNews[] } | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    fetch(`/api/company-detail/${encodeURIComponent(symbol)}`)
      .then((r) => r.json())
      .then((d) => { if (alive) setData(d); })
      .catch(() => {})
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [symbol]);

  if (loading) {
    return (
      <div className="space-y-4">
        <div className="ref-card p-6"><Skeleton className="h-8 w-64" /></div>
        <div className="grid gap-4">
          <div className="ref-card p-6"><Skeleton className="h-32 w-full" /></div>
          <div className="ref-card p-6"><Skeleton className="h-32 w-full" /></div>
        </div>
      </div>
    );
  }

  if (!data?.fundamental) {
    return (
      <div className="ref-card py-16 text-center">
        <p className="text-sm font-semibold text-[#10264B]">No fundamental data found for {symbol}</p>
        <button type="button" onClick={onBack} className="mt-3 rounded-[8px] bg-[#0866E8] px-4 py-2 text-xs font-semibold text-white">
          ← Back to Companies
        </button>
      </div>
    );
  }

  const f = data.fundamental;
  const peTone =
    f.pe_ratio !== null
      ? f.pe_ratio < 15
        ? { bg: "var(--positive-soft)", fg: "var(--positive)", label: "Undervalued" }
        : f.pe_ratio < 25
          ? { bg: "#FEF3C7", fg: "#B45309", label: "Fair Value" }
          : { bg: "var(--negative-soft)", fg: "var(--negative)", label: "High Valuation" }
      : null;

  const isUp = (f.change_pct ?? 0) >= 0;

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-1.5 rounded-[8px] border border-[#DCE6F5] bg-white px-3 py-1.5 text-[12.5px] font-semibold text-[#10264B] hover:bg-[#EAF2FF]"
        >
          ← Back to Search
        </button>
        <div className="text-[11.5px] text-[#7C8BA3]">
          Source: {f.source || "NEPSE"} {f.last_updated ? `· Updated: ${f.last_updated}` : ""}
        </div>
      </div>

      {/* Row 1: Company Identity & Key Market Figures */}
      <section className="ref-card p-3">
        <div className="flex flex-col gap-3">
          <div className="flex min-w-0 items-center gap-3">
            <div className="grid h-12 w-12 shrink-0 place-items-center rounded-[10px] border border-[#DCE6F5] bg-[#F4F8FF] text-[12px] font-extrabold text-[#002863]">
              {f.symbol}
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="truncate text-[17px] font-extrabold text-[#10264B]">
                  {f.company_name}
                </h1>
                {peTone && (
                  <span
                    className="rounded-full px-2.5 py-0.5 text-[11px] font-bold"
                    style={{ background: peTone.bg, color: peTone.fg }}
                  >
                    {peTone.label}
                  </span>
                )}
              </div>
              <div className="mt-0.5 text-[13px] font-semibold text-[#526581]">{f.symbol}</div>
              {f.sector && (
                <div className="mt-1 inline-flex items-center gap-1.5 text-[12.5px] text-[#526581]">
                  <span className="rounded bg-[#EAF2FF] px-2 py-0.5 text-[11px] font-semibold text-[#0757C8]">
                    {f.sector}
                  </span>
                  {f.last_traded_on && <span className="text-[#7C8BA3]">Last traded: {f.last_traded_on}</span>}
                </div>
              )}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-4 border-t border-[#DCE6F5] pt-3">
            <div>
              <div className="text-[12px] font-medium text-[#526581]">Current Price</div>
              <div
                className="mt-0.5 text-[22px] font-extrabold tabular-nums"
                style={{ color: f.change_pct !== null ? (isUp ? "var(--positive)" : "var(--negative)") : "var(--text-primary)" }}
              >
                {f.market_price !== null ? `Rs. ${f.market_price.toLocaleString("en-IN", { maximumFractionDigits: 2 })}` : "\u2014"}
              </div>
              {f.change_pct !== null && (
                <div
                  className="text-[12px] font-semibold tabular-nums"
                  style={{ color: isUp ? "var(--positive)" : "var(--negative)" }}
                >
                  {isUp ? "▲ +" : "▼ "}{f.change_pct.toFixed(2)}%
                </div>
              )}
            </div>

            <div>
              <div className="text-[12px] font-medium text-[#526581]">52 Week Range</div>
              <div className="mt-1 text-[15px] font-bold tabular-nums text-[#10264B]">
                {f.fifty_two_week_range || "\u2014"}
              </div>
            </div>

            <div>
              <div className="text-[12px] font-medium text-[#526581]">120D Average</div>
              <div className="mt-1 text-[15px] font-bold tabular-nums text-[#10264B]">
                {f.avg_120day !== null ? `Rs. ${f.avg_120day.toLocaleString("en-IN")}` : "\u2014"}
              </div>
            </div>

            <div>
              <div className="text-[12px] font-medium text-[#526581]">Market Cap</div>
              <div className="mt-1 text-[16px] font-extrabold tabular-nums text-[#10264B]">
                {f.market_cap !== null ? `Rs. ${fmt(f.market_cap)}` : "\u2014"}
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Row 2: Key Financial Highlights (left) + Price Chart Link Panel (right) */}
      <div className="grid grid-cols-1 gap-3">
        <section className="ref-card p-3">
          <div className="ref-card-header">
            <h2 className="ref-card-title">
              <svg width={18} height={18} viewBox="0 0 24 24" fill="none" stroke="#0866E8" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M4 20V10M10 20V4M16 20v-6M22 20H2" />
              </svg>
              Key Financial Highlights
            </h2>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <HighlightTile label="EPS (Annualized)" value={f.eps !== null ? f.eps.toFixed(2) : "\u2014"} />
            <HighlightTile label="P/E Ratio" value={f.pe_ratio !== null ? f.pe_ratio.toFixed(2) : "\u2014"} />
            <HighlightTile label="Book Value / Share" value={f.book_value !== null ? f.book_value.toFixed(2) : "\u2014"} />
            <HighlightTile label="P/BV Ratio" value={f.pbv !== null ? f.pbv.toFixed(2) : "\u2014"} />
            <HighlightTile label="ROE" value={f.roe !== null ? `${f.roe.toFixed(2)}%` : "\u2014"} />
            <HighlightTile label="Dividend (%)" value={f.dividend_pct !== null ? `${f.dividend_pct}%` : "\u2014"} />
          </div>
        </section>

        <section className="ref-card flex flex-col justify-between p-3">
          <div className="ref-card-header">
            <h2 className="ref-card-title">
              <svg width={18} height={18} viewBox="0 0 24 24" fill="none" stroke="#0866E8" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M3 17l6-6 4 4 8-8M17 7h4v4" />
              </svg>
              Price Chart &amp; Trading Data
            </h2>
            <Link
              href={`/chart?symbol=${encodeURIComponent(f.symbol)}`}
              className="rounded-[6px] bg-[#0866E8] px-3 py-1.5 text-[12px] font-semibold text-white hover:bg-[#0757C8]"
            >
              Open Advanced Chart →
            </Link>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <HighlightTile label="Paid-Up Capital" value={f.paid_up_capital !== null ? fmt(f.paid_up_capital) : "\u2014"} neutral />
            <HighlightTile label="Shares Outstanding" value={f.shares_outstanding !== null ? fmt(f.shares_outstanding) : "\u2014"} neutral />
            <HighlightTile label="30D Avg Volume" value={f.avg_30day_volume !== null ? Number(f.avg_30day_volume).toLocaleString("en-IN") : "\u2014"} neutral />
            <HighlightTile label="Bonus Share %" value={f.bonus_pct !== null ? `${f.bonus_pct}%` : "\u2014"} neutral />
            <HighlightTile label="Right Share %" value={f.right_share_pct !== null ? `${f.right_share_pct}%` : "\u2014"} neutral />
            <HighlightTile label="1Y Yield" value={f.year_yield !== null ? `${f.year_yield.toFixed(2)}%` : "\u2014"} neutral />
          </div>
        </section>
      </div>

      {/* Row 3: Financial Summary Table (left 8 cols) + Quick Links (right 4 cols) */}
      <div className="grid grid-cols-1 gap-3">
        <section className="ref-card p-3">
          <div className="ref-card-header">
            <h2 className="ref-card-title">
              <svg width={18} height={18} viewBox="0 0 24 24" fill="none" stroke="#0866E8" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M3 5h18v14H3V5zm0 5h18M9 10v9" />
              </svg>
              Financial Summary {f.eps_fy ? `(FY ${f.eps_fy})` : ""}
            </h2>
          </div>
          <div className="overflow-x-auto rounded-[8px] border border-[#DCE6F5]">
            <table className="ref-table w-full text-left">
              <thead>
                <tr>
                  <th className="px-3.5 py-2.5">Particulars</th>
                  <th className="px-3.5 py-2.5 text-right">Q1</th>
                  <th className="px-3.5 py-2.5 text-right">Q2</th>
                  <th className="px-3.5 py-2.5 text-right">Q3</th>
                  <th className="px-3.5 py-2.5 text-right">Q4</th>
                  <th className="px-3.5 py-2.5 text-right">Current</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td className="px-3.5 py-2.5 font-semibold text-[#10264B]">Quarterly EPS (Rs.)</td>
                  <td className="px-3.5 py-2.5 text-right">{f.q1_growth_pct !== null ? f.q1_growth_pct.toFixed(2) : "\u2014"}</td>
                  <td className="px-3.5 py-2.5 text-right">{f.q2_growth_pct !== null ? f.q2_growth_pct.toFixed(2) : "\u2014"}</td>
                  <td className="px-3.5 py-2.5 text-right">{f.q3_growth_pct !== null ? f.q3_growth_pct.toFixed(2) : "\u2014"}</td>
                  <td className="px-3.5 py-2.5 text-right">{f.q4_growth_pct !== null ? f.q4_growth_pct.toFixed(2) : "\u2014"}</td>
                  <td className="px-3.5 py-2.5 text-right font-bold text-[#0866E8]">
                    {f.eps !== null ? f.eps.toFixed(2) : "\u2014"}
                  </td>
                </tr>
                <tr>
                  <td className="px-3.5 py-2.5 font-semibold text-[#10264B]">Net Profit</td>
                  <td colSpan={4} className="px-3.5 py-2.5 text-right text-[#7C8BA3]">Latest reported</td>
                  <td className="px-3.5 py-2.5 text-right font-bold text-[#10264B]">{fmt(f.net_profit)}</td>
                </tr>
                <tr>
                  <td className="px-3.5 py-2.5 font-semibold text-[#10264B]">Debt / Equity</td>
                  <td colSpan={4} className="px-3.5 py-2.5 text-right text-[#7C8BA3]">Leverage ratio</td>
                  <td className="px-3.5 py-2.5 text-right font-bold text-[#10264B]">
                    {f.debt_equity !== null ? f.debt_equity.toFixed(2) : "\u2014"}
                  </td>
                </tr>
                <tr>
                  <td className="px-3.5 py-2.5 font-semibold text-[#10264B]">Book Value (Rs.)</td>
                  <td colSpan={4} className="px-3.5 py-2.5 text-right text-[#7C8BA3]">Net worth per share</td>
                  <td className="px-3.5 py-2.5 text-right font-bold text-[#10264B]">
                    {f.book_value !== null ? f.book_value.toFixed(2) : "\u2014"}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </section>

        <section className="ref-card p-3">
          <div className="ref-card-header">
            <h2 className="ref-card-title">
              <svg width={18} height={18} viewBox="0 0 24 24" fill="none" stroke="#0866E8" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M10 13a5 5 0 007.54.54l3-3a5 5 0 00-7.07-7.07l-1.72 1.71M14 11a5 5 0 00-7.54-.54l-3 3a5 5 0 007.07 7.07l1.71-1.71" />
              </svg>
              Quick Links
            </h2>
          </div>
          <div className="grid grid-cols-1 gap-2">
            {[
              { label: "Financial Reports", href: "/fundamental/reports" },
              { label: "Dividend Analysis", href: "/fundamental/dividend-analysis" },
              { label: "Stock vs Industry", href: "/fundamental/stock-vs-industry" },
              { label: "Compare Stocks", href: "/fundamental/compare" },
              { label: "Price Chart", href: `/chart?symbol=${encodeURIComponent(f.symbol)}` },
              { label: "Company Overview", href: `/stock/${encodeURIComponent(f.symbol)}` },
            ].map((item) => (
              <Link
                key={item.href}
                href={item.href}
                className="flex items-center justify-center rounded-[8px] border border-[#DCE6F5] bg-[#F4F8FF] px-3 py-2.5 text-center text-[12.5px] font-semibold text-[#10264B] transition-colors hover:border-[#0866E8] hover:bg-[#EAF2FF] hover:text-[#0757C8]"
              >
                {item.label}
              </Link>
            ))}
          </div>
        </section>
      </div>

      {/* Company News */}
      {data.news.length > 0 && (
        <section className="ref-card p-4">
          <div className="ref-card-header">
            <h2 className="ref-card-title">Latest News for {f.symbol}</h2>
          </div>
          <div className="divide-y divide-[#DCE6F5]">
            {data.news.slice(0, 5).map((n) => (
              <div key={n.id} className="py-2.5 first:pt-0 last:pb-0">
                <div className="text-[13.5px] font-semibold text-[#10264B]">{n.headline}</div>
                <div className="mt-0.5 text-[11px] text-[#7C8BA3]">{n.published_at}</div>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}

function HighlightTile({ label, value, neutral = false }: { label: string; value: string; neutral?: boolean }) {
  return (
    <div className="rounded-[8px] border border-[#DCE6F5] bg-[#F4F8FF] p-3">
      <div className="text-[11.5px] font-medium text-[#526581]">{label}</div>
      <div
        className="mt-1 text-[19px] font-extrabold tabular-nums"
        style={{ color: neutral ? "var(--text-primary)" : "var(--blue-600)" }}
      >
        {value}
      </div>
    </div>
  );
}

// ─── Table View ───────────────────────────────────────────────────────────

function TableView({ searchQuery }: { searchQuery?: string }) {
  const [rows, setRows] = useState<CompanyFundamental[]>([]);
  const [total, setTotal] = useState(0);
  const [sort, setSort] = useState<SortKey>("symbol");
  const [dir, setDir] = useState<"asc" | "desc">("asc");
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [tableQ, setTableQ] = useState(searchQuery || "");
  const [selectedSymbol, setSelectedSymbol] = useState<string | null>(null);

  const fetchData = useCallback(async () => {
    setLoading(true);
    const params = new URLSearchParams({ sort, dir, page: String(page) });
    try {
      const res = await fetch(`/api/companies?${params}`);
      const d = await res.json();
      setRows(d.rows || []);
      setTotal(d.total || 0);
    } catch {}
    setLoading(false);
  }, [sort, dir, page]);

  useEffect(() => { fetchData(); }, [fetchData]);

  const toggleSort = (col: SortKey) => {
    if (sort === col) setDir((d) => (d === "asc" ? "desc" : "asc"));
    else { setSort(col); setDir("asc"); }
    setPage(1);
  };

  const filtered = tableQ
    ? rows.filter((r) => r.symbol.toLowerCase().includes(tableQ.toLowerCase()) || r.company_name.toLowerCase().includes(tableQ.toLowerCase()))
    : rows;

  const totalPages = Math.ceil(total / 100);

  if (selectedSymbol) {
    return <DetailPanel symbol={selectedSymbol} onBack={() => setSelectedSymbol(null)} />;
  }

  return (
    <div className="space-y-3">
      <div className="ref-card flex flex-wrap items-center justify-between gap-3 p-4">
        <div>
          <h1 className="text-[19px] font-bold text-[#10264B]">All Listed Companies</h1>
          <p className="text-[12px] text-[#526581]">{total} companies in database · Click any row for full details</p>
        </div>
        <div className="flex w-full max-w-sm items-center gap-2 rounded-[8px] border border-[#DCE6F5] bg-[#F4F8FF] px-3 py-2">
          <svg width={15} height={15} viewBox="0 0 24 24" fill="none" stroke="#526581" strokeWidth={2} aria-hidden="true">
            <path d="M11 11m-7 0a7 7 0 1014 0 7 7 0 10-14 0M21 21l-4.3-4.3" />
          </svg>
          <input
            value={tableQ}
            onChange={(e) => setTableQ(e.target.value)}
            placeholder="Filter by symbol or name..."
            className="flex-1 bg-transparent text-[13px] font-medium text-[#10264B] placeholder-[#7C8BA3] outline-none"
          />
          {tableQ && (
            <button type="button" onClick={() => setTableQ("")} className="text-xs font-semibold text-[#526581]">
              ✕
            </button>
          )}
        </div>
      </div>

      <div className="ref-card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="ref-table w-full text-left">
            <thead>
              <tr>
                {SORTABLE.map((col) => {
                  const numeric = !["symbol", "company_name", "sector"].includes(col);
                  return (
                    <th
                      key={col}
                      onClick={() => toggleSort(col)}
                      className={`cursor-pointer select-none px-3 py-2.5 transition hover:text-[#0866E8] ${numeric ? "text-right" : "text-left"}`}
                    >
                      {SORT_LABELS[col] || col}
                      {sort === col && <span className="ml-1">{dir === "asc" ? "↑" : "↓"}</span>}
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody>
              {filtered.map((r) => (
                <tr key={r.symbol} onClick={() => setSelectedSymbol(r.symbol)} className="cursor-pointer">
                  <td className="px-3 py-2.5 font-bold text-[#0757C8]">{r.symbol}</td>
                  <td className="max-w-[240px] truncate px-3 py-2.5 font-medium text-[#10264B]">{r.company_name}</td>
                  <td className="px-3 py-2.5 text-[#526581]">{r.sector || "\u2014"}</td>
                  <td className="px-3 py-2.5 text-right text-[#10264B]">{r.eps !== null ? r.eps.toFixed(2) : "\u2014"}</td>
                  <td className="px-3 py-2.5 text-right text-[#10264B]">{r.pe_ratio !== null ? r.pe_ratio.toFixed(2) : "\u2014"}</td>
                  <td className="px-3 py-2.5 text-right text-[#10264B]">{r.paid_up_capital !== null ? fmt(r.paid_up_capital) : "\u2014"}</td>
                  <td className="px-3 py-2.5 text-right text-[#10264B]">{r.book_value !== null ? r.book_value.toFixed(2) : "\u2014"}</td>
                  <td className="px-3 py-2.5 text-right text-[#10264B]">{r.dividend_pct !== null ? `${r.dividend_pct}%` : "\u2014"}</td>
                  <td className="px-3 py-2.5 text-right font-semibold text-[#10264B]">{r.market_cap !== null ? fmt(r.market_cap) : "\u2014"}</td>
                  <td className="px-3 py-2.5 text-right text-[#10264B]">{r.bonus_pct !== null ? `${r.bonus_pct}%` : "\u2014"}</td>
                  <td className="px-3 py-2.5 text-right text-[#10264B]">{r.right_share_pct !== null ? `${r.right_share_pct}%` : "\u2014"}</td>
                  <td className="px-3 py-2.5 text-right text-[#10264B]">{r.avg_30day_volume !== null ? Number(r.avg_30day_volume).toLocaleString("en-IN") : "\u2014"}</td>
                  <td className="px-3 py-2.5 text-right text-[#10264B]">{r.market_price !== null ? r.market_price.toFixed(2) : "\u2014"}</td>
                  <td className="px-3 py-2.5 text-right text-[#10264B]">{r.change_pct !== null ? `${r.change_pct.toFixed(2)}%` : "\u2014"}</td>
                  <td className="px-3 py-2.5 text-right text-[#10264B]">{r.year_yield !== null ? `${r.year_yield.toFixed(2)}%` : "\u2014"}</td>
                  <td className="px-3 py-2.5 text-right text-[#10264B]">{r.avg_120day !== null ? r.avg_120day.toFixed(2) : "\u2014"}</td>
                  <td className="px-3 py-2.5 text-right text-[#10264B]">{r.eps_fy || "\u2014"}</td>
                  <td className="px-3 py-2.5 text-right text-[#10264B]">{r.eps_quarter !== null ? `Q${r.eps_quarter}` : "\u2014"}</td>
                  <td className="px-3 py-2.5 text-right text-[#10264B]">{r.shares_outstanding !== null ? fmt(r.shares_outstanding) : "\u2014"}</td>
                  <td className="px-3 py-2.5 text-right text-[#10264B]">{r.pbv !== null ? r.pbv.toFixed(2) : "\u2014"}</td>
                  <td className="px-3 py-2.5 text-right text-[#7C8BA3]">{r.last_updated || "\u2014"}</td>
                </tr>
              ))}
              {filtered.length === 0 && !loading && (
                <tr><td colSpan={21} className="py-12 text-center text-sm text-[#7C8BA3]">No companies found.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {!tableQ && totalPages > 1 && (
        <div className="flex items-center justify-center gap-2">
          <button
            type="button"
            onClick={() => setPage((p) => Math.max(1, p - 1))}
            disabled={page <= 1}
            className="rounded-[8px] border border-[#DCE6F5] bg-white px-3 py-1.5 text-xs font-semibold text-[#10264B] hover:bg-[#EAF2FF] disabled:opacity-40"
          >
            ← Prev
          </button>
          <span className="text-xs font-medium text-[#526581]">Page {page} of {totalPages} ({total} companies)</span>
          <button
            type="button"
            onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
            disabled={page >= totalPages}
            className="rounded-[8px] border border-[#DCE6F5] bg-white px-3 py-1.5 text-xs font-semibold text-[#10264B] hover:bg-[#EAF2FF] disabled:opacity-40"
          >
            Next →
          </button>
        </div>
      )}

      {loading && <div className="text-center text-xs text-[#7C8BA3]">Loading companies...</div>}
    </div>
  );
}

// ─── Main Page ────────────────────────────────────────────────────────────

function FundamentalContent() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const viewParam = searchParams?.get("view");
  const initialSymbol = searchParams?.get("symbol");
  const view: "search" | "table" = viewParam === "table" ? "table" : "search";
  const [selectedSymbol, setSelectedSymbol] = useState<string | null>(initialSymbol ? initialSymbol.toUpperCase() : null);

  useEffect(() => {
    if (initialSymbol) setSelectedSymbol(initialSymbol.toUpperCase());
  }, [initialSymbol]);

  const switchView = (next: "search" | "table") => {
    setSelectedSymbol(null);
    router.push(`/fundamental?view=${next}`);
  };

  return (
    <div className="mx-auto w-full max-w-[1600px] space-y-4">
      {view === "search" ? (
        selectedSymbol ? (
          <DetailPanel symbol={selectedSymbol} onBack={() => setSelectedSymbol(null)} />
        ) : (
          <SearchView onSelect={(s) => setSelectedSymbol(s)} />
        )
      ) : (
        <TableView />
      )}
      <div className="flex justify-center pt-1">
        <button
          type="button"
          onClick={() => switchView(view === "search" ? "table" : "search")}
          className="text-[12px] font-semibold text-[#0866E8] hover:underline"
        >
          {view === "search" ? "Switch to All Companies Table →" : "← Switch to Company Search"}
        </button>
      </div>
    </div>
  );
}

export default function FundamentalPage() {
  return (
    <Suspense fallback={<div className="p-6 text-center text-sm text-[#7C8BA3]">Loading fundamentals...</div>}>
      <FundamentalContent />
    </Suspense>
  );
}
