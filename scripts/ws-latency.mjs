/**
 * WebSocket latency: time from "subscribe" to the first snapshot/delta.
 * Usage: MARKET_WS_PORT=3001 node scripts/ws-latency.mjs
 */
import WebSocket from "ws";

const appPort = Number(process.env.PORT) || 3000;
const port = Number(process.env.MARKET_WS_PORT ?? appPort + 1);
const runs = 5;
const samples = [];

async function once() {
  return new Promise((resolve) => {
    const t0 = performance.now();
    const ws = new WebSocket(`ws://127.0.0.1:${port}/`);
    let done = false;
    const finish = (ok) => {
      if (done) return;
      done = true;
      try { ws.close(); } catch {}
      resolve(ok ? performance.now() - t0 : null);
    };
    setTimeout(() => finish(false), 4000);
    ws.on("open", () => ws.send(JSON.stringify({ type: "subscribe", channel: "unified", binary: false })));
    ws.on("message", () => finish(true));
    ws.on("error", () => finish(false));
  });
}

for (let i = 0; i < runs; i++) {
  const ms = await once();
  if (ms != null) samples.push(ms);
  await new Promise((r) => setTimeout(r, 250));
}
if (!samples.length) {
  console.log("no response from ws://127.0.0.1:" + port);
  process.exit(1);
}
const sorted = [...samples].sort((a, b) => a - b);
console.log(`runs=${samples.length} min=${sorted[0].toFixed(1)}ms median=${sorted[Math.floor(sorted.length / 2)].toFixed(1)}ms max=${sorted[sorted.length - 1].toFixed(1)}ms`);
