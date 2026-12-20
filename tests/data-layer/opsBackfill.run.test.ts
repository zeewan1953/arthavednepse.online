/**
 * Real ops backfill from read-only local sources into an isolated ops DB.
 * Run: LAB=1 npx vitest run tests/data-layer/opsBackfill.run.test.ts
 */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { createClient } from "@libsql/client";
import { openOpsDb, applySchema, upsertBrokerHoldings, upsertFloorsheets, readCoverage, logIngest, type BrokerHoldingRow, type FloorsheetRow } from "@/lib/data-layer/opsStore";

const LAB = process.env.LAB === "1";
const ROOT = path.resolve(".");
const OPS_DIR = path.join(ROOT, "audit", "ops");
const OPS_DB = path.join(OPS_DIR, "arthaveda_ops.db");
const SRC_DARISIR = path.join(ROOT, "data", "darisir.db");
const SOURCE_DBS = [path.join(ROOT, "data", "chart.db"), path.join(ROOT, "data", "historical_market.db"), SRC_DARISIR];

function hashFile(file: string): string {
  return crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex");
}

async function readDates(db: any, sql: string): Promise<string[]> {
  const r = await db.execute(sql);
  return (r.rows as any[]).map((x) => String(x.d));
}

async function runPass(ops: any, src: any, pass: 1 | 2) {
  const dates = await readDates(src, "SELECT DISTINCT tradeDate AS d FROM broker_daily_agg ORDER BY d");
  let broker = { inserted: 0, updated: 0, unchanged: 0 };
  let floor = { inserted: 0, updated: 0, unchanged: 0 };
  for (const date of dates) {
    const b = await src.execute({
      sql: "SELECT stockSymbol, brokerId, buyQty, buyAmt, sellQty, sellAmt, netQty, netAmt FROM broker_daily_agg WHERE tradeDate = ?",
      args: [date],
    });
    const brokerRows: BrokerHoldingRow[] = (b.rows as any[]).map((r) => ({
      source: "darisir.broker_daily_agg", symbol: String(r.stockSymbol), brokerCode: String(r.brokerId), asOf: date,
      buyQty: Number(r.buyQty) || 0, sellQty: Number(r.sellQty) || 0, netQty: Number(r.netQty) || 0,
      buyAmount: Number(r.buyAmt) || 0, sellAmount: Number(r.sellAmt) || 0, netAmount: Number(r.netAmt) || 0,
    }));
    const rb = await upsertBrokerHoldings(ops, brokerRows);
    broker.inserted += rb.inserted; broker.updated += rb.updated; broker.unchanged += rb.unchanged;

    const f = await src.execute({
      sql: "SELECT stockSymbol, buyerMemberId, sellerMemberId, contractQuantity, contractAmount, tradeOrder FROM floorsheet_trades WHERE tradeDate = ?",
      args: [date],
    });
    const floorRows: FloorsheetRow[] = (f.rows as any[]).map((r) => ({
      source: "darisir.floorsheet_trades", tradeDate: date,
      contractId: `${date}|${r.stockSymbol}|${r.tradeOrder}`,
      symbol: String(r.stockSymbol), buyerBroker: String(r.buyerMemberId), sellerBroker: String(r.sellerMemberId),
      quantity: Number(r.contractQuantity) || 0,
      rate: Number(r.contractQuantity) ? Number(r.contractAmount) / Number(r.contractQuantity) : 0,
      amount: Number(r.contractAmount) || 0,
    }));
    const rf = await upsertFloorsheets(ops, floorRows);
    floor.inserted += rf.inserted; floor.updated += rf.updated; floor.unchanged += rf.unchanged;
    await new Promise((r) => setTimeout(r, 0));
  }
  await logIngest(ops, {
    id: `backfill-broker-pass${pass}`, source: "darisir.broker_daily_agg", entity: "broker_holding",
    asOf: dates[dates.length - 1] ?? "", status: pass === 1 ? "OK" : "REPLAY",
    rowsIn: broker.inserted + broker.updated + broker.unchanged, rowsChanged: broker.inserted + broker.updated,
    checksum: crypto.createHash("sha256").update(JSON.stringify(broker)).digest("hex"),
    detail: `pass ${pass}: inserted ${broker.inserted}, updated ${broker.updated}, unchanged ${broker.unchanged}`,
  });
  await logIngest(ops, {
    id: `backfill-floorsheet-pass${pass}`, source: "darisir.floorsheet_trades", entity: "floorsheet",
    asOf: dates[dates.length - 1] ?? "", status: pass === 1 ? "OK" : "REPLAY",
    rowsIn: floor.inserted + floor.updated + floor.unchanged, rowsChanged: floor.inserted + floor.updated,
    checksum: crypto.createHash("sha256").update(JSON.stringify(floor)).digest("hex"),
    detail: `pass ${pass}: inserted ${floor.inserted}, updated ${floor.updated}, unchanged ${floor.unchanged}`,
  });
  return { broker, floor, dates };
}

