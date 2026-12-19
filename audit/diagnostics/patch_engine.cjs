const fs = require("node:fs");
const p = "D:/nepse/Action_Nepse_Backup/src/lib/backtest/engine.ts";
let s = fs.readFileSync(p, "utf8");
const old = `      trades.push({
        symbol,
        signalTime: entryBar.tradeDate,
        entryPrice: Number(entryPrice.toFixed(4)),
        stopLoss: Number(sl.toFixed(4)),
        target1: plan.target1,
        target2: plan.target2,
        target3: plan.target3,
        exitPrice: Number(exitAdj.toFixed(4)),
        exitReason,
        quantity: qty,
        grossPnl: Number(grossPnl.toFixed(2)),
        fees: Number(fees.toFixed(2)),
        slippage: Number((slippageEntry * qty + slippageExit * qty).toFixed(2)),
        netPnl: Number(netPnl.toFixed(2)),
        durationBars,
        ambiguous,
      });

      intervals.push({ symbol, entryDate: entryBar.tradeDate, exitDate: candles[exitIdx].tradeDate, entryPrice, qty, netPnl });

      // skip ahead to avoid overlapping trades
      i = exitIdx + 1;`;
const nw = `      candidates.push({
        symbol,
        entryDate: entryBar.tradeDate,
        exitDate: candles[exitIdx].tradeDate,
        entryPrice: Number(entryPrice.toFixed(4)),
        stopLoss: Number(sl.toFixed(4)),
        target1: plan.target1,
        target2: plan.target2,
        target3: plan.target3,
        exitPriceRaw: Number(exitPrice.toFixed(4)),
        exitPriceAdj: Number(exitAdj.toFixed(4)),
        exitReason,
        durationBars,
        ambiguous,
        riskPerShare: Number(riskPerShare.toFixed(4)),
        slippageEntry: Number(slippageEntry.toFixed(6)),
        slippageExit: Number(slippageExit.toFixed(6)),
        breakEven: plan.breakEven,
      });

      // skip ahead to avoid overlapping trades
      i = exitIdx + 1;`;
if (!s.includes(old)) { console.error("old not found"); process.exit(1); }
s = s.replace(old, nw, 1);
fs.writeFileSync(p, s);
console.log("done");
EOF
