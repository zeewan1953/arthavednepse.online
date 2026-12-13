# ACTION NEPSE — Existing Component Inventory

**Project:** ACTION NEPSE  
**Audit Phase:** Phase 1 — Inspect, Document & Report Only  
**Status:** READ-ONLY inspection. No files were modified.

---

## Component Summary

| Category | Count |
|----------|-------|
| Client Components (`src/components/`) | 18 |
| Lib/Utility Modules (`src/lib/`) | ~50 |
| Tactical Analysis Calculations | 11 |
| API Route Handlers (`src/app/api/`) | ~100 |
| Frontend Pages (`src/app/*/page.tsx`) | ~25 |
| Backend Python Files (`nepse-pipeline/`) | ~20 |

---

## Client Components (`src/components/`)

| # | Component | File | Lines | Purpose | Reusability | Mobile Ready |
|---|-----------|------|-------|---------|-------------|--------------|
| 1 | AppHeader | `AppHeader.tsx` | 384 | Main header: logo, market stats, ticker, navigation, toasts | High | ⚠️ Fair |
| 2 | Header | `Header.tsx` | — | Secondary header component | Medium | ⚠️ Fair |
| 3 | Footer | `Footer.tsx` | — | Page footer | High | ✅ Good |
| 4 | Logo | `Logo.tsx` | — | Project logo with variants | High | ✅ Good |
| 5 | MarketPanel | `MarketPanel.tsx` | — | Live market data panel | High | ✅ Good |
| 6 | LiveChart | `LiveChart.tsx` | — | Real-time chart (lightweight-charts) | High | ✅ Good |
| 7 | TradingViewChart | `TradingViewChart.tsx` | — | TradingView integration | Medium | ⚠️ Fair |
| 8 | StockSearchPopup | `StockSearchPopup.tsx` | — | Stock search in header | High | ✅ Good |
| 9 | NotificationBell | `NotificationBell.tsx` | — | Notification bell with dropdown | High | ✅ Good |
| 10 | NotificationWatcher | `NotificationWatcher.tsx` | — | Notification system watcher | Medium | ✅ Good |
| 11 | AuthForm | `AuthForm.tsx` | — | Login/signup form | High | ⚠️ Fair |
| 12 | AdvancedBrokerChart | `AdvancedBrokerChart.tsx` | — | Advanced broker charting | Medium | ⚠️ Fair |
| 13 | BrokerAnalysisChart | `BrokerAnalysisChart.tsx` | — | Broker analysis charts | Medium | ⚠️ Fair |
| 14 | BrokerStockActivityChart | `BrokerStockActivityChart.tsx` | — | Stock activity per broker | Medium | ⚠️ Fair |
| 15 | BrokerStocksGrid | `BrokerStocksGrid.tsx` | — | Broker stocks grid | Medium | ❌ Poor |
| 16 | BrokerTableWithChart | `BrokerTableWithChart.tsx` | — | Broker table with inline charts | Low | ❌ Poor |
| 17 | ProfessionalBrokerTable | `ProfessionalBrokerTable.tsx` | — | Professional broker data table | Low | ❌ Poor |
| 18 | SummaryBar | `SummaryBar.tsx` | — | Summary statistics bar | High | ✅ Good |

---

## Inline Components (Defined Within Page Files)

These components are defined inside page files and not exported as separate files:

| Component | Defined In | Purpose |
|-----------|------------|---------|
| Ticker | `src/app/dashboard/page.tsx` | Scrolling stock ticker |
| MoversPanel | `src/app/dashboard/page.tsx` | Tabbed gainers/losers/volume |
| IndexTable | `src/app/dashboard/page.tsx` | Sub-indices table |
| StockMiniPanel | `src/app/dashboard/page.tsx` | Breakout/accumulation/distribution panels |
| Signal Leaderboard | `src/app/dashboard/page.tsx` | Top signals table |
| BrokerBarChart | `src/app/broker-analysis/page.tsx` | Inline SVG bar chart |
| StockWiseTab | `src/app/broker-analysis/page.tsx` | Stock-wise floorsheet table |
| BrokerWiseTab | `src/app/broker-analysis/page.tsx` | Broker-wise detail view |
| SummaryTab | `src/app/broker-analysis/page.tsx` | Market summary |
| BrokerFavoriteTab | `src/app/broker-analysis/page.tsx` | Favorite brokers |
| StockPage sections | `src/app/stock/[symbol]/page.tsx` | Breakout, signals, AI analysis, depth |
| RecoBadge | `src/app/stock/[symbol]/page.tsx` | Recommendation badge |
| Level/MALevel | `src/app/stock/[symbol]/page.tsx` | Display level components |
| DepthTable | `src/app/stock/[symbol]/page.tsx` | Order book depth |
| AiMarkdown | `src/app/stock/[symbol]/page.tsx` | AI analysis markdown renderer |
| Donut | `src/app/portfolio/page.tsx` | Portfolio allocation donut |
| Stat | `src/app/portfolio/page.tsx` | Stat card |
| SectorExposureCard | `src/app/portfolio/page.tsx` | Sector exposure |
| AddLotForm | `src/app/portfolio/page.tsx` | Add holding form |
| AddSetupForm | `src/app/portfolio/page.tsx` | Add buy setup form |
| Inp | `src/app/portfolio/page.tsx` | Form input |

