const H = { "User-Agent": "Mozilla/5.0", Accept: "application/json" };
async function getj(url) { const r = await fetch(url, { headers: H }); return r.json().catch(() => null); }
const tree = await getj("https://huggingface.co/api/datasets/AnkitSanjyal/nepse-market-data/tree/main/bars_1m?recursive=true");
const files = (tree ?? []).filter((f) => f.type === "file");
console.log("dates:", files.map((f) => f.path.split("=")[1]?.split("/")[0]).join(", "));
console.log("sizes KB:", files.map((f) => Math.round((f.size ?? 0) / 1024)).join(","));
// datasets-server info
const info = await getj("https://huggingface.co/api/datasets/AnkitSanjyal/nepse-market-data/parquet");
console.log("parquet api keys:", info ? Object.keys(info).slice(0, 10) : null);
const splits = await getj("https://huggingface.co/api/datasets/AnkitSanjyal/nepse-market-data/splits");
console.log("splits:", JSON.stringify(splits).slice(0, 500));
