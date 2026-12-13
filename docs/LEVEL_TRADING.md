# Level Trading — setup and data notes

## Claude explanation (optional)
- The Nepali explanation layer works without any key: it uses a complete
  Nepali template.
- To use Claude, set ONE environment variable, never in git:
  `ANTHROPIC_API_KEY=...` (optional: `ANTHROPIC_MODEL`).
- Local: add it to `.env.local` (already git-ignored). Production: add it in the
  hosting project's environment settings.
- On any missing key, API error, or number mismatch, the template is used.

## Data sources
- Chart DB: `data/chart.db` (SQLite locally, PostgreSQL in production through
  `CHART_DATABASE_URL`).
- Deep daily history: `data/historical_market.db` → copied into the chart DB by
  `node scripts/sync-history-to-chart.mjs`.
- Corporate actions (bonus + cash dividends): copied by
  `node scripts/sync-corporate-actions.mjs`. Prices are then adjusted in code
  (`src/lib/level-trading/adjust.ts`). Right issues are flagged, not adjusted.

## Commands
```
node scripts/sync-history-to-chart.mjs
node scripts/sync-corporate-actions.mjs
npx vitest run tests/level-trading     # rulebook, cost, calendar, adjustment tests
curl "http://127.0.0.1:3107/api/admin/level-trading/backtest?run=1"
```
The backtest report is written to `data/level-trading/backtest.json` and the
trade list to `data/level-trading/trades.csv`.

## Rules and sources
Market rules live in one file: `src/lib/level-trading/marketRules.ts` with a
source list per rule. Unverified items are flagged in that file and in the
backtest report (`cost_sources`).
