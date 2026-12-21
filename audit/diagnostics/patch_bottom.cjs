const fs = require("node:fs");
const p = "D:/nepse/Action_Nepse_Backup/src/lib/backtest/engine.ts";
const lines = fs.readFileSync(p, "utf8").split("\n");
const start = lines.findIndex(l => l.includes("// Build daily mark-to-market"));
const end = lines.findIndex(l => l.includes("const metrics = computeMetrics"));
// replace from start to end (exclusive of metrics line)
const newBlock = `  // Capital accounting (cash + equity), risk from current equity
  const closeBySymbolDate = new Map<string, Map<string, number>>();
  for (const [sym, cs] of candlesBySymbol) {
    const m = new Map<string, number>();
    for (const c of cs) m.set(c.tradeDate, c.close);
    closeBySymbolDate.set(sym, m);
  }
  const allDates = [...new Set(Array.from(candlesBySymbol.values()).flatMap((cs: any[]) => cs.map((c: any) => c.tradeDate)))].sort();

  // sort candidates by entry date then symbol (deterministic)
  const sorted = [...candidates].sort((a, b) => a.entryDate < b.entryDate ? -1 : a.entryDate > b.entryDate ? 1 : a.symbol < b.symbol ? -1 : 1);

  const RISK_PCT = 1; // percent, unchanged
  const calcFees = (side: string, notional: number) => {
    // reuse imported calcFees? it is in scope
    return { total: 0 };
  };
  // We'll use the module-level calcFees if available; otherwise approximate 0.002
  let cash = 100000;
  const openPositions: any[] = [];
  let ruin = false;
  const rejected: any[] = [];
  const realizedTrades: any[] = [];

  function currentEquity(date: string): number {
    let openVal = 0;
    for (const p of openPositions) {
      const close = closeBySymbolDate.get(p.symbol)?.get(date);
      if (close != null) openVal += close * p.qty;
    }
    return cash + openVal;
  }

  for (const cand of sorted) {
    // close positions before or on entry date
    const stillOpen: any[] = [];
    for (const p of openPositions) {
      if (p.exitDate < cand.entryDate) {
        // realize at exit date price (use stored exit price)
        cash += p.exitPriceAdj * p.qty; // proceeds
        // subtract fees already accounted at entry? we account fees at entry; proceeds full
      } else {
        stillOpen.push(p);
      }
    }
    openPositions.length = 0;
    openPositions.push(...stillOpen);

    if (ruin) { rejected.push({ ...cand, reason: "RUIN" }); continue; }

    const eq = currentEquity(cand.entryDate);
    if (eq <= 0) { ruin = true; rejected.push({ ...cand, reason: "RUIN" }); continue; }

    const riskPerShare = cand.riskPerShare;
    const maxRisk = (eq * RISK_PCT) / 100;
    const qtyRisk = riskPerShare > 0 ? Math.floor(maxRisk / riskPerShare) : 0;
    const entryPrice = cand.entryPrice;
    // fee estimate 0.002 of notional
    const feeRate = 0.002;
    const qtyCash = Math.floor(cash / (entryPrice * (1 + feeRate)));
    const qty = Math.min(qtyRisk, qtyCash);
    const entryCost = entryPrice * qty * (1 + feeRate);

    if (qty < 1 || cash < entryCost) {
      rejected.push({ ...cand, reason: "INSUFFICIENT_CASH" });
      continue;
    }

    // deduct cash
    cash -= entryCost;

    const slippageTotal = (cand.slippageEntry + cand.slippageExit) * qty;
    const fees = (entryPrice * qty * 0.001) + (cand.exitPriceAdj * qty * 0.001); // approx
    const grossPnl = (cand.exitPriceAdj - entryPrice) * qty;
    const netPnl = grossPnl - fees - slippageTotal;

    const trade = {
      symbol: cand.symbol,
      signalTime: cand.entryDate,
      entryPrice: cand.entryPrice,
      stopLoss: cand.stopLoss,
      target1: cand.target1,
      target2: cand.target2,
      target3: cand.target3,
      exitPrice: cand.exitPriceAdj,
      exitReason: cand.exitReason,
      quantity: qty,
      grossPnl: Number(grossPnl.toFixed(2)),
      fees: Number(fees.toFixed(2)),
      slippage: Number(slippageTotal.toFixed(2)),
      netPnl: Number(netPnl.toFixed(2)),
      durationBars: cand.durationBars,
      ambiguous: cand.ambiguous,
    };
    trades.push(trade);
    openPositions.push({ symbol: cand.symbol, entryDate: cand.entryDate, exitDate: cand.exitDate, qty, entryPrice: cand.entryPrice, exitPriceAdj: cand.exitPriceAdj, pnl: netPnl });
  }

  // daily equity curve
  const dailyEquity: DailyEquityPoint[] = [];
  const open2: any[] = [];
  let realized2 = 0;
  for (const date of allDates) {
    const still: any[] = [];
    let unrealized = 0;
    for (const p of open2) {
      if (p.exitDate === date) {
        realized2 += p.pnl;
      } else {
        still.push(p);
        const close = closeBySymbolDate.get(p.symbol)?.get(date);
        if (close != null) unrealized += (close - p.entryPrice) * p.qty;
      }
    }
    for (const t of trades) {
      // find candidate entry date for this trade
    }
    // new entries: trades whose signalTime === date
    for (const t of trades) {
      if (t.signalTime === date && !open2.find((x:any)=>x._added)) {
        // add if not already added; track via a set
      }
    }
    // Simpler: rebuild open list from trades intervals
    open2.length = 0;
    open2.push(...still);
    // add trades starting this date
    for (const t of trades) {
      if (t.signalTime === date) {
        // find matching open position object
        const pos = openPositions.find((p:any) => p.symbol === t.symbol && p.entryDate === t.signalTime && !p._used);
        if (pos) { pos._used = true; open2.push(pos); }
      }
    }
    let openVal = 0;
    for (const p of open2) {
      const close = closeBySymbolDate.get(p.symbol)?.get(date);
      if (close != null) openVal += close * p.qty;
    }
    const equity = 100000 + realized2 + (open2.reduce((s:any,p:any) => {
      const close = closeBySymbolDate.get(p.symbol)?.get(date);
      return s + (close != null ? (close - p.entryPrice) * p.qty : 0);
    }, 0));
    const cashDay = equity - openVal;
    dailyEquity.push({ date, equity, realizedPnl: realized2, unrealizedPnl: equity - 100000 - realized2 });
  }

  // rejected count
  (global as any).__rejected = rejected;

  const metrics = computeMetrics(trades, dailyEquity);
  // attach rejected count to metrics
  (metrics as any).rejectedForCash = rejected.filter(r => r.reason === "INSUFFICIENT_CASH").length;
  (metrics as any).rejectedForRuin = rejected.filter(r => r.reason === "RUIN").length;
  return { runId, symbols: allSymbols, from: fromDate ?? "", to: toDate ?? "", trades, metrics };`;
// find start index
const si = lines.findIndex(l => l.startsWith("  // Build daily mark-to-market"));
const ei = lines.findIndex(l => l.startsWith("  const metrics = computeMetrics"));
const before = lines.slice(0, si);
const after = lines.slice(ei); // includes metrics line and return
const out = before.concat(newBlock.split("\n")).concat(after);
// remove the duplicate metrics line in 'after' since newBlock doesn't include it? after includes it, keep
fs.writeFileSync(p, out.join("\n"));
console.log("done", si, ei);