---

## Lib/Utility Modules (`src/lib/`)

### Data & API

| File | Purpose |
|------|---------|
| `db.ts` | SQLite/libsql database client and migrations |
| `nepse.ts` | NEPSE API client wrapper |
| `merolagani.ts` | MeroLagani API client |
| `data-source-tracker.ts` | Multi-source data tracking |
| `search.ts` | Search utilities |

### Authentication & Session

| File | Purpose |
|------|---------|
| `useAuth.tsx` | Client-side auth provider (localStorage) |
| `user-id.ts` | User ID generation |

### Market Data

| File | Purpose |
|------|---------|
| `useLive.ts` | Polling hooks (usePoll, usePersistentPoll) |
| `format.ts` | Number formatting (npr, num, compact, pct) |
| `market-hours.ts` | NEPSE market hours (NPT) |
| `date-utils.ts` | Date utilities |

### Technical Analysis & Signals

| File | Purpose |
|------|---------|
| `signals.ts` | Signal generation engine |
| `signal-engine.ts` | Signal calculation |
| `tactical-signals.ts` | Tactical signal logic |
| `indicators.ts` | Technical indicators |
| `indicators-meta.ts` | Indicator metadata |
| `relative-strength.ts` | Relative strength calculation |
| `moneyFlow.ts` | Money flow calculation |
| `tickRule.ts` | Tick-rule trade classification |
| `scanner.ts` | Stock scanning |
| `anomaly.ts` | Anomaly detection |
| `crossStock.ts` | Cross-stock analysis |
| `brokerNetFlow.ts` | Broker net flow |
| `institutionalBreakout.ts` | Institutional breakout detection |
| `institutionalSignal.ts` | Institutional signals |

### Broker Flow

| File | Purpose |
|------|---------|
| `broker_flow_engine.ts` | Broker flow engine |
| `broker_flow_real_data.ts` | Real broker flow data |
| `broker_flow_analytics.ts` | Broker flow analytics (CMF, MFI, Z-score) |
| `broker_flow_sample_fixtures.ts` | Sample fixtures for testing |
| `broker-footprint.ts` | Broker footprint analysis |

### Portfolio

| File | Purpose |
|------|---------|
| `portfolio.ts` | Portfolio calculations (WACC, P/L) |

### Paper Trading

| File | Purpose |
|------|---------|
| `paper-trading/store.ts` | Paper trading state store |
| `paper-trading/matcher.ts` | Order matching engine |

### Fundamental Analysis

| File | Purpose |
|------|---------|
| `fundamentalCalc.ts` | Fundamental calculations |
| `fundamentalData.ts` | Fundamental data |
| `fundamental-source.ts` | Fundamental data sources |

### IPO

| File | Purpose |
|------|---------|
| `ipo-scraper.ts` | IPO data scraper |

### Alerts

| File | Purpose |
|------|---------|
| `alert-engine.ts` | Alert evaluation engine |
| `rule-engine.ts` | Rule-based alerting |

### Auto-Trader

| File | Purpose |
|------|---------|
| `auto-trader.ts` | Auto-trading logic |
| `backtest-engine.ts` | Backtesting engine |
| `signal-backtest.ts` | Signal backtesting |

### News

| File | Purpose |
|------|---------|
| `news-analyzer.ts` | News analysis |

### Health & Self-Healing

| File | Purpose |
|------|---------|
| `health-check.ts` | Health check utilities |
| `self-heal.ts` | Self-healing logic |
| `self-healer.ts` | Self-healer implementation |

### Other

| File | Purpose |
|------|---------|
| `chat-engine.ts` | Chat engine |
| `LiveMarketContext.tsx` | Live market context provider |
| `ThemeProvider.tsx` | Theme (dark/light) provider |
| `NotificationContext.tsx` | Notification context |
| `supabase.ts` | Supabase client |
| `syntheticCandles.ts` | Synthetic candle generation |
| `ohlcv-snapshot.ts` | OHLCV snapshot |
| `retry.ts` | Retry logic |
| `types.ts` | TypeScript type definitions |
| `contrast.ts` | Color contrast utilities |
| `fees.ts` | Trading fee calculations |
| `webPush.ts` | Web push notifications |

