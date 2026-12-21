import fs from "node:fs";
import path from "node:path";
import { createClient, type Client } from "@libsql/client";
import { stableChecksum } from "./reconcile";

export type UpsertResult = { inserted: number; updated: number; unchanged: number };

export type BrokerHoldingRow = {
  source: string; symbol: string; brokerCode: string; asOf: string;
  buyQty: number; sellQty: number; netQty: number;
  buyAmount: number; sellAmount: number; netAmount: number;
};

export type FloorsheetRow = {
  source: string; tradeDate: string; contractId: string; symbol: string;
  buyerBroker: string; sellerBroker: string;
  quantity: number; rate: number; amount: number;
};

export type IngestLogRow = {
  id: string; source: string; entity: string; asOf: string; status: string;
  rowsIn: number; rowsChanged: number; checksum: string; detail: string;
};

export async function openOpsDb(file: string): Promise<Client> {
  return createClient({ url: `file:${file.replace(/\\/g, "/")}` });
}

export async function applySchema(db: Client, schemaPath?: string): Promise<void> {
  const file = schemaPath ?? path.join(process.cwd(), "src", "lib", "data-layer", "schema.sql");
  const sql = fs.readFileSync(file, "utf8");
  for (const stmt of sql.split(";")) {
    const s = stmt.trim();
    if (s && !s.startsWith("--")) await db.execute(s);
  }
}

function keyOf(parts: Array<string | number>): string {
  return parts.map(String).join("|");
}

async function existingChecksums(db: Client, table: string, keyCols: string[], dateCol: string, date: string): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  const r = await db.execute({
    sql: `SELECT ${keyCols.join(",")}, checksum FROM ${table} WHERE ${dateCol} = ?`,
    args: [date],
  });
  for (const row of r.rows as any[]) {
    out.set(keyOf(keyCols.map((c) => String(row[c]))), String(row.checksum));
  }
  return out;
}

async function flush(db: Client, statements: Array<{ sql: string; args: any[] }>): Promise<void> {
  for (let i = 0; i < statements.length; i += 500) {
    await db.batch(statements.slice(i, i + 500), "write");
    // let the event loop breathe so test runners and servers stay responsive
    await new Promise((r) => setTimeout(r, 0));
  }
}

export async function upsertBrokerHoldings(db: Client, rows: BrokerHoldingRow[]): Promise<UpsertResult> {
  const res: UpsertResult = { inserted: 0, updated: 0, unchanged: 0 };
  const byDate = new Map<string, BrokerHoldingRow[]>();
  for (const r of rows) {
    if (!byDate.has(r.asOf)) byDate.set(r.asOf, []);
    byDate.get(r.asOf)!.push(r);
  }
  const table = "data_layer_broker_holding_snapshot";
  const keyCols = ["source", "symbol", "broker_code", "as_of"];
  for (const [date, list] of byDate) {
    const existing = await existingChecksums(db, table, keyCols, "as_of", date);
    const stmts: Array<{ sql: string; args: any[] }> = [];
    for (const r of list) {
      const payload = {
        source: r.source, symbol: r.symbol, broker_code: r.brokerCode, as_of: r.asOf,
        buy_qty: r.buyQty, sell_qty: r.sellQty, net_qty: r.netQty,
        buy_amount: r.buyAmount, sell_amount: r.sellAmount, net_amount: r.netAmount,
      };
      const cs = stableChecksum(payload);
      const k = keyOf([r.source, r.symbol, r.brokerCode, r.asOf]);
      const prev = existing.get(k);
      if (prev === cs) { res.unchanged++; continue; }
      if (prev == null) res.inserted++; else res.updated++;
      stmts.push({
        sql: `INSERT INTO ${table}(source,symbol,broker_code,as_of,buy_qty,sell_qty,net_qty,buy_amount,sell_amount,net_amount,checksum,ingested_at)
              VALUES(?,?,?,?,?,?,?,?,?,?,?,?)
              ON CONFLICT(source,symbol,broker_code,as_of) DO UPDATE SET
                buy_qty=excluded.buy_qty, sell_qty=excluded.sell_qty, net_qty=excluded.net_qty,
                buy_amount=excluded.buy_amount, sell_amount=excluded.sell_amount, net_amount=excluded.net_amount,
                checksum=excluded.checksum, ingested_at=excluded.ingested_at
              WHERE checksum <> excluded.checksum`,
        args: [r.source, r.symbol, r.brokerCode, r.asOf, r.buyQty, r.sellQty, r.netQty, r.buyAmount, r.sellAmount, r.netAmount, cs, Date.now()],
      });
    }
    await flush(db, stmts);
  }
  return res;
}

