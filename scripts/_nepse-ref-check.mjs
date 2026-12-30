import { Nepse } from "@rumess/nepse-api";
const nepse = new Nepse();
// Resolve NABIL security id via keymap
const km = await nepse.getSecuritySymbolIdKeymap();
console.log("keymap has NABIL:", km?.get?.("NABIL"));
// Fetch price history by id 1? Need id. Let's try resolve via daily stats.
const stats = await nepse.requestGETAPI("/api/nots/securityDailyTradeStat/58");
const st = Array.isArray(stats) ? stats.find(s => s.symbol === "NABIL") : null;
console.log("daily stat NABIL:", JSON.stringify(st)?.slice(0,300));
const id = st?.securityId;
console.log("securityId:", id);
if (id) {
  const hist = await nepse.requestGETAPI(`/api/nots/market/security/price/${id}?size=5&page=0`);
  console.log("history:", JSON.stringify(hist)?.slice(0,1500));
}
process.exit(0);
