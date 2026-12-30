# Implementation Plan (minimal change, waits for approval)

Date: 2026-12-28. No code or DB change yet.

Goal: live data must not stop when one provider fails, every timeframe must agree, and the chart must move quickly without fake candles.

## Step order

| Step | What | Files | Risk | DB change |
|---|---|---|---|---|
| S1 | Fail over live sync to NEPSE direct board when MeroLagani returns no rows. Tag the tick source | `src/lib/dual-source.ts` (`buildCheckedDailyBars`), `src/lib/live-sync.ts` | low | none |
| S2 | Fast tick: verification (ShareHub) becomes a rotating sample (default 20 symbols per run, full list only at daily close). Separate cheap sync (≤5 s) from verification | `src/lib/dual-source.ts`, `src/lib/live-sync.ts` | medium (less verification per run, full XORG still on close) | none |
| S3 | Intraday keeps collecting when the daily merge fails. Use NEPSE live board as the minute's price (volume `null`) when ShareHub ticks are missing for that minute | `src/lib/charting/intraday-accumulate.ts` | low | none |
| S4 | Intraday payload marks incompleteness: add `lastMinuteAt` and `incomplete` to `/api/chart/udf/history` for intraday; chart shows "last 12:24" | `src/lib/charting/udf.ts`, `src/lib/tradingview/datafeed.ts` | low | none |
| S5 | Gateway frames carry `valuesUpdatedAt` and `stale`; client marks stale from it, not from ping age | `src/lib/gateway/market-gateway.ts`, `src/lib/useMarketStream.ts`, `src/lib/live-sync.ts` (status) | low | none |
| S6 | Health view: show per-provider last success/error, intraday last minute, stale flag in `/api/gateway/health` + existing health panel | `src/app/api/gateway/health/route.ts`, health UI | low | none |
| S7 | NEPSE Alpha: keep disabled. If a paid API key is given, add `src/lib/ingest/nepsealpha-api.ts` and register it as secondary only | new file only if key exists | low | none |
| S8 | Tests for S1–S5 (unit): failover merge, sample rotation, incomplete flag, stale rule | `tests/` | low | none |
| S9 | Deploy (`npm run deploy`) includes earlier P1–P6 chart fixes and the two new crons | `wrangler.jsonc`, `worker.ts` | needs approval | none |

## What this fixes against the owner's symptoms

| Symptom | Fixed by |
|---|---|
| Data stops at 12:25 and does not come back | S1 |
| Live updates feel slow (40–97 s per run) | S2 |
| 5m / 45m chart looks empty or frozen | S1 + S3 + S4 |
| 1D shows 2557.56, small frames show 2558.28 with no explanation | S4 (mark the intraday end) + S1 (no more early stop) |
| "Live" label while values are old | S5 |
| Same stock value different across sections | S5 + all board reads from one gateway state |

## Out of scope (needs a separate decision)

- Filling past intraday days (12:26–15:00 today, and older days). Free sources serve only the current session. A paid NEPSE Alpha API could give history, but it needs the owner's purchase.
- Removing `/api/live` or old daily table `ohlcv_daily`. Not needed for the fix.
- Any change to VSA rules, scanners, or UI layout.

## Checks after implementation

1. `npx tsc --noEmit` and `npm run build`.
2. Unit tests for the new logic.
3. During market hours: confirm `stocks.MAX(updatedAt)` advances every ≤10 s, `intraday_candles` gains a new minute per symbol each minute, `/api/gateway/health` shows the source and no error, and 1m/5m/15m/45m/1D all end with the same last price.

## Approval needed

- Approve S1–S9 as above (no schema change), and confirm the deploy.
- Or approve only the code part, without deploy.
- NEPSE Alpha paid API: only if the owner gives a key or asks us to prepare the adapter without a key.
