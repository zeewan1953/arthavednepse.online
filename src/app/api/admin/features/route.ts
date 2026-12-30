import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/admin-auth";
import { db } from "@/lib/db";
import crypto from "node:crypto";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const DEFAULT_FEATURES = [
  { key: "dashboard", label: "Dashboard" },
  { key: "live_market", label: "Live Market" },
  { key: "market", label: "Market Overview" },
  { key: "vsa_sensor", label: "VSA Sensor" },
  { key: "relative_strength", label: "Relative Strength" },
  { key: "breakout", label: "Breakout Scanner" },
  { key: "price_action", label: "Price Action Terminal" },
  { key: "fundamental", label: "Fundamental Analysis" },
  { key: "alerts", label: "Alerts" },
  { key: "paper_trading", label: "Paper Trading" },
  { key: "ai_analysis", label: "AI Analysis" },
  { key: "portfolio", label: "Portfolio" },
  { key: "watchlist", label: "Watchlist" },
  { key: "chart", label: "Advanced Chart" },
  { key: "scanner", label: "Stock Scanner" },
  { key: "bullish_scanner", label: "Bullish Scanner" },
  { key: "sectors", label: "Sector Analysis" },
  { key: "sector_rotation", label: "Sector Rotation" },
  { key: "floorsheet", label: "Floorsheet" },
  { key: "floorsheet_live", label: "Floorsheet Live" },
  { key: "broker", label: "Broker Analysis" },
  { key: "broker_analysis", label: "Broker Analysis Advanced" },
  { key: "accumulation", label: "Accumulation" },
  { key: "orderflow", label: "Order Flow" },
  { key: "holding", label: "Holdings" },
  { key: "ipo", label: "IPO" },
  { key: "news", label: "News" },
  { key: "probability", label: "Probability" },
  { key: "level_trading", label: "Level Trading" },
  { key: "trade_plan", label: "Trade Plan" },
  { key: "mfi_intelligence", label: "MFI Intelligence" },
  { key: "rsi_intelligence", label: "RSI Intelligence" },
  { key: "smart_money", label: "Smart Money" },
  { key: "data_analysis", label: "Data Analysis" },
  { key: "data_name", label: "Data Name" },
  { key: "compare", label: "Compare" },
  { key: "about_stock", label: "About Stock" },
  { key: "dow_theory", label: "Dow Theory" },
  { key: "algo", label: "Algo Trading" },
  { key: "chat_room", label: "Chat Room" },
  { key: "profile", label: "Profile" },
  { key: "connect", label: "Connect" },
  { key: "earth", label: "Earth" },
  { key: "mercury", label: "Mercury" },
  { key: "venus", label: "Venus" },
  { key: "monitoring", label: "Monitoring" },
];

export async function GET() {
  try {
    await requireAdmin();
    // Ensure default features exist
    for (const f of DEFAULT_FEATURES) {
      await db.execute({
        sql: "INSERT OR IGNORE INTO feature_flags (key, label, enabled, updatedAt) VALUES (?, ?, 1, ?)",
        args: [f.key, f.label, Date.now()],
      });
    }
    const r = await db.execute("SELECT * FROM feature_flags ORDER BY key");
    return NextResponse.json({ features: r.rows });
  } catch (e) {
    return NextResponse.json({ error: (e as Error)?.message ?? "Failed" }, { status: 401 });
  }
}

export async function POST(req: Request) {
  try {
    const admin = await requireAdmin();
    const { key, enabled } = await req.json();
    if (!key) return NextResponse.json({ error: "Key required" }, { status: 400 });
    await db.execute({
      sql: "UPDATE feature_flags SET enabled = ?, updatedAt = ?, updatedBy = ? WHERE key = ?",
      args: [enabled ? 1 : 0, Date.now(), admin.id, key],
    });
    // Audit log
    await db.execute({
      sql: "INSERT INTO audit_logs (id, timestamp, actorId, actorRole, action, module, details, success) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
      args: [crypto.randomUUID(), Date.now(), admin.id, admin.role, enabled ? "enable" : "disable", "features", key, 1],
    });
    return NextResponse.json({ success: true });
  } catch (e) {
    return NextResponse.json({ error: (e as Error)?.message ?? "Failed" }, { status: 401 });
  }
}