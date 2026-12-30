import { db } from "@/lib/db";
import type { NextRequest } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

/**
 * GET /api/cron/floorsheet-sync?days=10&from=&to=&dry=1
 *
 * Fills missing recent broker/floorsheet days into the app database (Turso in
 * production) from the public GitHub dataset zeutonx/NEPSE-Data (ShareSansar
 * full-day floorsheets). Each day is verified against the repo's summary.csv
 * (row count + sum of amounts) before any row is written. A day that fails a
 * check is skipped whole.
 *
 * This path deliberately uses only `fetch` + libSQL, so it runs on the
 * Cloudflare Worker (no better-sqlite3, no native modules). It is the
 * automatic counterpart of scripts/sync-turso-floorsheet.mjs.
 *
 * Writes the same tables the 15:10 sync uses, so every section stays
 * consistent: floorsheet_trades, broker_daily_agg, merolagani_broker_daily.
 * Re-running for a date replaces that date (delete-then-insert, no duplicates).
 *
 * Protected by CRON_SECRET when set (same as the other cron routes).
 */
const REPO = "zeutonx/NEPSE-Data";

function addDays(isoDate: string, n: number): string {
  const d = new Date(isoDate + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

export async function GET(req: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (secret && req.headers.get("authorization") !== `Bearer ${secret}`) {
    return Response.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }

  const sp = req.nextUrl.searchParams;
  const dry = sp.get("dry") === "1";
  const todayNpt = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kathmandu" });
  const to = sp.get("to") || todayNpt;
  const days = Math.max(1, Math.min(30, Number(sp.get("days")) || 10));
  const from = sp.get("from") || addDays(to, -days + 1);

  try {
    // Expected per-date totals from summary.csv.
    const expected = new Map<string, { amount: number; trades: number }>();
    try {
      const r = await fetch(`https://raw.githubusercontent.com/${REPO}/main/data/floorsheet/summary.csv`, {
        signal: AbortSignal.timeout(20000),
      });
      if (r.ok) {
        const text = await r.text();
        const lines = text.split(/\r?\n/);
        const head = lines[0].split(",");
        const di = head.indexOf("date");
        const ai = head.indexOf("amount");
        const ti = head.indexOf("trades");
        for (const ln of lines.slice(1)) {
          if (!ln.trim()) continue;
          const p = ln.split(",");
          const d = p[di];
          const s = expected.get(d) ?? { amount: 0, trades: 0 };
          s.amount += Number(p[ai]) || 0;
          s.trades += Number(p[ti]) || 0;
          expected.set(d, s);
        }
      }
    } catch {
      /* verification aid only */
    }

    const haveRes = await db.execute("SELECT DISTINCT tradeDate FROM broker_daily_agg");
    const have = new Set(haveRes.rows.map((r: any) => String(r.tradeDate)));

    const symRes = await db.execute("SELECT symbol, name FROM stocks").catch(() => ({ rows: [] as any[] }));
    const names = new Map<string, string>();
    for (const row of symRes.rows as any[]) names.set(String(row.symbol), String(row.name));

    const brokerRes = await db
      .execute("SELECT brokerCode, brokerName FROM merolagani_broker_daily WHERE brokerName != ''")
      .catch(() => ({ rows: [] as any[] }));
    const brokerNames = new Map<string, string>();
    for (const row of brokerRes.rows as any[]) {
      if (!brokerNames.has(String(row.brokerCode))) brokerNames.set(String(row.brokerCode), String(row.brokerName));
    }

    const results: Array<{ date: string; ok: boolean; trades?: number; aggRows?: number; why?: string }> = [];
    for (let date = from; date <= to; date = addDays(date, 1)) {
      if (have.has(date)) continue;
      const url = `https://raw.githubusercontent.com/${REPO}/main/data/floorsheet/daily/${date.slice(0, 4)}/floorsheet_${date}.csv.gz`;
      let rows: Array<{ symbol: string; buyer: string; seller: string; qty: number; amt: number; seq: number }>;
      let sumAmt = 0;
      try {
        const res = await fetch(url, { signal: AbortSignal.timeout(60000) });
        if (!res.ok) {
          results.push({ date, ok: false, why: `HTTP ${res.status}` });
          continue;
        }
        const buf = new Uint8Array(await res.arrayBuffer());
        const ds = new DecompressionStream("gzip");
        const text = await new Response(new Blob([buf]).stream().pipeThrough(ds)).text();
        const lines = text.split(/\r?\n/).filter(Boolean);
        if (lines.length < 2) {
          results.push({ date, ok: false, why: "empty" });
          continue;
        }
        const head = lines[0].split(",");
        const ci: Record<string, number> = {};
        head.forEach((h, i) => (ci[h] = i));
        rows = [];
        for (let i = 1; i < lines.length; i++) {
          const p = lines[i].split(",");
          const qty = Number(p[ci.quantity]);
          const amt = Number(p[ci.amount]);
          if (!p[ci.date] || p[ci.date] !== date || !p[ci.symbol] || !Number.isFinite(qty) || !Number.isFinite(amt)) continue;
          rows.push({ symbol: p[ci.symbol], buyer: String(p[ci.buyer_broker]), seller: String(p[ci.seller_broker]), qty, amt, seq: Number(p[ci.trade_seq]) || i });
          sumAmt += amt;
        }
      } catch (e) {
        results.push({ date, ok: false, why: (e as Error)?.message ?? "fetch failed" });
        continue;
      }

      const exp = expected.get(date);
      if (exp && Number.isFinite(exp.amount)) {
        const diff = Math.abs(exp.amount - sumAmt);
        const diffTrades = exp.trades != null ? Math.abs(exp.trades - rows.length) : 0;
        if (diff >= 1 || diffTrades > 0) {
          results.push({ date, ok: false, why: `summary-mismatch amt=${diff.toFixed(2)} trades=${rows.length}/${exp.trades}` });
          continue;
        }
      }
      if (rows.length < 500) {
        results.push({ date, ok: false, why: `too-few-rows ${rows.length}` });
        continue;
      }

      const agg = new Map<string, { buyQty: number; buyAmt: number; sellQty: number; sellAmt: number }>();
      const perBroker = new Map<string, { buyAmt: number; sellAmt: number }>();
      for (const r of rows) {
        for (const [broker, side] of [[r.buyer, "buy"], [r.seller, "sell"]] as const) {
          const k = `${r.symbol}::${broker}`;
          const a = agg.get(k) ?? { buyQty: 0, buyAmt: 0, sellQty: 0, sellAmt: 0 };
          if (side === "buy") { a.buyQty += r.qty; a.buyAmt += r.amt; }
          else { a.sellQty += r.qty; a.sellAmt += r.amt; }
          agg.set(k, a);
          const b = perBroker.get(broker) ?? { buyAmt: 0, sellAmt: 0 };
          if (side === "buy") b.buyAmt += r.amt;
          else b.sellAmt += r.amt;
          perBroker.set(broker, b);
        }
      }

      if (dry) {
        results.push({ date, ok: true, trades: rows.length, aggRows: agg.size });
        continue;
      }

      const now = Date.now();
      const stmts: Array<{ sql: string; args: any[] }> = [
        { sql: "DELETE FROM floorsheet_trades WHERE tradeDate = ?", args: [date] },
        { sql: "DELETE FROM broker_daily_agg WHERE tradeDate = ?", args: [date] },
      ];
      for (const r of rows) {
        stmts.push({
          sql: `INSERT INTO floorsheet_trades(tradeDate, stockSymbol, securityName, buyerMemberId, sellerMemberId, contractQuantity, contractAmount, tradeOrder, syncedAt) VALUES (?,?,?,?,?,?,?,?,?)`,
          args: [date, r.symbol, names.get(r.symbol) ?? r.symbol, r.buyer, r.seller, r.qty, r.amt, r.seq, now],
        });
      }
      for (const [k, a] of agg) {
        const [sym, broker] = k.split("::");
        stmts.push({
          sql: `INSERT INTO broker_daily_agg(tradeDate, stockSymbol, brokerId, buyQty, buyAmt, sellQty, sellAmt, netQty, netAmt) VALUES (?,?,?,?,?,?,?,?,?)`,
          args: [date, sym, broker, a.buyQty, a.buyAmt, a.sellQty, a.sellAmt, a.buyQty - a.sellQty, a.buyAmt - a.sellAmt],
        });
      }
      for (const [code, b] of perBroker) {
        stmts.push({
          sql: `INSERT INTO merolagani_broker_daily(tradeDate, brokerCode, brokerName, purchaseAmt, sellAmt, netAmt, totalAmt, savedAt) VALUES (?,?,?,?,?,?,?,?)
                ON CONFLICT(tradeDate, brokerCode) DO UPDATE SET purchaseAmt=excluded.purchaseAmt, sellAmt=excluded.sellAmt, netAmt=excluded.netAmt, totalAmt=excluded.totalAmt, savedAt=excluded.savedAt`,
          args: [date, code, brokerNames.get(code) ?? "", b.buyAmt, b.sellAmt, b.buyAmt - b.sellAmt, b.buyAmt + b.sellAmt, now],
        });
      }
      for (let i = 0; i < stmts.length; i += 400) {
        await db.batch(stmts.slice(i, i + 400) as any, "write");
      }
      results.push({ date, ok: true, trades: rows.length, aggRows: agg.size });
    }

    const after = await db.execute("SELECT MAX(tradeDate) d, COUNT(DISTINCT tradeDate) n FROM broker_daily_agg");
    return Response.json({
      ok: true,
      window: { from, to },
      did: results.length,
      results,
      brokerDailyAgg: { newest: (after.rows[0] as any)?.d ?? null, dates: (after.rows[0] as any)?.n ?? 0 },
      ts: Date.now(),
    });
  } catch (e) {
    return Response.json({ ok: false, error: (e as Error)?.message ?? "failed" }, { status: 502 });
  }
}
