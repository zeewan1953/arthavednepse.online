"use client";

import { useEffect, useState } from "react";
import Link from "next/link";

type Feature = {
  key: string;
  label: string;
  enabled: number;
  updatedAt: number;
  updatedBy: string | null;
};

export default function AdminFeaturesPage() {
  const [features, setFeatures] = useState<Feature[]>([]);
  const [loading, setLoading] = useState(true);

  async function load() {
    setLoading(true);
    try {
      const r = await fetch("/api/admin/features", { cache: "no-store" });
      const d = await r.json();
      setFeatures(d.features ?? []);
    } catch {}
    setLoading(false);
  }

  async function toggle(key: string, enabled: boolean) {
    await fetch("/api/admin/features", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ key, enabled }),
    });
    load();
  }

  useEffect(() => { load(); }, []);

  return (
    <div className="p-4 md:p-6">
      <div className="mb-4 flex items-center justify-between">
        <h1 className="text-xl font-bold text-white">Feature Control</h1>
        <Link href="/admin" className="text-sm text-blue-400 hover:underline">← Dashboard</Link>
      </div>

      {loading ? (
        <div className="py-10 text-center text-slate-400">Loading...</div>
      ) : (
        <div className="space-y-2">
          {features.map((f) => (
            <div key={f.key} className="flex items-center justify-between rounded-xl border border-slate-700 bg-slate-800 px-4 py-3">
              <div>
                <div className="text-sm font-semibold text-white">{f.label}</div>
                <div className="text-xs text-slate-400">{f.key}</div>
              </div>
              <button
                onClick={() => toggle(f.key, !f.enabled)}
                className={`rounded-full px-4 py-1.5 text-xs font-bold transition ${
                  f.enabled ? "bg-green-600 text-white" : "bg-red-600 text-white"
                }`}
              >
                {f.enabled ? "ON" : "OFF"}
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}