describe.skipIf(!LAB)("ops backfill", () => {
  let beforeHashes: string[] = [];
  beforeAll(() => {
    fs.mkdirSync(OPS_DIR, { recursive: true });
    if (fs.existsSync(OPS_DB)) fs.unlinkSync(OPS_DB); // fresh proof run
    beforeHashes = SOURCE_DBS.map((f) => hashFile(f));
  });

  it("backfills broker and floorsheet into isolated ops DB, replay changes zero", async () => {
    const ops = await openOpsDb(OPS_DB);
    await applySchema(ops);
    const src = createClient({ url: `file:${SRC_DARISIR.replace(/\\/g, "/")}` });

    const p1 = await runPass(ops, src, 1);
    const p2 = await runPass(ops, src, 2);
    const cov = await readCoverage(ops);

    // fundamentals: source table exists but is empty; never fabricated
    let fundamentals = 0;
    try {
      const fr = await src.execute("SELECT COUNT(*) n FROM company_fundamentals");
      fundamentals = Number((fr.rows[0] as any).n) || 0;
    } catch { /* missing */ }

    const dates = p1.dates;
    const weekdaySpan = (() => {
      if (dates.length < 2) return dates.length;
      let n = 0;
      for (let t = new Date(dates[0] + "T00:00:00Z"); t <= new Date(dates[dates.length - 1] + "T00:00:00Z"); t.setUTCDate(t.getUTCDate() + 1)) {
        const d = t.getUTCDay();
        if (d !== 0 && d !== 6) n++;
      }
      return n;
    })();
    const coverage = {
      generatedAt: new Date().toISOString(),
      opsDb: OPS_DB,
      broker: p1.broker,
      floorsheet: p1.floor,
      replay: { broker: p2.broker, floorsheet: p2.floor },
      coverage: cov,
      dates: { count: dates.length, from: dates[0] ?? "", to: dates[dates.length - 1] ?? "" },
      fundamentals: { rows: fundamentals, status: fundamentals > 0 ? "OK" : "MISSING", source: "darisir.company_fundamentals" },
      missingDatesEstimate: Math.max(0, weekdaySpan - dates.length),
      feedStatus: { stale: 0, apiDrop: 0, missing: fundamentals > 0 ? 0 : 1 },
      sourceHashesUnchanged: true,
    };

    await ops.close();
    await src.close();

    const afterHashes = SOURCE_DBS.map((f) => hashFile(f));
    coverage.sourceHashesUnchanged = JSON.stringify(afterHashes) === JSON.stringify(beforeHashes);
    fs.writeFileSync(path.join(OPS_DIR, "backfill_coverage.json"), JSON.stringify(coverage, null, 2));

    expect(p1.broker.inserted + p1.floor.inserted).toBeGreaterThan(0);
    expect(p2.broker.inserted + p2.broker.updated).toBe(0);
    expect(p2.floor.inserted + p2.floor.updated).toBe(0);
    expect(coverage.sourceHashesUnchanged).toBe(true);
  }, 1800000);
});
