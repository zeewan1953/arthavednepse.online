# ARTHAVEDA NEPSE — AGENT ARCHITECTURE (v3)
## Atharv (CEO) + 10 Specialized Agents

Source: Principal Backend & Quantitative Systems Engineer spec.

---

## 0. HARD EXECUTION GATE

Phase 0 (Read-Only Audit) must produce:
(a) Exact file map of Mercury, Venus, Paper Trading Engine, Scheduler (5-min rescan), DB/ORM, Order Book, Auth/SSE/WebSockets, Dashboard & separate Stock/Broker pages, Atharv data-provider interface.
(b) Existing API/DB contracts that MUST remain backward-compatible.
(c) Exact list of proposed additive modules (no destructive rewrites).

No production logic modification until Phase 0 map is verified.

No agent declared "done" without passing unit, integration, veto, idempotency, and restart-recovery tests.

---

## 1. NON-NEGOTIABLE INVARIANTS & AUTHORITY HIERARCHY

Precedence (highest to lowest):
1. Hard Safety & Data Integrity Gates (Data Healing block, Kill Switch, Broker Lock)
2. Agent 07 Risk Manager (MANDATORY VETO — Atharv CEO CANNOT override)
3. ATHARV CEO (orchestration, task routing, SLA/health, conflict resolution, checkpointing)
4. Specialist Agents (01–06, 08–10)

Zero Duplication: Reuse Mercury, Venus, existing Paper Trading Engine, DB, order book, historical records, localStorage/incremental sync. No second trading app, no duplicate paper engine, no parallel data scraper.

Broker Execution: REAL_BROKER_EXECUTION = false by default (separate explicit env/auth gate + instant kill switch).

Data Provenance: Never fabricate ticks, indicators, backtests, or win rates. Tag every dataset: FRESH | DELAYED | CACHED_NOT_LIVE | UNAVAILABLE.

Append-Only Audit: Trade journal & historical records are strictly INSERT/APPEND-only (never UPDATE/DELETE).

---

## 2. ORGANIZATIONAL STRUCTURE (10 SPECIALIZED AGENTS UNDER ATHARV CEO)

- ATHARV (CEO): Assigns tasks, tracks agent SLAs/health, requests datasets from Atharv provider (without dictating collection internals), resolves non-fatal conflicts, manages checkpoints & recovery.
- AGENT 01 (Scanner): Scans NEPSE universe for intraday/level setups, breakouts/breakdowns, S/R, volume expansion, unusual turnover, price-volume divergence, accumulation/distribution, momentum/structure shifts, liquidity sweeps. NO live-position monitoring.
- AGENT 02 (Live Market Monitor): Tracks watchlist & open paper positions (price, volume, depth if available, SL/TP, key levels); emits event-driven reanalysis triggers. NO universe discovery.
- AGENT 03 (News / Macro): Parses NRB/monetary policy, rates, banking liquidity, inflation, fiscal/budget, regulatory/corporate news, sector/global events -> POSITIVE | NEGATIVE | NEUTRAL | UNCERTAIN + relevance, reliability, timestamp, duration. Facts != rumors.
- AGENT 04 (Technical / SMC): Wraps/integrates existing Mercury & Venus engines in place. Computes trend, momentum, RSI, MACD, EMA, SMC (liquidity sweeps, OB, FVG, BOS, CHOCH), MTF (D/4H/1H/15m/5m). Exposes missing timeframes explicitly.
- AGENT 05 (Probability / Statistical): Computes historical expectancy, backtest vs forward-test win rate, sample size, overfit/low-sample flags, calibration.
- AGENT 06 (Data Healing): Detects missing bars, delayed feeds, clock/timestamp drift, duplicates, symbol mismatch, abnormal spikes, DB sync errors. Bounded retries, provenance, completeness_score, block_new_entries boolean.
- AGENT 07 (Risk Management - VETO): Deterministic sizing, SL/TP, min 1:2 R:R, portfolio/sector/correlation caps, daily drawdown budget, break-even & trailing-stop rules. Mandatory VETO.
- AGENT 08 (Paper Trading Execution): Adapter over existing paper-trading engine; idempotent open/modify/close, duplicate-entry guard, order-book sync, fill/slippage/fee capture.
- AGENT 09 (Trade Journal): Append-only store of signals, accepted/rejected setups, paper/live trades, SL/TP, qty, fees, slippage, P&L, agent envelopes, decision rationale, audit hash, scheduled reports.
- AGENT 10 (Performance & Strategy Optimization): Evaluates Mercury, Venus, combined strategy (win rate, precision, false positives, profit factor, expectancy, max DD, walk-forward, out-of-sample). Emits advisory PR/config proposals ONLY; NEVER mutates live rules.

