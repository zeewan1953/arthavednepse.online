const H = { "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120 Safari/537.36", Accept: "application/json" };

async function probe(label, url, opts = {}) {
  try {
    const r = await fetch(url, { headers: { ...H, ...(opts.headers ?? {}) }, signal: AbortSignal.timeout(20000) });
    const txt = await r.text();
    let j = null; try { j = JSON.parse(txt); } catch {}
    let n = null, first = null, last = null, keys = null;
    const arr = Array.isArray(j) ? j : (j?.data ?? j?.content ?? j?.result ?? null);
    if (Array.isArray(arr)) { n = arr.length; first = arr[0]?.time ?? arr[0]?.date ?? arr[0]?.t; last = arr[arr.length - 1]?.time ?? arr[arr.length - 1]?.date; }
    else if (j && typeof j === "object") keys = Object.keys(j).slice(0, 8);
    console.log(JSON.stringify({ label, status: r.status, n, first, last, keys, snippet: txt.slice(0, 120).replace(/\s+/g, " ") }));
  } catch (e) { console.log(JSON.stringify({ label, err: String(e).slice(0, 120) })); }
}

const past = "2026-12-10", pastNpt = Math.floor(Date.UTC(2026, 11, 10, 5, 15) / 1000); // 2026-12-10 11:00 NPT approx

// 1) ShareHub public live endpoints with date-ish params (today only per docs; test anyway)
await probe("sharehub company ?date", `https://sharehubnepal.com/live/api/v1/daily-graph/company/NABIL?date=${past}`);
await probe("sharehub company ?from&to", `https://sharehubnepal.com/live/api/v1/daily-graph/company/NABIL?from=${pastNpt}&to=${pastNpt + 86400}`);
await probe("sharehub index ?date", `https://sharehubnepal.com/live/api/v1/daily-graph/index/candle/NEPSE?date=${past}`);

// 2) ShareHub data API, test mode header (Try-it console uses this)
await probe("sharehub data-api test company", "https://sharehubnepal.com/data/api/v1/nepse-data/live/daily-graph/company/NABIL", { headers: { "X-DataApi-Test": "true" } });
await probe("sharehub data-api test index", "https://sharehubnepal.com/data/api/v1/nepse-data/live/daily-graph/index/candle/NEPSE", { headers: { "X-DataApi-Test": "true" } });

// 3) Hugging Face dataset files (bars_1m from 2026-08-19)
await probe("hf tree", "https://huggingface.co/api/datasets/AnkitSanjyal/nepse-market-data/tree/main?recursive=true");
await probe("hf api datasets", "https://huggingface.co/api/datasets/AnkitSanjyal/nepse-market-data");

// 4) nepseapi.com docs (endpoint + auth?)
await probe("nepseapi docs", "https://nepseapi.com/docs");

// 5) github menaceXnadin CSV (daily only per README; check path list via API)
await probe("gh menaceXnadin tree", "https://api.github.com/repos/menaceXnadin/nepse-historical-market-data-csv/git/trees/main?recursive=1");
await probe("gh binayabaral data dir", "https://api.github.com/repos/binayabaral/nepal-market-data/contents/data");

// 6) nepse.link index csv (daily index)
await probe("nepse.link index csv head", "https://nepse.link/downloads/nepse-index-history.csv");
