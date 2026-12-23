/**
 * One rule for "is this an ordinary share?".
 *
 * Trade signals and stock lists must show only ordinary (common) shares.
 * Promoter shares, preference shares, debentures/bonds and mutual fund units
 * are different instruments with different rules, so they are filtered out
 * everywhere from this one function. Nothing is guessed from a price: the
 * answer comes from the instrument kind or from words in the official name.
 */

export type InstrumentType =
  | "ordinary"
  | "promoter"
  | "preference"
  | "debenture"
  | "mutual_fund"
  | "other";

const PROMOTER = /\bpromot(?:er|or)s?\b/i;
const PREFERENCE = /\bpreference\b|\bpref\.?\b/i;
const DEBENTURE = /\bdebenture\b|\bbond\b|\bnotes?\b/i;
const MUTUAL = /\bmutual\s*fund\b/i;

export function classifyInstrument(
  symbol: string,
  name?: string | null,
  kind?: string | null,
): InstrumentType {
  const k = String(kind ?? "").toLowerCase();
  if (k === "debenture" || k === "bond") return "debenture";
  if (k === "mutual_fund" || k === "mutualfund") return "mutual_fund";
  if (k === "preference") return "preference";
  if (k === "promoter") return "promoter";

  const label = String(name ?? "");
  if (PROMOTER.test(label)) return "promoter";
  if (PREFERENCE.test(label)) return "preference";
  if (DEBENTURE.test(label)) return "debenture";
  if (MUTUAL.test(label)) return "mutual_fund";

  void symbol;
  return "ordinary";
}

/** True only for ordinary (common) shares. */
export function isOrdinaryShare(
  symbol: string,
  name?: string | null,
  kind?: string | null,
): boolean {
  return classifyInstrument(symbol, name, kind) === "ordinary";
}
