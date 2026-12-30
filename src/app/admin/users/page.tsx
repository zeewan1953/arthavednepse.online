"use client";

import { useEffect, useState } from "react";
import Link from "next/link";

type User = {
  id: string;
  email: string;
  mobile: string | null;
  name: string | null;
  verified: number;
  createdAt: number;
};

export default function AdminUsersPage() {
  const [users, setUsers] = useState<User[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [q, setQ] = useState("");
  const [loading, setLoading] = useState(true);

  async function load() {
    setLoading(true);
    try {
      const r = await fetch(`/api/admin/users?q=${encodeURIComponent(q)}&page=${page}`, { cache: "no-store" });
      const d = await r.json();
      setUsers(d.users ?? []);
      setTotal(d.total ?? 0);
    } catch {}
    setLoading(false);
  }

  useEffect(() => { load(); }, [page]);

  return (
    <div className="p-4 md:p-6">
      <div className="mb-4 flex items-center justify-between">
        <h1 className="text-xl font-bold text-white">User Management</h1>
        <Link href="/admin" className="text-sm text-blue-400 hover:underline">← Dashboard</Link>
      </div>

      <div className="mb-4 flex gap-2">
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && load()}
          placeholder="Search by email, name, or ID..."
          className="flex-1 rounded-lg border border-slate-600 bg-slate-900 px-3 py-2 text-sm text-white outline-none focus:border-blue-500"
        />
        <button onClick={load} className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700">
          Search
        </button>
      </div>

      <div className="text-xs text-slate-400 mb-2">Total: {total} users</div>

      {loading ? (
        <div className="py-10 text-center text-slate-400">Loading...</div>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-slate-700">
          <table className="w-full text-sm">
            <thead className="bg-slate-800 text-xs font-bold uppercase text-slate-400">
              <tr>
                <th className="px-3 py-2 text-left">ID</th>
                <th className="px-3 py-2 text-left">Email</th>
                <th className="px-3 py-2 text-left">Name</th>
                <th className="px-3 py-2 text-left">Verified</th>
                <th className="px-3 py-2 text-left">Created</th>
              </tr>
            </thead>
            <tbody>
              {users.map((u) => (
                <tr key={u.id} className="border-t border-slate-700 hover:bg-slate-800/50">
                  <td className="px-3 py-2 text-xs text-slate-300">{u.id}</td>
                  <td className="px-3 py-2 text-white">{u.email}</td>
                  <td className="px-3 py-2 text-slate-300">{u.name ?? "—"}</td>
                  <td className="px-3 py-2">{u.verified ? "✅" : "❌"}</td>
                  <td className="px-3 py-2 text-xs text-slate-400">{new Date(u.createdAt).toLocaleDateString()}</td>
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
          disabled={users.length < 50}
          className="rounded-lg border border-slate-600 px-3 py-1 text-sm text-white disabled:opacity-30"
        >
          Next
        </button>
      </div>
    </div>
  );
}