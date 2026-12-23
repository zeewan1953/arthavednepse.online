export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { startScheduler } = await import("./lib/scheduler");
    startScheduler();
    if (process.env.VERCEL) return;
    const { startLivePolling } = await import("./lib/live-polling");
    startLivePolling();
    // Second feed worker (off unless NEPSEALPHA_ENABLED=1). It writes its own
    // source rows into the same table; the gateway serves both channels.
    const { startIngestWorkers } = await import("./lib/ingest/runner");
    startIngestWorkers();
    const { startEnginePaper } = await import("./lib/engines/paper");
    startEnginePaper();
    // Fills pending paper orders when the live LTP matches their price.
    // One run at a time; buys stay as pending positions until they are sold.
    const { startPaperExecution } = await import("./lib/paper-trading/execution-loop");
    startPaperExecution();
    // The full cycle, by itself: confirmed setup -> pending order -> plan with
    // an ATR stop and ATR targets -> trailing stop and automatic exits.
    // No button starts this; it only runs while the market is open.
    const { startAutoTrading } = await import("./lib/paper-trading/auto-loop");
    startAutoTrading();
    // WebSocket transport for the market gateway. It shares the same gateway
    // state as the SSE route, so this adds no second data engine. Off on
    // serverless hosts (the client then uses SSE).
    void import("./lib/gateway/ws-server")
      .then((m) => m.startMarketWebSocket())
      .then((s) => {
        if (!s.running) console.log(`[market-ws] not started: ${s.error}`);
        else console.log(`[market-ws] listening on port ${s.port}`);
      })
      .catch(() => {});

    const shared = globalThis as typeof globalThis & { __scannerWarmTimer?: ReturnType<typeof setInterval> };
    if (!shared.__scannerWarmTimer) {
      const warm = () => { void import("./lib/scanner2/service").then(m => m.getSetupScan()).catch(() => {}); };
      setTimeout(warm, 10000).unref();
      shared.__scannerWarmTimer = setInterval(warm, 300000);
      shared.__scannerWarmTimer.unref();
    }
  }
}

