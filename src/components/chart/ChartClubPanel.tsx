"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";

type Post = {
  id: number;
  userName: string;
  symbol: string | null;
  title: string | null;
  body: string;
  likes: number;
  views: number;
  comments: number;
  tab: string;
  createdAt: number;
  liked?: boolean;
};

type FeedTab = "chart_club" | "odd_lot" | "twits";
type SubTab = "feed" | "publish";
type Sort = "all" | "popular";

const TABS: { key: FeedTab; label: string }[] = [
  { key: "chart_club", label: "Chart Club" },
  { key: "odd_lot", label: "Odd Lot" },
  { key: "twits", label: "Twits" },
];

function timeAgo(ts: number): string {
  const s = Math.max(1, Math.floor((Date.now() - ts) / 1000));
  if (s < 60) return `${s} seconds ago`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m} minute${m === 1 ? "" : "s"} ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h} hour${h === 1 ? "" : "s"} ago`;
  const d = Math.floor(h / 24);
  return `${d} day${d === 1 ? "" : "s"} ago`;
}

function compact(n: number): string {
  if (n >= 1000) return `${(n / 1000).toFixed(n % 1000 === 0 ? 0 : 1)}k`;
  return String(n);
}

function initial(name: string): string {
  return (name.trim()[0] ?? "U").toUpperCase();
}

/** Right-side "Share" panel copied from the NEPSE chart Share tab (no iframe). */
export default function ChartClubPanel({
  className = "",
  onClose,
  symbol,
}: {
  className?: string;
  onClose?: () => void;
  symbol?: string;
}) {
  const [feedTab, setFeedTab] = useState<FeedTab>("chart_club");
  const [subTab, setSubTab] = useState<SubTab>("feed");
  const [sort, setSort] = useState<Sort>("all");
  const [posts, setPosts] = useState<Post[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [me, setMe] = useState<{ name: string } | null>(null);
  const [symbolFilter, setSymbolFilter] = useState("");

  // Publish form
  const [formSymbol, setFormSymbol] = useState("");
  const [formTitle, setFormTitle] = useState("");
  const [formBody, setFormBody] = useState("");
  const [publishing, setPublishing] = useState(false);
  const [publishMsg, setPublishMsg] = useState<string | null>(null);

  const offsetRef = useRef(0);
  const PAGE = 10;

  const load = useCallback(
    async (append: boolean) => {
      setLoading(true);
      setError(null);
      try {
        const offset = append ? offsetRef.current : 0;
        const qs = new URLSearchParams({ tab: feedTab, sort, limit: String(PAGE), offset: String(offset) });
        if (symbolFilter) qs.set("symbol", symbolFilter);
        const r = await fetch(`/api/chart-club?${qs.toString()}`, { cache: "no-store" });
        const j = await r.json();
        if (!r.ok) throw new Error(j?.error ?? "Could not load feed");
        const incoming: Post[] = j.posts ?? [];
        setPosts((prev) => (append ? [...prev, ...incoming] : incoming));
        setTotal(Number(j.total ?? 0));
        setMe(j.me ?? null);
        offsetRef.current = (append ? offset : 0) + incoming.length;
      } catch (e) {
        setError((e as Error)?.message ?? "Could not load feed");
      } finally {
        setLoading(false);
      }
    },
    [feedTab, sort, symbolFilter],
  );

  useEffect(() => {
    offsetRef.current = 0;
    void load(false);
  }, [load]);

  useEffect(() => {
    if (symbol) setFormSymbol(symbol === "NEPSE INDEX" ? "NEPSE" : symbol);
  }, [symbol]);

  const like = async (post: Post) => {
    // Optimistic update, then confirm with the server.
    setPosts((prev) => prev.map((p) => (p.id === post.id ? { ...p, liked: !p.liked, likes: p.likes + (p.liked ? -1 : 1) } : p)));
    try {
      const r = await fetch("/api/chart-club/like", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ postId: post.id }),
      });
      if (!r.ok) throw new Error();
    } catch {
      setPosts((prev) => prev.map((p) => (p.id === post.id ? { ...p, liked: post.liked, likes: post.likes } : p)));
      setError("Could not save the like. Please log in.");
    }
  };

  const publish = async () => {
    if (!formBody.trim()) { setPublishMsg("Write your idea first."); return; }
    setPublishing(true);
    setPublishMsg(null);
    try {
      const r = await fetch("/api/chart-club", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ symbol: formSymbol, title: formTitle, body: formBody, tab: feedTab }),
      });
      const j = await r.json();
      if (!r.ok) throw new Error(j?.error ?? "Could not publish");
      setFormBody("");
      setFormTitle("");
      setSubTab("feed");
      setSort("all");
      offsetRef.current = 0;
      await load(false);
    } catch (e) {
      setPublishMsg((e as Error)?.message ?? "Could not publish");
    } finally {
      setPublishing(false);
    }
  };

  const canLoadMore = useMemo(() => posts.length < total, [posts.length, total]);

  return (
    <aside
      className={`flex min-h-0 flex-col overflow-hidden border-white/10 bg-[#070b1a]/95 text-slate-200 backdrop-blur-xl ${className}`}
      aria-label="Share — Chart Club"
    >
      {/* Header: Share */}
      <div className="flex items-center justify-between gap-2 border-b border-white/10 px-3 py-2.5">
        <div className="flex items-center gap-2 text-sm font-bold text-cyan-200">
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <circle cx="18" cy="5" r="3" /><circle cx="6" cy="12" r="3" /><circle cx="18" cy="19" r="3" />
            <line x1="8.6" y1="10.6" x2="15.4" y2="6.4" /><line x1="8.6" y1="13.4" x2="15.4" y2="17.6" />
          </svg>
          Share
        </div>
        {onClose ? (
          <button type="button" onClick={onClose} className="rounded p-1 text-slate-400 hover:bg-white/10 hover:text-white" aria-label="Close Share panel">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" /></svg>
          </button>
        ) : null}
      </div>

      {/* Top tabs */}
      <div className="flex gap-1 border-b border-white/10 px-2 pt-2">
        {TABS.map((t) => (
          <button
            key={t.key}
            type="button"
            onClick={() => { setFeedTab(t.key); setSubTab("feed"); }}
            className={`rounded-t-md px-2.5 py-1.5 text-xs font-bold transition ${feedTab === t.key ? "bg-white/10 text-cyan-200" : "text-slate-400 hover:text-white"}`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* Sub tabs */}
      <div className="flex items-center justify-between gap-2 border-b border-white/10 px-3 py-2">
        <div className="flex items-center gap-1">
          <button type="button" onClick={() => setSubTab("feed")} className={`rounded px-2 py-1 text-xs font-bold ${subTab === "feed" ? "bg-cyan-500/20 text-cyan-200" : "text-slate-400 hover:text-white"}`}>{TABS.find((t) => t.key === feedTab)?.label}</button>
          <button type="button" onClick={() => setSubTab("publish")} className={`rounded px-2 py-1 text-xs font-bold ${subTab === "publish" ? "bg-cyan-500/20 text-cyan-200" : "text-slate-400 hover:text-white"}`}>Publish</button>
        </div>
        {subTab === "feed" ? (
          <div className="flex items-center gap-1">
            <button type="button" onClick={() => setSort("all")} className={`rounded px-2 py-1 text-[11px] font-bold ${sort === "all" ? "text-cyan-200" : "text-slate-400 hover:text-white"}`}>All</button>
            <button type="button" onClick={() => setSort("popular")} className={`rounded px-2 py-1 text-[11px] font-bold ${sort === "popular" ? "text-cyan-200" : "text-slate-400 hover:text-white"}`}>Popular</button>
          </div>
        ) : null}
      </div>

      {subTab === "publish" ? (
        <div className="flex-1 overflow-y-auto p-3">
          <div className="space-y-2">
            <input value={formSymbol} onChange={(e) => setFormSymbol(e.target.value.toUpperCase())} placeholder="Symbol (e.g. NEPSE)" className="w-full rounded-lg border border-white/10 bg-white/5 px-3 py-2 text-xs font-bold text-white outline-none placeholder:text-slate-500 focus:border-cyan-400/60" />
            <input value={formTitle} onChange={(e) => setFormTitle(e.target.value)} placeholder="Title (optional)" className="w-full rounded-lg border border-white/10 bg-white/5 px-3 py-2 text-xs text-white outline-none placeholder:text-slate-500 focus:border-cyan-400/60" />
            <textarea value={formBody} onChange={(e) => setFormBody(e.target.value)} rows={6} placeholder="Share your chart idea or analysis…" className="w-full resize-none rounded-lg border border-white/10 bg-white/5 px-3 py-2 text-xs text-white outline-none placeholder:text-slate-500 focus:border-cyan-400/60" />
            <button type="button" onClick={publish} disabled={publishing} className="w-full rounded-lg bg-cyan-500 py-2 text-xs font-extrabold text-[#04121a] transition hover:bg-cyan-400 disabled:opacity-50">
              {publishing ? "Publishing…" : "Publish"}
            </button>
            {publishMsg ? <p className="text-[11px] text-amber-300">{publishMsg}</p> : null}
            {!me ? <p className="text-[11px] text-slate-500">Log in to publish.</p> : null}
          </div>
        </div>
      ) : (
        <div className="flex-1 overflow-y-auto">
          <div className="px-3 pt-2">
            <input value={symbolFilter} onChange={(e) => setSymbolFilter(e.target.value.toUpperCase())} onKeyDown={(e) => { if (e.key === "Enter") void load(false); }} placeholder="Filter by symbol" className="w-full rounded-lg border border-white/10 bg-white/5 px-2.5 py-1.5 text-[11px] text-white outline-none placeholder:text-slate-500 focus:border-cyan-400/60" />
          </div>

          {error ? <div className="mx-3 mt-3 rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-[11px] text-red-300">{error}</div> : null}

          {loading && posts.length === 0 ? (
            <div className="p-6 text-center text-xs text-slate-500">Loading feed…</div>
          ) : posts.length === 0 ? (
            <div className="p-6 text-center text-xs text-slate-500">No posts yet. Be the first to publish.</div>
          ) : (
            <ul className="divide-y divide-white/10">
              {posts.map((p) => (
                <li key={p.id} className="px-3 py-3">
                  <div className="flex items-center gap-2">
                    <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-cyan-500/40 to-blue-700/40 text-xs font-bold text-cyan-100">
                      {initial(p.userName)}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-xs font-bold text-white">{p.userName}</div>
                      <div className="flex items-center gap-1.5 text-[10px] text-slate-500">
                        <span>{timeAgo(p.createdAt)}</span>
                        {p.symbol ? <span className="rounded bg-cyan-500/15 px-1.5 py-0.5 font-bold text-cyan-200">{p.symbol}</span> : null}
                      </div>
                    </div>
                  </div>
                  {p.title ? <h4 className="mt-2 text-sm font-black text-white">{p.title}</h4> : null}
                  <p className="mt-1 whitespace-pre-wrap break-words text-xs leading-relaxed text-slate-300">{p.body}</p>
                  <div className="mt-2 flex items-center gap-3 text-[10px] text-slate-500">
                    <button type="button" onClick={() => void like(p)} className={`flex items-center gap-1 transition ${p.liked ? "text-cyan-300" : "hover:text-cyan-300"}`} aria-label="Like">
                      <svg width="12" height="12" viewBox="0 0 24 24" fill={p.liked ? "currentColor" : "none"} stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1-1.1a5.5 5.5 0 1 0-7.8 7.8l1.1 1L12 21l7.7-7.6 1.1-1a5.5 5.5 0 0 0 0-7.8z" /></svg>
                      {compact(p.likes)}
                    </button>
                    <span className="flex items-center gap-1">
                      <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" /></svg>
                      {compact(p.comments)}
                    </span>
                    <span className="flex items-center gap-1">
                      <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" /><circle cx="12" cy="12" r="3" /></svg>
                      {compact(p.views)}
                    </span>
                  </div>
                </li>
              ))}
            </ul>
          )}

          {canLoadMore ? (
            <div className="p-3">
              <button type="button" onClick={() => void load(true)} disabled={loading} className="w-full rounded-lg border border-white/10 bg-white/5 py-2 text-xs font-bold text-slate-300 transition hover:bg-white/10 disabled:opacity-50">
                {loading ? "Loading…" : "Load More"}
              </button>
            </div>
          ) : posts.length > 0 ? (
            <div className="p-3 text-center text-[10px] text-slate-600">End of feed</div>
          ) : null}
        </div>
      )}
    </aside>
  );
}
