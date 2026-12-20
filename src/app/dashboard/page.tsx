export const dynamic = "force-dynamic";

import DashboardClient from "./DashboardClient";
import { GET as getMovers } from "@/app/api/movers/route";
import { GET as getSummary } from "@/app/api/nepse-summary/route";
import { buildStats, type Movers, type Summary } from "@/components/cosmic/universeStats";

/**
 * How long SSR may wait for the live feeds before it streams the shell.
 * When the server-side cache is cold the summary/movers handlers take seconds
 * (upstream fetch); blocking the whole document on them made a refresh feel
 * broken. After this budget the page renders immediately, and the browser
 * shows its persisted snapshot (or loading state) and then joins the SAME
 * server-side in-flight load via the cached() promise — no duplicate upstream
 * work, and no data is dropped.
 */
const SSR_FEED_BUDGET_MS = 1_200;

async function withinBudget<T>(p: Promise<T>): Promise<T | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      p,
      new Promise<null>((resolve) => {
        timer = setTimeout(() => resolve(null), SSR_FEED_BUDGET_MS);
      }),
    ]);
  } catch {
    return null;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

type DashboardProps = Parameters<typeof DashboardClient>[0];

export default async function Dashboard() {
  let initialMovers: DashboardProps["initialMovers"] = null;
  let initialStats: DashboardProps["initialStats"] = {};

  // Kick off both feed loads in parallel; each route handler is wrapped so a
  // rejection later can never become an unhandled rejection.
  const moversReq = getMovers().catch(() => null);
  const summaryReq = getSummary().catch(() => null);

  try {
    const feeds = await withinBudget(Promise.all([moversReq, summaryReq]));
    if (feeds) {
      const [moversRes, summaryRes] = feeds;
      if (moversRes && moversRes.ok) initialMovers = await moversRes.json();
      if (summaryRes && summaryRes.ok) {
        const summary = (await summaryRes.json()) as Summary;
        initialStats = buildStats(summary, initialMovers as Movers | null, 0);
      }
    }
  } catch {
    /* render the page even when the feeds are down or slow */
  }

  return <DashboardClient initialMovers={initialMovers} initialStats={initialStats} />;
}
