import { Nepse } from "@rumess/nepse-api";
const nepse = new Nepse();
const id = 131;
const hist = await nepse.requestGETAPI(`/api/nots/market/security/price/${id}?size=2000&page=0`);
const content = hist?.content ?? [];
console.log("NEPSE history count:", content.length);
if (content.length) {
  console.log("first:", content[content.length-1].businessDate, content[content.length-1].closePrice);
  console.log("last:", content[0].businessDate, content[0].closePrice);
}
process.exit(0);
