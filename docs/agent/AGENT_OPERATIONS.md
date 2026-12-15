# Atharv operations

Atharv is the data collection agent. This note lists its safe defaults and checks.

## Safe defaults

- `AGENT_DRY_RUN` is not set: every agent write is a dry run.
- `AGENT_ALLOW_WRITES` is not set: the tick route refuses real writes.
- Never set either value automatically. An administrator sets them, on purpose, on one host.

## Start the worker

```
AGENT_BASE_URL=http://127.0.0.1:3121 CRON_SECRET=<secret> node scripts/agent-worker.mjs  # Atharv worker
```

Optional: `AGENT_TICK_MS` (15000), `AGENT_MAX_RUNS` (3), `AGENT_TICKS_MAX`, `AGENT_NOTIFY_WEBHOOK`.

## Admin endpoints (Bearer CRON_SECRET)

| Endpoint | Use |
|---|---|
| `GET /api/agent/status` | health, worker, freshness, control |
| `GET /api/agent/sources` | registry |
| `POST /api/agent/run` | one manual run (`dryRun` defaults true) |
| `POST /api/agent/tick` | one scheduler tick |
| `GET/POST /api/agent/control` | pause / resume |
| `GET/POST /api/agent/strategies` | self-healing proposals |
| `GET /api/agent/audit` | hash-chained audit log |
| `GET/POST /api/agent/learning` | learning memory and decisions |
| `GET /api/agent/intel/capabilities` | source and dataset matrix |

## Rollback

- Strategy: `POST /api/agent/strategies` with `action: "rollback"`.
- Learning schedule: `POST /api/agent/learning` with `action: "rollback"`.
- Chart data: never deleted. A bad row is corrected through the existing writers, which keep `fetched_at` and `source`.

## Checks before a release

```
npx vitest run tests/agent tests/charting
npm run build
```
