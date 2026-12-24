"use client";
import { useEffect, useState, useCallback, Suspense } from "react";
import { useSearchParams, useRouter } from "next/navigation";
import { Skeleton, SkeletonCard } from "@/components/Skeleton";

type Issue = {
  id: number; company_name: string; symbol: string | null;
  issue_type: string; units_offered: number | null;
  price_per_unit: number | null; opening_date: string | null;
  closing_date: string | null; allotment_date: string | null;
  listing_date: string | null; registrar_name: string | null;
  status: string; source_url: string | null;
};

type AllotmentResult = {
  result_status: string; message?: string;
  registrar_link?: string; registrar_name?: string; allotted_units?: number;
};

const TABS = [
  { key: "open", label: "Open & Upcoming" },
  { key: "allotment", label: "Allotment Checker" },
  { key: "calendar", label: "Calendar" },
];

const VALID_IPO_TABS = new Set(["open", "allotment", "calendar"]);

function IPOContent() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const rawTab = searchParams?.get("tab") ?? "";
  const [tab, setTabState] = useState(VALID_IPO_TABS.has(rawTab) ? rawTab : "open");
  const setTab = (next: string) => {
    setTabState(next);
    router.replace(`/ipo?tab=${next}`, { scroll: false });
  };
  useEffect(() => {
    if (rawTab && VALID_IPO_TABS.has(rawTab) && rawTab !== tab) setTabState(rawTab);
  }, [rawTab, tab]);
  const [issues, setIssues] = useState<Issue[]>([]);
  const [loading, setLoading] = useState(true);
  const [boid, setBoid] = useState("");
  const [selectedIssueId, setSelectedIssueId] = useState<number | null>(null);
  const [allotResult, setAllotResult] = useState<AllotmentResult | null>(null);
  const [checking, setChecking] = useState(false);

  useEffect(() => {
    setLoading(true);
    fetch("/api/ipo/issues?status=all", { cache: "no-store" })
      .then((r) => r.json())
      .then((d) => setIssues(Array.isArray(d) ? d : []))
      .catch(() => {})
      .finally(() => setLoading(false));
  }, []);

  const openIssues = issues.filter((i) => i.status === "open" || i.status === "upcoming");
  // Show every issue in the dropdown so the checker is usable even when
  // statuses are only "open"/"upcoming"/"closed" (no allotment_pending rows).
  const allotReady = issues;

  const checkAllotment = useCallback(async () => {
    if (!boid || !selectedIssueId) return;
    setChecking(true);
    setAllotResult(null);
    try {
      const r = await fetch("/api/ipo/allotment-check", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ issue_id: selectedIssueId, boid }),
      });
      const d = await r.json();
      setAllotResult(d);
    } catch {
      setAllotResult({ result_status: "unavailable", message: "Network error" });
    } finally {
      setChecking(false);
      setBoid("");
    }
  }, [boid, selectedIssueId]);

  const calendarEvents = issues.flatMap((i) => {
    const evts: { date: string; type: string; company: string; event: string; status: string }[] = [];
    if (i.opening_date) evts.push({ date: i.opening_date, type: "opening", company: i.company_name, event: "Opens", status: i.status });
    if (i.closing_date) evts.push({ date: i.closing_date, type: "closing", company: i.company_name, event: "Closes", status: i.status });
    if (i.allotment_date) evts.push({ date: i.allotment_date, type: "allotment", company: i.company_name, event: "Allotment", status: i.status });
    if (i.listing_date) evts.push({ date: i.listing_date, type: "listing", company: i.company_name, event: "Listing", status: i.status });
    return evts;
  }).sort((a, b) => a.date.localeCompare(b.date));

  const today = new Date().toISOString().slice(0, 10);

  const typeColor = (t: string) => {
    switch (t) {
      case "IPO": return "bg-[#2563eb] text-white";
      case "FPO": return "bg-[#7c3aed] text-white";
      case "RIGHTS": return "bg-[#ea580c] text-white";
      default: return "bg-[#64748b] text-white";
    }
  };

  const statusBadge = (s: string) => {
    const base = "rounded px-1.5 py-0.5 text-[9px] font-bold";
    switch (s) {
      case "open": return <span className={`${base} bg-[#16a34a] text-white`}>OPEN</span>;
      case "upcoming": return <span className={`${base} bg-[#2563eb] text-white`}>UPCOMING</span>;
      case "closed": return <span className={`${base} bg-[#64748b] text-white`}>CLOSED</span>;
      case "allotment_pending": return <span className={`${base} bg-[#f59e0b] text-white`}>ALLOTMENT PENDING</span>;
      case "allotted": return <span className={`${base} bg-[#7c3aed] text-white`}>ALLOTTED</span>;
      case "listed": return <span className={`${base} bg-[#0d9488] text-white`}>LISTED</span>;
      default: return null;
    }
  };

  const fmt = (n: number | null | undefined) => n != null ? n.toLocaleString() : "—";

  const typeDot: Record<string, string> = {
    opening: "bg-[#16a34a]", closing: "bg-[#dc2626]",
    allotment: "bg-[#f59e0b]", listing: "bg-[#7c3aed]",
  };

  return (
    <div className="mx-auto w-full max-w-[1400px] space-y-4">
      {/* Header */}
      <div className="ref-card px-5 py-4">
        <h1 className="text-[20px] font-bold text-[#10264B]">IPO / FPO Tracker</h1>
        <p className="mt-0.5 text-[12.5px] text-[#526581]">Track upcoming issues, allotment results, and important dates</p>
      </div>

      {/* Tabs */}
      <div className="ref-tabs-scroll flex gap-1.5 rounded-[10px] border border-[#DCE6F5] bg-white p-1.5">
        {TABS.map((t) => (
          <button
            key={t.key}
            onClick={() => setTab(t.key)}
            className={`shrink-0 rounded-[8px] px-4 py-2 text-[13px] font-semibold transition ${
              tab === t.key ? "bg-[#0866E8] text-white" : "bg-[#F4F8FF] text-[#10264B] hover:bg-[#EAF2FF]"
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* Tab 1: Open & Upcoming */}
      {tab === "open" && (
        <div className="p-3">
          {loading ? (
            <div className="space-y-2 py-2">
              <SkeletonCard />
              <SkeletonCard />
              <SkeletonCard />
            </div>
          ) : openIssues.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-12 text-muted">
              <p className="text-sm">No open or upcoming issues right now</p>
              <p className="text-xs mt-1">Check back later for new IPO/FPO announcements</p>
            </div>
          ) : (
            <div className="space-y-1.5">
              {openIssues.map((issue) => {
                const closeDate = issue.closing_date ? new Date(issue.closing_date) : null;
                const daysLeft = closeDate ? Math.ceil((closeDate.getTime() - Date.now()) / 86400000) : null;
                return (
                  <div key={issue.id} className="rounded-lg border border-border bg-surface px-3 py-2 hover:border-border transition">
                    <div className="flex items-center justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5 mb-0.5">
                          <span className={`rounded px-1.5 py-0.5 text-[9px] font-bold ${typeColor(issue.issue_type)}`}>{issue.issue_type}</span>
                          {statusBadge(issue.status)}
                          {issue.symbol && <span className="text-[10px] text-muted">{issue.symbol}</span>}
                        </div>
                        <h3 className="text-xs font-bold text-text-primary truncate">{issue.company_name}</h3>
                      </div>
                      {daysLeft != null && daysLeft > 0 && (
                        <span className="shrink-0 text-[10px] font-semibold text-[#ea580c]">{daysLeft}d left</span>
                      )}
                    </div>
                    <div className="mt-1 grid grid-cols-2 gap-x-4 text-[10px] text-muted sm:grid-cols-4">
                      <div className="flex justify-between"><span>Units</span><span className="text-text-primary font-medium">{fmt(issue.units_offered)}</span></div>
                      <div className="flex justify-between"><span>Price</span><span className="text-text-primary font-medium">{issue.price_per_unit ? `Rs. ${issue.price_per_unit.toLocaleString()}` : "—"}</span></div>
                      {issue.opening_date && <div className="flex justify-between"><span>Opens</span><span className="text-text-primary font-medium">{issue.opening_date}</span></div>}
                      {issue.closing_date && <div className="flex justify-between"><span>Closes</span><span className="text-text-primary font-medium">{issue.closing_date}</span></div>}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Tab 2: Allotment Checker */}
      {tab === "allotment" && (
        <div className="p-3 max-w-lg mx-auto">
          <div className="rounded-lg border border-border bg-surface p-4">
            <h2 className="text-sm font-bold text-text-primary mb-1">Check Allotment Status</h2>
            <p className="text-[10px] text-muted mb-3">Enter your BOID to check allotment status for recent issues</p>

            <div className="space-y-2.5">
              <div>
                <label className="block text-[10px] font-semibold text-muted mb-1">Select Issue</label>
                <select value={selectedIssueId ?? ""} onChange={(e) => setSelectedIssueId(e.target.value ? Number(e.target.value) : null)}
                  className="w-full rounded border border-border bg-surface-2 px-3 py-2 text-xs text-text-primary outline-none focus:border-[#2563eb]">
                  <option value="">— Select —</option>
                  {allotReady.map((i) => (
                    <option key={i.id} value={i.id}>{i.company_name} ({i.issue_type})</option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[10px] font-semibold text-muted mb-1">BOID Number</label>
                <input type="text" inputMode="numeric" maxLength={16} value={boid}
                  onChange={(e) => setBoid(e.target.value.replace(/\D/g, ""))}
                  placeholder="Enter 16-digit BOID"
                  className="w-full rounded border border-border bg-surface-2 px-3 py-2 text-xs text-text-primary outline-none focus:border-[#2563eb] font-mono tracking-wider"
                />
                <p className="text-[9px] text-muted mt-0.5">Your BOID is hashed and never stored</p>
              </div>

              <button onClick={checkAllotment} disabled={!boid || !selectedIssueId || checking}
                className="w-full rounded bg-[#2563eb] py-2 text-xs font-bold text-white hover:bg-[#1d4ed8] disabled:opacity-40 transition">
                {checking ? "Checking..." : "Check Allotment"}
              </button>
            </div>

            {allotResult && (
              <div className={`mt-3 rounded-lg border p-3 ${
                allotResult.result_status === "allotted" ? "border-[#16a34a] bg-[#f0fdf4]" :
                allotResult.result_status === "not_allotted" ? "border-[#dc2626] bg-[#fef2f2]" :
                "border-[#f59e0b] bg-[#fffbeb]"
              }`}>
                {allotResult.result_status === "allotted" && (
                  <div>
                    <p className="text-sm font-bold text-[#16a34a]">✓ Allotted</p>
                    <p className="text-xs text-muted mt-1">Units: {allotResult.allotted_units}</p>
                  </div>
                )}
                {allotResult.result_status === "not_allotted" && (
                  <p className="text-sm font-bold text-[#dc2626]">✗ Not Allotted</p>
                )}
                {allotResult.result_status === "unavailable" && (
                  <div>
                    <p className="text-xs font-semibold text-[#f59e0b]">Live lookup unavailable</p>
                    <p className="text-[10px] text-muted mt-1">{allotResult.message}</p>
                    {allotResult.registrar_name && (
                      <p className="text-[10px] text-muted mt-1">Registrar: {allotResult.registrar_name}</p>
                    )}
                    {allotResult.registrar_link && (
                      <a href={allotResult.registrar_link} target="_blank" rel="noopener"
                        className="mt-2 inline-block rounded bg-[#2563eb] px-3 py-1 text-[10px] font-bold text-white hover:bg-[#1d4ed8]">
                        Check on Official Source →
                      </a>
                    )}
                  </div>
                )}
              </div>
            )}

            <div className="mt-3 flex flex-wrap gap-2">
              <a href="https://meroshare.cdsc.com.np" target="_blank" rel="noopener noreferrer"
                className="rounded border border-border bg-surface-2 px-3 py-1.5 text-[10px] font-semibold text-[#2563eb] hover:bg-surface-hover transition">
                MeroShare Allotment Check →
              </a>
              <a href="https://cdsc.com.np" target="_blank" rel="noopener noreferrer"
                className="rounded border border-border bg-surface-2 px-3 py-1.5 text-[10px] font-semibold text-[#2563eb] hover:bg-surface-hover transition">
                CDSC →
              </a>
            </div>
          </div>

          {allotReady.length === 0 && !loading && (
            <p className="text-xs text-muted mt-4 text-center">
              No issues pending allotment check at this time
            </p>
          )}
        </div>
      )}

      {/* Tab 3: Calendar */}
      {tab === "calendar" && (
        <div className="p-3">
          {calendarEvents.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-12 text-muted">
              <p className="text-sm">No calendar events</p>
            </div>
          ) : (
            <div className="space-y-1">
              {calendarEvents.map((evt, i) => {
                const isToday = evt.date === today;
                return (
                  <div key={i} className={`flex items-center gap-2 rounded border border-border bg-surface px-3 py-1.5 border-l-2 ${isToday ? "ring-1 ring-[#f59e0b]" : ""}`}
                    style={{ borderLeftColor: evt.type === "opening" ? "#16a34a" : evt.type === "closing" ? "#dc2626" : evt.type === "allotment" ? "#f59e0b" : "#7c3aed" }}>
                    <div className="h-1.5 w-1.5 rounded-full shrink-0" style={{ background: evt.type === "opening" ? "#16a34a" : evt.type === "closing" ? "#dc2626" : evt.type === "allotment" ? "#f59e0b" : "#7c3aed" }} />
                    <div className="flex-1 min-w-0">
                      <span className="text-xs text-text-primary font-medium truncate block">{evt.company}</span>
                      <span className="text-[9px] text-muted">{evt.event}</span>
                    </div>
                    <span className={`text-[10px] font-mono whitespace-nowrap ${isToday ? "text-[#f59e0b] font-bold" : "text-muted"}`}>
                      {isToday ? "★ TODAY" : evt.date}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export default function IPOPage() {
  return (
    <Suspense fallback={<div className="p-6 text-center text-sm text-[#7C8BA3]">Loading IPO tracker...</div>}>
      <IPOContent />
    </Suspense>
  );
}
