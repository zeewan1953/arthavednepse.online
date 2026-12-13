"use client";
import Link from "next/link";

type NewsItem = { id: string; title: string; image: string; category: string; time: string };

type NewNewsCardProps = {
  news: NewsItem[];
};

export default function NewNewsCard({ news }: NewNewsCardProps) {
  return (
    <div className="rounded-xl border border-[#222a3a] bg-[#0f172a] p-3 shadow-lg">
      <div className="flex items-center justify-between mb-3">
        <h3 className="text-xs font-bold text-text-inverse uppercase tracking-wider">Market News</h3>
        <Link href="/news" className="text-[10px] text-[#00ff87] hover:underline">View All →</Link>
      </div>
      <div className="space-y-3">
        {news.length > 0 ? news.map((n, i) => (
          <div key={i} className="flex gap-2">
            <div className="w-16 h-10 rounded-lg border border-[#222a3a] bg-[#161e2b] flex-shrink-0 flex items-center justify-center text-[9px] font-bold text-[#00ff87]">
              {i + 1}
            </div>
            <div className="flex-1">
              <span className="block text-[9px] font-bold text-[#00ff87]">{n.category}</span>
              <span className="block text-xs text-[#d1d4dc] line-clamp-1">{n.title}</span>
              <span className="block text-[9px] text-[#64748b] mt-0.5">{new Date(n.time).toLocaleDateString()}</span>
            </div>
          </div>
        )) : (
          <div className="text-center py-4 text-[#64748b] text-xs">No news available</div>
        )}
      </div>
    </div>
  );
}