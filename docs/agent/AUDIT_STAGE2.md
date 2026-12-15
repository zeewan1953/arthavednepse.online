# Comprehensive audit — Steps 1–7 Stage 2 (2026-12-14)

Read in simple words. Short sentences. Numbers come from checks run in this task.

## 1. Initial audit findings

- The agent core, the registry, extraction, the browser worker, the scheduler,
  the intel layer, self-healing and self-learning all exist and most work.
- The chart path is honest about volume: unknown volume stays `null`, the
  payload carries `no_volume: true` unless every bar has real volume.
- The daily pipeline is strong: MeroLagani sums match its overall totals
  exactly, and NepseTrading agrees with it on every shared symbol.
- Six low-risk defects were proven in code. All six are fixed in this task.
- One security defect is real but needs your approval before any change:
  the agent routes allow any caller when `CRON_SECRET` is not set.
- Per-minute volume is still not available from any permitted free source.
  This is a source limit, not a code bug.

## 2. Every problem found, with root cause

### Fixed in this task

1. **Lease acquire is not atomic (A).** `lock-core.ts` `tryAcquire` did a
   get-then-put over a network store. Two processes could both see "free" and
   both win. Root cause: the database store had no guarded claim, so the race
   window was two round trips wide. Impact: two runs of one source at once,
   possible double collection.
2. **Fallback lease is never released (B).** `agent.ts` release only released
   the database store. A lease taken through the in-process fallback (database
   unreachable at acquire time) stayed held until its 5-minute expiry. Root
   cause: the release path never touched the fallback map.
3. **`validateBatch` is quadratic (C).** It called `findIndex` over the
   accepted list for every record. On a floorsheet-size batch this is O(n²).
   Root cause: no key index. Impact: slow validation, wasted worker time.
4. **Sandbox ignores an explicit null `recordPath` (D).** `sandbox.ts` merged
   with `config.recordPath ?? source.recordPath`, so a strategy that asks to
   clear the path was tested with the old path — a different test than the one
   `strategies.mergeStrategyConfig` and `heal.ts` apply. Root cause: one merge
   site used a different rule. Impact: a sandbox pass could approve a config
   that behaves differently in production.
5. **Recommendation ids use `Math.random()` (E).** `learn.ts` built ids from a
   random suffix. The same analysis run twice produced different ids, and a
   rebuilt analysis could not recognise its own open recommendation by id.
   Root cause: random id instead of a hash of kind + payload. Impact: duplicate
   open recommendations, broken idempotence in learning memory.
6. **Worker lock file is not atomic (F).** `agent-worker.mjs` `acquireLock`
   read the file, then wrote it. Two workers starting at the same moment could
   both write and both believe they own the lock. Root cause: no exclusive
   create flag. Impact: two workers ticking at once (the server lease still
   stops overlap, so damage is limited to wasted calls).

### Found but not fixed — needs your approval

7. **Agent auth is open when `CRON_SECRET` is unset (G).** `http.ts`
   `agentAuthorized` returns true when the secret is missing. On a production
   deploy without the secret, anyone could call the agent routes (tick,
   control, learning decisions). Root cause: local-use convenience copied to
   every environment. **Status (2026-12-14, user-approved): FIXED.** The guard
   now fails closed in production (missing, empty, or blank secret denies
   every request), compares the credential on fixed-length hashes, and never
   puts the secret in a log or message. Development and test keep the old
   local rule, and a set secret is always required. Regression tests:
   `tests/agent/auth.test.ts` (7 tests, all pass; one walks every agent route
   file and proves each handler is guarded first). The agent's name is now
   **Atharv** (`AGENT_NAME` in `http.ts`, browser identity in `net.ts`,
   worker logs in `scripts/agent-worker.mjs`).

### Checked and found correct (no change)

- `validateRecord` already rejects a missing or negative daily-bar volume.
- `detectBlock`, `robotsAllows`, the browser worker caps (3 MB HTML, blocked
  on 401/403/429, CAPTCHA/login detection) all behave as documented.
- `mergeSessionBars` never sums volume; unknown stays null.
- `INTRADAY_UPSERT` keeps a known positive volume on refresh; a later known
  volume fills an unknown one; unknown never overwrites known.
- `aggregateRealIntraday` drops non-session minutes and never pads candles.
- The daily merge in `dual-source.ts` enforces hard OHLCV checks before any
  row reaches the database; disagreements are kept with the primary value and
  reported, never silently overwritten by the weaker source.

## 3. Every fix implemented

