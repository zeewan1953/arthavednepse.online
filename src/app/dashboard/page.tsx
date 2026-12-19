export const dynamic = "force-dynamic";

import DashboardClient from "./DashboardClient";
import { GET as getMovers } from "@/app/api/movers/route";
import { GET as getSummary } from "@/app/api/nepse-summary/route";
import { buildStats, type Movers, type Summary } from "@/components/cosmic/universeStats";

export default async function Dashboard() {
  let initialMovers = null;
  let initialStats: Record<string, string> = {};

  try {
    const [moversRes, summaryRes] = await Promise.all([
      getMovers().catch(() => null),
      getSummary().catch(() => null),
    ]);
    if (moversRes && moversRes.ok) initialMovers = await moversRes.json();
    if (summaryRes && summaryRes.ok) {
      const summary = (await summaryRes.json()) as Summary;
      initialStats = buildStats(summary, initialMovers as Movers | null, 0);
    }
  } catch {
    /* render the page even when the feeds are down */
  }

  return <DashboardClient initialMovers={initialMovers} initialStats={initialStats} />;
}
