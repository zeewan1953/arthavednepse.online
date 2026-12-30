# Application Live Update Matrix

Date: 2026-12-28. "Verified" means it was seen working with real data. A market-closed or undeployed path is marked **No**.

## 1. Sections and their real data path

| Section | Current source | New source (proposed) | Database | Socket / API | Auto update | Verified |
|---|---|---|---|---|---|---|
| Dashboard (`/dashboard`, `/dashboard-modern`) | live board via `useMarketStream` | same, with failover source | `stocks`, `live_ohlc` | SSE `/api/stream/market` | yes on delta | No (frozen since 12:26) |
| Market overview (`/market`) | `useMarketStream` + `/api/live` fallback | same | `stocks` | SSE | yes | No |
| NEPSE Index card / badge | `market-gateway` pseudo-row `NEPSE` from sync status or `index_daily` | same + stale flag | `index_daily` | SSE | yes on delta | No |
| Sector indices (`/sectors`) | `useMarketStream` + `/api/indices` | same | `index_daily` | SSE + REST | partial (REST pages poll) | No |
| Stock detail (`/stock/*`) | `/api/live` poll via `useLive` | mirrored from SSE | `stocks`, `live_ohlc` | REST (socket-mirrored) | yes when socket feeds it | No |
| Watchlist (`/watchlist`) | `useMarketStream` | same | `stocks` | SSE | yes | No |
| Portfolio / holding | `useMarketStream` | same | `stocks` | SSE | yes | No |
| Movers (`/api/movers`) | computed from stocks | same | `stocks` | REST poll | no live push | No |
| Market summary / heatmap | `/api/nepse-summary`, `/api/market-all` | same | `stocks`, `index_daily` | REST poll | no live push | No |
| Advanced Chart 2 (`src/lib/tradingview/datafeed.ts`) | UDF history + socket last-bar update | + stale/close consistency fix | `stock_daily_ohlcv`, `intraday_candles` | UDF REST + SSE | yes on minute tick | No (last bar 12:24 = 2558.28) |
| Level-trading chart (`TradingChart.tsx`) | UDF + `subscribeUnifiedStream` | same | same | UDF + SSE | yes on minute tick | No |
| VSA Sensor | reads `intraday_candles` via chart data | same | `intraday_candles` | REST | no (computed on request) | No |
| Scanners (breakout, RSI, MFI, etc.) | `stock_daily_ohlcv` + `stocks` | same | those tables | REST/cron | no live push | No |
| Floorsheet live | `/api/floorsheet-live` | same | `floorsheet_trades` | REST poll | poll only | No |
| Paper trading | board rows | same | `stocks` | SSE | yes | No |
| Broker pages | `merolagani_broker_daily` | same | that table | REST/cron | daily | Not in scope |

## 2. Consumers of the shared socket (files)

`src/app/{compare,dashboard,dashboard-modern,holding,market,new-ui/dashboard,news,paper-trading,portfolio,sectors,watchlist}/…`, `src/app/m/{dashboard,market,portfolio,watchlist,broker-analysis}/…`, `src/components/{AppHeader,NepseIndexBadge,SummaryBar,chart/TradingViewAdvancedChart,cosmic/LiveMarketProvider,floorsheet/FloorsheetLiveToday,level/TradingChart,market/StreamFreshness,mobile/MobileHeader,new-ui/layout/NewHeader,technical/IndicatorDashboard}.tsx`, `src/lib/{liveRows,tradingview/datafeed,useLive,useLiveQuery,useMarketStream}.ts`.

All of them share one SSE connection per symbol set through `useMarketStream`.

## 3. Why "auto update" is not proven

1. The market was closed during this audit (data ended 12:25 NPT).
2. The new cron and the earlier chart fixes are local only; production was not deployed.
3. Prices did not change after 12:26, so no delta could be observed.

## 4. Consistency rule to enforce

The same stock value must come from one board (`unified`). Pages that poll `/api/live`, `/api/movers`, `/api/nepse-summary`, `/api/market-all` must read the same rows the gateway reads, and must carry the same `updatedAt` / `stale` flag.
