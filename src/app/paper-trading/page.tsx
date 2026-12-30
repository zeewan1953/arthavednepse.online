"use client";
import { useState, useEffect, useMemo, useCallback } from "react";
import Link from "next/link";
import { npr, num, pct, compact } from "@/lib/format";
import { usePoll } from "@/lib/useLive";
import { getUserId } from "@/lib/user-id";
import type { LiveMarketData } from "@/lib/types";
import { Logo } from "@/components/Logo";
import { VirtualTradeHistory } from "@/components/paper/VirtualTradeHistory";

type LiveResp = { data: LiveMarketData[]; count: number };

type Order = {
  id: number; symbol: string; side: "BUY" | "SELL"; limit_price: number; quantity: number;
  status: string; placed_at: number; expires_at: number; filled_at: number | null; filled_price: number | null;
};

type Holding = { symbol: string; quantity: number; avgBuyPrice: number; currentLtp: number | null; unrealizedPnl: number | null; unrealizedPnlPct: number | null };

type PortfolioResp = { cashBalance: number; totalEquity: number; totalReturnPct: number; holdings: Holding[] };

type Trade = { id: number; symbol: string; side: string; quantity: number; price: number; realized_pnl: number | null; fees: number; executed_at: number };

type PerfResp = {
  totalEquity: number; cashBalance: number; startingBalance: number; totalReturnPct: number;
  realizedPnl: number; totalFees: number; winRate: number | null; avgPnl: number | null;
  bestTrade: number | null; worstTrade: number | null; holdingCount: number; tradeCount: number;
  resetCount: number; lastResetAt: number | null; snapshots: { date: string; total_equity: number }[];
};

const DISCLAIMER = "Simulated performance using virtual capital. Past paper-trading results do not indicate real trading outcomes.";

function computeSignalScore(stock: LiveMarketData | undefined, all: LiveMarketData[]) {
  if (!stock) return null;
  const pctChg = stock.percentageChange ?? 0;
  const volume = stock.totalTradeQuantity ?? 0;
  const momentumScore = Math.min(100, Math.max(-100, pctChg * 10));
  const avgVolume = all.reduce((s, x) => s + (x.totalTradeQuantity ?? 0), 0) / Math.max(all.length, 1);
  const volumeRatio = avgVolume > 0 ? volume / avgVolume : 1;
  const smartMoneyScore = pctChg > 0 && volumeRatio > 1.5 ? Math.min(100, pctChg * 5 + volumeRatio * 10) : pctChg < 0 && volumeRatio > 1.5 ? Math.max(-100, pctChg * 5 - volumeRatio * 10) : 0;
  const orderFlow = pctChg > 2 ? "Buy Pressure" : pctChg < -2 ? "Sell Pressure" : "Neutral";
  return { momentumScore, smartMoneyScore, orderFlow };
}

function calcFees(side: "BUY" | "SELL", tradeValue: number) {
  const sebon = tradeValue * 0.00015;
  const brokerageRate = tradeValue >= 500_000 ? 0.0015 : 0.003;
  const brokerage = Math.max(50, tradeValue * brokerageRate);
  const dp = side === "SELL" ? 25 : 0;
  const total = sebon + brokerage + dp;
  return { sebon: Math.round(sebon * 100) / 100, brokerage: Math.round(brokerage * 100) / 100, dp, total: Math.round(total * 100) / 100 };
}

