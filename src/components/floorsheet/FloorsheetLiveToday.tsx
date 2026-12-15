"use client";
import { useMemo, useState } from "react";
import Link from "next/link";
import { usePoll } from "@/lib/useLive";
import { num, npr } from "@/lib/format";
import type { FloorsheetLiveDay } from "@/lib/floorsheet-live";

const PAGE_SIZES = [25, 50, 100, 200] as const;

export default function FloorsheetLiveToday({ compact = false }: { compact?: boolean }) {
  const poll = usePoll<FloorsheetLiveDay & { available?: boolean; message?: string }>(
    "/api/floorsheet-live",
    120_000,
  );
  const data = poll.data;
  const rows = useMemo(() => data?.rows ?? [], [data]);
  const [contractFilter, setContractFilter] = useState("");
  const [symbolFilter, setSymbolFilter] = useState("");
  const [buyerFilter, setBuyerFilter] = useState("");
  const [sellerFilter, setSellerFilter] = useState("");
  const [pageSize, setPageSize] = useState<number>(50);
  const [page, setPage] = useState(0);

  const filtered = useMemo(() => {
    const c = contractFilter.trim();
    const s = symbolFilter.trim().toUpperCase();
    const b = buyerFilter.trim();
    const sl = sellerFilter.trim();
    return rows.filter((r) => {
      if (c && String(r.contractNo) !== c) return false;
      if (s && !r.symbol.includes(s)) return false;
      if (b && !r.buyer.includes(b)) return false;
      if (sl && !r.seller.includes(sl)) return false;
      return true;
    });
  }, [rows, contractFilter, symbolFilter, buyerFilter, sellerFilter]);

  const pageCount = Math.max(1, Math.ceil(filtered.length / pageSize));
  const safePage = Math.min(page, pageCount - 1);
  const pageRows = filtered.slice(safePage * pageSize, safePage * pageSize + pageSize);

  const reset = () => {
    setContractFilter(""); setSymbolFilter(""); setBuyerFilter(""); setSellerFilter(""); setPage(0);
  };
  const touch = (fn: (v: string) => void) => (v: string) => { fn(v); setPage(0); };

  const inputCls = "w-full rounded border border-border bg-background px-2 py-1.5 text-xs text-foreground outline-none focus:border-primary";
  const thCls = "px-2 py-2 text-left text-[10px] font-bold uppercase tracking-wide text-muted";
  const tdCls = "px-2 py-1.5 text-xs text-foreground";

  return (
    <section aria-label="Floorsheet Live Today" className="rounded-lg border border-border bg-surface">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-3 py-2.5">
        <div>
          <h2 className="text-sm font-bold text-foreground">Floorsheet Live Today</h2>
          <p className="text-[11px] text-muted">
            {data?.date
              ? `Stored contracts for ${data.date} · ${num(data.totalContracts)} contracts`
              : "Latest verified stored floorsheet day"}
            {data && data.droppedInvalid > 0 ? ` · ${num(data.droppedInvalid)} invalid rows skipped` : ""}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <span className="text-[11px] text-muted">
            {poll.loading ? "Loading…" : `Total Quantity: ${data ? num(data.totalQuantity) : "-"}`}
          </span>
          <span className="text-[11px] text-muted">
            Total Amount: {data ? `Rs. ${npr(data.totalAmount)}` : "-"}
          </span>
          <button onClick={() => poll.refresh()} className="rounded border border-border px-2 py-1 text-[11px] font-semibold text-foreground hover:border-primary">
            Refresh
          </button>
        </div>
      </div>

      <div className="grid gap-2 border-b border-border px-3 py-2.5 sm:grid-cols-4">
        <label className="text-[10px] font-bold uppercase tracking-wide text-muted">
          Contract Number
          <input value={contractFilter} onChange={(e) => touch(setContractFilter)(e.target.value)} placeholder="Exact number" inputMode="numeric" className={inputCls} />
        </label>
        <label className="text-[10px] font-bold uppercase tracking-wide text-muted">
          Stock Symbol
          <input value={symbolFilter} onChange={(e) => touch(setSymbolFilter)(e.target.value)} placeholder="e.g. NABIL" className={inputCls} />
        </label>
        <label className="text-[10px] font-bold uppercase tracking-wide text-muted">
          Buyer
          <input value={buyerFilter} onChange={(e) => touch(setBuyerFilter)(e.target.value)} placeholder="Broker no." inputMode="numeric" className={inputCls} />
        </label>
        <label className="text-[10px] font-bold uppercase tracking-wide text-muted">
          Seller
          <input value={sellerFilter} onChange={(e) => touch(setSellerFilter)(e.target.value)} placeholder="Broker no." inputMode="numeric" className={inputCls} />
        </label>
      </div>

      <div className="flex flex-wrap items-center gap-2 px-3 py-2 text-[11px] text-muted">
        <label>
          Items Per Page{" "}
          <select
            value={pageSize}
            onChange={(e) => { setPageSize(Number(e.target.value)); setPage(0); }}
            className="rounded border border-border bg-background px-1 py-1 text-xs text-foreground"
          >
            {PAGE_SIZES.map((n) => <option key={n} value={n}>{n}</option>)}
          </select>
        </label>
        <button onClick={reset} className="rounded border border-border px-2 py-1 font-semibold text-foreground hover:border-primary">Filter Reset</button>
        <span>
          {filtered.length === rows.length
            ? `${num(filtered.length)} contracts`
            : `${num(filtered.length)} of ${num(rows.length)} contracts`}
        </span>
      </div>

      {poll.error && !data ? (
        <p className="px-3 py-6 text-center text-sm text-loss">Failed to load floorsheet: {poll.error}</p>
      ) : !data || poll.loading ? (
        <p className="px-3 py-6 text-center text-sm text-muted">Loading floorsheet…</p>
      ) : rows.length === 0 ? (
        <p className="px-3 py-6 text-center text-sm text-muted">
          {data.message ?? "No Data"}<br />
          <span className="text-[11px]">Data is saved daily at 3:10 PM NPT. Broker analysis data is not invented here.</span>
        </p>
      ) : filtered.length === 0 ? (
        <p className="px-3 py-6 text-center text-sm text-muted">No contracts match the filters.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[720px] border-collapse">
            <thead className="border-y border-border bg-surface-2">
              <tr>
                <th className={thCls}>SN</th>
                <th className={thCls}>Contract No.</th>
                <th className={thCls}>Stock Symbol</th>
                <th className={thCls}>Buyer</th>
                <th className={thCls}>Seller</th>
                <th className={thCls}>Quantity</th>
                <th className={thCls}>Rate (Rs)</th>
                <th className={thCls}>Amount (Rs)</th>
                {!compact && <th className={thCls}>Actions</th>}
              </tr>
            </thead>
            <tbody>
              {pageRows.map((r, i) => (
                <tr key={`${r.contractNo}-${r.symbol}-${r.buyer}-${r.seller}`} className="border-b border-border/60 hover:bg-surface-2">
                  <td className={tdCls}>{safePage * pageSize + i + 1}</td>
                  <td className={tdCls}>{r.contractNo}</td>
                  <td className={`${tdCls} font-bold`}>
                    <Link href={`/stock/${r.symbol}`} className="hover:text-primary">{r.symbol}</Link>
                  </td>
                  <td className={tdCls}>{r.buyer}</td>
                  <td className={tdCls}>{r.seller}</td>
                  <td className={tdCls}>{num(r.quantity)}</td>
                  <td className={tdCls}>{npr(r.rate)}</td>
                  <td className={tdCls}>{npr(r.amount)}</td>
                  {!compact && (
                    <td className={tdCls}>
                      <button
                        onClick={() => { setSymbolFilter(r.symbol); setBuyerFilter(r.buyer); setPage(0); }}
                        className="rounded border border-border px-1.5 py-0.5 text-[10px] font-semibold text-foreground hover:border-primary"
                      >
                        Filter stock
                      </button>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {filtered.length > 0 && pageCount > 1 && (
        <div className="flex items-center justify-between px-3 py-2.5 text-[11px] text-muted">
          <span>Page {safePage + 1} of {pageCount}</span>
          <span className="flex gap-1.5">
            <button disabled={safePage === 0} onClick={() => setPage(safePage - 1)} className="rounded border border-border px-2 py-1 font-semibold text-foreground disabled:opacity-40">Prev</button>
            <button disabled={safePage >= pageCount - 1} onClick={() => setPage(safePage + 1)} className="rounded border border-border px-2 py-1 font-semibold text-foreground disabled:opacity-40">Next</button>
          </span>
        </div>
      )}
    </section>
  );
}
