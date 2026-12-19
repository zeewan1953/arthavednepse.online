export type OhlcvRow = {
  symbol: string;
  tradeDate: string;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
};

export type ValidationStatus = "VALID" | "WARNING" | "SUSPICIOUS" | "INVALID";

export type ValidationResult = {
  row: OhlcvRow;
  status: ValidationStatus;
  reasons: string[];
};

const HARD_INVALID = new Set([
  "HIGH_LT_LOW",
  "HIGH_LT_MAX_OC",
  "LOW_GT_MIN_OC",
  "NONPOSITIVE_PRICE",
  "NEGATIVE_VOLUME",
  "DUPLICATE_CONFLICTING",
]);

export function validateOhlcvRow(row: OhlcvRow, prevClose: number | null, duplicateRows: OhlcvRow[]): ValidationResult {
  const reasons: string[] = [];
  if (row.high < row.low) reasons.push("HIGH_LT_LOW");
  if (row.high < Math.max(row.open, row.close)) reasons.push("HIGH_LT_MAX_OC");
  if (row.low > Math.min(row.open, row.close)) reasons.push("LOW_GT_MIN_OC");
  if (!(row.open > 0 && row.high > 0 && row.low > 0 && row.close > 0)) reasons.push("NONPOSITIVE_PRICE");
  if (row.volume < 0) reasons.push("NEGATIVE_VOLUME");
  if (duplicateRows.length > 1) {
    const conflicting = duplicateRows.some((x) => x.open !== row.open || x.high !== row.high || x.low !== row.low || x.close !== row.close || x.volume !== row.volume);
    if (conflicting) reasons.push("DUPLICATE_CONFLICTING");
  }
  if (row.volume === 0) reasons.push("ZERO_VOLUME_WARNING");
  if (row.open === row.high && row.high === row.low && row.low === row.close) reasons.push("FLAT_OHLC_WARNING");
  if (prevClose != null && prevClose > 0) {
    const move = Math.abs((row.close - prevClose) / prevClose);
    if (move > 0.10) reasons.push("CIRCUIT_OR_CORP_ACTION_SUSPICIOUS");
  }
  const invalid = reasons.some((r) => HARD_INVALID.has(r));
  const suspicious = reasons.includes("CIRCUIT_OR_CORP_ACTION_SUSPICIOUS");
  const warning = reasons.some((r) => r.endsWith("WARNING"));
  let status: ValidationStatus = "VALID";
  if (invalid) status = "INVALID";
  else if (suspicious) status = "SUSPICIOUS";
  else if (warning) status = "WARNING";
  return { row, status, reasons };
}
