// Nepali (Bikram Sambat) date conversion helpers.
// Month lengths per BS year. Years 2078-2092 covered.
const BS_MONTHS = [
  "बैशाख", "जेठ", "असार", "साउन", "भदौ", "असोज",
  "कात्तिक", "मंसिर", "पुष", "माघ", "फागुन", "चैत",
];
const BS_DAYS = ["आइतबार", "सोमबार", "मंगलबार", "बुधबार", "बिहिबार", "शुक्रबार", "शनिबार"];
const BS_DIGITS = ["०", "१", "२", "३", "४", "५", "६", "७", "८", "९"];

// month lengths [12] for BS years 2078..2092
const MONTH_LENGTHS: Record<number, number[]> = {
  2078: [31, 31, 32, 32, 31, 30, 30, 30, 29, 30, 29, 31],
  2079: [31, 32, 31, 32, 31, 31, 30, 29, 30, 29, 30, 30],
  2080: [31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30],
  2081: [31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30],
  2082: [31, 32, 31, 32, 31, 30, 30, 30, 29, 29, 30, 31],
  2083: [30, 32, 31, 32, 31, 30, 30, 30, 29, 30, 29, 31],
  2084: [31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30],
  2085: [31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30],
  2086: [31, 32, 31, 32, 31, 30, 30, 30, 29, 29, 30, 31],
  2087: [30, 32, 31, 32, 31, 30, 30, 30, 29, 30, 29, 31],
  2088: [31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30],
  2089: [31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30],
  2090: [31, 32, 31, 32, 31, 30, 30, 30, 29, 29, 30, 31],
  2091: [30, 32, 31, 32, 31, 30, 30, 30, 29, 30, 29, 31],
  2092: [31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30],
};

// Anchor: BS 2080-01-01 = AD 2023-04-14
const ANCHOR_BS = { y: 2080, m: 1, d: 1 };
const ANCHOR_AD = new Date("2023-04-14T00:00:00+05:45");

function toNepaliDigits(n: number): string {
  return String(n).split("").map((c) => BS_DIGITS[Number(c)] ?? c).join("");
}

export type BSDate = { year: number; month: number; day: number };

export function adToBs(ad: Date): BSDate {
  // work in NPT
  const npt = new Date(ad.toLocaleString("en-US", { timeZone: "Asia/Kathmandu" }));
  const adMid = new Date(npt.getFullYear(), npt.getMonth(), npt.getDate());
  const diffDays = Math.round((adMid.getTime() - ANCHOR_AD.getTime()) / 86400000);

  let y = ANCHOR_BS.y;
  let m = ANCHOR_BS.m; // 1-based
  let d = ANCHOR_BS.d;
  let remaining = diffDays;

  if (remaining >= 0) {
    while (true) {
      const ml = MONTH_LENGTHS[y][m - 1];
      const daysLeftInMonth = ml - d + 1;
      if (remaining < daysLeftInMonth) {
        d += remaining;
        break;
      }
      remaining -= daysLeftInMonth;
      d = 1;
      m++;
      if (m > 12) { m = 1; y++; }
    }
  } else {
    remaining = -remaining;
    while (true) {
      if (remaining < d) {
        d -= remaining;
        break;
      }
      remaining -= d;
      m--;
      if (m < 1) { m = 12; y--; }
      d = MONTH_LENGTHS[y][m - 1];
    }
  }
  return { year: y, month: m, day: d };
}

export function bsMonthName(m: number): string { return BS_MONTHS[m - 1]; }
export function bsDayName(ad: Date): string {
  const npt = new Date(ad.toLocaleString("en-US", { timeZone: "Asia/Kathmandu" }));
  return BS_DAYS[npt.getDay()];
}
export function bsToNepaliDigits(n: number): string { return toNepaliDigits(n); }
export function bsDaysInMonth(y: number, m: number): number {
  return MONTH_LENGTHS[y]?.[m - 1] ?? 30;
}
export { BS_MONTHS, BS_DAYS }
