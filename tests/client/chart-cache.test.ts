import { describe, expect, it } from "vitest";
import { chartCacheKey, chartHistKey, isValidCachedPayload } from "@/lib/chart-cache";

const valid = {
  s: "ok",
  t: [100, 200],
  o: [10, 11],
  h: [12, 13],
  l: [9, 10],
  c: [11, 12],
  v: [1000, 2000],
};

describe("chart-cache payload validation", () => {
  it("accepts a well-formed payload", () => {
    expect(isValidCachedPayload(valid)).toBe(true);
    expect(isValidCachedPayload({ s: "ok", t: [1], o: [2], h: [3], l: [1], c: [2] })).toBe(true);
  });

  it("rejects error payloads, empty arrays and mismatched lengths", () => {
    expect(isValidCachedPayload(null)).toBe(false);
    expect(isValidCachedPayload({ s: "no_data" })).toBe(false);
    expect(isValidCachedPayload({ ...valid, t: [], o: [], h: [], l: [], c: [] })).toBe(false);
    expect(isValidCachedPayload({ ...valid, o: [10] })).toBe(false);
    expect(isValidCachedPayload({ ...valid, v: [1] })).toBe(false);
  });

  it("rejects non-finite / non-positive prices and impossible candles", () => {
    expect(isValidCachedPayload({ ...valid, c: [11, Number.NaN] })).toBe(false);
    expect(isValidCachedPayload({ ...valid, c: [11, Infinity] })).toBe(false);
    expect(isValidCachedPayload({ ...valid, c: [11, 0] })).toBe(false);
    // high below close, low above open
    expect(isValidCachedPayload({ ...valid, h: [12, 11.5] })).toBe(false);
    expect(isValidCachedPayload({ ...valid, l: [9, 12] })).toBe(false);
  });
});

describe("chart cache keys", () => {
  it("chartCacheKey normalises the symbol", () => {
    expect(chartCacheKey(" nabil ", "1D", "adj")).toBe("chart:NABIL:1D:adj:v1");
  });

  it("chartHistKey ignores the volatile from/to window", () => {
    const a = chartHistKey("/api/chart/udf/history?symbol=NABIL&resolution=1D&from=0&to=1000&adjust=unadj&countback=1500");
    const b = chartHistKey("http://localhost:3000/api/chart/udf/history?symbol=NABIL&resolution=1D&from=50&to=2000&adjust=unadj&countback=1500");
    expect(a).toBe(b);
    expect(a).toBe("hist:NABIL:1D:unadj:1500");
    expect(chartHistKey("/api/chart/udf/history?symbol=NABIL&resolution=15&adjust=unadj")).toBe("hist:NABIL:15:unadj:");
  });
});