---

## 3. DETERMINISTIC FORMULAS & DECISION GATES

- Data Gate: If data_status != "FRESH" or healing.block_new_entries == true -> HALT new entries (status=NO_TRADE); still run Agent 02 + Agent 07 monitoring on open paper positions.
- Risk Amount: risk_amount = min(equity * max_risk_pct, remaining_daily_loss_budget)
- Per-Unit Risk:
  - LONG:  r_unit = entry_price - stop_loss (must have r_unit > 0)
  - SHORT: r_unit = stop_loss - entry_price (must have r_unit > 0)
- Position Sizing (NEPSE integer shares):
  - raw_qty = floor(risk_amount / r_unit)
  - cap_qty = floor((equity * max_position_pct) / entry_price)
  - qty = min(raw_qty, cap_qty)
  - If qty < 1 or portfolio_exposure_exceeded or sector_cap_exceeded or corr_cap_exceeded -> VETO.
- Minimum R:R Gate: rr_1 = abs(target_1 - entry_price) / r_unit. If rr_1 < 2.0 -> VETO (hard floor 1:2).
- Break-Even & Trailing Stop Policy:
  - Do NOT shift SL to break-even prematurely against strategy rules.
  - Once milestone (e.g., >= 1:2 R:R or confirmed BOS/structure shift) is met, arm break-even / trailing stop using ATR(n) or verified swing structure.
  - Do NOT force-exit winners solely on noise; exit on SL/trailing trigger, target policy, or confirmed bearish invalidation.
- Anti-Tilt Hard Blocks: NO averaging down on losing positions, NO widening SL after entry, NO revenge trading, NO post-loss risk escalation.
- Analytics Metrics:
  - expectancy = (win_rate * avg_win) - (loss_rate * avg_loss)
  - profit_factor = gross_profit / max(gross_loss, 1e-9)
  - drawdown_pct = ((peak_equity - current_equity) / max(peak_equity, 1e-9)) * 100
  - slippage_pct = (abs(fill_price - expected_price) / max(expected_price, 1e-9)) * 100
  - net_pnl = gross_pnl - fees - slippage_cost
- Conflict Resolution: Bounded re-analysis (max_retries configurable, default 2, no loops). Unresolved conflict -> CONDITIONAL or NO_TRADE.

---

## 4. LIFECYCLE STATE MACHINE & IDEMPOTENCY

Allowed transitions (log every state change with run_id + idempotency_key):
DISCOVERED -> SCREENED -> ANALYZED -> CROSS_VALIDATED -> RISK_CHECKED
-> (APPROVED | REJECTED) -> WATCHING
-> (PAPER_EXECUTION | AUTHORIZED_EXECUTION) -> MONITORING -> EXITED
-> JOURNALED -> PERFORMANCE_REVIEWED

REJECTED cannot transition to APPROVED without new evidence + fresh Agent 07 pass.

Envelope JSON (every agent):
{"agent_id":"","run_id":"","idempotency_key":"","timestamp_utc":"","data_status":"FRESH|DELAYED|CACHED_NOT_LIVE|UNAVAILABLE","confidence":0.0,"status":"OK|DEGRADED|FAILED|VETOED","payload":{},"errors":[]}

---

## 5. SCHEDULES, UI BOUNDARIES & ROLLOUT ORDER

- Session Modes: PRE_MARKET | LIVE_MARKET (5-min rescan + event triggers + local-first cache contract) | POST_MARKET | OFF_HOURS (rate-limited).
- Dashboard: Compact overview, regime, Accumulation/Distribution (top 5 each), watchlist, open paper positions, Risk/Agent/Feed health, last verified timestamp, daily P&L. Stock & Broker views on separate routes/pages.
- Rollout:
  1. Phase 0 Audit report
  2. Queue + idempotency + schemas + state machine
  3. Agent 06 (Healing) + Agent 07 (Risk Veto) + Agent 09 (Append-only Journal)
  4. Agent 01, 02, 03, 04 (Mercury+Venus adapter), 05
  5. Agent 08 (Paper Engine adapter) + Agent 10 (Advisory Optimizer)
  6. Final Verification Report: exact files changed, diff summary, test outputs (veto, stale-data block, duplicate-order idempotency, restart recovery), sample logs.

---

## Phase 0 Audit (to be completed before code edits)

Deliverables:
- Exact file map of Mercury, Venus, Paper Trading Engine, Scheduler (5-min rescan), DB/ORM, Order Book, Auth/SSE/WebSockets, Dashboard & separate Stock/Broker pages, Atharv data-provider interface.
- Existing API/DB contracts that MUST remain backward-compatible.
- Exact list of proposed additive modules (no destructive rewrites).

No production edits until this map is verified.