export async function upsertFloorsheets(db: Client, rows: FloorsheetRow[]): Promise<UpsertResult> {
  const res: UpsertResult = { inserted: 0, updated: 0, unchanged: 0 };
  const byDate = new Map<string, FloorsheetRow[]>();
  for (const r of rows) {
    if (!byDate.has(r.tradeDate)) byDate.set(r.tradeDate, []);
    byDate.get(r.tradeDate)!.push(r);
  }
  const table = "data_layer_floorsheet_snapshot";
  const keyCols = ["source", "trade_date", "contract_id"];
  for (const [date, list] of byDate) {
    const existing = await existingChecksums(db, table, keyCols, "trade_date", date);
    const stmts: Array<{ sql: string; args: any[] }> = [];
    for (const r of list) {
      const payload = {
        source: r.source, trade_date: r.tradeDate, contract_id: r.contractId, symbol: r.symbol,
        buyer_broker: r.buyerBroker, seller_broker: r.sellerBroker,
        quantity: r.quantity, rate: r.rate, amount: r.amount,
      };
      const cs = stableChecksum(payload);
      const k = keyOf([r.source, r.tradeDate, r.contractId]);
      const prev = existing.get(k);
      if (prev === cs) { res.unchanged++; continue; }
      if (prev == null) res.inserted++; else res.updated++;
      stmts.push({
        sql: `INSERT INTO ${table}(source,trade_date,contract_id,symbol,buyer_broker,seller_broker,quantity,rate,amount,checksum,ingested_at)
              VALUES(?,?,?,?,?,?,?,?,?,?,?)
              ON CONFLICT(source,trade_date,contract_id) DO UPDATE SET
                symbol=excluded.symbol, buyer_broker=excluded.buyer_broker, seller_broker=excluded.seller_broker,
                quantity=excluded.quantity, rate=excluded.rate, amount=excluded.amount,
                checksum=excluded.checksum, ingested_at=excluded.ingested_at
              WHERE checksum <> excluded.checksum`,
        args: [r.source, r.tradeDate, r.contractId, r.symbol, r.buyerBroker, r.sellerBroker, r.quantity, r.rate, r.amount, cs, Date.now()],
      });
    }
    await flush(db, stmts);
  }
  return res;
}

export async function logIngest(db: Client, row: IngestLogRow): Promise<void> {
  await db.execute({
    sql: `INSERT INTO data_layer_ingest_log(id,source,entity,as_of,status,rows_in,rows_changed,checksum,detail,started_at,finished_at)
          VALUES(?,?,?,?,?,?,?,?,?,?,?)
          ON CONFLICT(id) DO UPDATE SET status=excluded.status, rows_in=excluded.rows_in,
            rows_changed=excluded.rows_changed, checksum=excluded.checksum, detail=excluded.detail, finished_at=excluded.finished_at`,
    args: [row.id, row.source, row.entity, row.asOf, row.status, row.rowsIn, row.rowsChanged, row.checksum, row.detail, Date.now(), Date.now()],
  });
}

export type Coverage = {
  brokerDates: number; brokerFrom: string; brokerTo: string; brokerRows: number;
  floorsheetDates: number; floorsheetRows: number;
  fundamentalRows: number;
  missingDatesEstimate: number;
};

export async function readCoverage(db: Client): Promise<Coverage> {
  const b = await db.execute("SELECT COUNT(DISTINCT as_of) d, MIN(as_of) a, MAX(as_of) z, COUNT(*) n FROM data_layer_broker_holding_snapshot");
  const f = await db.execute("SELECT COUNT(DISTINCT trade_date) d, COUNT(*) n FROM data_layer_floorsheet_snapshot");
  const fun = await db.execute("SELECT COUNT(*) n FROM data_layer_fundamental_snapshot");
  const br = b.rows[0] as any, fr = f.rows[0] as any, fn = fun.rows[0] as any;
  return {
    brokerDates: Number(br?.d ?? 0), brokerFrom: String(br?.a ?? ""), brokerTo: String(br?.z ?? ""), brokerRows: Number(br?.n ?? 0),
    floorsheetDates: Number(fr?.d ?? 0), floorsheetRows: Number(fr?.n ?? 0),
    fundamentalRows: Number(fn?.n ?? 0),
    missingDatesEstimate: 0,
  };
}
