# Empty Section Repair Plans — 9 Sections

Date: 2026-12-29 (NPT). Status: Documentation only. No data written, no code changed, no sources activated.

## Summary Table

| # | Section | Empty Table(s) | Source Available? | Cron Route | Status |
|---|---|---|---|---|---|
| 1 | Fundamentals | company_fundamentals (0) | No (ShareHub paid, blocked) | company-fundamentals | Pending — source required |
| 2 | News | company_news (0) | No | push-news | Pending — source required |
| 3 | Alerts | user_alerts (0) | User-driven | alert-evaluator | Verify cron runs |
| 4 | Chat | chat_messages (0) | User-driven (Firebase) | — | Verify Firebase works |
| 5 | Calendar | market_calendar (0), nepali_calendar_cache (0) | No | — | Pending — source required |
| 6 | Broker Summary | broker_daily_summary (0) | Yes (MeroLagani) | broker-sync | Wire to existing sync |
| 7 | Level Picks | level_picks (0) | Computed | level-trading scan | Verify cron runs |
| 8 | Algo Strategies | algo_strategies (0) | Computed | auto-trader | Verify cron runs |
| 9 | Broker Flow Cache | broker_flow_cache (2, stale) | Yes (Floorsheet) | broker-flow | Verify cron runs |

---

## Section 1: Fundamentals

**Empty table:** `company_fundamentals` (0 rows)

**Data source:** ShareHub Nepal paid API (`/data/api/v1/nepse-data/*`) requires a paid licence, account login, and IP allow-list. NEPSE Alpha has no free API. No other authorized source provides company fundamentals.

**Cron route:** `/api/cron/company-fundamentals` (exists, but no data to ingest)

**Last execution:** Unknown — table has never been populated.

**Failure reason:** No authorized source available. ShareHub paid endpoints return 401. NEPSE Alpha robots.txt disallows `/api` and `/rest/v1`. We do not bypass auth or scrape.

**Smallest safe repair:**
- Option A: Obtain a ShareHub paid API licence and add an adapter (schema unchanged).
- Option B: Mark the Fundamentals section as "Pending — source required" in the UI.
- No fabricated data. No schema change.

**Action required:** User decision on whether to purchase a ShareHub licence or accept the limitation.

---

## Section 2: News

**Empty table:** `company_news` (0 rows). `sent_news` has 30 rows (push notifications sent, but no stored news articles).

**Data source:** No authorized news source is currently integrated. The `push-news` cron sends notifications but does not store articles.

**Cron route:** `/api/cron/push-news` (exists)

**Last execution:** Unknown — `company_news` has never been populated.

**Failure reason:** No authorized news API is integrated. Scraping news sites is not permitted without authorization.

**Smallest safe repair:**
- Option A: Integrate an authorized news API (e.g., RSS feed from a permitted source).
- Option B: Mark the News section as "Pending — source required" in the UI.
- No fabricated data.

**Action required:** User decision on news source integration.

---

## Section 3: Alerts

**Empty table:** `user_alerts` (0 rows)

**Data source:** User-driven. Alerts are created by users, not by a data source. No external data needed.

**Cron route:** `/api/cron/alert-evaluator` (exists)

**Last execution:** Unknown — no alerts have been created by users.

**Failure reason:** No users have created alerts yet. This is expected behavior, not a bug.

**Smallest safe repair:**
- Verify `/api/cron/alert-evaluator` runs in production (see Stage 2 cron dispatch review).
- No data fabrication needed. Section will populate when users create alerts.

**Action required:** Verify cron dispatch (Stage 2 review).

---

## Section 4: Chat

**Empty table:** `chat_messages` (0 rows). `chat_profiles` has 2 rows, `chat_friend_requests` has 1 row.

**Data source:** User-driven via Firebase. No external market data needed.

**Cron route:** None (real-time via Firebase)

**Last execution:** N/A — no messages sent yet.

**Failure reason:** No users have sent chat messages yet. This is expected behavior.

**Smallest safe repair:**
- Verify Firebase chat connection works (client-side test).
- No data fabrication needed. Section will populate when users send messages.

**Action required:** Manual UI verification on dev server.

---

## Section 5: Calendar

**Empty tables:** `market_calendar` (0 rows), `nepali_calendar_cache` (0 rows)

