import { describe, it, expect } from "vitest";
import { REAL_BROKER_EXECUTION, MERCURY_LIQ_BE12_FEEBUF_SHADOW, MERCURY_SMC_READY_SHADOW, SHADOW_PROFILES } from "@/lib/shadow/profiles";
import { buildShadowTelemetryRow } from "@/lib/shadow/telemetry";

describe("shadow profile", () => {
  it("keeps broker execution disabled", () => {
    expect(REAL_BROKER_EXECUTION).toBe(false);
  });
  it("defines the opt-in profile", () => {
    expect(MERCURY_LIQ_BE12_FEEBUF_SHADOW.id).toBe("MERCURY_LIQ_BE12_FEEBUF_SHADOW");
    expect(MERCURY_LIQ_BE12_FEEBUF_SHADOW.shadowOnly).toBe(true);
    expect(MERCURY_LIQ_BE12_FEEBUF_SHADOW.venusEnabled).toBe(false);
    expect(SHADOW_PROFILES).toHaveLength(2);
    expect(MERCURY_SMC_READY_SHADOW.id).toBe("MERCURY_SMC_READY_SHADOW");
    expect(MERCURY_SMC_READY_SHADOW.shadowOnly).toBe(true);
    expect(MERCURY_SMC_READY_SHADOW.readyAlert?.enabled).toBe(true);
  });
  it("builds a shadow telemetry row tagged shadow_only", () => {
    const row = buildShadowTelemetryRow({
      symbol: "NABIL", sector: "Commercial Banks", signalTime: "2025-01-01",
      entryPrice: 100, exitPrice: 105, exitReason: "TARGET_3_HIT", netPnl: 500,
      fees: 10, slippage: 2, maeR: 0.5, mfeR: 1.2,
    });
    expect(row.profile_id).toBe("MERCURY_LIQ_BE12_FEEBUF_SHADOW");
    expect(row.shadow_only).toBe(true);
  });
});
