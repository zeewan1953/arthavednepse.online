export type IndexBarLike = {
  date: string;
  o: number;
  h: number;
  l: number;
  c: number;
  v: number | null;
};

export function isValidIndexBar(bar: IndexBarLike): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(bar.date)) return false;
  if (![bar.o, bar.h, bar.l, bar.c].every((value) => Number.isFinite(value) && value > 0)) return false;
  if (bar.h < Math.max(bar.o, bar.c) || bar.l > Math.min(bar.o, bar.c) || bar.h < bar.l) return false;
  // A flat bar (open=high=low=close) is valid for indices even when volume is
  // missing: older index history only carries the daily close. Do not drop it.
  return true;
}