| # | File | Change |
|---|------|--------|
| A | `src/lib/agent/lock-core.ts`, `src/lib/agent/lock.ts` | Optional `claimIfFree` on the lease store. The DB store claims with one guarded statement (`INSERT OR IGNORE`, then a value-guarded `UPDATE` only for an expired/broken lease) and reports `rowsAffected`. `tryAcquire` uses it when present; the loser learns the real holder. |
| B | `src/lib/agent/lock-core.ts`, `src/lib/agent/agent.ts` | New `tryReleaseEverywhere`; the agent lease release now frees both the DB store and the in-process fallback. |
| C | `src/lib/agent/validate.ts` | `validateBatch` keeps a `Map` from key to accepted index. Same last-wins and duplicate count, linear time. |
| D | `src/lib/agent/healing/sandbox.ts` | Merge rule now matches `mergeStrategyConfig`: explicit `null` recordPath clears the source path. |
| E | `src/lib/agent/learning/learn.ts` | Recommendation id is a SHA-256 digest of source + kind + payload (10 hex chars). Same analysis, same id; no duplicates. |
| F | `scripts/agent-worker.mjs` | Lock file is created with the exclusive `wx` flag; stale takeover re-reads and re-verifies the pid. |

No schema change. No new table. No behaviour change in the chart UI.

## 4. Files changed in this audit

- `src/lib/agent/lock-core.ts`
- `src/lib/agent/lock.ts`
- `src/lib/agent/agent.ts`
- `src/lib/agent/validate.ts`
- `src/lib/agent/healing/sandbox.ts`
- `src/lib/agent/learning/learn.ts`
- `scripts/agent-worker.mjs`
- `tests/agent/audit-fixes.test.ts` (new)
- `docs/agent/AUDIT_STAGE2.md` (this report, new)

`scripts/audit-source-check.mjs` was used for the read-only source check and
is kept as a repeatable audit tool.

## 5. Tests added

`tests/agent/audit-fixes.test.ts` — 7 tests, one per fix:

- A: two racing acquirers on one guarded store get exactly one lease.
- B: `tryReleaseEverywhere` frees the fallback lease.
- C: last-wins plus duplicate count holds; a 2,000-record batch with a
  key-read counter proves linear behaviour (the old scan re-read accepted keys
  for every record).
- D: an explicit null `recordPath` reaches the extractor as `undefined`.
- E: the same analysis builds the same recommendation id, and rebuilding from
  memory that already holds the open recommendation adds no copy.
- F: the worker lock is taken exclusively; a second live pid loses.

(The auth test for G was written, run to confirm the defect, then removed
because the fix needs your approval. The defect is documented above.)

## 6. Tests passed, failed, skipped

- `tests/agent/audit-fixes.test.ts`: **7 passed**.
- Full agent + charting suites (`npx vitest run tests/agent tests/charting`):
  **247 passed, 5 skipped** (the 5 skips are the live-browser tests, off by
  design). No failures.
- `npx tsc --noEmit`: only the known pre-existing errors remain
  (`src/__tests__/broker-components.test.tsx` 79, `browser-live.test.ts` 1,
  `learning.test.ts` 1, `worker.test.ts` 2). None come from this audit.
- `npm run build`: **passed**.

## 7. Real-source verification results (read-only)

Run on 2026-12-14 with `scripts/audit-source-check.mjs` plus one retry:

| Source | Check | Result |
|--------|-------|--------|
| MeroLagani | `market_summary` GET | 200 (one timeout, then 200 on retry). 357 rows. Σq = 8,715,442 = `overall.q`. Σt = 3,532,942,977.07 = `overall.t`. Date `2026/12/14 03:00:00`. Cumulative daily totals proven again. |
| NepseTrading | `/live-market` GET | 200 in 773 ms, table present. Matches MeroLagani on shared symbols (Stage 2 evidence). |
| ShareHub robots.txt | GET | 200. `Disallow: /api/` present. The live tick/daily paths used by the app (`/live/api/...`, `/data/api/v1/...`) are not under `/api/`; the licensed minute-candle package is still not used. |
| NEPSE official | robots.txt GET | 200 but returns the JS app shell, no rule text — unreadable, treated as unknown. |
| NepseTrading robots.txt | GET | 200. AI-bot groups listed; `/` allowed for other agents. |
| NEPSE Alpha robots.txt | GET | 200. `Disallow: /api/*` and `/rest/v1/*` present. No adapter, correctly. |

No disallowed path was called. No CAPTCHA, login or paywall was touched.

