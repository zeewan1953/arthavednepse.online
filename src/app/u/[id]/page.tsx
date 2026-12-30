"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";

export default function UserProfilePage({ params }: { params: Promise<{ id: string }> }) {
  const router = useRouter();
  const [id, setId] = useState<string>("");
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [followerList, setFollowerList] = useState<any[]>([]);
  const [followingList, setFollowingList] = useState<any[]>([]);
  const [showFollowers, setShowFollowers] = useState(false);
  const [showFollowing, setShowFollowing] = useState(false);

  useEffect(() => {
    params.then((p) => setId(p.id));
  }, [params]);

  useEffect(() => {
    if (!id) return;
    fetch(`/api/chat-room/user?id=${encodeURIComponent(id)}`, { cache: "no-store", credentials: "include" })
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => { if (j?.ok) setData(j.user); })
      .finally(() => setLoading(false));
  }, [id]);

  async function follow() {
    if (!data) return;
    await fetch("/api/chat-room/follows", { method: "POST", credentials: "include", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: data.isFollowing ? "unfollow" : "follow", targetUserId: data.id }) });
    setData((p: any) => ({ ...p, isFollowing: !p.isFollowing, followersCount: p.followersCount + (p.isFollowing ? -1 : 1) }));
  }

  if (loading) return <div className="p-6 text-sm text-gray-500">Loading...</div>;
  if (!data) return <div className="p-6 text-sm text-gray-500">User not found.</div>;

  return (
    <div className="mx-auto max-w-md space-y-4 p-4">
      <button onClick={() => router.back()} className="text-sm text-blue-600">← Back</button>
      <div className="flex flex-col items-center gap-3 rounded-2xl border border-gray-200 bg-white p-5 shadow-sm">
        {data.profilePicture ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={data.profilePicture} alt="" className="h-24 w-24 rounded-full object-cover" />
        ) : (
          <div className="flex h-24 w-24 items-center justify-center rounded-full bg-blue-100 text-3xl font-bold text-blue-700">{(data.name || "U")[0].toUpperCase()}</div>
        )}
        <div className="text-center">
          <div className="text-base font-bold">{data.name}</div>
          <div className="text-xs text-gray-500">{data.anId}</div>
          {data.email && <div className="text-xs text-gray-400">{data.email}</div>}
          {data.bio && <div className="text-xs text-gray-600 mt-1">{data.bio}</div>}
          {data.mutual && <div className="text-xs text-green-600">Mutual Followers</div>}
        </div>
        <div className="flex gap-6 text-sm">
          <button onClick={async () => { const r = await fetch(`/api/chat-room/follows?userId=${encodeURIComponent(data.id)}&list=followers`, { cache: "no-store", credentials: "include" }); const j = await r.json(); if (j?.ok) { setFollowerList(j.list ?? []); setShowFollowers((v) => !v); } }} className="text-center"><div className="font-bold">{data.followersCount}</div><div className="text-xs text-gray-500">Followers {showFollowers ? "▲" : "▼"}</div></button>
          <button onClick={async () => { const r = await fetch(`/api/chat-room/follows?userId=${encodeURIComponent(data.id)}&list=following`, { cache: "no-store", credentials: "include" }); const j = await r.json(); if (j?.ok) { setFollowingList(j.list ?? []); setShowFollowing((v) => !v); } }} className="text-center"><div className="font-bold">{data.followingCount}</div><div className="text-xs text-gray-500">Following {showFollowing ? "▲" : "▼"}</div></button>
          <div className="text-center"><div className="font-bold">{data.mutualCount}</div><div className="text-xs text-gray-500">Mutual</div></div>
        </div>
        {data.followsMe && !data.mutual && <div className="text-xs text-blue-600">This user follows you (one-way).</div>}
        {showFollowers && (
          <div className="w-full space-y-1 rounded-lg border border-gray-200 bg-gray-50 p-2">
            {followerList.length === 0 && <div className="text-xs text-gray-500">No followers.</div>}
            {followerList.map((u: any) => (
              <div key={u.id} className="flex items-center gap-2 text-xs">
                {u.profilePicture ? <img src={u.profilePicture} alt="" className="h-6 w-6 rounded-full object-cover" /> : <div className="flex h-6 w-6 items-center justify-center rounded-full bg-gray-200 text-[10px] font-bold">{(u.name || "U")[0]}</div>}
                <span>{u.name}</span>
                <span className="text-gray-400">{u.anId}</span>
              </div>
            ))}
          </div>
        )}
        {showFollowing && (
          <div className="w-full space-y-1 rounded-lg border border-gray-200 bg-gray-50 p-2">
            {followingList.length === 0 && <div className="text-xs text-gray-500">Not following anyone.</div>}
            {followingList.map((u: any) => (
              <div key={u.id} className="flex items-center gap-2 text-xs">
                {u.profilePicture ? <img src={u.profilePicture} alt="" className="h-6 w-6 rounded-full object-cover" /> : <div className="flex h-6 w-6 items-center justify-center rounded-full bg-gray-200 text-[10px] font-bold">{(u.name || "U")[0]}</div>}
                <span>{u.name}</span>
                <span className="text-gray-400">{u.anId}</span>
              </div>
            ))}
          </div>
        )}
      </div>
      {!data.isSelf && (
        <div className="flex gap-2">
          <button onClick={follow} className={`flex-1 rounded-lg py-2 text-sm font-bold ${data.isFollowing ? "bg-gray-200 text-gray-700" : "bg-blue-600 text-white"}`}>{data.isFollowing ? "Following" : "Follow"}</button>
          <button onClick={() => router.push(`/chat-room?chat=${data.id}`)} className="flex-1 rounded-lg bg-blue-600 py-2 text-sm font-bold text-white">Message</button>
        </div>
      )}
      {!data.isSelf && (
        <div className="flex gap-2">
          <button onClick={() => router.push(`/chat-room`)} className="flex-1 rounded-lg bg-green-600 py-2 text-sm font-bold text-white">Voice Call</button>
          <button onClick={() => router.push(`/chat-room`)} className="flex-1 rounded-lg bg-purple-600 py-2 text-sm font-bold text-white">Video Call</button>
        </div>
      )}
    </div>
  );
}