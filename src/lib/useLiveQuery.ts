"use client";
import { useQuery } from "@tanstack/react-query";

/** JSON fetcher used by React Query. */
export async function fetchJson<T>(url: string): Promise<T> {
  const res = await fetch(url, { cache: "no-store" });
  const json = await res.json();
  if (!res.ok) throw new Error(json?.error ?? `HTTP ${res.status}`);
  return json as T;
}

/**
 * Market-hours aware polling on top of React Query.
 * - Market open (11:00–15:00 NPT): refetch every `marketMs`.
 * - Closed: one load, then check every 5 min.
 * useQuery dedupes the same URL across components, so one request
 * serves every mount. This replaces the old custom usePoll.
 */
export function useLiveQuery<T>(url: string, marketMs = 30_000) {
  const q = useQuery<T>({
    queryKey: ["live", url],
    queryFn: () => fetchJson<T>(url),
    refetchInterval: (query) => {
      const d = query.state.data as { isOpen?: string } | undefined;
      const closed = d?.isOpen && String(d.isOpen).toUpperCase() !== "OPEN";
      return closed ? 300_000 : marketMs;
    },
    refetchIntervalInBackground: false,
  });
  return {
    data: q.data,
    error: q.error ? (q.error as Error).message : null,
    loading: q.isPending,
    isFetching: q.isFetching,
    updatedAt: q.dataUpdatedAt || null,
    refresh: () => void q.refetch(),
    isMarketOpen: (() => {
      const d = q.data as { isOpen?: string } | undefined;
      return d?.isOpen ? String(d.isOpen).toUpperCase() === "OPEN" : true;
    })(),
  };
}
