"use client";
import { useState, useEffect, useMemo } from "react";
import { usePoll } from "@/lib/useLive";
import MobileLayout from "@/components/mobile/MobileLayout";
import MobileStatCard from "@/components/mobile/MobileStatCard";
import MobileStockCard from "@/components/mobile/MobileStockCard";
import { npr, compact } from "@/lib/format";
import Link from "next/link";
import FloorsheetLiveToday from "@/components/floorsheet/FloorsheetLiveToday";
import { BrokerStockDetail } from "../../broker-analysis/BrokerStockDetail";
import ZeroSumFloorsheet from "@/components/broker/ZeroSumFloorsheet";
import BrokerAccumulation from "@/components/broker/BrokerAccumulation";

type BrokerOption = { broker: string; name: string };
type BrokerWiseResp = {
  brokerCode: string;
  brokerName: string;
  daysAvailable: number;
  history: Array<{ tradeDate: string; purchaseAmt: number; sellAmt: number; netAmt: number; totalAmt: number }>;
  totals: { buyAmount: number; sellAmount: number; netAmount: number; turnover: number };
};

export default function MobileBrokerAnalysis() {
  const [tab, setTab] = useState<"stock" | "broker" | "accumulation" | "floorsheet-live" | "zero-sum" | "favorite">("stock");
  const [brokers, setBrokers] = useState<BrokerOption[]>([]);
  const [selected, setSelected] = useState<BrokerOption | null>(null);
  const [data, setData] = useState<BrokerWiseResp | null>(null);
  const [loading, setLoading] = useState(false);
  const [range, setRange] = useState<"1D" | "3D" | "1W" | "1M" | "3M">("1D");

  const live = usePoll<{ data: any[]; count: number }>("/api/live", 30_000);

  // Load brokers
  useEffect(() => {
    fetch("/api/merolagani-broker")
      .then((r) => r.json())
      .then((d) => {
        if (d.brokers) {
          const list = d.brokers.map((b: { broker: string; name: string }) => ({ broker: b.broker, name: b.name }));
          list.sort((a: { broker: string; name: string }, b: { broker: string; name: string }) => {
            const aNum = parseInt(a.broker, 10);
            const bNum = parseInt(b.broker, 10);
            if (!isNaN(aNum) && !isNaN(bNum)) return aNum - bNum;
            if (!isNaN(aNum)) return -1;
            if (!isNaN(bNum)) return 1;
            return a.name.localeCompare(b.name);
          });
          setBrokers(list);
        }
      })
      .catch(() => {});
  }, []);

  // Fetch broker data
  useEffect(() => {
    if (!selected) { setData(null); return; }
    const fetchData = () => {
      fetch(`/api/broker-wise/${selected.broker}?range=${range}`)
        .then((r) => r.json())
        .then((d) => { setData(d); setLoading(false); })
        .catch(() => setLoading(false));
    };
    setLoading(true);
    fetchData();
    // Broker data is a daily snapshot; refetch only on selection/range change.
    return undefined;
  }, [selected, range]);

  return (
    <MobileLayout>
      <div className="mb-3">
        <h1 className="text-xs font-bold uppercase tracking-wider text-muted">ब्रोकर विश्लेषण</h1>

        {/* Tabs */}
        <div className="flex gap-1 mb-3 overflow-x-auto">
          {[
            { key: "stock", label: "शेयर" },
            { key: "broker", label: "ब्रोकर" },
            { key: "accumulation", label: "Accumulation" },
            { key: "floorsheet-live", label: "Floorsheet Live Today" },
            { key: "zero-sum", label: "Zero-Sum" },
            { key: "favorite", label: "मिते" },
          ].map((t) => (
            <button
              key={t.key}
              onClick={() => setTab(t.key as any)}
              className={`rounded-md px-3 py-1 text-[9px] font-semibold transition whitespace-nowrap ${
                tab === t.key ? "bg-primary text-text-inverse" : "text-muted hover:text-foreground bg-surface-2"
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {/* Time Range */}
        {tab === "broker" && (
          <div className="flex gap-1 mb-3 overflow-x-auto">
            {(["1D", "3D", "1W", "1M", "3M"] as const).map((r) => (
              <button
                key={r}
                onClick={() => setRange(r)}
                className={`rounded-md px-2.5 py-0.5 text-[8px] font-semibold transition whitespace-nowrap ${
                  range === r ? "bg-primary text-text-inverse" : "text-muted hover:text-foreground bg-surface-2"
                }`}
              >
                {r}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Stock Tab */}
      {tab === "stock" && (
        <div className="space-y-2">
          <div className="flex items-center justify-between mb-2">
            <span className="text-[9px] font-bold text-muted">शीर्ष शेयरहरू (कारोबार अनुसार)</span>
            <Link href="/m/market" className="text-[9px] text-primary hover:underline">हेर्नुहोस् →</Link>
          </div>
          {(live.data?.data ?? [])
            .sort((a, b) => b.totalTradeValue - a.totalTradeValue)
            .slice(0, 8)
            .map((s) => (
              <MobileStockCard
                key={s.symbol}
                symbol={s.symbol}
                ltp={s.lastTradedPrice ?? 0}
                change={s.percentageChange ?? 0}
                volume={s.totalTradeQuantity ?? 0}
              />
            ))}
        </div>
      )}

      {/* Broker Tab */}
      {tab === "broker" && (
        <div className="space-y-2">
          {/* Broker Selector */}
          <div className="mb-2">
            <label className="mb-1 flex items-center gap-1 text-[9px] font-semibold uppercase tracking-wider text-muted">
              ब्रोकर चयन गर्नुहोस्
            </label>
            <div className="relative">
              <input
                type="text"
                value={selected ? `${selected.broker} · ${selected.name}` : ""}
                onFocus={() => {}}
                onBlur={() => {}}
                placeholder="ब्रोकर कोड वा नामद्वारा खोज्नुहोस्..."
                readOnly
                onClick={() => {}}
                className="w-full h-9 rounded-lg border border-border bg-background px-3 text-xs outline-none focus:border-primary cursor-pointer"
              />
              <div className="absolute left-0 right-0 top-full z-10 mt-1 max-h-64 overflow-y-auto rounded-lg border border-border bg-surface shadow-xl">
                {brokers
                  .filter((b) =>
                    b.broker.includes(selected ? "" : "") ||
                    b.name.toLowerCase().includes("")
                  )
                  .slice(0, 20)
                  .map((b) => (
                    <div
                      key={b.broker}
                      className={`flex items-center gap-2 px-3 py-2 text-xs transition cursor-pointer ${
                        selected?.broker === b.broker ? "bg-primary/10 font-semibold" : ""
                      }`}
                      onClick={() => { setSelected(b); localStorage.setItem("axion_selectedBroker", JSON.stringify(b)); }}
                    >
                      <span className="rounded bg-surface-hover px-1.5 py-0.5 text-[9px] font-bold text-muted">{b.broker}</span>
                      <span className="flex-1 text-foreground">{b.name}</span>
                    </div>
                  ))}
              </div>
            </div>
          </div>

          {selected && loading && (
            <div className="py-6 text-center">
              <div className="h-5 w-5 animate-spin rounded-full border-2 border-border border-t-primary mx-auto" />
            </div>
          )}

          {selected && !loading && data && (
            <div className="rounded-xl border border-border bg-surface p-3 shadow-sm">
              <div className="mb-2">
                <span className="text-xs font-bold text-foreground">{data.brokerName}</span>
                <span className="ml-1 text-[9px] text-muted">#{data.brokerCode} · {data.daysAvailable} दिन</span>
              </div>
              <div className="grid grid-cols-2 gap-2 mb-2 w-full min-w-0">
                <MobileStatCard label="खरिद" value={compact(data.totals.buyAmount)} tone="up" />
                <MobileStatCard label="बिक्री" value={compact(data.totals.sellAmount)} tone="down" />
                <MobileStatCard label="नेट" value={data.totals.netAmount >= 0 ? `+${compact(data.totals.netAmount)}` : compact(data.totals.netAmount)} tone={data.totals.netAmount >= 0 ? "up" : "down"} />
                <MobileStatCard label="कुल कारोबार" value={compact(data.totals.turnover)} tone="neutral" />
              </div>
              <div className="mb-2">
                <BrokerStockDetail brokerCode={data.brokerCode} brokerName={data.brokerName} range={range} />
              </div>
              <div className="h-20 overflow-x-auto whitespace-nowrap border-t border-border pt-2">
                {data.history.map((h, i) => (
                  <div key={i} className="inline-block w-12 text-center">
                    <div className="text-[9px] font-bold text-foreground">{h.tradeDate.slice(5)}</div>
                    <div className="text-[8px] text-up">{npr(h.purchaseAmt / 1e7, 1)} Cr</div>
                    <div className="text-[8px] text-down">{npr(h.sellAmt / 1e7, 1)} Cr</div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Floorsheet Live Today Tab */}
      {tab === "floorsheet-live" && <FloorsheetLiveToday compact />}

      {tab === "accumulation" && <BrokerAccumulation compact />}

      {tab === "zero-sum" && <ZeroSumFloorsheet compact />}

      {/* Favorite Tab */}
      {tab === "favorite" && (
        <div className="py-6 text-center">
          <div className="text-3xl mb-2">⭐</div>
          <p className="text-sm text-muted">ब्रोकर ट्याबमा ताराको चिन्ह थिचेर मिते थप्नुहोस्</p>
        </div>
      )}
    </MobileLayout>
  );
}