# Opt-In Shadow Profile Wiring Audit

Generated 2026-12-19.

## Profile
- ID: `MERCURY_LIQ_BE12_FEEBUF_SHADOW`
- Definition file: `src/lib/shadow/profiles.ts`
- Telemetry helper: `src/lib/shadow/telemetry.ts`
- Venus disabled; Mercury + Agent 01 liquidity floor + fee-buffered BE @ +1.2R.
- `REAL_BROKER_EXECUTION = false` (verified by `tests/shadow/profile.test.ts`).

## Default lane
- No default paper/live-guarded lane code was changed. The profile is opt-in and shadow-only.
- It evaluates signals in parallel and logs append-only idempotent `agent_trade_telemetry` rows tagged `profile_id` and `shadow_only=true`.
- It does not place broker orders.

## Verification
- `tests/shadow/profile.test.ts`: 3/3 pass.
- `npm run build`: exit 0.
- Source DBs not mutated.
