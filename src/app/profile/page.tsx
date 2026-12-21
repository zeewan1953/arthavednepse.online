"use client";
import { useEffect, useState } from "react";
import { useAuth } from "@/lib/useAuth";

export default function ProfilePage() {
  const auth = useAuth();
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetch("/api/profile", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => { if (j?.ok) setData(j.user); })
      .finally(() => setLoading(false));
  }, []);

  const copyId = () => {
    if (data?.uniqueId) { navigator.clipboard?.writeText(data.uniqueId); alert("ID copy भयो"); }
  };

  const setTheme = (t: string) => {
    localStorage.setItem("dari-sir-theme", t);
    if (t === "dark") document.documentElement.classList.add("dark");
    else document.documentElement.classList.remove("dark");
  };

  if (loading) return <div className="p-4 text-sm text-muted">लोड हुँदै...</div>;

  if (!data) {
    return (
      <div className="mx-auto max-w-md space-y-3 p-4 text-center">
        <h1 className="text-lg font-bold text-foreground">प्रोफाइल</h1>
        <p className="text-sm text-muted">कृपया पहिले लगइन गर्नुहोस्।</p>
        <a href="/login" className="inline-block rounded-xl bg-primary px-4 py-2 text-sm font-bold text-text-inverse">
          लगइन
        </a>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-md space-y-4 p-4">
      <h1 className="text-lg font-bold text-foreground">प्रोफाइल</h1>
      <div className="flex flex-col items-center gap-3 rounded-xl border border-border bg-surface p-4">
        <div className="h-24 w-24 overflow-hidden rounded-full bg-surface-2">
          {data?.profilePicture ? <img src={data.profilePicture} alt="profile" className="h-full w-full object-cover" /> : <div className="flex h-full w-full items-center justify-center text-3xl">👤</div>}
        </div>
        <div className="text-center">
          <div className="text-base font-bold text-foreground">{data?.name || auth.user?.name || "—"}</div>
          <div className="text-xs text-muted">{data?.email || auth.user?.email || "—"}</div>
        </div>
      </div>

      <div className="space-y-2 rounded-xl border border-border bg-surface p-4 text-sm">
        <div className="flex justify-between"><span className="text-muted">मोबाइल</span><span className="text-foreground">{data?.mobile || "—"}</span></div>
        <div className="flex justify-between"><span className="text-muted">User ID</span><button onClick={copyId} className="font-mono text-primary">{data?.uniqueId || "—"} 📋</button></div>
        <div className="flex justify-between"><span className="text-muted">खाता सिर्जना</span><span className="text-foreground">{data?.createdAt ? new Date(data.createdAt * 1000).toLocaleDateString() : "—"}</span></div>
      </div>

      <div className="rounded-xl border border-border bg-surface p-4">
        <div className="mb-2 text-sm font-bold text-foreground">Theme</div>
        <div className="flex gap-2">
          <button onClick={() => setTheme("light")} className="flex-1 rounded-lg border border-border py-2 text-xs font-bold">Light</button>
          <button onClick={() => setTheme("dark")} className="flex-1 rounded-lg border border-border py-2 text-xs font-bold">Dark</button>
        </div>
      </div>

      <button onClick={() => void auth.logout()} className="w-full rounded-xl bg-down px-4 py-3 text-sm font-bold text-white transition hover:brightness-110">
        Logout
      </button>
    </div>
  );
}