---

## Tactical Analysis Calculations (`src/tactical-analysis/calculation/`)

| File | Indicator | Purpose |
|------|-----------|---------|
| `bollingerBands.ts` | Bollinger Bands | Volatility bands |
| `breakout.ts` | Breakout | Breakout signal detection |
| `fibonacci.ts` | Fibonacci | Retracement levels |
| `macd.ts` | MACD | Moving Average Convergence Divergence |
| `maCrossover.ts` | MA Crossover | Moving average crossovers |
| `movingAverage.ts` | Moving Average | SMA/EMA calculations |
| `parabolicSAR.ts` | Parabolic SAR | Trend following |
| `pivotPoints.ts` | Pivot Points | Support/resistance levels |
| `rsi.ts` | RSI | Relative Strength Index |
| `signalEngine.ts` | Signal Engine | Combined signal generation |
| `volumeAnalysis.ts` | Volume Analysis | Volume-based signals |
| `vwap.ts` | VWAP | Volume-Weighted Average Price |

---

## Backend Python Files (`nepse-pipeline/`)

### API Layer

| File | Purpose |
|------|---------|
| `api/main.py` | FastAPI application with floorsheet endpoints |
| `api/scheduler.py` | APScheduler background jobs |

### Database Layer

| File | Purpose |
|------|---------|
| `db/models.py` | SQLAlchemy models (FloorsheetTrade, ScrapeLog, SearchCache) |
| `db/schema.sql` | Raw SQL schema equivalent |
| `db/init_broker_tables.sql` | Broker table initialization |

### Pipeline Layer

| File | Purpose |
|------|---------|
| `pipeline/cleaner.py` | Rule-based data validation |
| `pipeline/ai_validator.py` | AI validation (Claude API, opt-in) |
| `pipeline/change_detector.py` | Hash-based change detection |

### Scraper Layer

| File | Purpose |
|------|---------|
| `scraper/nepse_scraper.py` | Main floorsheet scraper (Playwright) |
| `scraper/sharehub_broker_adapter.py` | ShareHub broker adapter |
| `scraper/broker_validator.py` | Broker data validation |
| `scraper/daily_data_collector.py` | Daily data collector |

### Other

| File | Purpose |
|------|---------|
| `main.py` | Pipeline main entry |
| `scheduler.py` | Scheduler |
| `requirements.txt` | Python dependencies |
| `README.md` | Pipeline documentation |

---

## Reusability Assessment for Mobile-First UI

### Highly Reusable Components

| Component | File | Why Reusable |
|-----------|------|-------------|
| Logo | `Logo.tsx` | Simple SVG, no dependencies |
| MarketPanel | `MarketPanel.tsx` | Self-contained, responsive |
| LiveChart | `LiveChart.tsx` | Chart container, responsive |
| StockSearchPopup | `StockSearchPopup.tsx` | Modal pattern |
| NotificationBell | `NotificationBell.tsx` | Self-contained |
| SummaryBar | `SummaryBar.tsx` | Simple bar component |
| Footer | `Footer.tsx` | Static footer |
| Donut (inline) | `src/app/portfolio/page.tsx` | SVG-based, scales well |
| Stat Card (inline) | Multiple pages | Simple card pattern |

### Needs Adaptation for Mobile

| Component | File | Issue | Fix Needed |
|-----------|------|-------|------------|
| AppHeader | `AppHeader.tsx` | Dense navigation, small touch targets | Bottom tab bar, larger targets |
| ProfessionalBrokerTable | `ProfessionalBrokerTable.tsx` | 10+ column table | Convert to cards/list |
| BrokerTableWithChart | `BrokerTableWithChart.tsx` | Table + chart combo | Separate components |
| BrokerStocksGrid | `BrokerStocksGrid.tsx` | Grid layout | Stack vertically |

### Not Reusable as-Is

| Component | File | Reason |
|-----------|------|--------|
| TradingViewChart | `TradingViewChart.tsx` | Not imported anywhere |
| Header | `Header.tsx` | Duplicates AppHeader |
| AuthForm | `AuthForm.tsx` | Stores passwords in plaintext (security) |

---

**ACTION NEPSE — Existing Component Inventory Report Complete.**  
18 client components | ~50 lib modules | ~100 API endpoints | ~25 pages  
No source files were modified.