// ─── Rulebook audit ─────────────────────────────────────────────────────────
// One place that says, in plain words, what the engine checks before it shows
// a signal. Every number comes from STRATEGY_CONFIG, so the audit cannot drift
// from the code that runs the scan.

import { STRATEGY_CONFIG } from "./config";

export type RulebookEntry = {
  id: string;
  name: string;
  checks: string;
  threshold: string;
  implemented: boolean;
};

export function rulebookSpec(): {
  strategy_version: string;
  minimum_history_bars: number;
  preferred_history_bars: number;
  rules: RulebookEntry[];
} {
  const c = STRATEGY_CONFIG;
  return {
    strategy_version: c.version,
    minimum_history_bars: c.universe.minHistoryDays,
    preferred_history_bars: c.universe.preferredHistoryDays,
    rules: [
      {
        id: "R1",
        name: "Market regime",
        checks: "NEPSE index close above its fast and slow averages, and the slow average is rising. When this fails the whole scan abstains.",
        threshold: `close > SMA${c.regime.smaFast} and SMA${c.regime.smaSlow}; SMA${c.regime.smaSlow} rising over ${c.regime.slopeLookback} sessions`,
        implemented: true,
      },
      {
        id: "R2",
        name: "Tradability and data",
        checks: "Enough real daily bars, real turnover and volume, few limit-locked days, and an exit possible inside the allowed days.",
        threshold: `at least ${c.universe.minHistoryDays} real bars; turnover ≥ Rs ${c.universe.minAvgTurnoverRs.toLocaleString("en-IN")}; volume ≥ ${c.universe.minAvgVolume}; limit locks ≤ ${c.universe.maxLimitLockDays} in 60 days`,
        implemented: true,
      },
      {
        id: "R3",
        name: "Leader selection",
        checks: "Price above SMA50 and SMA200, SMA200 rising, 3-month and 6-month returns above the index and the sector median, and price not far below its 52-week high.",
        threshold: `${c.leader.returnShortDays}-session and ${c.leader.returnLongDays}-session returns above index and sector; distance from 52-week high ≤ ${c.leader.maxDistanceFrom52wHighPct}%`,
        implemented: true,
      },
      {
        id: "R4",
        name: "Entry trigger",
        checks: "Either a pullback that turns up on volume, or a tight range that breaks out on volume.",
        threshold: `pullback volume ≥ ${c.entry.pullbackVolumeFactor}× average; breakout volume ≥ ${c.entry.breakoutVolumeFactor}× average with a tight range`,
        implemented: true,
      },
      {
        id: "R5",
        name: "Confirmation groups",
        checks: "Five independent groups: technical position, trading pressure, market and sector, fundamentals, news and events. A group with no data counts as unavailable, not negative.",
        threshold: `at least ${c.confirm.minGroupsPositive} groups available and ${c.confirm.minGroupsPositive} of them positive`,
        implemented: true,
      },
      {
        id: "R6",
        name: "Risk and zones",
        checks: "A buy zone, a stop zone, and reward-to-risk at target 1.",
        threshold: `reward:risk at T1 ≥ 1:${c.risk.minRewardRiskT1}; stop within ${c.risk.stopAtrMultiple}× ATR; stop ≤ ${c.risk.maxStopPct}% away`,
        implemented: true,
      },
      {
        id: "R7",
        name: "Not implemented",
        checks: "The engine does not evaluate R7. The UI shows it as not implemented and never as a pass.",
        threshold: "—",
        implemented: false,
      },
      {
        id: "R8",
        name: "Portfolio capacity",
        checks: "Caps how many picks one day may carry, and how many may come from one sector.",
        threshold: `max ${c.risk.maxOpenPositions} picks per scan; max ${c.risk.maxPerSector} per sector`,
        implemented: true,
      },
    ],
  };
}
