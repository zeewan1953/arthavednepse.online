# Performance Baseline (Phase A)

## Measurement limitations
- Lighthouse not installed; LCP/INP/TBT not measured. Reported as UNVERIFIED.
- Bundle sizes per route not emitted by Next.js 16.2.7 build output. UNVERIFIED.

## Code-level findings
- 20+ files use setInterval/polling (dashboard, broker-analysis, floorsheet, orderflow, portfolio, probability, relative-strength, TradingChart, LiveMarketProvider, MarketIntelligenceHud, PaperTradingDashboard, SubIndicesPanel, useUniverseStats, WorkerHealthPanel, AppHeader).
- No shared data-fetching cache (SWR/TanStack Query) found in src.
- No virtualization of the 504-symbol table found.
- State stored mostly in useState; URL/localStorage usage not evident in main pages.

## Refresh data loss
- State (filters, selected symbol, tab, chart range) held in component useState. Lost on refresh. UNVERIFIED by reproduction (no browser profile available).

## Network waterfall
- Per-page API calls not enumerated (no browser capture). UNVERIFIED.

## React profiler
- Top re-rendering components not profiled. UNVERIFIED.

## Conclusion
Phase A measurement requires browser tooling not available in this environment. Code-level findings above are the measurable baseline. Awaiting approval for Phase B.