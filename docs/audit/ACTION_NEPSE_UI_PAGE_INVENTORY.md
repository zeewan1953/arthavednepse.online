# ACTION NEPSE — UI Page Inventory

**Project:** ACTION NEPSE  
**Audit Phase:** Phase 1 — Inspect, Document & Report Only  
**Status:** READ-ONLY inspection. No files were modified.

---

## Summary

| Metric | Count |
|--------|-------|
| Total pages/routes inspected | **40+** |
| Root redirect | 1 (`/` → `/dashboard`) |
| Main dashboard pages | ~25 |
| API route pages | ~90+ endpoints |
| Client components | ~18 |

---

## Complete Page Inventory

### Core Navigation Pages

| # | Page Name | Route | Purpose | Status |
|---|-----------|-------|---------|--------|
| 1 | Root (redirect) | `/` | Server-side redirect to `/dashboard` | ✅ Functional |
| 2 | Dashboard | `/dashboard` | Market overview, NEPSE index, gainers/losers, signal leaderboard | ✅ Functional |
| 3 | Live Market | `/market` | Real-time stock ticker and market panel | ✅ Functional |
| 4 | Broker Analysis | `/broker-analysis` | Broker-wise trading analysis with 6 tabs | ✅ Functional |
| 5 | Stock Detail | `/stock/[symbol]` | Individual stock page with signals, charts, AI analysis | ✅ Functional |
| 6 | Floorsheet | `/floorsheet` | Compact broker analysis dashboard with zero-sum detection | ✅ Functional |
| 7 | Login | `/login` | Client-side authentication (localStorage) | ✅ Functional |
| 8 | Signup | `/signup` | Client-side registration (localStorage) | ✅ Functional |
| 9 | Portfolio | `/portfolio` | Portfolio tracking with WACC, P/L, signals | ✅ Functional |
| 10 | Watchlist | `/watchlist` | Watchlist management with live data | ✅ Functional |
| 11 | Chart | `/chart` | TradingView-style stock chart | ✅ Functional |
| 12 | Compare | `/compare` | Stock comparison | ⚠️ Partially functional |
| 13 | Fundamental | `/fundamental` | Company fundamental data table | ✅ Functional |
| 14 | Indicators | `/indicators` | Technical indicators matrix | ✅ Functional |
| 15 | IPO/FPO | `/ipo` | IPO issues, allotment checker, calendar | ✅ Functional |
| 16 | Order Flow | `/orderflow` | Order flow analysis | ⚠️ Partially functional |
| 17 | Paper Trading | `/paper-trading` | Simulated trading with virtual capital | ✅ Functional |
| 18 | Sectors | `/sectors` | Sector heatmap | ✅ Functional |
| 19 | Signals Performance | `/signals/performance` | Signal backtesting performance | ✅ Functional |
| 20 | Holding | `/holding` | Stock holdings | ⚠️ Partially functional |
| 21 | Broker | `/broker` | Broker details | ⚠️ Partially functional |
| 22 | News | `/news` | Market news aggregation | ✅ Functional |
| 23 | Alerts | `/alerts` | Alert configuration | ⚠️ Partially functional |
| 24 | Algo/Strategy | `/algo` | Algorithmic trading strategies | ⚠️ Partially functional |
| 25 | Demo | `/demo` | Demo page | ✅ Functional |

---

## Broker Analysis Sub-Pages (within `/broker-analysis`)

The broker-analysis page (`src/app/broker-analysis/page.tsx`) contains 6 tabbed sub-views:

| Tab | Component File | Purpose |
|-----|---------------|---------|
| Stock Wise | `StockWiseTable` | Stock-level floorsheet activity with broker buy/sell pressure |
| Broker Wise | `BrokerWiseTab` | Real broker performance with daily net-flow history |
| Flow | `StockBrokerFlow` | Stock-wise broker flow |
| Summary | `SummaryTab` | Market overview and broker performance summary |
| Favorite | `BrokerFavoriteTab` | Favorite brokers and holdings |
| Performance | `BrokerPerformanceSection` | All brokers performance with time-range aggregation |

---

## Dashboard Page Sections (`/dashboard`)

The dashboard page (`src/app/dashboard/page.tsx`) contains:

| Section | Description | Data Source |
|---------|-------------|-------------|
| Ticker Strip | Scrolling stock ticker at top | `/api/live` |
| NEPSE Index | Main index value, change, breadth | `/api/nepse-summary` |
| AI Summary | Market sentiment, recommendation, confidence | `/api/nepse-summary` |
| Breakout Panel | Stocks with ≥8% gains | `/api/movers` |
| Accumulation Panel | High volume, quiet buying | `/api/movers` |
| Distribution Panel | High volume, selling | `/api/movers` |
| Signal Leaderboard | Top 12 signals with momentum/smart money scores | Computed locally from `/api/live` |
| Sub-Indices Table | Banking, Finance, Hydro, Insurance, etc. | `/api/indices` |
| Movers Panel | Tabbed gainers/losers/volume tables | `/api/movers` |

---

## Floorsheet Page Sections (`/floorsheet`)

| Section | Description |
|---------|-------------|
| Market Clock | NEPSE market open/close countdown (11:00–15:00 NST) |
| Stats Row | Advances, Declines, Turnover |
| AI Smart Signals | Buy/Sell/Hold signals with confidence |
| Most Active Stocks | Up/down by volume with depth bars |
| Aggressive Buy/Sell | Brokers aggressively buying/selling specific stocks |
| Broker Favorites | Most traded stocks per broker |
| Deep Broker Analysis | Activity leaders, net buyers/sellers |
| Zero-Sum Detection | Stocks with opposing broker positions |
| Broker Popup | Detailed stock holdings per broker |

