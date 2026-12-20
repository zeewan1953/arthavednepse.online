import { MERCURY_LIQ_BE12_FEEBUF_SHADOW, MERCURY_SMC_READY_SHADOW } from "./profiles";

export type ShadowTelemetryInput = {
  profileId?: string;
  symbol: string;
  sector: string | null;
  signalTime: string;
  entryPrice: number;
  exitPrice: number;
  exitReason: string;
  netPnl: number;
  fees: number;
  slippage: number;
  maeR: number | null;
  mfeR: number | null;
};

export type ShadowTelemetryRow = {
  profile_id: string;
  shadow_only: true;
  symbol: string;
  sector: string | null;
  signalTime: string;
  entryPrice: number;
  exitPrice: number;
  exitReason: string;
  netPnl: number;
  fees: number;
  slippage: number;
  maeR: number | null;
  mfeR: number | null;
};

export function buildShadowTelemetryRow(input: ShadowTelemetryInput): ShadowTelemetryRow {
  const profileId = input.profileId ?? MERCURY_LIQ_BE12_FEEBUF_SHADOW.id;
  if (profileId !== MERCURY_LIQ_BE12_FEEBUF_SHADOW.id && profileId !== MERCURY_SMC_READY_SHADOW.id) {
    throw new Error(`unknown shadow profile: ${profileId}`);
  }
  return {
    profile_id: profileId,
    shadow_only: true,
    symbol: input.symbol,
    sector: input.sector,
    signalTime: input.signalTime,
    entryPrice: input.entryPrice,
    exitPrice: input.exitPrice,
    exitReason: input.exitReason,
    netPnl: input.netPnl,
    fees: input.fees,
    slippage: input.slippage,
    maeR: input.maeR,
    mfeR: input.mfeR,
  };
}
