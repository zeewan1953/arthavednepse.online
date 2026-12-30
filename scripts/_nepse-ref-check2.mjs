import { Nepse } from "@rumess/nepse-api";
const nepse = new Nepse();
const id = 131;
const hist = await nepse.requestGETAPI(`/api/nots/market/security/price/${id}?size=8&page=0`);
const content = hist?.content ?? [];
console.log("NEPSE history count:", content.length);
for (const c of content) {
  console.log(c.businessDate, "O", c.openPrice, "H", c.highPrice, "L", c.lowPrice, "C", c.closePrice, "V", c.totalTradedQuantity);
}
process.exit(0);