## 8. Remaining limitations

- **No per-minute volume source.** Every permitted free path was checked.
  Unknown volume stays `null` and the chart honestly shows `no_volume`.
- **MeroLagani floorsheet paging** is an ASP.NET postback; GET parameters are
  ignored. Per-minute candles cannot be built from it.
- **NEPSE board API** needs a signed token (`401` without one).
- **Learning is evidence-based but bounded**: confidence is capped at 0.95,
  patterns need ≥3 occurrences, and only `verified` observations (clean
  validation, zero rejected rows) count as success examples. Unverified runs
  never train a production strategy. This is correct behaviour, kept.
- **`minFailures` in healing notify is 1**: a single failure sends one webhook
  per failure after the first. Acceptable, but noisy if a source flaps.

## 9. Security and operational risks

- **Highest:** agent routes are open when `CRON_SECRET` is unset (G). Set the
  secret on every deploy, or approve the fail-closed fix.
- The intel controller needs both `allowWrites` and `AGENT_ALLOW_WRITES=1`
  before any canonical write. Both were unset in this session; **no
  production write happened**.
- The worker lock and DB lease now resist races, but a dead worker's lock is
  only taken over on the next start — correct, and bounded by the heartbeat.
- Chart and agent routes run on one server; a hung browser worker is killed by
  its parent timeout, so the app server stays responsive.

## 10. Updated completion scores

| Area | Score | Note |
|------|-------|------|
| Agent core + registry | 95% | Lease race fixed; auth fix pending your approval. |
| Extraction (API/HTML/JSON-LD/browser) | 92% | Sandbox merge fixed; browser caps verified. |
| Scheduler + worker | 95% | Lock race fixed; heartbeat and stale takeover work. |
| Intel verification + staging | 93% | Authority order and conflict rules hold. |
| Canonical pipeline | 95% | Dry-run gates intact; no writes in this audit. |
| Self-healing | 90% | Propose → sandbox → approve → activate → rollback all enforced. |
| Self-learning | 90% | Deterministic ids; verified-only training; duplicate guard. |
| OHLCV + volume semantics | 88% | Honest nulls; no permitted per-minute volume source exists. |
| Chart APIs + cache | 95% | SWR cache verified; UI unchanged. |
| Tests | 95% | 247 agent/charting tests pass; 5 live-browser tests skipped by design. |

## 11. Remaining work, ranked by priority

1. **Approve and apply the auth fail-closed fix (G)** — one function, needs your go.
2. **Set `CRON_SECRET` in every environment** until G lands.
3. **Decide on a licensed per-minute volume source** (ShareHub minute-candle
   package or a NepseTrading paid feed). Code already propagates real volume
   when a source provides it; the source is the missing piece.
4. **MeroLagani floorsheet postback paging** — only if per-transaction candles
   are required; the transaction number is not a timestamp.
5. **Raise the healing-notify threshold** if failure noise becomes a problem.

## 12. Production readiness assessment

- **Agent (dry-run / shadow mode): ready.** All suites pass, the build passes,
  races that could double-collect are fixed, and every source check agrees.
- **Agent (production writes): not ready — correctly blocked.** Writes need
  `AGENT_ALLOW_WRITES=1` plus an approved strategy; neither was enabled here.
  Fix G and set the secret first.
- **Chart: unchanged and ready.** No UI or functionality change was made.

## 13. Separation of results

### Fixed and verified
A (lease atomic claim), B (fallback release), C (linear validateBatch),
D (sandbox recordPath merge), E (deterministic recommendation ids),
F (worker lock exclusive create). Each has a passing regression test in
`tests/agent/audit-fixes.test.ts`.

### Fixed but mock-tested only
The DB-store side of A and the agent-wiring side of B are covered by store
contract tests, not against a live Turso database in this session. The lock
rules are proven; a staging run against the real database is still worth one
pass before production writes.

### Not fixed — approval required
G: fail-closed auth when `CRON_SECRET` is missing in production. Auth policy
change; needs your approval. Workaround: set `CRON_SECRET` everywhere.

### Not fixable — source access limits
Per-minute volume: no permitted free transaction-level source exists
(ShareHub minute candles are a licensed package; NEPSE Alpha `/api/*` is
robots-blocked; the NEPSE board API needs a signed token; MeroLagani
real-time minute charts are paid). Unknown volume stays `null`, never 0.
MeroLagani floorsheet paging needs ASP.NET postback handling and its
transaction number is not a timestamp.

---

End of audit. No new development phase was started.
