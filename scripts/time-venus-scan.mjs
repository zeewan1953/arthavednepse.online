import { venusScan } from "../src/lib/venus/paper.ts";
const t = Date.now();
const r = await venusScan();
console.log("buy", r.buy.length, "sell", r.sell.length, "ms", Date.now()-t);
