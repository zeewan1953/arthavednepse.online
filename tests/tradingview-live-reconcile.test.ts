import { describe, expect, it } from "vitest";
import { reconcileReason } from "@/lib/tradingview/liveReconcile";

const now = 1_000_000;

describe("chart live reconciliation", () => {
  it("does not reset on the first connection", () => {
    expect(reconcileReason({ sequence: 0, wasConnected: false, disconnectedAt: 0 }, { sequence: 10, connected: true }, now)).toBeNull();
  });

  it("resets on a sequence gap", () => {
    expect(reconcileReason({ sequence: 10, wasConnected: true, disconnectedAt: 0 }, { sequence: 12, connected: true }, now)).toBe("gap");
  });

  it("ignores duplicate or in-order sequences", () => {
    expect(reconcileReason({ sequence: 10, wasConnected: true, disconnectedAt: 0 }, { sequence: 11, connected: true }, now)).toBeNull();
    expect(reconcileReason({ sequence: 10, wasConnected: true, disconnectedAt: 0 }, { sequence: 10, connected: true }, now)).toBeNull();
  });

  it("resets after a long reconnect, but not a quick one", () => {
    expect(reconcileReason({ sequence: 20, wasConnected: false, disconnectedAt: now - 20_000 }, { sequence: 21, connected: true }, now)).toBe("reconnect");
    expect(reconcileReason({ sequence: 20, wasConnected: false, disconnectedAt: now - 2_000 }, { sequence: 21, connected: true }, now)).toBeNull();
  });
});
