# Engine Evidence Report (read-only)

## Mercury
1. Exists in code: yes.
   - File: src/lib/mercury/scanner.ts; types: src/lib/mercury/types.ts.
2. Entry point: `scanMercury(symbol: string, candles: OhlcvCandle[], timeframe = "1D"): MercuryEvent[]` (scanner.ts).
   - Called by: src/lib/engines/pipeline.ts (runEngine), src/app/api/monitor/signals/route.ts, src/lib/backtest/engine.ts (runBacktest).
3. Inputs: OHLCV candles. Outputs: MercuryEvent[] with type, status DETECTED/UNAVAILABLE/NO_DATA, detail.
   - Dependencies: @/lib/db (OhlcvCandle type), @/lib/mercury/types.
4. Data flow: OHLCV -> prior highs/lows/volumes/ranges -> resistance/support/volAvg/rangeAvg -> per-event detection -> MercuryEvent[].
5. Tunable parameters: volume spike ratio 2x, unusual volume 1.5x with range 1.2x, consolidation 5 bars, breakout retest 1%, failed breakout 0.2%, min prior candles 5/6/3/2, momentum threshold 2%. No external config; hardcoded.
6. Tests: tests/backtest/repaint.test.ts covers determinism only. No unit tests for detection logic.
7. Look-ahead/repaint: uses only candles passed in (slice up to current). No future data within function. Caller must ensure truncation.
8. Backtest (Mercury used in strategy): trade count 202, win rate 20.30%, avg win 724.19, avg loss 861.71, expectancy -539.82, profit factor 0.21. Per-regime and long/short breakdown: UNVERIFIED (not in backtest output; strategy is long-only).

## Venus
1. Exists in code: yes.
   - File: src/lib/venus/smc.ts; types: src/lib/venus/types.ts.
2. Entry point: `analyzeVenus(symbol: string, candles: OhlcvCandle[], timeframe = "1D"): VenusFeature[]` (smc.ts).
   - Called by: pipeline.ts (runEngine), monitor/signals route, backtest engine.
3. Inputs: OHLCV candles. Outputs: VenusFeature[] (BOS, CHoCH, MSS, Order Block, FVG, liquidity, premium/discount, swings).
   - Dependencies: @/lib/db (OhlcvCandle type), @/lib/venus/types.
4. Data flow: OHLCV -> swing highs/lows (left=2,right=2) -> BOS/CHoCH/MSS -> OB/FVG/liquidity/sweep/zones -> VenusFeature[].
5. Tunable parameters: swing left/right 2, equal high/low tolerance 0.002 (0.2%), premium/discount mid of full range. Hardcoded.
6. Tests: repaint.test.ts determinism only. No unit tests for SMC logic.
7. Look-ahead/repaint: swingHighs uses i < candles.length - right, so a swing at bar i requires right future bars; swing is only usable after confirmation. FVG loops full history. No explicit future leak beyond confirmation delay. Mark as PARTIAL (confirmation delay present but not tested).
8. Backtest: same as Mercury (combined strategy). Per-regime/long-short: UNVERIFIED.

## Fusion Decision Engine
1. Exists in code: partial. No single "fusion engine" module. Combination logic lives in src/lib/engines/pipeline.ts (runEngine) and src/components/cosmic/CombinedIntelligencePanel.tsx (UI aggregation). No dedicated fusion engine file.
2. Entry point: `runEngine(symbol: string, timeframe = "1D"): Promise<EngineResult>` (pipeline.ts). Called by monitor/signals route.
   - UI panel fetches /api/monitor/signals and aggregates counts; not a decision engine.
3. Inputs: symbol -> getCandlesFromDb (60 candles). Outputs: EngineResult with mercury, venus, orderFlow, regime, signal status, positionType, reasons.
   - Dependencies: mercury/scanner, venus/smc, orderflow, regime, db.
4. Data flow: OHLCV -> scanMercury + analyzeVenus + computeOrderFlow + classifyRegime -> boolean conditions (hasBreakout, hasVolume, venusConfirm, regimeOk, breakdown) -> signal status (BUY_CANDIDATE/SETUP_FORMING/WATCHLIST/INVALIDATED).
5. Tunable parameters: candles 60, regimeOk allows BULLISH_TREND or BREAKOUT_TRANSITION, venusConfirm requires BOS/CHoCH/MSS. Hardcoded.
6. Tests: none for pipeline/runEngine.
7. Look-ahead/repaint: uses getCandlesFromDb (last 60). Within scanMercury/analyzeVenus, only passed candles used. No explicit future data. Mark as UNVERIFIED for truncation (no tests).
8. Backtest output: the backtest engine (src/lib/backtest/engine.ts) uses Mercury+Venus+regime directly, not runEngine. Metrics: 202 trades, 20.30% win rate, avg win 724.19, avg loss 861.71, expectancy -539.82, profit factor 0.21, max drawdown 100% (flagged). Per-regime and long/short: UNVERIFIED (backtest is long-only; no per-regime breakdown in output).