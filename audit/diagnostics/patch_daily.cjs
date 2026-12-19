const fs = require("node:fs");
const p = "D:/nepse/Action_Nepse_Backup/src/lib/backtest/engine.ts";
const lines = fs.readFileSync(p, "utf8").split("\n");
const start = lines.findIndex(l => l.trim() === "for (const date of allDates) {" && lines.indexOf(l) > 200);
// find the daily equity for loop: search for "const still: any[] = [];" 
const si = lines.findIndex(l => l.includes("const still: any[] = [];"));
const ei = lines.findIndex((l,i) => i>si && l.trim() === "}" && lines[i+1] && lines[i+1].includes("const metrics = computeMetrics") === false && i>260);
// find the line with dailyEquity.push then closing brace
let pushIdx = lines.findIndex(l => l.includes("dailyEquity.push({ date, equity"));
// the for loop ends after pushIdx + 1 (closing brace)
const loopEnd = pushIdx + 2;
const before = lines.slice(0, si - 1); // keep "for (const date..."? we need keep the for line
// Actually si-1 is "for (const date of allDates) {"
const forLineIdx = si - 1;
const newBlock = `  for (const date of allDates) {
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
    open2.length = 0;
    open2.push(...still);
    // add trades starting this date (from openPositions, not yet used)
    for (const pos of openPositions) {
      if (pos.entryDate === date && !pos._addedDaily) {
        pos._addedDaily = true;
        open2.push(pos);
      }
    }
    let openVal = 0;
    for (const p of open2) {
      const close = closeBySymbolDate.get(p.symbol)?.get(date);
      if (close != null) openVal += close * p.qty;
    }
    const equity = 100000 + realized2 + unrealized;
    dailyEquity.push({ date, equity, realizedPnl: realized2, unrealizedPnl: unrealized });
  }`;
const out = lines.slice(0, forLineIdx).concat(newBlock.split("\n")).concat(lines.slice(loopEnd));
fs.writeFileSync(p, out.join("\n"));
console.log("done");
