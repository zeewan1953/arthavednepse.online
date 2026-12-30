# Cloudflare Deployment Checklist

## Prerequisites
- Cloudflare account with Workers enabled
- Turso production database credentials
- CRON_SECRET environment variable

## Pre-Deployment Verification (Local)
- [ ] `tsc --noEmit` passes (0 errors)
- [ ] `vitest run` passes (579+ tests)
- [ ] `npm run build` succeeds
- [ ] Playwright E2E passes (16/16)
- [ ] No production database writes in test runs

## Deployment Steps
1. Set environment variables in Cloudflare dashboard:
   - `TURSO_DATABASE_URL` (production)
   - `TURSO_AUTH_TOKEN` (production)
   - `CRON_SECRET` (random string, min 32 chars)
   - `NEXT_PUBLIC_BASE_URL` (production URL)
2. Run `npm run deploy` (requires explicit authorization)
3. Verify deployment URL responds

## Cron Schedule Verification
| Schedule (UTC) | Route | Expected Behavior |
|---|---|---|
| `*/2 5-9 * * 1-5` | live-sync | Fetches live market data during trading hours |
| `*/5 5-9 * * 1-5` | intraday | Aggregates intraday candles |
| `25 9 * * 1-5` | floorsheet-sync, broker-sync, live-sync, intraday-eod, signal-snapshot, breakout-scan, notify | Post-close daily sync |
| `0 13 * * 1-5` | catchup | Daily catch-up for missed data |
| `30 2 * * 1-5` | morning-retry | Morning retry for failed jobs |

## Post-Deployment Verification
- [ ] Check Cloudflare Workers dashboard for cron execution logs
- [ ] Verify `[cron] START` and `[cron] SUCCESS` log entries
- [ ] Confirm breakout scan ran after market close
- [ ] Verify signal snapshot inserted rows for current date
- [ ] Check floorsheet-sync and broker-sync completed
- [ ] Verify no `[cron] FAILED` entries
- [ ] Test CRON_SECRET authentication (unauthorized request returns 401)
- [ ] Verify duplicate execution detection (overlapping guard)

## Failed-Job Detection
- Worker logs include `[cron] FAILED` with error details
- Failed jobs are reported in the catchup route
- Manual retry available via catchup schedule

## Status: NOT VERIFIED
This checklist documents the required steps. Cloudflare runtime verification has NOT been performed. All cron claims are based on source-code inspection only.
