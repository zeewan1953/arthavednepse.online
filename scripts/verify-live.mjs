/**
 * Live pipeline check. Run while the market is open:
 *
 *   node scripts/verify-live.mjs
 *
 * It connects to the market socket, subscribes to the merged board, and prints
 * every delta with its size and the gap since the previous one. If deltas stop
 * arriving while traded prices move, this shows it.
 */
import WebSocket from "ws";

const appPort = Number(process.env.PORT) || 3000;
const PORT = Number(process.env.MARKET_WS_PORT ?? (appPort + 1));
const url = `ws://127.0.0.1:${PORT}/`;
const ws = new WebSocket(url);

let lastAt = Date.now();
let deltas = 0;
let fields = 0;

console.log(`connecting to ${url}`);
ws.on("open", () => {
  ws.send(JSON.stringify({ type: "subscribe", channel: "unified", binary: false }));
});
ws.on("error", (e) => {
  console.log("socket error:", e.message);
  process.exit(1);
});
ws.on("message", (raw) => {
  let m;
  try {
    m = JSON.parse(String(raw));
  } catch {
    return;
  }
  if (m.event === "market_snapshot") {
    const rows = Object.keys(m.data?.rows ?? {}).length;
    console.log(`snapshot seq=${m.data?.sequence} rows=${rows} source=${m.data?.source}`);
    lastAt = Date.now();
    return;
  }
  if (m.event === "market_delta") {
    const now = Date.now();
    const gap = now - lastAt;
    lastAt = now;
    deltas++;
    const updates = m.data?.updates ?? [];
    const changed = updates.reduce((n, u) => n + Object.keys(u.changes ?? {}).length, 0);
    fields += changed;
    const sample = updates.slice(0, 3).map((u) => `${u.symbol}:${Object.keys(u.changes ?? {}).join("+")}`).join(", ");
    console.log(`delta #${deltas} seq=${m.data?.sequence} +${gap}ms symbols=${updates.length} fields=${changed} ${sample}`);
  }
});

setInterval(() => {
  console.log(`--- ${Math.round((Date.now() - lastAt) / 1000)}s since last message · ${deltas} deltas · ${fields} fields`);
}, 30_000).unref();
