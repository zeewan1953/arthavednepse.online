// Opt-in shadow-only paper profile definitions.
// These profiles NEVER place broker orders. REAL_BROKER_EXECUTION stays false.

export const REAL_BROKER_EXECUTION = false;

export type ShadowProfile = {
  id: string;
  engine: "mercury_only";
  venusEnabled: boolean;
  filters: { liquidityGate: true; minAvgTurnover: number };
  exit: { beTriggerR: number; beTrail: false; beFeeBufferPct: number };
  shadowOnly: true;
  description: string;
  // Optional SMC ready-alert overlay (pre-signal only; never auto-executes).
  readyAlert?: { enabled: boolean; gateScore: number; drawdownGateScore: number };
};

export const MERCURY_LIQ_BE12_FEEBUF_SHADOW: ShadowProfile = {
  id: "MERCURY_LIQ_BE12_FEEBUF_SHADOW",
  engine: "mercury_only",
  venusEnabled: false,
  filters: { liquidityGate: true, minAvgTurnover: 1_000_000 },
  exit: { beTriggerR: 1.2, beTrail: false, beFeeBufferPct: 0.0083 },
  shadowOnly: true,
  description: "Mercury + Agent 01 liquidity floor + fee-buffered break-even at +1.2R, Venus disabled. Shadow-only; no broker orders.",
};

export const MERCURY_SMC_READY_SHADOW: ShadowProfile = {
  id: "MERCURY_SMC_READY_SHADOW",
  engine: "mercury_only",
  venusEnabled: false,
  filters: { liquidityGate: true, minAvgTurnover: 1_000_000 },
  exit: { beTriggerR: 1.2, beTrail: false, beFeeBufferPct: 0.0083 },
  shadowOnly: true,
  readyAlert: { enabled: true, gateScore: 75, drawdownGateScore: 82 },
  description: "Mercury + liquidity floor + fee-buffered BE @ +1.2R + SMC ready-alert pre-signal overlay (shadow-only; no auto-execution on READY_ALERT).",
};

export const SHADOW_PROFILES = [MERCURY_LIQ_BE12_FEEBUF_SHADOW, MERCURY_SMC_READY_SHADOW] as const;
