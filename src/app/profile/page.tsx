"use client";
import { useEffect, useRef, useState } from "react";
import { useAuth } from "@/lib/useAuth";

async function resizeToDataUrl(file: File, size = 256): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement("canvas");
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext("2d");
        if (!ctx) return reject(new Error("canvas"));
        // center crop
        const min = Math.min(img.width, img.height);
        const sx = (img.width - min) / 2;
        const sy = (img.height - min) / 2;
        ctx.drawImage(img, sx, sy, min, min, 0, 0, size, size);
        resolve(canvas.toDataURL("image/jpeg", 0.85));
      };
      img.onerror = () => reject(new Error("image"));
      img.src = String(reader.result);
    };
    reader.onerror = () => reject(new Error("read"));
    reader.readAsDataURL(file);
  });
}

export default function ProfilePage() {
  const auth = useAuth();
  const [data, setData] = useState<any>(null);
  const [bio, setBio] = useState("");
  const [follows, setFollows] = useState<any>(null);
  const [followerList, setFollowerList] = useState<any[]>([]);
  const [followingList, setFollowingList] = useState<any[]>([]);
  const [showFollowers, setShowFollowers] = useState(false);
  const [showFollowing, setShowFollowing] = useState(false);
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    fetch("/api/profile", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => { if (j?.ok) { setData(j.user); setBio(j.user?.bio ?? ""); } })
      .finally(() => setLoading(false));
    fetch("/api/chat-room/follows", { cache: "no-store", credentials: "include" })
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => { if (j?.ok) setFollows(j); });
  }, []);

  const copyId = () => {
    const id = data?.anId || data?.uniqueId;
    if (id) { navigator.clipboard?.writeText(id); setMsg("ID copied"); setTimeout(() => setMsg(null), 1500); }
  };

  const setTheme = (t: string) => {
    localStorage.setItem("dari-sir-theme", t);
    if (t === "dark") document.documentElement.classList.add("dark");
    else document.documentElement.classList.remove("dark");
  };

  const onPick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    if (!f) return;
    if (!f.type.startsWith("image/")) { setMsg("Image file only"); return; }
    if (f.size > 5 * 1024 * 1024) { setMsg("Max 5MB"); return; }
    setUploading(true);
    setMsg(null);
    try {
      const dataUrl = await resizeToDataUrl(f, 256);
      const r = await fetch("/api/profile", {
        method: "POST", credentials: "include", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ profilePicture: dataUrl }),
      });
      const j = await r.json();
      if (j?.ok) {
        setData((prev: any) => ({ ...prev, profilePicture: dataUrl }));
        setMsg("Photo updated");
      } else {
        setMsg(j?.error ?? "Upload failed");
      }
    } catch {
      setMsg("Upload failed");
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  if (loading) return <div className="flex min-h-[40vh] items-center justify-center text-sm text-muted">लोड हुँदै...</div>;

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

      <div className="flex flex-col items-center gap-3 rounded-2xl border border-border bg-surface p-5 shadow-sm">
        <button
          type="button"
          onClick={() => fileRef.current?.click()}
          disabled={uploading}
          className="relative h-28 w-28 overflow-hidden rounded-full bg-surface-2 ring-2 ring-primary/30 transition hover:ring-primary disabled:opacity-60"
          aria-label="Change photo"
        >
          {data?.profilePicture ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={data.profilePicture} alt="profile" className="h-full w-full object-cover" />
          ) : (
            <div className="flex h-full w-full items-center justify-center text-4xl">👤</div>
          )}
          <span className="absolute bottom-1 right-1 flex h-7 w-7 items-center justify-center rounded-full bg-primary text-xs font-bold text-text-inverse shadow">
            {uploading ? "…" : "📷"}
          </span>
        </button>
        <input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={onPick} />
        {msg && <div className="text-xs text-muted">{msg}</div>}
        <div className="text-center">
          <div className="text-base font-bold text-foreground">{data?.name || auth.user?.name || "—"}</div>
          <div className="text-xs text-muted">{data?.email || auth.user?.email || "—"}</div>
        </div>
      </div>

      <div className="space-y-2 rounded-2xl border border-border bg-surface p-4 text-sm shadow-sm">
        <div className="flex justify-between"><span className="text-muted">मोबाइल</span><span className="text-foreground">{data?.mobile || "—"}</span></div>
        <div className="flex justify-between"><span className="text-muted">AN ID</span><button onClick={copyId} className="font-mono text-primary">{data?.anId || data?.uniqueId || "—"} 📋</button></div>
        <div className="flex justify-between items-center"><span className="text-muted">Followers</span><button onClick={async () => { const r = await fetch("/api/chat-room/follows?list=followers", { cache: "no-store", credentials: "include" }); const j = await r.json(); if (j?.ok) { setFollowerList(j.list ?? []); setShowFollowers((v) => !v); } }} className="text-foreground font-bold">{follows?.counts?.followers ?? 0} {showFollowers ? "▲" : "▼"}</button></div>
        {showFollowers && (
          <div className="space-y-1 pt-1">
            {followerList.length === 0 && <div className="text-xs text-muted">No followers yet.</div>}
            {followerList.map((u: any) => (
              <div key={u.id} className="flex items-center gap-2 text-xs">
                {u.profilePicture ? <img src={u.profilePicture} alt="" className="h-6 w-6 rounded-full object-cover" /> : <div className="flex h-6 w-6 items-center justify-center rounded-full bg-gray-200 text-[10px] font-bold">{(u.name || "U")[0]}</div>}
                <span>{u.name}</span>
                <span className="text-muted">{u.anId}</span>
              </div>
            ))}
          </div>
        )}
        <div className="flex justify-between items-center"><span className="text-muted">Following</span><button onClick={async () => { const r = await fetch("/api/chat-room/follows?list=following", { cache: "no-store", credentials: "include" }); const j = await r.json(); if (j?.ok) { setFollowingList(j.list ?? []); setShowFollowing((v) => !v); } }} className="text-foreground font-bold">{follows?.counts?.following ?? 0} {showFollowing ? "▲" : "▼"}</button></div>
        {showFollowing && (
          <div className="space-y-1 pt-1">
            {followingList.length === 0 && <div className="text-xs text-muted">Not following anyone.</div>}
            {followingList.map((u: any) => (
              <div key={u.id} className="flex items-center gap-2 text-xs">
                {u.profilePicture ? <img src={u.profilePicture} alt="" className="h-6 w-6 rounded-full object-cover" /> : <div className="flex h-6 w-6 items-center justify-center rounded-full bg-gray-200 text-[10px] font-bold">{(u.name || "U")[0]}</div>}
                <span>{u.name}</span>
                <span className="text-muted">{u.anId}</span>
              </div>
            ))}
          </div>
        )}
        <div className="flex justify-between"><span className="text-muted">Mutual</span><span className="text-foreground">{follows?.counts?.mutual ?? 0}</span></div>
        <div className="flex justify-between"><span className="text-muted">खाता सिर्जना</span><span className="text-foreground">{data?.createdAt ? new Date(data.createdAt).toLocaleDateString() : "—"}</span></div>
      </div>

      <div className="rounded-2xl border border-border bg-surface p-4 shadow-sm">
        <div className="mb-2 text-sm font-bold text-foreground">Description</div>
        <textarea value={bio} onChange={(e) => setBio(e.target.value)} placeholder="Write about yourself..." className="w-full rounded-lg border border-border bg-surface-2 px-3 py-2 text-sm" rows={3} />
        <button onClick={async () => {
          await fetch("/api/profile", { method: "POST", credentials: "include", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ bio }) });
          setMsg("Description saved");
          setTimeout(() => setMsg(null), 1500);
        }} className="mt-2 w-full rounded-lg bg-primary py-2 text-xs font-bold text-text-inverse">Save description</button>
      </div>

      <div className="rounded-2xl border border-border bg-surface p-4 shadow-sm">
        <div className="mb-2 text-sm font-bold text-foreground">Theme</div>
        <div className="flex gap-2">
          <button onClick={() => setTheme("light")} className="flex-1 rounded-lg border border-border py-2 text-xs font-bold transition hover:bg-surface-2">Light</button>
          <button onClick={() => setTheme("dark")} className="flex-1 rounded-lg border border-border py-2 text-xs font-bold transition hover:bg-surface-2">Dark</button>
        </div>
      </div>

      <button onClick={() => void auth.logout()} className="w-full rounded-xl bg-down px-4 py-3 text-sm font-bold text-white transition hover:brightness-110">
        Logout
      </button>
    </div>
  );
}