---

## Stock Detail Page Sections (`/stock/[symbol]`)

| Section | Description |
|---------|-------------|
| Header | Symbol, company name, LTP, change |
| Breakout Signal | Buy/sell zones, entry, SL, TP1-3, confidence |
| Signals Panel | RSI, MACD, Parabolic SAR, VWAP, MAs, support/resistance |
| AI Nepali Analysis | Local AI analysis in Nepali language |
| Day Stats | Open, high, low, volume, market cap |
| Order Book | Buy/sell market depth |

---

## Portfolio Page Sections (`/portfolio`)

| Section | Description |
|---------|-------------|
| Summary Cards | Invested, Current Value, P/L, Return |
| Sector Exposure | Sector allocation with concentration warnings |
| Allocation Donut | Visual portfolio allocation |
| Holdings Table | WACC, LTP, current value, P/L, signals |
| Watchlist/Setups | Buy target prices with alerts |

---

## Component Inventory (`src/components/`)

| # | Component | File | Purpose |
|---|-----------|------|---------|
| 1 | AppHeader | `AppHeader.tsx` | Main header with logo, market stats, ticker, navigation |
| 2 | Header | `Header.tsx` | Secondary header component |
| 3 | Footer | `Footer.tsx` | Page footer |
| 4 | Logo | `Logo.tsx` | Project logo |
| 5 | MarketPanel | `MarketPanel.tsx` | Live market data panel |
| 6 | LiveChart | `LiveChart.tsx` | Real-time chart component |
| 7 | TradingViewChart | `TradingViewChart.tsx` | TradingView integration |
| 8 | StockSearchPopup | `StockSearchPopup.tsx` | Stock search in header |
| 9 | NotificationBell | `NotificationBell.tsx` | Notification bell with dropdown |
| 10 | NotificationWatcher | `NotificationWatcher.tsx` | Notification system watcher |
| 11 | AuthForm | `AuthForm.tsx` | Login/signup form |
| 12 | AdvancedBrokerChart | `AdvancedBrokerChart.tsx` | Advanced broker charting |
| 13 | BrokerAnalysisChart | `BrokerAnalysisChart.tsx` | Broker analysis charts |
| 14 | BrokerStockActivityChart | `BrokerStockActivityChart.tsx` | Stock activity per broker |
| 15 | BrokerStocksGrid | `BrokerStocksGrid.tsx` | Broker stocks grid |
| 16 | BrokerTableWithChart | `BrokerTableWithChart.tsx` | Broker table with inline charts |
| 17 | ProfessionalBrokerTable | `ProfessionalBrokerTable.tsx` | Professional broker data table |
| 18 | SummaryBar | `SummaryBar.tsx` | Summary statistics bar |

---

## Lib/Utility Modules (`src/lib/`)

| Category | Files |
|----------|-------|
| Auth | `useAuth.tsx`, `useAuth` |
| Data | `db.ts`, `nepse.ts`, `merolagani.ts`, `data-source-tracker.ts` |
| Polling | `useLive.ts`, `usePoll`, `usePersistentPoll` |
| Theme | `ThemeProvider.tsx` |
| Notifications | `NotificationContext.tsx` |
| Market | `market-hours.ts`, `npr/format.ts`, `date-utils.ts` |
| Signals | `signals.ts`, `signal-engine.ts`, `tactical-signals.ts` |
| Indicators | `indicators.ts`, `indicators-meta.ts` |
| Broker Flow | `broker_flow_engine.ts`, `broker_flow_real_data.ts`, `broker_flow_analytics.ts`, `broker-footprint.ts`, `brokerNetFlow.ts` |
| Portfolio | `portfolio.ts` |
| Paper Trading | `paper-trading/matcher.ts`, `paper-trading/store.ts` |
| Technical Analysis | `relative-strength.ts`, `moneyFlow.ts`, `tickRule.ts`, `scanner.ts` |
| Fundamental | `fundamentalCalc.ts`, `fundamentalData.ts`, `fundamental-source.ts` |
| IPO | `ipo-scraper.ts` |
| Alerts | `alert-engine.ts`, `rule-engine.ts` |
| Auto-Trader | `auto-trader.ts`, `backtest-engine.ts`, `signal-backtest.ts` |
| News | `news-analyzer.ts` |
| Health | `health-check.ts`, `self-heal.ts`, `self-healer.ts` |
| Other | `chat-engine.ts`, `anomaly.ts`, `crossStock.ts`, `institutionalBreakout.ts`, `institutionalSignal.ts`, `live-market-context`, `supabase.ts`, `syntheticCandles.ts`, `ohlcv-snapshot.ts`, `retry.ts`, `search.ts`, `types.ts`, `user-id.ts`, `webPush.ts`, `contrast.ts`, `fees.ts`, `demo/` |

---

## Tactical Analysis Calculations (`src/tactical-analysis/calculation/`)

| File | Indicator |
|------|-----------|
| bollingerBands.ts | Bollinger Bands |
| breakout.ts | Breakout signals |
| fibonacci.ts | Fibonacci retracement |
| macd.ts | MACD |
| maCrossover.ts | Moving Average Crossover |
| movingAverage.ts | Moving Averages |
| parabolicSAR.ts | Parabolic SAR |
| pivotPoints.ts | Pivot Points |
| rsi.ts | RSI |
| signalEngine.ts | Signal Engine |
| volumeAnalysis.ts | Volume Analysis |
| vwap.ts | VWAP |

---

**ACTION NEPSE — UI Page Inventory Report Complete.**  
Total pages/routes: **40+**  
No source files were modified.