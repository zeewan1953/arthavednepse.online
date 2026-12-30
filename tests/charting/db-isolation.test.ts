import { describe, it, expect, afterEach, vi } from "vitest";

// Mock server-only so the store module can be imported in tests.
vi.mock("server-only", () => ({}));

describe("DB isolation guard", () => {
  const PROD_HOST = "nepali-bajar-zeewan1953.aws-ap-south-1.turso.io";

  afterEach(() => {
    delete process.env.CHART_DATABASE_URL;
    delete process.env.CHART_TURSO_DATABASE_URL;
    delete process.env.TURSO_DATABASE_URL;
    delete process.env.NODE_ENV;
  });

  it("chartDbTarget throws when CHART_TURSO_DATABASE_URL points to prod in dev", async () => {
    process.env.NODE_ENV = "development";
    process.env.CHART_TURSO_DATABASE_URL = `libsql://${PROD_HOST}`;
    const { chartDbTarget } = await import("@/lib/charting/store");
    expect(() => chartDbTarget()).toThrow(/DB ISOLATION/);
  });

  it("chartDbTarget throws when CHART_DATABASE_URL points to prod in dev", async () => {
    process.env.NODE_ENV = "development";
    process.env.CHART_DATABASE_URL = `postgresql://user:pass@${PROD_HOST}/db`;
    const { chartDbTarget } = await import("@/lib/charting/store");
    expect(() => chartDbTarget()).toThrow(/DB ISOLATION/);
  });

  it("chartDbTarget does NOT throw when NODE_ENV is production", async () => {
    process.env.NODE_ENV = "production";
    process.env.CHART_TURSO_DATABASE_URL = `libsql://${PROD_HOST}`;
    const { chartDbTarget } = await import("@/lib/charting/store");
    expect(() => chartDbTarget()).not.toThrow();
  });

  it("chartDbTarget does NOT throw when URL is empty in dev", async () => {
    process.env.NODE_ENV = "development";
    delete process.env.CHART_TURSO_DATABASE_URL;
    delete process.env.CHART_DATABASE_URL;
    const { chartDbTarget } = await import("@/lib/charting/store");
    expect(() => chartDbTarget()).not.toThrow();
  });
});
