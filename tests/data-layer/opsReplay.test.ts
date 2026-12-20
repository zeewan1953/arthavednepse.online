import { describe, it, expect, beforeAll, afterAll } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { openOpsDb, applySchema, upsertBrokerHoldings, upsertFloorsheets, readCoverage, type BrokerHoldingRow, type FloorsheetRow } from "@/lib/data-layer/opsStore";

const TMP = path.join(os.tmpdir(), `arthaveda-ops-test-${Date.now()}.db`);
const ROOT = path.resolve(".");
const SOURCE_DBS = [path.join(ROOT, "data", "chart.db"), path.join(ROOT, "data", "historical_market.db")];

function hashFile(file: string): string {
  return crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex");
}

const brokerRows: BrokerHoldingRow[] = [
  { source: "fixture", symbol: "NABIL", brokerCode: "58", asOf: "2026-12-11", buyQty: 100, sellQty: 40, netQty: 60, buyAmount: 50000, sellAmount: 20000, netAmount: 30000 },
  { source: "fixture", symbol: "ADBL", brokerCode: "58", asOf: "2026-12-11", buyQty: 10, sellQty: 90, netQty: -80, buyAmount: 5000, sellAmount: 45000, netAmount: -40000 },
];
const floorRows: FloorsheetRow[] = [
  { source: "fixture", tradeDate: "2026-12-11", contractId: "C1", symbol: "NABIL", buyerBroker: "58", sellerBroker: "12", quantity: 10, rate: 500, amount: 5000 },
  { source: "fixture", tradeDate: "2026-12-11", contractId: "C2", symbol: "ADBL", buyerBroker: "12", sellerBroker: "58", quantity: 5, rate: 500, amount: 2500 },
];

let beforeHashes: string[] = [];

describe("ops fixture replay", () => {
  beforeAll(async () => {
    beforeHashes = SOURCE_DBS.map((f) => hashFile(f));
    const db = await openOpsDb(TMP);
    await applySchema(db);
    await db.close();
  });

  afterAll(() => {
    try { fs.unlinkSync(TMP); } catch {}
  });

  it("applies schema and first replay inserts rows", async () => {
    const db = await openOpsDb(TMP);
    const b1 = await upsertBrokerHoldings(db, brokerRows);
    const f1 = await upsertFloorsheets(db, floorRows);
    expect(b1.inserted).toBe(2);
    expect(f1.inserted).toBe(2);
    await db.close();
  });

  it("second replay changes zero rows", async () => {
    const db = await openOpsDb(TMP);
    const b2 = await upsertBrokerHoldings(db, brokerRows);
    const f2 = await upsertFloorsheets(db, floorRows);
    expect(b2).toEqual({ inserted: 0, updated: 0, unchanged: 2 });
    expect(f2).toEqual({ inserted: 0, updated: 0, unchanged: 2 });
    const cov = await readCoverage(db);
    expect(cov.brokerRows).toBe(2);
    expect(cov.floorsheetRows).toBe(2);
    await db.close();
  });

  it("source DBs are byte-identical (zero mutation)", () => {
    const after = SOURCE_DBS.map((f) => hashFile(f));
    expect(after).toEqual(beforeHashes);
  });
});
