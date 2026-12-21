import { NextResponse } from "next/server";
import { execute } from "@/lib/db";
import { getSetupScan } from "@/lib/scanner2/service";
import { scannerValidation } from "@/lib/scanner2/validation";

export const dynamic = "force-dynamic";

export async function GET() {
  const runId = `job-${Date.now()}`;
  const started = Date.now();
  await execute("INSERT INTO job_runs (id, job, started_at, status) VALUES (?,?,?,?)", [runId, "axion-scan", started, "running"]);
  try {
    const raw=await getSetupScan();
    const passed=scannerValidation().passed;
    const out={...raw,top20:passed?raw.top20:[],allScores:passed?raw.allScores:[]};

    await execute("INSERT INTO scan_runs (id, ts, universe_size, excluded_count, regime, top_count) VALUES (?,?,?,?,?,?)",
      [out.runId, out.timestamp, out.universeSize, out.excluded.length, out.regime.type, out.top20.length]);

    for (const s of out.allScores) {
      await execute("INSERT INTO scan_scores (scan_id, symbol, sector, total, breakdown, setup, trigger_price, created_at) VALUES (?,?,?,?,?,?,?,?)",
        [out.runId, s.symbol, s.sector, s.total, JSON.stringify(s), s.setup, 0, Date.now()]);
    }
    for (let i = 0; i < out.top20.length; i++) {
      const p = out.top20[i];
      await execute("INSERT INTO watchlist_top20 (scan_id, rank, symbol, sector, score, setup, trigger_price, stop_price, target1, target2, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)",
        [out.runId, i + 1, p.symbol, p.sector, p.score.total, p.setup, p.triggerPrice, p.stopPrice, p.target1, p.target2, Date.now()]);
    }
    await execute("INSERT INTO regime_log (date, regime, breadth, index_close) VALUES (?,?,?,?)",
      [new Date().toISOString().slice(0, 10), out.regime.type, out.regime.breadth, out.regime.indexClose]);

    await execute("UPDATE job_runs SET finished_at=?, status=? WHERE id=?", [Date.now(), "success", runId]);
    return NextResponse.json({ ok: true, runId: out.runId, top: out.top20.length });
  } catch (e) {
    await execute("UPDATE job_runs SET finished_at=?, status=?, error=? WHERE id=?", [Date.now(), "failed", (e as Error).message, runId]);
    return NextResponse.json({ error: (e as Error).message }, { status: 500 });
  }
}