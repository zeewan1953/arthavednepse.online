export type SlippageInput = {
  expectedPrice: number;
  actualPrice: number;
  maxSlippagePct: number;   // e.g. 0.5
  availableVolume: number;
  orderSize: number;
  duplicate: boolean;
};

export type SlippageResult = {
  ok: boolean;
  slippagePct: number;
  priceDeviationOk: boolean;
  liquidityOk: boolean;
  duplicateOk: boolean;
  executionStatus: "APPROVED" | "REJECTED";
  reasons: string[];
};

export function checkSlippage(input: SlippageInput): SlippageResult {
  const reasons: string[] = [];
  const slippagePct = input.expectedPrice
    ? (Math.abs(input.actualPrice - input.expectedPrice) / input.expectedPrice) * 100
    : 0;
  const priceDeviationOk = slippagePct <= input.maxSlippagePct;
  if (!priceDeviationOk) reasons.push(`slippage ${slippagePct.toFixed(2)}% exceeds ${input.maxSlippagePct}%`);
  const liquidityOk = input.availableVolume >= input.orderSize;
  if (!liquidityOk) reasons.push("insufficient liquidity");
  const duplicateOk = !input.duplicate;
  if (!duplicateOk) reasons.push("duplicate order detected");
  const ok = priceDeviationOk && liquidityOk && duplicateOk;
  return {
    ok,
    slippagePct: Number(slippagePct.toFixed(4)),
    priceDeviationOk,
    liquidityOk,
    duplicateOk,
    executionStatus: ok ? "APPROVED" : "REJECTED",
    reasons,
  };
}
