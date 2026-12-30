"use client";

import { useEffect, useState } from "react";
import Link from "next/link";

type Log = {
  id: string;
  timestamp: number;
  actorId: string;
  actorRole: string;
  action: string;
  module: string;
  targetUserId: string | null;
  details: string | null;
  success: number;
};

export default function AdminAuditPage() {
  const [logs, setLogs] = useState<Log[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);

  async function load() {
    setLoading(true);
    try {
      const r = await fetch(`/api/admin/audit?page=${page}`, { cache: "no-store" });
      const d = await r.json();
      setLogs(d.logs ?? []);
      setTotal(d.total ?? 0);
    } catch {}
    setLoading(false);
  }

  useEffect(() => { load(); }, [page]);

  return (
    <div className="p-4 md:p-6">
      <div className="mb-4 flex items-center justify-between">
        <h1 className="text-xl font-bold text-white">Audit Logs</h1>
        <Link href="/admin" className="text-sm text-blue-400 hover:underline">← Dashboard</Link>
      </div>

      <div className="text-xs text-slate-400 mb-2">Total: {total} events</div>

      {loading ? (
        <div className="py-10 text-center text-slate-400">Loading...</div>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-slate-700">
          <table className="w-full text-xs">
            <thead className="bg-slate-800 text-xs font-bold uppercase text-slate-400">
              <tr>
                <th className="px-3 py-2 text-left">Time</th>
                <th className="px-3 py-2 text-left">Actor</th>
                <th className="px-3 py-2 text-left">Action</th>
                <th className="px-3 py-2 text-left">Module</th>
                <th className="px-3 py-2 text-left">Details</th>
                <th className="px-3 py-2 text-left">Status</th>
              </tr>
            </thead>
            <tbody>
              {logs.map((l) => (
                <tr key={l.id} className="border-t border-slate-700 hover:bg-slate-800/50">
                  <td className="px-3 py-2 text-slate-400">{new Date(l.timestamp).toLocaleString()}</td>
                  <td className="px-3 py-2 text-white">{l.actorId}</td>
                  <td className="px-3 py-2 text-slate-300">{l.action}</td>
                  <td className="px-3 py-2 text-slate-300">{l.module}</td>
                  <td className="px-3 py-2 text-slate-400">{l.details ?? "—"}</td>
                  <td className="px-3 py-2">{l.success ? "✅" : "❌"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <div className="mt-4 flex justify-center gap-2">
        <button
          onClick={() => setPage((p) => Math.max(1, p - 1))}
          disabled={page <= 1}
          className="rounded-lg border border-slate-600 px-3 py-1 text-sm text-white disabled:opacity-30"
        >
          Prev
        </button>
        <span className="px-3 py-1 text-sm text-slate-400">Page {page}</span>
        <button
          onClick={() => setPage((p) => p + 1)}
          disabled={logs.length < 50}
          className="rounded-lg border border-slate-600 px-3 py-1 text-sm text-white disabled:opacity-30"
        >
          Next
        </button>
      </div>
    </div>
  );
}