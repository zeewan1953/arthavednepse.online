import { NextResponse } from "next/server";
import { db } from "@/lib/db";

async function ensureTable() {
  await db.execute(`CREATE TABLE IF NOT EXISTS nepali_calendar_cache (
    year INTEGER NOT NULL,
    month INTEGER NOT NULL,
    payload TEXT NOT NULL,
    fetchedAt INTEGER NOT NULL,
    PRIMARY KEY (year, month)
  )`);
}

export async function GET(_req: Request, { params }: { params: Promise<{ year: string; month: string }> }) {
  const { year: yStr, month: mStr } = await params;
  const year = Number(yStr);
  const month = Number(mStr);
  if (!Number.isInteger(year) || !Number.isInteger(month) || month < 1 || month > 12) {
    return NextResponse.json({ error: "invalid params" }, { status: 400 });
  }
  await ensureTable();
  // cache 30 days
  const cached = await db.execute({ sql: "SELECT payload, fetchedAt FROM nepali_calendar_cache WHERE year=? AND month=?", args: [year, month] });
  const row = cached.rows[0];
  const now = Date.now();
  if (row && now - Number(row.fetchedAt) < 30 * 24 * 60 * 60 * 1000) {
    try { return NextResponse.json(JSON.parse(String(row.payload))); } catch {}
  }
  try {
    const res = await fetch(`https://api-nepalicalendar.leapcell.app/calendar/${year}/${month}`, { cache: "no-store" });
    if (!res.ok) throw new Error(`upstream ${res.status}`);
    const data = await res.json();
    await db.execute({
      sql: `INSERT INTO nepali_calendar_cache(year, month, payload, fetchedAt) VALUES (?,?,?,?)
            ON CONFLICT(year, month) DO UPDATE SET payload=excluded.payload, fetchedAt=excluded.fetchedAt`,
      args: [year, month, JSON.stringify(data), now],
    });
    return NextResponse.json(data);
  } catch (e) {
    if (row) {
      try { return NextResponse.json(JSON.parse(String(row.payload))); } catch {}
    }
    return NextResponse.json({ error: String(e) }, { status: 502 });
  }
}