**Data source:** No authorized calendar source is integrated. NEPSE trading calendar is not available via a free API. Nepali calendar (Bikram Sambat) conversion is not available via a free API.

**Cron route:** None

**Last execution:** N/A — tables have never been populated.

**Failure reason:** No authorized source for NEPSE trading calendar or Nepali calendar conversion.

**Smallest safe repair:**
- Option A: Integrate a Nepali calendar conversion library (e.g., `nepali-date-converter` npm package, free, offline).
- Option B: Manually populate `market_calendar` with known NEPSE holidays (verified against NEPSE official calendar).
- Option C: Mark the Calendar section as "Pending — source required" in the UI.
- No fabricated data.

**Action required:** User decision on calendar approach.

---

## Section 6: Broker Summary

**Empty table:** `broker_daily_summary` (0 rows)

**Data source:** MeroLagani (available, already integrated). Broker daily data is collected by `/api/cron/broker-sync` and stored in `merolagani_broker_daily` (1,814 rows) and `broker_daily_agg` (213,588 rows). The `broker_daily_summary` table is a separate aggregation that was never populated.

**Cron route:** `/api/cron/broker-sync` (exists)

**Last execution:** Unknown — `broker_daily_summary` has never been populated.

**Failure reason:** The aggregation logic to populate `broker_daily_summary` from `merolagani_broker_daily` or `broker_daily_agg` was never implemented or wired.

**Smallest safe repair:**
- Implement an aggregation function that populates `broker_daily_summary` from existing `merolagani_broker_daily` data.
- Wire it into the existing `/api/cron/broker-sync` route.
- No new data source needed. No fabricated data.

**Action required:** User approval to implement the aggregation (code change).

---

## Section 7: Level Picks

**Empty table:** `level_picks` (0 rows). `level_scans` has 8 rows.

**Data source:** Computed from existing OHLCV data. No external source needed.

**Cron route:** `/api/cron/scan-execute` or level-trading scan (exists)

**Last execution:** `level_scans` last created at 1798235558157 (~2026-12-28). `level_picks` has never been populated.

**Failure reason:** The scan runs and creates `level_scans` records, but the pick generation logic either fails or was never wired to write to `level_picks`.

**Smallest safe repair:**
- Debug why `level_picks` is not populated when `level_scans` runs.
- Check the level-trading scan route for errors.
- No fabricated data.

**Action required:** User approval to investigate and fix the scan-to-picks pipeline.

---

## Section 8: Algo Strategies

**Empty table:** `algo_strategies` (0 rows)

**Data source:** Computed. No external source needed.

**Cron route:** `/api/cron/auto-trader` or `/api/cron/auto-trade` (exists)

**Last execution:** Unknown — `algo_strategies` has never been populated.

**Failure reason:** The auto-trader may not be running in production (cron dispatch issue — see Stage 2 review). Or the strategy generation logic fails silently.

**Smallest safe repair:**
- Verify `/api/cron/auto-trader` runs in production (see Stage 2 cron dispatch review).
- Check the auto-trader route for errors.
- No fabricated data. No trades executed without user approval.

**Action required:** User approval to investigate. Note: auto-trader can execute trades — must not be activated without explicit approval.

---

## Section 9: Broker Flow Cache

**Stale table:** `broker_flow_cache` (2 rows, last updated 2026-12-11)

**Data source:** Floorsheet data (available, already collected in `floorsheet_trades` — 740,939 rows).

**Cron route:** `/api/cron/broker-flow` or `/api/broker-flow/*` (exists)

**Last execution:** 2026-12-11 (stale by 18 days as of 2026-12-29).

**Failure reason:** The broker-flow cache refresh cron may not be running in production (cron dispatch issue — see Stage 2 review). Or the computation fails silently.

**Smallest safe repair:**
- Verify the broker-flow cron runs in production.
- Check the broker-flow route for errors.
- No fabricated data.

**Action required:** User approval to investigate and fix the broker-flow refresh pipeline.

---

## Global Notes

1. No section will be populated with fabricated data.
2. Sections with no authorized source are marked "Pending — source required" and will show this status in the UI.
3. Sections with available sources will be repaired by wiring existing cron routes or fixing computation logic.
4. All repairs require separate approval before implementation.
5. The monitoring page (Stage 3) displays the status of all 9 sections for transparency.