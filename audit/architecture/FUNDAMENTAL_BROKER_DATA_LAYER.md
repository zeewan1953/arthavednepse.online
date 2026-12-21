# ARTHAVEDA NEPSE — Fundamental & Broker Data Layer Architecture

Status: design + additive scaffolding. No live calls. No source-DB mutation. No change to `LIVE_GUARDED`.

## 1. System role

The data layer is the single authoritative source between the agents:

- Agent 01 Scanner
- Agent 03 Macro/News
- Agent 05 Probability
- Agent 07 Risk
- Agent 08 Paper Execution
- Coordinator / CEO

Agents never read raw brokers, vendor APIs or MeroShare directly. They read snapshots and bus events. This keeps one truth and one audit trail.

## 2. Data sources and entities

| Domain | Entities |
| --- | --- |
| Market | NEPSE index, symbol, sector, circuit limit, market depth, LTP, OHLCV |
| Fundamental | EPS, PE, PB, ROE, book value, dividend, paid-up capital, market cap, debt/equity |
| Broker | floor seat, broker holding, net accumulation, top buyer/seller, floorsheet |
| Portfolio | MeroShare holding, holding change, WACC, portfolio delta |
| Settlement | T+2, EDIS status, corporate action |

Every record carries `source`, `as_of`, `checksum`, `ingested_at`.

## 3. Core modules

### 3.1 Ingestion worker (background)
- Runs off the UI thread.
- Market hours: broker floor seat, floorsheet, market depth, index.
- Off-hours: fundamentals, corporate actions, MeroShare holding, portfolio delta.
- Uses `Promise.allSettled` so one failed source does not stop the run.
- Concurrency limit per source. Retry with backoff.
- Writes only through the data layer. Never writes `chart.db` or `historical_market.db`.

### 3.2 Delta and reconciliation engine
File: `src/lib/data-layer/reconcile.ts` (pure, tested).
- `canonicalJson` and `stableChecksum`: same data gives the same hash, key order does not matter.
- `diffSnapshot(prev, next, keyOf)`: returns `inserted`, `updated`, `unchanged`, `removedKeys`.
- Match key: `(source, symbol, as_of)` or `(source, trade_date, contract_id)`.
- Only changed rows are written. Unchanged rows are skipped. No row is invented.

### 3.3 Idempotent storage and cache
- `recordKey(source, entity, asOf, payload)` gives the same key on every retry.
- Tables use natural primary keys + `checksum`.
- Insert with `INSERT ... ON CONFLICT DO UPDATE` only when the checksum differs.
- Cache key: `cacheKey(entity, id, asOf)`.

### 3.4 Data healing and telemetry hook
- `classifyFeed` returns `OK`, `STALE`, `MISSING`, `API_DROP`, `NO_DATA`.
- `retryGate` stops new retry plans at the sample gate (`maxFailures`).
- Healing events are written to `data_layer_healing_event` and passed to Agent 06.
- Never fill missing values. Never bypass access walls.

### 3.5 Algorithm distribution bus
- `data_layer_bus_event(topic, entity, as_of, checksum, payload)`.
- Topics: `market.tick`, `fundamental.snapshot`, `broker.holding`, `floorsheet.day`, `portfolio.delta`, `healing.event`.
- Agents subscribe by topic and read the latest checksum. Re-delivery is safe.

## 4. Schema design

Additive DDL: `src/lib/data-layer/schema.sql`. Apply to a separate ops DB only.

- `data_layer_asset`
- `data_layer_fundamental_snapshot`
- `data_layer_broker_holding_snapshot`
- `data_layer_floorsheet_snapshot`
- `data_layer_portfolio_snapshot`
- `data_layer_ingest_log`
- `data_layer_healing_event`
- `data_layer_bus_event`

All have primary keys on `(source, entity, as_of)` and a `checksum` column. Re-running the same fetch cannot create a duplicate.

## 5. Worker flow

1. Load source plan for the current NPT hour.
2. For each source: fetch with timeout, cap and backoff.
3. Validate shape and required fields.
4. Build records with `as_of` and `checksum`.
5. Diff against the last snapshot.
6. Write only inserted and updated rows inside one transaction.
7. Write `data_layer_ingest_log`.
8. On failure: `classifyFeed` -> `retryGate` -> `data_layer_healing_event` -> Agent 06.
9. Emit bus event with the new checksum.
10. Update feed health and cache.

## 6. Shadow test plan

- Run the worker against a copy of the ops DB with live calls off.
- Replay the same payload twice. Assert zero new rows on the second run.
- Replay a changed payload. Assert exactly one update and a new checksum.
- Drop a source. Assert `API_DROP` and a healing event with `retry_allowed`.
- Assert the sample gate stops retries after `maxFailures`.
- Assert agents read only the bus layer.

Unit tests: `tests/data-layer/reconcile.test.ts`.

## 7. Mapping to existing code

| Existing | Role | Action |
| --- | --- | --- |
| `src/lib/broker-daily-sync.ts` | broker floorsheet + MeroLagani writer | keep; route writes through the data layer when enabled |
| `src/lib/broker-data-aggregator.ts` | broker range aggregation | keep; read from snapshots |
| `src/lib/agent/healing/*` | failure diagnosis + sandbox | reuse `diagnoseFailure` |
| `src/lib/agents/persistence.ts` | idempotency + telemetry | reuse key pattern |
| `src/lib/db.ts` | app DB | unchanged |

## 8. Risks and limits

- MeroShare sync needs a user session. Do not store or bypass credentials.
- Past-date floorsheet stays limited to published public days.
- Higher timeframes (5m/15m/1H/4H) are not stored yet.
- No exchange calendar file; trading-day checks are estimates.
- `REAL_BROKER_EXECUTION` stays false.

## 9. Verdict

Design is ready for shadow implementation. No promotion. No live calls. Next step: wire the worker to the ops DB and replay tests.
