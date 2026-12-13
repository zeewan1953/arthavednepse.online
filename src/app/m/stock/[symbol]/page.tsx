"use client";
import React, { use, useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import MobileLayout from "@/components/mobile/MobileLayout";
import MobileStatCard from "@/components/mobile/MobileStatCard";
import { npr, num, compact, pct, changeClass } from "@/lib/format";
import { generateSignal, type Candle, type Signal } from "@/lib/signals";
import { breakout, type Breakout } from "@/tactical-analysis/calculation/breakout";
import { generateNepaliAnalysis } from "@/lib/nepaliAnalysis";

export default function MobileStockPage({
  params,
}: {
  params: Promise<{ symbol: string }>;
}) {
  const { symbol } = use(params);
  const sym = decodeURIComponent(symbol).toUpperCase();

  const [data, setData] = useState<any>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [aiText, setAiText] = useState<string | null>(null);
  const [aiVisible, setAiVisible] = useState(false);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    fetch(`/api/security/${encodeURIComponent(sym)}`, { cache: "no-store" })
      .then((r) => r.json().then((j) => ({ ok: r.ok, j })))
      .then(({ ok, j }) => {
        if (!alive) return;
        if (!ok) setError(j?.error ?? "लोड हुन सकेन");
        else setData(j);
      })
      .catch((e) => alive && setError((e as Error).message))
      .finally(() => alive && setLoading(false));
    return () => { alive = false; };
  }, [sym]);

  const daily = data?.details?.securityDailyTradeDto;
  const sorted = useMemo(
    () => [...(data?.history?.content ?? [])].sort((a, b) => a.businessDate.localeCompare(b.businessDate)),
    [data],
  );
  const last = sorted.at(-1);

  // Real candles only — never fabricated. Signal and breakout need 22+
  // real candles; with fewer, those panels stay hidden.
  const candles: Candle[] = useMemo(
    () =>
      sorted
        .filter((c) => Number(c.closePrice) > 0)
        .map((c) => ({
          high: c.highPrice,
          low: c.lowPrice,
          close: c.closePrice,
          volume: c.totalTradedQuantity,
        })),
    [sorted],
  );

  const day = {
    openPrice: daily?.openPrice || last?.openPrice,
    highPrice: daily?.highPrice || last?.highPrice,
    lowPrice: daily?.lowPrice || last?.lowPrice,
    previousClose: daily?.previousClose || last?.previousDayClosePrice,
    totalTradeQuantity: daily?.totalTradeQuantity || last?.totalTradedQuantity,
    totalTrades: daily?.totalTrades || last?.totalTrades,
    fiftyTwoWeekHigh: daily?.fiftyTwoWeekHigh || last?.fiftyTwoWeekHigh,
    fiftyTwoWeekLow: daily?.fiftyTwoWeekLow || last?.fiftyTwoWeekLow,
  };

  const ltp = daily?.lastTradedPrice || last?.lastTradedPrice || last?.closePrice || 0;
  const prevClose = day.previousClose ?? candles.at(-2)?.close ?? 0;
  const change = ltp - prevClose;
  const changePct = prevClose ? (change / prevClose) * 100 : 0;

  const signal: Signal | null = useMemo(
    () => (candles.length >= 22 ? generateSignal(candles, ltp) : null),
    [candles, ltp],
  );
  const brk: Breakout | null = useMemo(
    () => (candles.length >= 22 ? breakout(candles, ltp) : null),
    [candles, ltp],
  );

  const securityName = data?.details?.security?.securityName ?? sym;
  const runAnalysis = useCallback(() => {
    if (!signal) return;
    const text = generateNepaliAnalysis(sym, securityName, ltp, signal, day.fiftyTwoWeekHigh, day.fiftyTwoWeekLow);
    setAiText(text);
    setAiVisible(true);
  }, [sym, securityName, ltp, signal, day.fiftyTwoWeekHigh, day.fiftyTwoWeekLow]);

  if (loading || (!data && !error)) {
    return (
      <MobileLayout>
        <div className="py-12 text-center">
          <div className="text-4xl mb-2">⏳</div>
          <p className="text-sm text-muted">लोड हुँदैछ…</p>
        </div>
      </MobileLayout>
    );
  }

  if (error && !data) {
    return (
      <MobileLayout>
        <div className="py-12 text-center">
          <div className="text-4xl mb-2">🔍</div>
          <p className="text-sm font-semibold text-foreground">{error}</p>
          <Link href="/m/market" className="mt-4 inline-block rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-text-inverse hover:bg-primary-700">
            बजारमा फर्कनुहोस्
          </Link>
        </div>
      </MobileLayout>
    );
  }

  return (
    <MobileLayout>
      {/* Header */}
      <div className="mb-3">
        <Link href="/m/market" className="text-sm text-primary hover:underline">← बजार</Link>
        <div className="flex flex-wrap items-end justify-between gap-3 mt-2">
          <div>
            <h1 className="text-xl font-black text-foreground">{sym}</h1>
            <p className="text-xs text-muted">{data?.details?.security?.securityName ?? ""}</p>
          </div>
          <div className="text-right">
            <div className="text-xl font-extrabold tabular-nums">{npr(ltp)}</div>
            <div className={`text-xs font-semibold tabular-nums ${changeClass(change)}`}>
              {change > 0 ? "+" : ""}{npr(change)} ({pct(changePct)})
            </div>
          </div>
        </div>
      </div>

      {/* Breakout Signal */}
      {brk && (
        <div className="mb-3 rounded-xl border border-border bg-surface p-3 shadow-sm">
          <div className="flex items-center justify-between mb-2">
            <h3 className="text-xs font-bold text-foreground">ब्रेकआउट सिग्नल</h3>
            <span className={`rounded-full px-2 py-0.5 text-[9px] font-bold ${
              brk.signal === "BUY" ? "bg-up text-text-inverse" : brk.signal === "SELL" ? "bg-down text-text-inverse" : "bg-surface-2 text-muted"
            }`}>
              {brk.signal}
            </span>
          </div>
          <div className="grid grid-cols-2 gap-2 text-xs">
            <div>
              <div className="text-[8px] text-muted uppercase">एन्ट्री</div>
              <div className="text-xs font-bold text-foreground">{npr(brk.entry)}</div>
            </div>
            <div>
              <div className="text-[8px] text-muted uppercase">स्टप लस</div>
              <div className="text-xs font-bold text-down">{npr(brk.sl)}</div>
            </div>
            <div>
              <div className="text-[8px] text-muted uppercase">लक्ष्य १</div>
              <div className="text-xs font-bold text-up">{npr(brk.tp1)}</div>
            </div>
            <div>
              <div className="text-[8px] text-muted uppercase">लक्ष्य २</div>
              <div className="text-xs font-bold text-up">{npr(brk.tp2)}</div>
            </div>
          </div>
        </div>
      )}

      {/* Signals */}
      {signal && (
        <div className="mb-3 rounded-xl border border-border bg-surface p-3 shadow-sm">
          <div className="flex items-center justify-between mb-2">
            <h3 className="text-xs font-bold text-foreground">सिग्नल र विश्लेषण</h3>
            <span className={`rounded-full px-2 py-0.5 text-[9px] font-bold ${signal.confidence >= 75 ? "bg-profit-background text-profit-strong border border-profit-border" : signal.confidence >= 58 ? "bg-profit-background text-profit" : signal.confidence >= 42 ? "bg-surface-2 text-warning" : signal.confidence >= 25 ? "bg-loss-background text-loss" : "bg-loss-background text-loss-strong border border-loss-border"}`}>
              {signal.confidence}%
            </span>
          </div>
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-surface-2 mb-2">
            <div className="h-full rounded-full transition-all" style={{ width: `${signal.confidence}%`, background: signal.confidence >= 58 ? "var(--up)" : signal.confidence >= 42 ? "var(--accent)" : "var(--down)" }} />
          </div>
          <div className="grid grid-cols-2 gap-2 text-[9px]">
            <div>
              <div className="text-[8px] text-muted uppercase">आरएसआई</div>
              <div className="text-xs font-bold text-foreground">{signal.rsi !== null ? signal.rsi.toFixed(0) : "—"}</div>
            </div>
            <div>
              <div className="text-[8px] text-muted uppercase">एमएसीडी</div>
              <div className="text-xs font-bold text-foreground">{signal.macd ? (signal.macd.hist >= 0 ? "बुलिश" : "बियरिश") : "—"}</div>
            </div>
            <div>
              <div className="text-[8px] text-muted uppercase">सपोर्ट</div>
              <div className="text-xs font-bold text-foreground">{npr(signal.support)}</div>
            </div>
            <div>
              <div className="text-[8px] text-muted uppercase">रेजिस्टेन्स</div>
              <div className="text-xs font-bold text-foreground">{npr(signal.resistance)}</div>
            </div>
          </div>
          <p className="mt-2 text-[10px] text-muted">{signal.summary}</p>
        </div>
      )}

      {/* AI Analysis */}
      <div className="mb-3 rounded-xl border border-border bg-surface p-3 shadow-sm">
        <div className="flex items-center justify-between mb-2">
          <h3 className="text-xs font-bold text-foreground">नेपालीमा विश्लेषण</h3>
          <button
            onClick={runAnalysis}
            disabled={!signal}
            className="rounded-lg bg-primary px-3 py-1 text-xs font-semibold text-text-inverse transition disabled:opacity-50 hover:bg-primary/80"
          >
            {aiText ? "फेरि गर्नुहोस्" : "विश्लेषण गर्नुहोस्"}
          </button>
        </div>
        {!aiText && !aiVisible && (
          <div className="flex flex-col items-center justify-center gap-2 py-6 text-center text-muted">
            <span className="text-2xl">🏹</span>
            <p className="text-xs">तलको बटन थिच्नुहोस् — विश्लेषण नेपालीमा।</p>
          </div>
        )}
        {aiText && (
          <div className="p-2 text-sm leading-relaxed">
            {aiText.split("\n").map((line, i) => (
              <p key={i} className="mb-1">{line}</p>
            ))}
          </div>
        )}
        <p className="border-t border-border px-3 py-1 text-[9px] text-muted">
          शिक्षाको लागि मात्र — लगानी भन्दा पहिले विशेषज्ञसँग सलाह लिनुहोस्।
        </p>
      </div>

      {/* Day Stats */}
      <div className="grid grid-cols-2 gap-2 mb-3">
        <MobileStatCard
          label="खुल्ने मूल्य"
          value={npr(day.openPrice)}
          tone="neutral"
        />
        <MobileStatCard
          label="उच्चतम"
          value={npr(day.highPrice)}
          tone="up"
        />
        <MobileStatCard
          label="न्यूनतम"
          value={npr(day.lowPrice)}
          tone="down"
        />
        <MobileStatCard
          label="अघिको बन्द"
          value={npr(day.previousClose)}
          tone="neutral"
        />
      </div>

      <div className="mt-3 text-center text-[9px] text-muted">
        डाटा स्रोत: नेपाल स्टक एक्स्चेन्ज / मेरो लगानी
      </div>
    </MobileLayout>
  );
}