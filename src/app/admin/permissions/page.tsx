"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";

const FEATURES = [
  "dashboard", "live_market", "market", "vsa_sensor", "relative_strength", "breakout",
  "price_action", "fundamental", "alerts", "paper_trading", "ai_analysis", "portfolio",
  "watchlist", "chart", "scanner", "bullish_scanner", "sectors", "sector_rotation",
  "floorsheet", "floorsheet_live", "broker", "broker_analysis", "accumulation",
  "orderflow", "holding", "ipo", "news", "probability", "level_trading", "trade_plan",
  "mfi_intelligence", "rsi_intelligence", "smart_money", "data_analysis", "data_name",
  "compare", "about_stock", "dow_theory", "algo", "chat_room", "profile", "connect",
];

export default function PermissionsPage() {
  const [users, setUsers] = useState<any[]>([]);
  const [admins, setAdmins] = useState<any[]>([]);
  const [selectedUser, setSelectedUser] = useState<string | null>(null);
  const [perms, setPerms] = useState<Record<string, boolean>>({});
  const [loading, setLoading] = useState(false);
  const [resetMsg, setResetMsg] = useState("");

  const loadUsers = useCallback(async () => {
    const r = await fetch("/api/admin/user-permissions", { credentials: "include" });
    const d = await r.json();
    setUsers(d.users ?? []);
  }, []);

  const loadAdmins = useCallback(async () => {
    const r = await fetch("/api/admin/users", { credentials: "include" });
    const d = await r.json();
    setAdmins(d.users ?? []);
  }, []);

  useEffect(() => { loadUsers(); loadAdmins(); }, [loadUsers, loadAdmins]);

  const loadPerms = useCallback(async (userId: string) => {
    setLoading(true);
    const r = await fetch(`/api/admin/user-permissions?userId=${userId}`, { credentials: "include" });
    const d = await r.json();
    const map: Record<string, boolean> = {};
    for (const f of FEATURES) map[f] = false;
    for (const p of d.permissions ?? []) map[p.featureKey] = p.enabled === 1;
    setPerms(map);
    setLoading(false);
  }, []);

  useEffect(() => {
    if (selectedUser) loadPerms(selectedUser);
  }, [selectedUser, loadPerms]);

  const toggle = async (featureKey: string) => {
    if (!selectedUser) return;
    const newVal = !perms[featureKey];
    await fetch("/api/admin/user-permissions", {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ userId: selectedUser, featureKey, enabled: newVal }),
    });
    setPerms((p) => ({ ...p, [featureKey]: newVal }));
  };

  const lockAll = async () => {
    if (!selectedUser) return;
    for (const f of FEATURES) {
      await fetch("/api/admin/user-permissions", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userId: selectedUser, featureKey: f, enabled: false }),
      });
    }
    const map: Record<string, boolean> = {};
    for (const f of FEATURES) map[f] = false;
    setPerms(map);
  };

  const unlockAll = async () => {
    if (!selectedUser) return;
    for (const f of FEATURES) {
      await fetch("/api/admin/user-permissions", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userId: selectedUser, featureKey: f, enabled: true }),
      });
    }
    const map: Record<string, boolean> = {};
    for (const f of FEATURES) map[f] = true;
    setPerms(map);
  };

  const masterLockAll = async () => {
    await fetch("/api/admin/lock-all", {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ enabled: false }),
    });
    if (selectedUser) loadPerms(selectedUser);
  };

  const masterUnlockAll = async () => {
    await fetch("/api/admin/lock-all", {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ enabled: true }),
    });
    if (selectedUser) loadPerms(selectedUser);
  };

  const resetPassword = async (email: string) => {
    const r = await fetch("/api/admin/reset-password", {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email }),
    });
    const d = await r.json();
    if (r.ok) {
      setResetMsg("Password reset for " + email + ". New password: " + d.password);
    } else {
      setResetMsg("Error: " + d.error);
    }
  };

  return (
    <div className="p-6 max-w-6xl mx-auto">
      <Link href="/admin" className="text-sm text-blue-400 hover:underline">Dashboard</Link>
      <h1 className="text-2xl font-bold mt-4 mb-6">User Permissions and Admin Control</h1>

      {resetMsg && (
        <div className="mb-4 p-3 bg-blue-900 rounded text-sm">{resetMsg}</div>
      )}

      <div className="mb-6 flex gap-3">
        <button onClick={masterLockAll} className="px-4 py-2 bg-red-600 rounded text-sm font-bold">Lock All Users</button>
        <button onClick={masterUnlockAll} className="px-4 py-2 bg-green-600 rounded text-sm font-bold">Unlock All Users</button>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        <div className="bg-slate-800 rounded-lg p-4">
          <h2 className="text-lg font-semibold mb-3">Users</h2>
          <div className="space-y-2 max-h-96 overflow-y-auto">
            {users.map((u) => (
              <button
                key={u.id}
                onClick={() => setSelectedUser(u.id)}
                className={"w-full text-left px-3 py-2 rounded text-sm " + (selectedUser === u.id ? "bg-blue-600" : "bg-slate-700 hover:bg-slate-600")}
              >
                <div className="font-medium">{u.email || u.name}</div>
                <div className="text-xs text-slate-400">{u.enabledCount} features enabled</div>
              </button>
            ))}
          </div>
        </div>

        <div className="md:col-span-2 bg-slate-800 rounded-lg p-4">
          {selectedUser ? (
            <>
              <div className="flex items-center justify-between mb-4">
                <h2 className="text-lg font-semibold">Features for selected user</h2>
                <div className="flex gap-2">
                  <button onClick={unlockAll} className="px-3 py-1 bg-green-600 rounded text-sm">Unlock All</button>
                  <button onClick={lockAll} className="px-3 py-1 bg-red-600 rounded text-sm">Lock All</button>
                </div>
              </div>
              {loading ? (
                <p className="text-slate-400">Loading...</p>
              ) : (
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {FEATURES.map((f) => (
                    <button
                      key={f}
                      onClick={() => toggle(f)}
                      className={"px-3 py-2 rounded text-sm text-left " + (perms[f] ? "bg-green-700" : "bg-slate-700")}
                    >
                      {perms[f] ? "Open" : "Locked"} {f.replace(/_/g, " ")}
                    </button>
                  ))}
                </div>
              )}
            </>
          ) : (
            <p className="text-slate-400">Select a user from the list.</p>
          )}
        </div>
      </div>

      <div className="mt-8 bg-slate-800 rounded-lg p-4">
        <h2 className="text-lg font-semibold mb-3">Admin Accounts</h2>
        <div className="space-y-2">
          {admins.map((a) => (
            <div key={a.id} className="flex items-center justify-between bg-slate-700 rounded px-3 py-2">
              <div>
                <div className="font-medium text-sm">{a.email}</div>
                <div className="text-xs text-slate-400">{a.role}</div>
              </div>
              <button
                onClick={() => resetPassword(a.email)}
                className="px-3 py-1 bg-yellow-600 rounded text-xs font-bold"
              >
                Reset Password
              </button>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}