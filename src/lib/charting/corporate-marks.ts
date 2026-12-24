/**
 * Corporate-action marks for the chart timescale.
 *
 * One mark per ex-date. The mark text lists every real action stored for that
 * date: book closure, cash dividend, bonus and right. AGM is included when the
 * source stores an AGM action; the current NEPSE store has no AGM rows, so the
 * chart never shows invented AGM dates.
 */

export type CorporateActionRow = {
  exDate: string;
  action: string;
  ratioPct: number | null;
  cashPerShare: number | null;
  rightPrice: number | null;
};

export type CorporateMark = {
  id: string;
  time: number;
  color: { border: string; background: string };
  text: string;
  label: string;
  labelFontColor: string;
  minSize: number;
};

function npr(value: number): string {
  return value.toLocaleString("en-NP", { maximumFractionDigits: 2 });
}

export function buildCorporateMarks(symbol: string, rows: CorporateActionRow[]): CorporateMark[] {
  const byDate = new Map<string, CorporateActionRow[]>();
  for (const row of rows) {
    const date = String(row.exDate ?? "").slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;
    const list = byDate.get(date) ?? [];
    list.push(row);
    byDate.set(date, list);
  }

  const marks: CorporateMark[] = [];
  for (const [date, list] of byDate) {
    const details: string[] = [];
    let cash = 0;
    let bonus = 0;
    let right = 0;
    let agm = false;
    for (const row of list) {
      const action = String(row.action ?? "").toLowerCase();
      if (action.includes("agm") || action.includes("annual general")) agm = true;
      if (row.cashPerShare != null && Number(row.cashPerShare) > 0) {
        cash = Math.max(cash, Number(row.cashPerShare));
      }
      if (row.ratioPct != null && Number(row.ratioPct) > 0) {
        bonus = Math.max(bonus, Number(row.ratioPct));
      }
      if (row.rightPrice != null && Number(row.rightPrice) > 0) {
        right = Math.max(right, Number(row.rightPrice));
      }
    }
    if (agm) details.push("AGM");
    details.push("Book closure");
    if (cash > 0) details.push(`Cash dividend NPR ${npr(cash)}/share`);
    if (bonus > 0) details.push(`Bonus ${npr(bonus)}%`);
    if (right > 0) details.push(`Right NPR ${npr(right)}/share`);

    let label = "BC";
    if (agm) label = "AGM";
    else if (bonus > 0 && cash > 0) label = "B+D";
    else if (bonus > 0) label = "B";
    else if (cash > 0) label = "D";

    const background = agm
      ? "#b45309"
      : bonus > 0
        ? "#1d4ed8"
        : cash > 0
          ? "#0f766e"
          : "#64748b";

    const time = Math.floor(Date.parse(`${date}T00:00:00Z`) / 1000);
    if (!Number.isFinite(time)) continue;
    marks.push({
      id: `${symbol}-${date}`,
      time,
      color: { border: background, background },
      text: `${symbol} · ${date} · ${details.join(" · ")}`,
      label,
      labelFontColor: "#ffffff",
      minSize: 22,
    });
  }
  return marks.sort((a, b) => a.time - b.time);
}
