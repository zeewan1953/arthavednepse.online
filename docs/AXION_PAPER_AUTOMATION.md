# AXION paper automation

## Current status

Experimental, local paper simulation only. No real broker orders are submitted.
The selected breakout configuration failed its final holdout: 159 profitable trades
out of 340 (46.76%), profit factor 0.939, approximate sequential drawdown 27%.
The requested 70% target has not been achieved. Do not promote this configuration
based on these results.

## Operation

The local Next.js server starts a 60-second scheduler. It checks local completed
daily stock and NEPSE index data. Sessions must contain at least 100 distinct
symbols, be Sunday–Thursday, and have matching index data. Today's session is
eligible after 15:30 Nepal time. Data older than seven calendar days pauses
new cycles. The paper ledger is separate in
`data/axion_automation_paper.db`. It starts at NPR 1,000,000, allows at most
five long positions, caps each at 10% of opening equity and 0.5% planned risk,
pauses entries after a 2% opening-equity loss, and halts entries at 10% drawdown.
Signals are generated at the close and simulated at the following available
session's open. Stops take precedence when both stop and target appear in a bar.
The ledger does not place orders in the existing manual paper account.

The status appears on the EARTH page and at
`/api/axion/paper-automation`. The scheduler runs only in a continuously running
local server process. A stale feed must be refreshed by the existing data pipeline
before new cycles can run. A halted ledger requires manual review.

## Reproduce research

From the project root, run `node scripts/validate-axion-automation.mjs`.
The script reads `data/chart.db` without changing it and writes
`audit/axion_automation_validation.json`. It compares five predefined configurations
on chronological training and validation periods, then evaluates only the selected
configuration on the final holdout. The split dates and results are included in the
report. The holdout has now been inspected and should not be reused as an untouched
test for future tuning.

Costs are assumptions of 0.6% round trip plus 0.1% slippage per side. Daily bars
cannot establish intraday order or actual fill availability. The research uses raw
daily prices and the current equity list, so corporate actions and survivorship
can distort results. It does not model settlement, circuit locks or a shared
capital-constrained portfolio. The paper ledger is also a simplified daily-bar
simulation. These limitations must be addressed before any promotion.

Run `npx vitest run tests/axion-automation.test.ts tests/agents/agents.test.ts`
for focused tests. Future validation should use point-in-time universes,
corporate actions, realistic costs and a fresh forward period.