function ManualPaperTradingPage() {
  const [orders, setOrders] = useState<Order[]>([]);
  const [portfolio, setPortfolio] = useState<PortfolioResp | null>(null);
  const [history, setHistory] = useState<Trade[]>([]);
  const [perf, setPerf] = useState<PerfResp | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [plSym, setPlSym] = useState("");
  const [plSide, setPlSide] = useState<"BUY" | "SELL">("BUY");
  const [plPrice, setPlPrice] = useState("");
  const [plQty, setPlQty] = useState("");
  const [plErr, setPlErr] = useState("");

  const [resetConfirm, setResetConfirm] = useState(false);
  const [resetMsg, setResetMsg] = useState("");

  const [activeSubTab, setActiveSubTab] = useState<"history" | "performance">("history");
  const [toast, setToast] = useState<{ msg: string; type: "ok" | "err" } | null>(null);
  const [consensus, setConsensus] = useState<any>(null);

  const [triggers, setTriggers] = useState<any[]>([]);
  const showToast = (msg: string, type: "ok" | "err" = "ok") => { setToast({ msg, type }); setTimeout(() => setToast(null), 3000); };

  const live = usePoll<LiveResp>("/api/live", 30_000);
  const liveData = live.data?.data ?? [];

  const fetchAll = useCallback(async () => {
    try {
      const uid = getUserId();
      const hdrs = { "x-user-id": uid };
      const [oRes, pRes, hRes, perfRes] = await Promise.all([
        fetch("/api/paper-trading/orders?status=PENDING", { headers: hdrs }),
        fetch("/api/paper-trading/portfolio", { headers: hdrs }),
        fetch("/api/paper-trading/history", { headers: hdrs }),
        fetch("/api/paper-trading/performance", { headers: hdrs }),
      ]);
      if (oRes.ok) setOrders((await oRes.json()).orders ?? []);
      if (pRes.ok) setPortfolio(await pRes.json());
      if (hRes.ok) setHistory((await hRes.json()).trades ?? []);
      if (perfRes.ok) setPerf(await perfRes.json());
    } catch { setError("Failed to load data"); } finally { setLoading(false); }
  }, []);

  const fetchConsensus = useCallback(async () => {
    try {
      const r = await fetch("/api/paper-trading/consensus");
      if (r.ok) setConsensus(await r.json());
    } catch {}
  }, []);

  const [tmsPrompt, setTmsPrompt] = useState<{ side: "BUY" | "SELL"; symbol: string } | null>(null);
  const [tmsBrokerInput, setTmsBrokerInput] = useState("");
  const [bulkPrompt, setBulkPrompt] = useState<{ side: "BUY" | "SELL"; items: { symbol: string; qty: string; price: string }[] } | null>(null);
  const [bulkBrokerInput, setBulkBrokerInput] = useState("");
  const [bulkCollateralOk, setBulkCollateralOk] = useState(false);

  const openTmsPrompt = (side: "BUY" | "SELL", symbol: string) => {
    let broker = "";
    try { broker = (localStorage.getItem("paper:tms:broker") || "").padStart(2, "0"); } catch { /* ignore */ }
    setTmsBrokerInput(broker === "00" ? "" : broker);
    setTmsPrompt({ side, symbol });
  };

  const openBulkPrompt = (side: "BUY" | "SELL") => {
    const list = side === "BUY"
      ? (consensus?.consensus ?? []).filter((c: any) => c.direction === "BUY")
      : (consensus?.consensus ?? []).filter((c: any) => c.direction === "SELL");
    const items = list.map((c: any) => {
      const live = liveMap[c.symbol];
      const price = live?.lastTradedPrice ? String(live.lastTradedPrice) : "";
      return { symbol: c.symbol, qty: "10", price };
    });
    let broker = "";
    try { broker = (localStorage.getItem("paper:tms:broker") || "").padStart(2, "0"); } catch { /* ignore */ }
    setBulkBrokerInput(broker === "00" ? "" : broker);
    setBulkCollateralOk(false);
    setBulkPrompt({ side, items });
  };

  const confirmBulkBroker = async () => {
    if (!bulkPrompt) return;
    const n = bulkBrokerInput.trim().padStart(2, "0");
    if (!/^\d{2}$/.test(n) || Number(n) < 1 || Number(n) > 92) {
      window.alert("Invalid broker number. Use 01 to 92.");
      return;
    }
    if (!bulkCollateralOk) {
      window.alert("Please confirm you have sufficient collateral and DP holder status.");
      return;
    }
    const broker = n;
    try { localStorage.setItem("paper:tms:broker", broker); } catch { /* ignore */ }
    const { side, items } = bulkPrompt;
    setBulkPrompt(null);
    // Refresh prices for any missing
    const enriched = [...items];
    try {
      const r = await fetch("/api/market-all");
      const j = await r.json();
      const map: Record<string, any> = {};
      for (const x of (j.data ?? [])) map[x.symbol] = x;
      for (const it of enriched) {
        if (!it.price && map[it.symbol]?.ltp) it.price = String(map[it.symbol].ltp);
      }
    } catch { /* ignore */ }
    const orders = enriched.map((it) => ({ side, symbol: it.symbol, qty: it.qty || "10", price: it.price || "0" }));
    const b64 = btoa(JSON.stringify(orders));
    const cmd = `node scripts/tms-automate.mjs --broker=${broker} --data=${b64}`;
    navigator.clipboard?.writeText(cmd).catch(() => {});
    const url = `https://tms${broker}.nepsetms.com.np/tms/me/memberclientorderentry`;
    window.open(url, "_blank", "noopener,noreferrer");
    window.alert(`Copied bulk command for ${orders.length} orders.\n\nRun it in a terminal. Add --submit to auto-submit each, otherwise it fills and waits for your confirmation.`);
  };

  const confirmTmsBroker = async () => {
    if (!tmsPrompt) return;
    const n = tmsBrokerInput.trim().padStart(2, "0");
    if (!/^\d{2}$/.test(n) || Number(n) < 1 || Number(n) > 92) {
      window.alert("Invalid broker number. Use 01 to 92.");
      return;
    }
    const broker = n;
    try { localStorage.setItem("paper:tms:broker", broker); } catch { /* ignore */ }
    const { side, symbol } = tmsPrompt;
    setTmsPrompt(null);
    // Fetch the latest price so the command carries real values.
    let price = "";
    try {
      const r = await fetch("/api/market-all");
      const j = await r.json();
      const row = (j.data ?? []).find((x: any) => x.symbol === symbol);
      if (row?.ltp) price = String(row.ltp);
    } catch { /* ignore */ }
    const qty = "10"; // one lot
    const cmd = `node scripts/tms-automate.mjs --broker=${broker} --side=${side} --symbol=${symbol} --qty=${qty} --price=${price}`;
    navigator.clipboard?.writeText(cmd).catch(() => {});
    const url = `https://tms${broker}.nepsetms.com.np/tms/me/memberclientorderentry`;
    window.open(url, "_blank", "noopener,noreferrer");
    window.alert(`Copied: ${cmd}\n\nRun it in a terminal for auto-fill (login first in that browser profile).`);
  };
  const fetchTriggers = useCallback(async () => {
    try {
      const r = await fetch("/api/paper-trading/triggers");
      if (r.ok) setTriggers((await r.json()).triggers ?? []);
    } catch {}
  }, []);
  useEffect(() => { fetchAll(); fetchConsensus(); fetchTriggers(); }, [fetchAll, fetchConsensus, fetchTriggers]);
  // The cycle runs on the server; this page only reflects it. Poll so new
  // positions, orders and exits appear without a manual refresh.
  useEffect(() => {
    const id = setInterval(() => {
      if (document.visibilityState !== "visible") return;
      fetchAll();
      fetchConsensus();
      fetchTriggers();
    }, 60_000);
    return () => clearInterval(id);
  }, [fetchAll, fetchConsensus, fetchTriggers]);

  const liveMap = useMemo(() => {
    const m: Record<string, LiveMarketData> = {};
    for (const s of liveData) m[s.symbol] = s;
    return m;
  }, [liveData]);

  const orderValue = useMemo(() => {
    const price = Number(plPrice);
    const qty = Number(plQty);
    if (!price || !qty || qty <= 0 || !Number.isInteger(qty)) return null;
    const tradeValue = price * qty;
    const fees = calcFees(plSide, tradeValue);
    return { tradeValue, ...fees, net: plSide === "BUY" ? tradeValue + fees.total : tradeValue - fees.total };
  }, [plPrice, plQty, plSide]);

  const handlePlaceOrder = async () => {
    setPlErr("");
    if (!plSym.trim()) { setPlErr("Enter a symbol"); return; }
    const price = Number(plPrice);
    const qty = Number(plQty);
    if (!price || price <= 0) { setPlErr("Invalid price"); return; }
    if (!qty || qty <= 0 || !Number.isInteger(qty)) { setPlErr("Quantity must be a positive integer"); return; }
    const res = await fetch("/api/paper-trading/orders", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-user-id": getUserId() },
      body: JSON.stringify({ symbol: plSym.toUpperCase(), side: plSide, limitPrice: price, quantity: qty }),
    });
    if (!res.ok) { const err = await res.json(); setPlErr(err.error ?? "Failed"); showToast(err.error ?? "Failed", "err"); return; }
    setPlSym(""); setPlPrice(""); setPlQty("");
    showToast("Order placed");
    fetchAll();
  };

  const handleReset = async () => {
    setResetMsg("");
    const res = await fetch("/api/paper-trading/reset", { method: "POST", headers: { "Content-Type": "application/json", "x-user-id": getUserId() }, body: JSON.stringify({ confirmation: true }) });
    if (!res.ok) { const err = await res.json(); setResetMsg(err.error ?? "Reset failed"); showToast(err.error ?? "Reset failed", "err"); }
    else { setResetMsg("Account reset successfully!"); setResetConfirm(false); showToast("Account reset"); fetchAll(); }
  };

  if (loading) {
    return (
      <div className="mx-auto max-w-[1200px] px-4 py-6">
        <div className="flex items-center gap-3 mb-6">
          <div className="h-8 w-8 rounded-lg bg-primary animate-pulse" />
          <div className="h-5 w-40 animate-pulse rounded bg-surface-2" />
        </div>
        <div className="grid grid-cols-2 gap-3 mb-6">
          {[1,2,3,4].map(i => <div key={i} className="h-20 rounded-xl bg-surface-2 animate-pulse" />)}
        </div>
        <div className="h-96 rounded-xl bg-surface-2 animate-pulse" />
      </div>
    );
  }

  if (error) {
    return (
      <div className="mx-auto max-w-[1200px] px-4 py-6">
        <div className="rounded-xl border border-border bg-surface p-6 text-center">
          <p className="text-down font-semibold">{error}</p>
          <button onClick={fetchAll} className="mt-3 rounded-lg bg-primary px-4 py-2 text-sm font-bold text-text-inverse">Retry</button>
        </div>
      </div>
    );
  }

  const p = portfolio;

  return (
    <div className="mx-auto max-w-[1200px] px-4 py-6">
      {toast && (
        <div className={`fixed right-4 top-4 z-50 rounded-lg px-4 py-2 text-xs font-bold text-white shadow-lg ${toast.type === "ok" ? "bg-up" : "bg-down"}`}>{toast.msg}</div>
      )}
      {/* ── Header with Logo ── */}
      <div className="mb-6 flex items-center gap-3">
        <Link href="/" className="flex shrink-0 items-center">
          <Logo variant="medium" size={32} />
        </Link>
        <span className="text-muted">/</span>
        <div className="flex items-center gap-2">
          <h1 className="text-base font-extrabold text-foreground">Paper Trading</h1>
          <span className="rounded-md border border-amber-400/60 bg-amber-100 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wide text-amber-700 dark:bg-amber-900/30 dark:text-amber-300">DEMO</span>
        </div>
      </div>

      {/* ── Account Summary ── */}
      <div className="mb-4 flex flex-wrap items-start justify-between gap-2">
        <div>
          <div className="text-[10px] text-muted">Virtual Capital</div>
          <div className="text-xl font-black tabular-nums text-foreground">{p ? npr(p.cashBalance) : "—"}</div>
          <div className={`text-[10px] font-semibold ${p && p.totalReturnPct >= 0 ? "text-up" : "text-down"}`}>
            {p != null ? `${p.totalReturnPct >= 0 ? "+" : ""}${p.totalReturnPct.toFixed(2)}%` : "—"} all time
          </div>
        </div>
        <div className="flex items-center gap-3 text-right">
          <div>
            <div className="text-[10px] text-muted">Total Equity</div>
            <div className="text-lg font-black tabular-nums">{p ? npr(p.totalEquity) : "—"}</div>
          </div>
          <div>
            <div className="text-[10px] text-muted">Holdings</div>
            <div className="text-lg font-black tabular-nums">{p ? (p.holdings || []).length : "—"}</div>
          </div>
          <div>
            <div className="text-[10px] text-muted">Pending</div>
            <div className="text-lg font-black tabular-nums">{orders.length}</div>
          </div>
        </div>
      </div>

      {/* ── Auto Trading (Consensus) Panels ── */}
      <div className="mb-6 rounded-xl border border-border bg-surface p-4">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-sm font-bold text-foreground">Auto Trading — 10-Strategy Consensus</h2>
          <span className="rounded-md border border-border px-2 py-1 text-[9px] font-bold uppercase tracking-wide text-muted">
            Automatic · runs itself while the market is open
          </span>
        </div>
        <div className="grid gap-4">
          <div className="rounded-lg border border-border bg-surface-2 p-3">
            <div className="mb-2 flex items-center justify-between text-[10px] font-bold text-up"><span>LONG (BUY) — Qualified</span><button onClick={() => openBulkPrompt("BUY")} className="rounded bg-up px-2 py-0.5 text-[9px] font-bold text-text-inverse">Bulk Buy (TMS)</button></div>
            <div className="max-h-[200px] overflow-y-auto">
              {(consensus?.consensus ?? []).filter((c: any) => c.direction === "BUY").length === 0 ? (
                <div className="text-[10px] text-muted">No qualified BUY</div>
              ) : (
                <table className="w-full text-[9px]">
                  <thead className="text-left text-[9px] font-semibold uppercase text-muted"><tr><th className="py-1">Symbol</th><th>Votes</th><th>Supporting</th><th></th></tr></thead>
                  <tbody>
                    {(consensus?.consensus ?? []).filter((c: any) => c.direction === "BUY").map((c: any) => (
                      <tr key={c.symbol} className="border-t border-border">
                        <td className="py-1 font-bold text-foreground">{c.symbol}</td>
                        <td className="tabular-nums text-up">{c.buyVotes}/10</td>
                        <td className="text-muted truncate max-w-[120px]">{c.supporting?.join(", ")}</td>
                        <td className="py-1 text-right"><button onClick={() => openTmsPrompt("BUY", c.symbol)} className="rounded bg-primary px-2 py-0.5 text-[9px] font-bold text-text-inverse">TMS</button></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </div>
          <div className="rounded-lg border border-border bg-surface-2 p-3">
            <div className="mb-2 flex items-center justify-between text-[10px] font-bold text-down"><span>SHORT (SELL) — Qualified</span><button onClick={() => openBulkPrompt("SELL")} className="rounded bg-down px-2 py-0.5 text-[9px] font-bold text-text-inverse">Bulk Sell (TMS)</button></div>
            <div className="max-h-[200px] overflow-y-auto">
              {(consensus?.consensus ?? []).filter((c: any) => c.direction === "SELL").length === 0 ? (
                <div className="text-[10px] text-muted">No qualified SELL</div>
              ) : (
                <table className="w-full text-[9px]">
                  <thead className="text-left text-[9px] font-semibold uppercase text-muted"><tr><th className="py-1">Symbol</th><th>Votes</th><th>Supporting</th><th></th></tr></thead>
                  <tbody>
                    {(consensus?.consensus ?? []).filter((c: any) => c.direction === "SELL").map((c: any) => (
                      <tr key={c.symbol} className="border-t border-border">
                        <td className="py-1 font-bold text-foreground">{c.symbol}</td>
                        <td className="tabular-nums text-down">{c.sellVotes}/10</td>
                        <td className="text-muted truncate max-w-[120px]">{c.supporting?.join(", ")}</td>
                        <td className="py-1 text-right"><button onClick={() => openTmsPrompt("SELL", c.symbol)} className="rounded bg-primary px-2 py-0.5 text-[9px] font-bold text-text-inverse">TMS</button></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        </div>
        {consensus && <div className="mt-2 text-[9px] text-muted">Scanned {consensus.scanned} stocks, {consensus.qualified} qualified (threshold {consensus.threshold}/10). As of {consensus.asOf}.</div>}
      </div>

      {/* ── Place Order + Order Calculator ── */}
      <div className="mb-6 max-w-[420px]">
        <div className="rounded-xl border border-border bg-surface p-4">
          <h2 className="mb-3 text-sm font-bold text-foreground">Place Order</h2>
          <div className="space-y-2.5">
            <input type="text" value={plSym} onChange={(e) => setPlSym(e.target.value.toUpperCase())}
              onBlur={() => { const ltp = liveMap[plSym.trim().toUpperCase()]?.lastTradedPrice; if (ltp && !plPrice) setPlPrice(String(ltp)); }}
              placeholder="Symbol (e.g. NABIL)"
              className="w-full rounded-lg border border-border bg-background px-3 py-2 text-xs outline-none focus:border-primary placeholder:text-muted" />
            {plSym.trim() && liveMap[plSym.trim().toUpperCase()]?.lastTradedPrice != null && (
              <div className="text-[10px] text-muted">Live LTP: {npr(liveMap[plSym.trim().toUpperCase()].lastTradedPrice)}</div>
            )}
            <div className="flex gap-2">
              <button onClick={() => setPlSide("BUY")}
                className={`flex-1 rounded-lg py-2 text-xs font-bold transition ${plSide === "BUY" ? "bg-up text-text-inverse" : "border border-border text-muted hover:bg-surface-2"}`}>BUY</button>
              <button onClick={() => setPlSide("SELL")}
                className={`flex-1 rounded-lg py-2 text-xs font-bold transition ${plSide === "SELL" ? "bg-down text-text-inverse" : "border border-border text-muted hover:bg-surface-2"}`}>SELL</button>
            </div>
            <input type="number" value={plPrice} onChange={(e) => setPlPrice(e.target.value)}
              placeholder="Limit price (Rs)"
              className="w-full rounded-lg border border-border bg-background px-3 py-2 text-xs outline-none focus:border-primary placeholder:text-muted" />
            <input type="number" value={plQty} onChange={(e) => setPlQty(e.target.value)}
              placeholder="Quantity"
              className="w-full rounded-lg border border-border bg-background px-3 py-2 text-xs outline-none focus:border-primary placeholder:text-muted" />

            {/* Order Value Calculator */}
            {orderValue && (
              <div className="rounded-lg border border-border bg-surface-2 p-2.5 text-[10px] space-y-1">
                <div className="flex justify-between"><span className="text-muted">Trade Value</span><span className="font-semibold tabular-nums">{npr(orderValue.tradeValue)}</span></div>
                <div className="flex justify-between"><span className="text-muted">SEBON (0.015%)</span><span className="tabular-nums">{npr(orderValue.sebon)}</span></div>
                <div className="flex justify-between"><span className="text-muted">Brokerage{orderValue.tradeValue >= 500000 ? " (0.15%)" : " (0.30%)"}</span><span className="tabular-nums">{npr(orderValue.brokerage)}</span></div>
                {orderValue.dp > 0 && <div className="flex justify-between"><span className="text-muted">DP Charge</span><span className="tabular-nums">Rs 25.00</span></div>}
                <div className="border-t border-border pt-1 flex justify-between font-bold">
                  <span className="text-foreground">{plSide === "BUY" ? "Total Cost" : "Net Proceeds"}</span>
                  <span className={`tabular-nums ${plSide === "BUY" ? "text-down" : "text-up"}`}>{npr(orderValue.net)}</span>
                </div>
              </div>
            )}

            {plErr && <div className="text-[10px] text-down font-semibold">{plErr}</div>}
            <button onClick={handlePlaceOrder}
              className="w-full rounded-lg bg-primary py-2 text-xs font-bold text-text-inverse hover:opacity-90">
              Place {plSide} Order
            </button>
          </div>
        </div>

      </div>

      {/* ── Portfolio ── */}
      <div className="mb-6 rounded-xl border border-border bg-surface">
        <div className="border-b border-border px-4 py-2.5">
          <h2 className="text-sm font-bold text-foreground">Portfolio ({p ? (p.holdings || []).length : 0} holdings)</h2>
        </div>
        <div className="overflow-x-auto -mx-4">
          {!p || !p.holdings || p.holdings.length === 0 ? (
            <div className="px-4 py-8 text-center text-xs text-muted">No open positions</div>
          ) : (
            <table className="w-full min-w-[980px] text-[10px]">
              <thead className="bg-surface text-left text-[9px] font-semibold uppercase text-muted">
                <tr>
                  <th className="px-4 py-2">Symbol</th>
                  <th>Qty</th>
                  <th>WACC (Avg Cost)</th>
                  <th>Total Cost</th>
                  <th>LTP</th>
                  <th>Market Value</th>
                  <th>Unrealized P&L</th>
                  <th>Return %</th>
                  <th>Mom.</th>
                  <th>Smart $</th>
                  <th>Flow</th>
                </tr>
              </thead>
              <tbody>
                {p.holdings.map((h) => {
                  const liveStock = liveMap[h.symbol];
                  const sig = computeSignalScore(liveStock, liveData);
                  const marketVal = (h.currentLtp ?? h.avgBuyPrice) * h.quantity;
                  const totalCost = h.avgBuyPrice * h.quantity;
                  const retPct = h.currentLtp != null ? ((h.currentLtp - h.avgBuyPrice) / h.avgBuyPrice) * 100 : null;
                  return (
                    <tr key={h.symbol} className="border-t border-border hover:bg-surface-2">
                      <td className="px-4 py-2 font-bold text-foreground">{h.symbol}</td>
                      <td className="tabular-nums text-foreground">{num(h.quantity)}</td>
                      <td className="tabular-nums text-foreground font-semibold">{npr(h.avgBuyPrice)}</td>
                      <td className="tabular-nums text-foreground">{npr(totalCost)}</td>
                      <td className="tabular-nums">{h.currentLtp != null ? npr(h.currentLtp) : <span className="text-muted">—</span>}</td>
                      <td className="tabular-nums text-foreground">{npr(marketVal)}</td>
                      <td className={`tabular-nums font-semibold ${h.unrealizedPnl != null ? (h.unrealizedPnl >= 0 ? "text-up" : "text-down") : ""}`}>
                        {h.unrealizedPnl != null ? `${h.unrealizedPnl >= 0 ? "+" : ""}${npr(h.unrealizedPnl)}` : <span className="text-muted">—</span>}
                      </td>
                      <td className={`tabular-nums font-semibold ${retPct != null ? (retPct >= 0 ? "text-up" : "text-down") : ""}`}>
                        {retPct != null ? `${retPct >= 0 ? "+" : ""}${retPct.toFixed(2)}%` : <span className="text-muted">—</span>}
                      </td>
                      <td>{sig ? <span className={`font-semibold ${sig.momentumScore >= 0 ? "text-up" : "text-down"}`}>{sig.momentumScore.toFixed(0)}</span> : <span className="text-muted">—</span>}</td>
                      <td>{sig ? <span className={`font-semibold ${sig.smartMoneyScore >= 0 ? "text-up" : "text-down"}`}>{sig.smartMoneyScore.toFixed(0)}</span> : <span className="text-muted">—</span>}</td>
                      <td>{sig ? <span className={`font-semibold ${sig.orderFlow === "Buy Pressure" ? "text-up" : sig.orderFlow === "Sell Pressure" ? "text-down" : "text-muted"}`}>{sig.orderFlow}</span> : <span className="text-muted">—</span>}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      </div>

      {/* ── History & Performance ── */}
      <div className="mb-6 rounded-xl border border-border bg-surface">
        <div className="flex border-b border-border">
          <button onClick={() => setActiveSubTab("history")}
            className={`px-4 py-2.5 text-xs font-bold transition ${activeSubTab === "history" ? "border-b-2 border-primary text-primary" : "text-muted hover:text-foreground"}`}>Trade History</button>
          <button onClick={() => setActiveSubTab("performance")}
            className={`px-4 py-2.5 text-xs font-bold transition ${activeSubTab === "performance" ? "border-b-2 border-primary text-primary" : "text-muted hover:text-foreground"}`}>Performance</button>
        </div>

        {activeSubTab === "history" ? (
          history.length === 0 ? (
            <div className="px-4 py-8 text-center text-xs text-muted">No trades yet</div>
          ) : (
            <VirtualTradeHistory rows={history} />
          )
        ) : (
          <div className="p-4">
            <div className="mb-3 grid grid-cols-2 gap-2">
              <div className="rounded-lg border border-border bg-surface-2 p-3">
                <div className="text-[9px] text-muted">Total Return</div>
                <div className={`text-base font-black tabular-nums ${perf && perf.totalReturnPct >= 0 ? "text-up" : "text-down"}`}>
                  {perf ? `${perf.totalReturnPct >= 0 ? "+" : ""}${perf.totalReturnPct.toFixed(2)}%` : "—"}
                </div>
              </div>
              <div className="rounded-lg border border-border bg-surface-2 p-3">
                <div className="text-[9px] text-muted">Realized P&L</div>
                <div className={`text-base font-black tabular-nums ${perf && perf.realizedPnl >= 0 ? "text-up" : "text-down"}`}>
                  {perf ? `${perf.realizedPnl >= 0 ? "+" : ""}${npr(perf.realizedPnl)}` : "—"}
                </div>
              </div>
              <div className="rounded-lg border border-border bg-surface-2 p-3">
                <div className="text-[9px] text-muted">Total Fees Paid</div>
                <div className="text-base font-black tabular-nums text-muted">
                  {perf ? `(${npr(perf.totalFees)})` : "—"}
                </div>
              </div>
              <div className="rounded-lg border border-border bg-surface-2 p-3">
                <div className="text-[9px] text-muted">Win Rate</div>
                <div className="text-base font-black tabular-nums text-foreground">{perf && perf.winRate != null ? `${(perf.winRate * 100).toFixed(1)}%` : "—"}</div>
              </div>
            </div>
            <div className="mb-3 grid grid-cols-2 gap-2">
              <div className="rounded-lg border border-border bg-surface-2 p-3">
                <div className="text-[9px] text-muted">Avg P&L / Trade</div>
                <div className={`text-sm font-bold tabular-nums ${perf && perf.avgPnl != null ? (perf.avgPnl >= 0 ? "text-up" : "text-down") : ""}`}>
                  {perf && perf.avgPnl != null ? `${perf.avgPnl >= 0 ? "+" : ""}${npr(perf.avgPnl)}` : "—"}
                </div>
              </div>
              <div className="rounded-lg border border-border bg-surface-2 p-3">
                <div className="text-[9px] text-muted">Total Trades</div>
                <div className="text-sm font-bold tabular-nums text-foreground">{perf ? perf.tradeCount : "—"}</div>
              </div>
              <div className="rounded-lg border border-border bg-surface-2 p-3">
                <div className="text-[9px] text-muted">Best Trade</div>
                <div className="text-sm font-bold tabular-nums text-up">{perf && perf.bestTrade != null ? npr(perf.bestTrade) : "—"}</div>
              </div>
              <div className="rounded-lg border border-border bg-surface-2 p-3">
                <div className="text-[9px] text-muted">Worst Trade</div>
                <div className="text-sm font-bold tabular-nums text-down">{perf && perf.worstTrade != null ? npr(perf.worstTrade) : "—"}</div>
              </div>
            </div>

            {perf && perf.snapshots && perf.snapshots.length > 1 && (
              <div className="mb-3 rounded-lg border border-border bg-surface-2 p-3">
                <div className="mb-2 text-[10px] font-bold text-muted">Equity Curve</div>
                <div className="flex items-end gap-[2px]" style={{ height: 80 }}>
                  {perf.snapshots.map((s, i) => {
                    const values = perf.snapshots!.map(x => x.total_equity);
                    const min = Math.min(...values);
                    const max = Math.max(...values);
                    const range = max - min || 1;
                    const h = ((s.total_equity - min) / range) * 100;
                    const isPos = s.total_equity >= perf.startingBalance;
                    return (
                      <div key={s.date} className="flex-1 rounded-t transition hover:opacity-80"
                        style={{ height: `${Math.max(h, 2)}%`, background: isPos ? "#00cc44" : "#e60000" }}
                        title={`${s.date}: ${npr(s.total_equity)}`} />
                    );
                  })}
                </div>
              </div>
            )}

            <p className="text-[9px] text-muted italic">{DISCLAIMER}</p>
          </div>
        )}
      </div>

      {/* ── Trigger Log ── */}
      <div className="mb-6 rounded-xl border border-border bg-surface">
        <div className="border-b border-border px-4 py-2.5">
          <h2 className="text-sm font-bold text-foreground">Auto-Trade Trigger Log ({triggers.length})</h2>
        </div>
        <div className="max-h-[260px] overflow-x-auto overflow-y-auto">
          {triggers.length === 0 ? (
            <div className="px-4 py-8 text-center text-xs text-muted">No triggers yet (cron runs during market hours)</div>
          ) : (
            <table className="w-full min-w-[760px] text-[9px]">
              <thead className="sticky top-0 bg-surface text-left text-[9px] font-semibold uppercase text-muted">
                <tr><th className="px-4 py-2">Time</th><th>Symbol</th><th>Side</th><th>Price</th><th>Votes</th><th>Req Qty</th><th>Floorsheet</th><th>Pending</th><th>Status</th></tr>
              </thead>
              <tbody>
                {triggers.map((t) => (
                  <tr key={t.id} className="border-t border-border hover:bg-surface-2">
                    <td className="px-4 py-2 tabular-nums text-muted">{new Date(t.trigger_ts).toLocaleString("en-IN")}</td>
                    <td className="font-bold text-foreground">{t.symbol}</td>
                    <td className={`font-semibold ${t.side === "BUY" ? "text-up" : "text-down"}`}>{t.side}</td>
                    <td className="tabular-nums text-foreground">{npr(t.trigger_price)}</td>
                    <td className="tabular-nums text-foreground">{t.consensus_votes}/10</td>
                    <td className="tabular-nums text-foreground">{t.requested_qty}</td>
                    <td className="tabular-nums text-muted">{t.floorsheet_qty ?? "—"}</td>
                    <td className="tabular-nums text-muted">{t.pending_qty ?? 0}</td>
                    <td className={`font-semibold ${t.status === "OPENED" ? "text-up" : t.status === "REJECTED" ? "text-down" : "text-muted"}`}>{t.status}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>

      {/* ── Reset ── */}
      <div className="flex items-center justify-between rounded-xl border border-border bg-surface p-4">
        <div>
          <div className="text-xs font-bold text-foreground">Reset Account</div>
          <div className="text-[10px] text-muted">Clears holdings & cancels orders. Trade history preserved.</div>
        </div>
        {resetConfirm ? (
          <div className="flex items-center gap-2">
            <span className="text-[10px] font-semibold text-down">Sure?</span>
            <button onClick={handleReset} className="rounded-lg bg-down px-3 py-1.5 text-[10px] font-bold text-text-inverse hover:opacity-90">Confirm</button>
            <button onClick={() => setResetConfirm(false)} className="rounded-lg border border-border px-3 py-1.5 text-[10px] font-semibold text-muted hover:bg-surface-2">Cancel</button>
          </div>
        ) : (
          <button onClick={() => setResetConfirm(true)} className="rounded-lg border border-down px-3 py-1.5 text-[10px] font-semibold text-down hover:bg-down-bg">Reset</button>
        )}
      </div>
      {resetMsg && <div className="mt-2 text-center text-[10px] font-semibold text-up">{resetMsg}</div>}

      {tmsPrompt && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <div className="w-full max-w-sm rounded-xl border border-border bg-surface p-4 space-y-3">
            <h3 className="text-sm font-bold text-foreground">Choose broker for TMS</h3>
            <p className="text-xs text-muted">{tmsPrompt.side} {tmsPrompt.symbol} — pick broker number (01-92) before opening TMS.</p>
            <input
              value={tmsBrokerInput}
              onChange={(e) => setTmsBrokerInput(e.target.value)}
              placeholder="Broker number (e.g. 32)"
              className="w-full rounded-lg border border-border bg-background px-3 py-2 text-xs"
              autoFocus
            />
            <div className="flex gap-2">
              <button onClick={() => setTmsPrompt(null)} className="flex-1 rounded-lg border border-border py-2 text-xs font-bold text-foreground">Cancel</button>
              <button onClick={confirmTmsBroker} className="flex-1 rounded-lg bg-primary py-2 text-xs font-bold text-text-inverse">Open TMS</button>
            </div>
          </div>
        </div>
      )}

      {bulkPrompt && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <div className="w-full max-w-lg rounded-xl border border-border bg-surface p-4 space-y-3 max-h-[80vh] overflow-y-auto">
            <h3 className="text-sm font-bold text-foreground">Bulk {bulkPrompt.side} — {bulkPrompt.items.length} orders</h3>
            <p className="text-xs text-muted">Broker number (01-92) and confirm collateral/DP before opening TMS.</p>
            <input
              value={bulkBrokerInput}
              onChange={(e) => setBulkBrokerInput(e.target.value)}
              placeholder="Broker number (e.g. 32)"
              className="w-full rounded-lg border border-border bg-background px-3 py-2 text-xs"
              autoFocus
            />
            <div className="max-h-48 overflow-y-auto rounded border border-border">
              <table className="w-full text-[10px]">
                <thead className="bg-surface-2 text-muted"><tr><th className="p-1 text-left">Symbol</th><th className="p-1">Qty</th><th className="p-1">Price</th></tr></thead>
                <tbody>
                  {bulkPrompt.items.map((it, i) => (
                    <tr key={i} className="border-t border-border">
                      <td className="p-1 font-bold">{it.symbol}</td>
                      <td className="p-1 text-center">{it.qty}</td>
                      <td className="p-1 text-center">{it.price || "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <label className="flex items-center gap-2 text-xs text-foreground">
              <input type="checkbox" checked={bulkCollateralOk} onChange={(e) => setBulkCollateralOk(e.target.checked)} />
              I confirm sufficient collateral limit and DP holder status.
            </label>
            <div className="flex gap-2">
              <button onClick={() => setBulkPrompt(null)} className="flex-1 rounded-lg border border-border py-2 text-xs font-bold text-foreground">Cancel</button>
              <button onClick={confirmBulkBroker} className="flex-1 rounded-lg bg-primary py-2 text-xs font-bold text-text-inverse">Open TMS (copy bulk cmd)</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default function PaperTradingPage() {
  return <ManualPaperTradingPage/>;
}
