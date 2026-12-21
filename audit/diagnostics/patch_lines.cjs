const fs = require("node:fs");
const p = "D:/nepse/Action_Nepse_Backup/src/lib/backtest/engine.ts";
const lines = fs.readFileSync(p, "utf8").split("\n");
// replace lines 108..130 (1-indexed) -> indices 107..129
const newBlock = `      candidates.push({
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
const start = 107; // 0-indexed line 108
const end = 130; // 0-indexed line 131 (exclusive) -> lines 108..130
const before = lines.slice(0, start);
const after = lines.slice(end);
const out = before.concat(newBlock.split("\n")).concat(after);
fs.writeFileSync(p, out.join("\n"));
console.log("done");
