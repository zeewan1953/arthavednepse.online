"use client";

import { useEffect, useState } from "react";
import Link from "next/link";

type Session = {
  token: string;
  userId: string;
  expiresAt: number;
  createdAt: number;
  email: string | null;
  role: string | null;
};

export default function AdminSessionsPage() {
  const [sessions, setSessions] = useState<Session[]>([]);
  const [loading, setLoading] = useState(true);

  async function load() {
    setLoading(true);
    try {
      const r = await fetch("/api/admin/sessions", { cache: "no-store" });
      const d = await r.json();
      setSessions(d.sessions ?? []);
    } catch {}
    setLoading(false);
  }

  useEffect(() => { load(); }, []);

  return (
    <div className="p-4 md:p-6">
      <div className="mb-4 flex items-center justify-between">
        <h1 className="text-xl font-bold text-white">Active Sessions</h1>
        <Link href="/admin" className="text-sm text-blue-400 hover:underline">← Dashboard</Link>
      </div>

      <div className="text-xs text-slate-400 mb-2">Active: {sessions.length} sessions</div>

      {loading ? (
        <div className="py-10 text-center text-slate-400">Loading...</div>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-slate-700">
          <table className="w-full text-xs">
            <thead className="bg-slate-800 text-xs font-bold uppercase text-slate-400">
              <tr>
                <th className="px-3 py-2 text-left">User</th>
                <th className="px-3 py-2 text-left">Role</th>
                <th className="px-3 py-2 text-left">Created</th>
                <th className="px-3 py-2 text-left">Expires</th>
              </tr>
            </thead>
            <tbody>
              {sessions.map((s) => (
                <tr key={s.token} className="border-t border-slate-700 hover:bg-slate-800/50">
                  <td className="px-3 py-2 text-white">{s.email ?? s.userId}</td>
                  <td className="px-3 py-2 text-slate-300">{s.role ?? "user"}</td>
                  <td className="px-3 py-2 text-slate-400">{new Date(s.createdAt).toLocaleString()}</td>
                  <td className="px-3 py-2 text-slate-400">{new Date(s.expiresAt).toLocaleString()}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}