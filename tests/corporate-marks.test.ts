import { describe, expect, it } from "vitest";
import { buildCorporateMarks } from "@/lib/charting/corporate-marks";

describe("corporate marks", () => {
  it("combines one ex-date into one mark with real details", () => {
    const marks = buildCorporateMarks("NABIL", [
      { exDate: "2026-12-22", action: "cash_dividend", ratioPct: null, cashPerShare: 5, rightPrice: null },
      { exDate: "2026-12-22", action: "bonus", ratioPct: 10, cashPerShare: 0, rightPrice: null },
    ]);
    expect(marks).toHaveLength(1);
    expect(marks[0].label).toBe("B+D");
    expect(marks[0].text).toContain("Book closure");
    expect(marks[0].text).toContain("Cash dividend NPR 5");
    expect(marks[0].text).toContain("Bonus 10%");
    expect(marks[0].time).toBe(Math.floor(Date.parse("2026-12-22T00:00:00Z") / 1000));
  });

  it("uses AGM when an AGM row exists and skips bad dates", () => {
    const marks = buildCorporateMarks("X", [
      { exDate: "2026-02-01", action: "agm", ratioPct: null, cashPerShare: null, rightPrice: null },
      { exDate: "not-a-date", action: "bonus", ratioPct: 5, cashPerShare: null, rightPrice: null },
    ]);
    expect(marks).toHaveLength(1);
    expect(marks[0].label).toBe("AGM");
    expect(marks[0].text).toContain("AGM");
  });
});
