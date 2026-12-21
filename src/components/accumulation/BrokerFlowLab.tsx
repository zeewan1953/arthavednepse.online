"use client";
import { useMemo, useState } from "react";
import Link from "next/link";
import type { BrokerDetail, BrokerLab } from "@/lib/accumulation/brokerLab";

const nf = (n: number | null | undefined, dp = 0) =>
  n == null || !Number.isFinite(n)
    ? "—"
    : n.toLocaleString("en-IN", { maximumFractionDigits: dp, minimumFractionDigits: dp });
const sign = (n: number) => (n > 0 ? "+" : "") + nf(n);
const pctF = (n: number | null | undefined) => (n == null ? "—" : `${n}%`);

const GREEN = "#00b33c";
const GREEN_SOFT = "#86efac";
const RED = "#e60000";
const RED_SOFT = "#fca5a5";
const BLUE = "#2563eb";
const BLUE_SOFT = "#93c5fd";
const ORANGE = "#f97316";
const ORANGE_SOFT = "#fdba74";
const GREY = "#94a3b8";

const LABEL_NE: Record<string, string> = {
  PERSISTENT_ACCUMULATOR: "निरन्तर संकलनकर्ता",
  PERSISTENT_DISTRIBUTOR: "निरन्तर वितरक",
  REPEATED_BUYER: "दोहोर्याएर खरिद",
  REPEATED_SELLER: "दोहोर्याएर बिक्री",
  ONE_DAY_BUYER: "एक-दिने ठूलो खरिद",
  ONE_DAY_SELLER: "एक-दिने ठूलो बिक्री",
  NEW_BUYER: "नयाँ खरिदकर्ता",
  NEW_SELLER: "नयाँ बिक्रेता",
  REVERSAL_TO_BUY: "बिक्रीबाट खरिदमा फर्किएको",
  REVERSAL_TO_SELL: "खरिदबाट बिक्रीमा फर्किएको",
  WEAKENING_BUYER: "कमजोर हुँदै गरेको खरिदकर्ता",
  WEAKENING_SELLER: "कमजोर हुँदै गरेको बिक्रेता",
  MIXED: "मिश्रित",
};

type BarDatum = { label: string; value: number; color: string; tip: string; sub?: string };

function HBarChart({
  title,
  desc,
  items,
  format = (v: number) => nf(v),
  emptyText = "यो अवधिमा डाटा उपलब्ध छैन।",
}: {
  title: string;
  desc?: string;
  items: BarDatum[];
  format?: (v: number) => string;
  emptyText?: string;
}) {
  const [hover, setHover] = useState<number | null>(null);
  const max = Math.max(Math.abs(items.reduce((m, x) => (Math.abs(x.value) > Math.abs(m) ? x.value : m), 0)), 1);
  return (
    <div className="rounded-xl border border-border bg-surface p-3">
      <h3 className="text-[12px] font-bold text-foreground">{title}</h3>
      {desc && <p className="mt-0.5 text-[10px] text-muted">{desc}</p>}
      {items.length === 0 ? (
        <p className="py-4 text-center text-[11px] text-muted">{emptyText}</p>
      ) : (
        <div className="mt-2 space-y-1">
          {items.map((it, i) => {
            const w = Math.min(100, (Math.abs(it.value) / max) * 100);
            const active = hover === i;
            return (
              <div
                key={`${it.label}-${i}`}
                className="group relative flex items-center gap-2 text-[10px]"
                onMouseEnter={() => setHover(i)}
                onMouseLeave={() => setHover(null)}
                title={it.tip}
              >
                <span className="w-16 shrink-0 truncate font-semibold text-foreground sm:w-20" title={it.label}>
                  {it.label}
                </span>
                <div className="relative h-4 flex-1 overflow-hidden rounded bg-surface-2">
                  <div
                    className="h-full rounded transition-all"
                    style={{ width: `${Math.max(2, w)}%`, background: it.color, opacity: hover === null || active ? 1 : 0.55 }}
                  />
                  {active && (
                    <span className="absolute left-2 top-0 flex h-4 items-center whitespace-nowrap rounded px-1 text-[9px] font-bold text-white drop-shadow">
                      {it.tip}
                    </span>
                  )}
                </div>
                <span className="w-20 shrink-0 text-right tabular-nums font-semibold text-foreground">
                  {format(it.value)}
                </span>
              </div>
            );
          })}
        </div>
      )}
      {hover != null && items[hover]?.sub && (
        <p className="mt-2 rounded bg-surface-2 px-2 py-1 text-[10px] text-foreground">{items[hover].sub}</p>
      )}
    </div>
  );
}

function BrokerRowsTable({
  title,
  methodology,
  range,
  rows,
  sym,
  period,
  valueLabel,
  valueOf,
}: {
  title: string;
  methodology: string;
  range: string;
  rows: BrokerDetail[];
  sym: string;
  period: string;
  valueLabel: string;
  valueOf: (b: BrokerDetail) => number;
}) {
  return (
    <div className="rounded-xl border border-border bg-surface p-3">
      <h3 className="text-[12px] font-bold text-foreground">{title}</h3>
      <p className="mt-0.5 text-[10px] text-muted">अवधि: {range} · रैंकिंग: {methodology}</p>
      <div className="mt-2 overflow-x-auto">
        <table className="w-full min-w-[680px] border-collapse text-[10px]">
          <thead>
            <tr className="text-left text-muted">
              <th className="py-1 pr-2">#</th>
              <th className="py-1 pr-2">ब्रोकर</th>
              <th className="py-1 pr-2 text-right">Buy qty</th>
              <th className="py-1 pr-2 text-right">Sell qty</th>
              <th className="py-1 pr-2 text-right">Net qty</th>
              <th className="py-1 pr-2 text-right">{valueLabel}</th>
              <th className="py-1 pr-2 text-right">Buy sessions</th>
              <th className="py-1 pr-2 text-right">Sell sessions</th>
              <th className="py-1 text-right">Streak</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((b, i) => (
              <tr key={b.brokerId} className="border-t border-border/40">
                <td className="py-1 pr-2 text-muted">{i + 1}</td>
                <td className="py-1 pr-2">
                  <Link
                    href={`/accumulation/${encodeURIComponent(sym)}/broker/${encodeURIComponent(b.brokerId)}?period=${period}`}
                    className="font-bold text-foreground hover:underline"
                  >
                    ब्रोकर {b.brokerId}
                  </Link>
                </td>
                <td className="py-1 pr-2 text-right tabular-nums">{nf(b.buyQty)}</td>
                <td className="py-1 pr-2 text-right tabular-nums">{nf(b.sellQty)}</td>
                <td className="py-1 pr-2 text-right tabular-nums font-semibold" style={{ color: b.netQty >= 0 ? GREEN : RED }}>
                  {sign(b.netQty)}
                </td>
                <td className="py-1 pr-2 text-right tabular-nums font-semibold">{nf(valueOf(b))}</td>
                <td className="py-1 pr-2 text-right tabular-nums">{b.netBuySessions}/{b.activeSessions}</td>
                <td className="py-1 pr-2 text-right tabular-nums">{b.netSellSessions}/{b.activeSessions}</td>
                <td className="py-1 text-right tabular-nums">{Math.max(b.consecutiveNetBuy, b.consecutiveNetSell)}</td>
              </tr>
            ))}
            {rows.length === 0 && (
              <tr>
                <td colSpan={9} className="py-3 text-center text-muted">यो तालिकाका लागि डाटा उपलब्ध छैन।</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export default function BrokerFlowLab({ lab, period }: { lab: BrokerLab; period: string }) {
  const [topN, setTopN] = useState<"5" | "10" | "all">("10");
  const [windowKey, setWindowKey] = useState<"5" | "15" | "30" | "60">("15");

  const B = lab.brokers;
  const limit = topN === "all" ? B.length : Number(topN);
  const range = `${lab.period.fromDate ?? "—"} → ${lab.period.toDate ?? "—"} (${lab.period.sessions} session)`;

  const topNetBuys = useMemo(
    () => [...B].filter((b) => b.netQty > 0).sort((a, b) => b.netQty - a.netQty).slice(0, limit),
    [B, limit],
  );
  const topNetSells = useMemo(
    () => [...B].filter((b) => b.netQty < 0).sort((a, b) => a.netQty - b.netQty).slice(0, limit),
    [B, limit],
  );
  const grossPairs = useMemo(
    () =>
      [...B]
        .sort((a, b) => b.buyQty + b.sellQty - (a.buyQty + a.sellQty))
        .slice(0, limit),
    [B, limit],
  );
  const netAbs = useMemo(
    () => [...B].sort((a, b) => Math.abs(b.netQty) - Math.abs(a.netQty)).slice(0, limit),
    [B, limit],
  );
  const persBuy = useMemo(
    () => [...B].filter((b) => b.netBuySessions > 0).sort((a, b) => b.netBuySessions - a.netBuySessions || b.netQty - a.netQty).slice(0, limit),
    [B, limit],
  );
  const persSell = useMemo(
    () => [...B].filter((b) => b.netSellSessions > 0).sort((a, b) => b.netSellSessions - a.netSellSessions || a.netQty - b.netQty).slice(0, limit),
    [B, limit],
  );
  const maxPair = Math.max(1, ...grossPairs.map((b) => Math.max(b.buyQty, b.sellQty)));
  const maxDayCount = Math.max(1, ...lab.daily.map((d) => Math.max(d.netBuyers, d.netSellers)));
  const maxDayVol = Math.max(1, ...lab.daily.map((d) => Math.max(d.grossBuyQty, d.grossSellQty, d.stockVolume ?? 0)));
  const win = lab.persistencePeriods[windowKey];
  const ws = lab.score;
  const dirColor = lab.direction === "ACCUMULATION" ? GREEN : RED;

  return (
    <div className="mt-3 space-y-3">
      {/* 1-2. Classification, score, confidence */}
      <section className="rounded-xl border border-border bg-surface p-3">
        <div className="flex flex-wrap items-center gap-2">
          <span className="rounded px-2 py-1 text-[11px] font-bold text-white" style={{ background: dirColor }}>
            {lab.direction === "ACCUMULATION" ? "ACCUMULATION (संकलन)" : "DISTRIBUTION (वितरण)"}
          </span>
          <span className="text-[12px] font-bold text-foreground">ब्रोकर-फर्स्ट स्कोर {ws.total}/100 · {ws.scoreBand}</span>
          <span className="text-[11px] text-muted">विश्वास (confidence) {ws.confidence}% · स्थिति {ws.status}</span>
          {ws.earlySignal !== "NONE" && (
            <span className="rounded px-2 py-0.5 text-[10px] font-bold" style={{ background: "#fef3c7", color: "#92400e" }}>
              {ws.earlySignal === "EARLY_ACCUMULATION" ? "EARLY ACCUMULATION (शुरुवाती संकेत)" : "EARLY DISTRIBUTION (शुरुवाती संकेत)"}
            </span>
          )}
        </div>
        <p className="mt-1 text-[10px] text-muted">
          ब्रोकर-सम्बन्धी factor ७५% (net position 25, participation 15, persistence 15, concentration 10, volume relation 10), price structure 10, technical 5, data quality 10। तौलहरू BACKTEST PENDING हुन्।
        </p>
        {ws.earlyReasons.length > 0 && (
          <ul className="mt-1 list-inside list-disc text-[10px] text-foreground">
            {ws.earlyReasons.map((r, i) => <li key={i}>{r}</li>)}
          </ul>
        )}
        <div className="mt-2 grid grid-cols-2 gap-1 sm:grid-cols-4">
          {Object.entries(ws.parts).map(([k, v]) => (
            <div key={k} className="rounded border border-border/60 px-2 py-1 text-[10px]">
              <span className="text-muted">{scoreLabel(k)}</span>
              <span className="ml-1 font-bold text-foreground">{v}/{ws.weights[k]}</span>
            </div>
          ))}
        </div>
      </section>

      {/* 3. Evidence */}
      <section className="rounded-xl border border-border bg-surface p-3">
        <h2 className="text-[13px] font-bold text-foreground">ब्रोकर प्रमाण (Evidence)</h2>
        <p className="mt-0.5 text-[10px] text-muted">सबैभन्दा बलियो स्वतन्त्र प्रमाण पहिले देखाइएको। अवधि: {range}</p>
        {lab.insufficientEvidence && (
          <p className="mt-2 rounded border border-warning/50 bg-warning-bg px-2 py-1 text-[11px] font-bold text-foreground">
            {lab.evidenceMessage ?? "Insufficient Evidence — More Broker Data Required."} (थप ब्रोकर डाटा आवश्यक छ)
          </p>
        )}
        <ol className="mt-2 space-y-2">
          {lab.evidence.map((e, i) => (
            <li key={e.id} className="rounded-lg border border-border/60 p-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-[11px] font-bold text-foreground">{i + 1}. {e.title}</span>
                <span
                  className="rounded px-1.5 py-0.5 text-[9px] font-bold"
                  style={{
                    background: e.direction === "Positive" ? "#dcfce7" : e.direction === "Negative" ? "#fee2e2" : "#f1f5f9",
                    color: e.direction === "Positive" ? "#166534" : e.direction === "Negative" ? "#991b1b" : "#475569",
                  }}
                >
                  {e.direction === "Positive" ? "सकारात्मक" : e.direction === "Negative" ? "नकारात्मक" : "तटस्थ"}
                </span>
              </div>
              <div className="mt-0.5 text-[11px] font-semibold text-foreground">{e.value}</div>
              <div className="text-[10px] text-muted">तुलना: {e.reference}</div>
              <div className="mt-0.5 text-[10px] text-foreground">{e.explanation}</div>
            </li>
          ))}
        </ol>
      </section>

      {/* 4. Controls + colorful broker charts */}
      <section className="rounded-xl border border-border bg-surface p-3">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-[13px] font-bold text-foreground">ब्रोकर चार्टहरू</h2>
          <span className="flex items-center gap-0.5 rounded-full border border-border p-0.5 text-[10px]">
            {(["5", "10", "all"] as const).map((k) => (
              <button
                key={k}
                onClick={() => setTopN(k)}
                className="rounded-full px-2 py-0.5 font-semibold"
                style={topN === k ? { background: "#172033", color: "#fff" } : { color: "var(--muted)" }}
              >
                {k === "all" ? "सबै ब्रोकर" : `Top ${k}`}
              </button>
            ))}
          </span>
          <span className="ml-auto flex flex-wrap items-center gap-2 text-[9px] text-muted">
            <span className="inline-flex items-center gap-1"><i className="inline-block h-2 w-2 rounded-sm" style={{ background: GREEN }} />Net buy</span>
            <span className="inline-flex items-center gap-1"><i className="inline-block h-2 w-2 rounded-sm" style={{ background: RED }} />Net sell</span>
            <span className="inline-flex items-center gap-1"><i className="inline-block h-2 w-2 rounded-sm" style={{ background: BLUE }} />Gross buy</span>
            <span className="inline-flex items-center gap-1"><i className="inline-block h-2 w-2 rounded-sm" style={{ background: ORANGE }} />Gross sell</span>
            <span className="inline-flex items-center gap-1"><i className="inline-block h-2 w-2 rounded-sm" style={{ background: GREY }} />Volume</span>
          </span>
        </div>
        <div className="mt-2 grid gap-2 lg:grid-cols-2">
          <HBarChart
            title="१. Top Net Buyers — ब्रोकर नेट खरिद quantity"
            desc={`${lab.period.fromDate ?? "—"} → ${lab.period.toDate ?? "—"} · बढीबाट घट्दो क्रम`}
            items={topNetBuys.map((b) => ({
              label: `ब्रोकर ${b.brokerId}`,
              value: b.netQty,
              color: GREEN,
              tip: `ब्रोकर ${b.brokerId}: net +${nf(b.netQty)} kitta (buy ${nf(b.buyQty)} / sell ${nf(b.sellQty)})`,
              sub: `${LABEL_NE[b.label] ?? b.label} · ${b.netBuySessions}/${b.activeSessions} session net buy · streak ${b.consecutiveNetBuy}`,
            }))}
            format={(v) => `+${nf(v)}`}
          />
          <HBarChart
            title="२. Top Net Sellers — ब्रोकर नेट बिक्री quantity"
            desc={`${lab.period.fromDate ?? "—"} → ${lab.period.toDate ?? "—"} · बढी नेट बिक्रीबाट घट्दो क्रम`}
            items={topNetSells.map((b) => ({
              label: `ब्रोकर ${b.brokerId}`,
              value: Math.abs(b.netQty),
              color: RED,
              tip: `ब्रोकर ${b.brokerId}: net ${nf(b.netQty)} kitta (buy ${nf(b.buyQty)} / sell ${nf(b.sellQty)})`,
              sub: `${LABEL_NE[b.label] ?? b.label} · ${b.netSellSessions}/${b.activeSessions} session net sell · streak ${b.consecutiveNetSell}`,
            }))}
            format={(v) => `-${nf(v)}`}
          />

          {/* 3. Gross buy vs gross sell */}
          <div className="rounded-xl border border-border bg-surface p-3">
            <h3 className="text-[12px] font-bold text-foreground">३. Gross Buy vs Gross Sell (ब्रोकर अनुसार)</h3>
            <p className="mt-0.5 text-[10px] text-muted">Gross = कुल कारोबार quantity (directional नभएको); तुलना gross buy र gross sell बीच मात्र।</p>
            {grossPairs.length === 0 ? (
              <p className="py-4 text-center text-[11px] text-muted">डाटा उपलब्ध छैन।</p>
            ) : (
              <div className="mt-2 space-y-1.5">
                {grossPairs.map((b) => (
                  <div key={b.brokerId} className="flex items-center gap-2 text-[10px]" title={`ब्रोकर ${b.brokerId}: gross buy ${nf(b.buyQty)} · gross sell ${nf(b.sellQty)}`}>
                    <span className="w-16 shrink-0 truncate font-semibold text-foreground sm:w-20">ब्रोकर {b.brokerId}</span>
                    <div className="flex-1 space-y-0.5">
                      <div className="h-2 rounded bg-surface-2"><div className="h-2 rounded" style={{ width: `${Math.max(2, (b.buyQty / maxPair) * 100)}%`, background: BLUE }} /></div>
                      <div className="h-2 rounded bg-surface-2"><div className="h-2 rounded" style={{ width: `${Math.max(2, (b.sellQty / maxPair) * 100)}%`, background: ORANGE }} /></div>
                    </div>
                    <span className="w-24 shrink-0 text-right tabular-nums text-muted">B {nf(b.buyQty)} · S {nf(b.sellQty)}</span>
                  </div>
                ))}
              </div>
            )}
          </div>

          <HBarChart
            title="४. Broker Net Quantity — धनात्मक र ऋणात्मक"
            desc="नेट quantity को निरपेक्ष मान अनुसार; हरियो = net buy, रातो = net sell"
            items={netAbs.map((b) => ({
              label: `ब्रोकर ${b.brokerId}`,
              value: Math.abs(b.netQty),
              color: b.netQty >= 0 ? GREEN : RED,
              tip: `ब्रोकर ${b.brokerId}: net ${sign(b.netQty)} kitta`,
            }))}
            format={(v) => nf(v)}
          />

          {/* 5. Daily participation */}
          <div className="rounded-xl border border-border bg-surface p-3">
            <h3 className="text-[12px] font-bold text-foreground">५. दैनिक Broker Participation — नेट खरिद vs नेट बिक्री ब्रोकर संख्या</h3>
            <p className="mt-0.5 text-[10px] text-muted">हरियो = net buyer brokers, रातो = net seller brokers</p>
            {lab.daily.length === 0 ? (
              <p className="py-4 text-center text-[11px] text-muted">डाटा उपलब्ध छैन।</p>
            ) : (
              <div className="mt-2 space-y-1">
                {lab.daily.map((d) => (
                  <div key={d.date} className="flex items-center gap-2 text-[10px]" title={`${d.date}: net buyers ${d.netBuyers}, net sellers ${d.netSellers}, active ${d.activeBrokers}`}>
                    <span className="w-20 shrink-0 tabular-nums text-muted">{d.date.slice(5)}</span>
                    <div className="flex h-3 flex-1 overflow-hidden rounded bg-surface-2">
                      <div style={{ width: `${(d.netBuyers / (d.netBuyers + d.netSellers || 1)) * 100}%`, background: GREEN }} />
                      <div style={{ width: `${(d.netSellers / (d.netBuyers + d.netSellers || 1)) * 100}%`, background: RED }} />
                    </div>
                    <span className="w-20 shrink-0 text-right tabular-nums text-foreground">{d.netBuyers} / {d.netSellers}</span>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* 6. Accumulation persistence */}
          <HBarChart
            title="६. Broker Accumulation Persistence — दोहोरिएको नेट खरिद"
            desc="x-अक्ष = net-buy गरेको session संख्या (कुल सक्रिय session सँग तुलना)"
            items={persBuy.map((b) => ({
              label: `ब्रोकर ${b.brokerId}`,
              value: b.netBuySessions,
              color: b.consecutiveNetBuy >= 2 ? GREEN : GREEN_SOFT,
              tip: `ब्रोकर ${b.brokerId}: ${b.netBuySessions}/${b.activeSessions} session net buy, streak ${b.consecutiveNetBuy}, net ${sign(b.netQty)}`,
              sub: `${LABEL_NE[b.label] ?? b.label} · net ${sign(b.netQty)} kitta · पहिलो ${b.firstActiveDate ?? "—"}, अन्तिम ${b.lastActiveDate ?? "—"}`,
            }))}
            format={(v) => `${v} session`}
          />
          <HBarChart
            title="७. Broker Distribution Persistence — दोहोरिएको नेट बिक्री"
            desc="x-अक्ष = net-sell गरेको session संख्या (कुल सक्रिय session सँग तुलना)"
            items={persSell.map((b) => ({
              label: `ब्रोकर ${b.brokerId}`,
              value: b.netSellSessions,
              color: b.consecutiveNetSell >= 2 ? RED : RED_SOFT,
              tip: `ब्रोकर ${b.brokerId}: ${b.netSellSessions}/${b.activeSessions} session net sell, streak ${b.consecutiveNetSell}, net ${sign(b.netQty)}`,
              sub: `${LABEL_NE[b.label] ?? b.label} · net ${sign(b.netQty)} kitta · पहिलो ${b.firstActiveDate ?? "—"}, अन्तिम ${b.lastActiveDate ?? "—"}`,
            }))}
            format={(v) => `${v} session`}
          />

          {/* 8. Broker quantity vs total stock volume (daily) */}
          <div className="rounded-xl border border-border bg-surface p-3 lg:col-span-2">
            <h3 className="text-[12px] font-bold text-foreground">८. Broker Quantity vs Total Stock Volume (दैनिक)</h3>
            <p className="mt-0.5 text-[10px] text-muted">
              नीलो = broker gross buy, सुन्तला = broker gross sell, खैरो = stock volume। Gross buy/sell floorsheet quantity हुन्; तुलना volume सँग मात्र गरिएको छ।
            </p>
            {!lab.volumeRelation.totalStockVolume && (
              <p className="mt-1 rounded border border-warning/40 bg-warning-bg px-2 py-1 text-[10px] text-foreground">
                Volume उपलब्ध छैन — volume तुलना chart र percentages null राखिएका छन्। {lab.volumeRelation.mismatchNote}
              </p>
            )}
            {lab.daily.length === 0 ? (
              <p className="py-4 text-center text-[11px] text-muted">डाटा उपलब्ध छैन।</p>
            ) : (
              <div className="mt-2 space-y-1.5">
                {lab.daily.map((d) => (
                  <div key={d.date} className="flex items-center gap-2 text-[10px]" title={`${d.date}: stock volume ${nf(d.stockVolume)} · broker gross buy ${nf(d.grossBuyQty)} · gross sell ${nf(d.grossSellQty)}`}>
                    <span className="w-20 shrink-0 tabular-nums text-muted">{d.date.slice(5)}</span>
                    <div className="flex h-4 flex-1 items-end gap-0.5">
                      <div className="rounded-t bg-[#cbd5e1]" style={{ height: `${Math.max(4, ((d.stockVolume ?? 0) / maxDayVol) * 100)}%`, flex: 1 }} />
                      <div className="rounded-t" style={{ height: `${Math.max(4, (d.grossBuyQty / maxDayVol) * 100)}%`, flex: 1, background: BLUE }} />
                      <div className="rounded-t" style={{ height: `${Math.max(4, (d.grossSellQty / maxDayVol) * 100)}%`, flex: 1, background: ORANGE }} />
                    </div>
                    <span className="w-28 shrink-0 text-right tabular-nums text-muted">
                      V {nf(d.stockVolume)} · {pctF(d.brokerActivityPctOfVolume)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Daily net position trend */}
          <div className="rounded-xl border border-border bg-surface p-3 lg:col-span-2">
            <h3 className="text-[12px] font-bold text-foreground">दैनिक Net Position Trend र Concentration</h3>
            <p className="mt-0.5 text-[10px] text-muted">
              Stock-level net quantity floorsheet identity ले लगभग शून्य हुन्छ (हरेक खरिदको बिक्रेता हुन्छ)। त्यसैले दिशा ब्रोकर संख्या सन्तुलन र नेट broker quantity बाट लिइन्छ।
            </p>
            <div className="mt-2 grid grid-cols-2 gap-1 text-[10px] sm:grid-cols-4">
              <Stat label="सक्रिय ब्रोकर" value={`${lab.totals.activeBrokers}`} />
              <Stat label="नेट खरिद ब्रोकर" value={`${lab.totals.netBuyers}`} color={GREEN} />
              <Stat label="नेट बिक्री ब्रोकर" value={`${lab.totals.netSellers}`} color={RED} />
              <Stat label="Top-2 gross buy share" value={pctF(lab.rankings.topGrossBuyers.length ? lab.rankings.topGrossBuyers.slice(0, 2).reduce((s, b) => s + b.buyQty, 0) / Math.max(1, lab.totals.grossBuyQty) * 100 : null)} />
            </div>
          </div>
        </div>
      </section>

      {/* 4-7. Detailed tables */}
      <BrokerRowsTable
        title="Top Net Buyers — नेट खरिदको quantity अनुसार"
        methodology="positive Net Quantity (घट्दो क्रम)"
        range={range}
        rows={lab.rankings.topNetBuyers}
        sym={lab.symbol}
        period={period}
        valueLabel="Buy % of mkt"
        valueOf={(b) => b.pctOfMarketBuyQty ?? 0}
      />
      <BrokerRowsTable
        title="Top Net Sellers — नेट बिक्रीको quantity अनुसार"
        methodology="negative Net Quantity (सबैभन्दा ऋणात्मक पहिले)"
        range={range}
        rows={lab.rankings.topNetSellers}
        sym={lab.symbol}
        period={period}
        valueLabel="Sell % of mkt"
        valueOf={(b) => b.pctOfMarketSellQty ?? 0}
      />
      <BrokerRowsTable
        title="Persistent Accumulator Brokers — निरन्तर संकलनकर्ता"
        methodology="२+ session नेट खरिद, net quantity धनात्मक (one-day spike समावेश छैन)"
        range={range}
        rows={lab.rankings.persistentAccumulators}
        sym={lab.symbol}
        period={period}
        valueLabel="Avg net/session"
        valueOf={(b) => b.avgNetPerActive}
      />
      <BrokerRowsTable
        title="Persistent Distributor Brokers — निरन्तर वितरक"
        methodology="२+ session नेट बिक्री, net quantity ऋणात्मक (one-day spike समावेश छैन)"
        range={range}
        rows={lab.rankings.persistentDistributors}
        sym={lab.symbol}
        period={period}
        valueLabel="Avg net/session"
        valueOf={(b) => b.avgNetPerActive}
      />

      {/* Tables C-G */}
      <BrokerRowsTable
        title="Top Gross Buyers — gross buy quantity अनुसार"
        methodology="Gross Buy Quantity (घट्दो क्रम)"
        range={range}
        rows={lab.rankings.topGrossBuyers}
        sym={lab.symbol}
        period={period}
        valueLabel="Volume share %"
        valueOf={(b) => b.shareOfStockVolumePct ?? 0}
      />
      <BrokerRowsTable
        title="Top Gross Sellers — gross sell quantity अनुसार"
        methodology="Gross Sell Quantity (घट्दो क्रम)"
        range={range}
        rows={lab.rankings.topGrossSellers}
        sym={lab.symbol}
        period={period}
        valueLabel="Volume share %"
        valueOf={(b) => b.shareOfStockVolumePct ?? 0}
      />
      <BrokerRowsTable
        title="Largest Change in Broker Position — अघिल्लो अवधिको तुलनामा"
        methodology="|net quantity change| अघिल्लो समान अवधिको तुलनामा (घट्दो क्रम)"
        range={`${range} vs अघिल्लो ${lab.period.sessions} session`}
        rows={lab.rankings.largestPositionChange}
        sym={lab.symbol}
        period={period}
        valueLabel="Change"
        valueOf={(b) => b.changeNetQty ?? 0}
      />

      {/* 8-9. Broker quantity vs volume relationship details */}
      <section className="rounded-xl border border-border bg-surface p-3">
        <h2 className="text-[12px] font-bold text-foreground">ब्रोकर quantity र stock volume सम्बन्ध</h2>
        <p className="mt-0.5 text-[10px] text-muted">{lab.volumeRelation.mismatchNote}</p>
        <div className="mt-2 grid grid-cols-2 gap-1 text-[10px] sm:grid-cols-4">
          <Stat label="कुल stock volume" value={nf(lab.volumeRelation.totalStockVolume)} />
          <Stat label="Broker gross buy qty" value={nf(lab.volumeRelation.brokerGrossBuyQty)} color={BLUE} />
          <Stat label="Broker gross sell qty" value={nf(lab.volumeRelation.brokerGrossSellQty)} color={ORANGE} />
          <Stat label="औसत volume (20 session)" value={nf(lab.volumeRelation.avgDailyVolume20)} />
          <Stat label="Top-1 buy share of volume" value={pctF(lab.volumeRelation.top1BuySharePctOfVolume)} />
          <Stat label="Top-2 buy share of volume" value={pctF(lab.volumeRelation.top2BuySharePctOfVolume)} />
          <Stat label="Top-5 buy share of volume" value={pctF(lab.volumeRelation.top5BuySharePctOfVolume)} />
          <Stat label="Top-1 sell share of volume" value={pctF(lab.volumeRelation.top1SellSharePctOfVolume)} />
          <Stat label="Top-2 sell share of volume" value={pctF(lab.volumeRelation.top2SellSharePctOfVolume)} />
          <Stat label="Top-5 sell share of volume" value={pctF(lab.volumeRelation.top5SellSharePctOfVolume)} />
          <Stat label="Top-1 net buy % of volume" value={pctF(lab.volumeRelation.top1NetBuySharePctOfVolume)} />
          <Stat label="Top-5 net buy % of volume" value={pctF(lab.volumeRelation.top5NetBuySharePctOfVolume)} />
          <Stat label="औसत broker activity / session" value={pctF(lab.volumeRelation.avgBrokerActivityPerSession)} />
          <Stat label="अन्तिम session volume vs 20d avg" value={pctF(lab.volumeRelation.lastSessionActivityVsAvgVolumePct)} />
        </div>
      </section>

      {/* 10. Daily broker participation table */}
      <section className="rounded-xl border border-border bg-surface p-3">
        <h2 className="text-[12px] font-bold text-foreground">दैनिक ब्रोकर सहभागिता</h2>
        <div className="mt-2 overflow-x-auto">
          <table className="w-full min-w-[640px] text-[10px]">
            <thead>
              <tr className="text-left text-muted">
                <th className="py-1">मिति</th><th className="py-1 text-right">Gross buy</th><th className="py-1 text-right">Gross sell</th>
                <th className="py-1 text-right">Net buyers</th><th className="py-1 text-right">Net sellers</th>
                <th className="py-1 text-right">Active</th><th className="py-1 text-right">Stock volume</th>
                <th className="py-1 text-right">Broker activity % of volume</th>
              </tr>
            </thead>
            <tbody>
              {lab.daily.map((d) => (
                <tr key={d.date} className="border-t border-border/40">
                  <td className="py-1">{d.date}</td>
                  <td className="py-1 text-right tabular-nums">{nf(d.grossBuyQty)}</td>
                  <td className="py-1 text-right tabular-nums">{nf(d.grossSellQty)}</td>
                  <td className="py-1 text-right tabular-nums" style={{ color: GREEN }}>{d.netBuyers}</td>
                  <td className="py-1 text-right tabular-nums" style={{ color: RED }}>{d.netSellers}</td>
                  <td className="py-1 text-right tabular-nums">{d.activeBrokers}</td>
                  <td className="py-1 text-right tabular-nums">{nf(d.stockVolume)}</td>
                  <td className="py-1 text-right tabular-nums">{pctF(d.brokerActivityPctOfVolume)}</td>
                </tr>
              ))}
              {lab.daily.length === 0 && <tr><td colSpan={8} className="py-2 text-center text-muted">डाटा उपलब्ध छैन।</td></tr>}
            </tbody>
          </table>
        </div>
      </section>

      {/* 11. Multi-period comparison 5/15/30/60 */}
      <section className="rounded-xl border border-border bg-surface p-3">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-[12px] font-bold text-foreground">बहु-अवधि तुलना (5 / 15 / 30 / 60 session)</h2>
          <div className="ml-auto flex gap-1" role="tablist" aria-label="Persistence window">
            {(["5", "15", "30", "60"] as const).map((k) => (
              <button
                key={k}
                onClick={() => setWindowKey(k)}
                className="rounded-md px-2 py-1 text-[10px] font-semibold"
                style={windowKey === k ? { background: "#172033", color: "#fff" } : { background: "var(--surface-2)", color: "var(--muted)" }}
              >
                {k} session
              </button>
            ))}
          </div>
        </div>
        <div className="mt-2 grid grid-cols-2 gap-1 text-[10px] sm:grid-cols-4 lg:grid-cols-7">
          <Stat label="अवधि" value={`${win?.fromDate ?? "—"} → ${win?.toDate ?? "—"}`} />
          <Stat label="उपलब्ध session" value={`${win?.sessions ?? 0}`} />
          <Stat label="सक्रिय ब्रोकर" value={`${win?.activeBrokers ?? 0}`} />
          <Stat label="निरन्तर संकलनकर्ता" value={`${win?.persistentAccumulators ?? 0}`} color={GREEN} />
          <Stat label="निरन्तर वितरक" value={`${win?.persistentDistributors ?? 0}`} color={RED} />
          <Stat label="नयाँ खरिदकर्ता / reversal to buy" value={`${win?.newBuyers ?? 0} / ${win?.reversalsToBuy ?? 0}`} />
          <Stat label="खरिद→बिक्री reversal / weakening buyers" value={`${win?.reversalsToSell ?? 0} / ${win?.weakeningBuyers ?? 0}`} />
        </div>
        <div className="mt-2 grid gap-2 lg:grid-cols-2">
          <div>
            <h4 className="text-[11px] font-bold text-foreground">{windowKey} session — Top Accumulators</h4>
            {(win?.topAccumulators ?? []).length === 0 ? (
              <p className="text-[10px] text-muted">यो अवधिमा दोहोरिएको नेट खरिद भेटिएन।</p>
            ) : (
              <ul className="mt-1 space-y-0.5 text-[10px]">
                {win.topAccumulators.map((b) => (
                  <li key={b.brokerId}>ब्रोकर {b.brokerId}: net +{nf(b.netQty)} kitta · {b.netBuySessions} session · streak {b.streak}</li>
                ))}
              </ul>
            )}
          </div>
          <div>
            <h4 className="text-[11px] font-bold text-foreground">{windowKey} session — Top Distributors</h4>
            {(win?.topDistributors ?? []).length === 0 ? (
              <p className="text-[10px] text-muted">यो अवधिमा दोहोरिएको नेट बिक्री भेटिएन।</p>
            ) : (
              <ul className="mt-1 space-y-0.5 text-[10px]">
                {win.topDistributors.map((b) => (
                  <li key={b.brokerId}>ब्रोकर {b.brokerId}: net {nf(b.netQty)} kitta · {b.netSellSessions} session · streak {b.streak}</li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </section>

      {/* 12-15. Conflicting evidence, technical, data quality */}
      <section className="grid gap-2 lg:grid-cols-2">
        <div className="rounded-xl border border-border bg-surface p-3">
          <h2 className="text-[12px] font-bold text-foreground">बाझ्ने प्रमाण र जोखिम</h2>
          {lab.conflicting.length === 0 ? (
            <p className="mt-1 text-[10px] text-muted">उल्लेख्य बाझ्ने प्रमाण भेटिएन।</p>
          ) : (
            <ul className="mt-1 space-y-1 text-[10px]">
              {lab.conflicting.map((c, i) => (
                <li key={i} className="rounded border border-border/60 px-2 py-1">
                  <span className="font-bold text-foreground">{c.title}: </span>
                  <span className="text-muted">{c.detail}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
        <div className="rounded-xl border border-border bg-surface p-3">
          <h2 className="text-[12px] font-bold text-foreground">डाटा गुणस्तर र Backtest स्थिति</h2>
          <div className="mt-1 grid grid-cols-2 gap-1 text-[10px]">
            <Stat label="उपलब्ध session" value={`${lab.quality.sessionsAvailable} (60-window: ${lab.quality.sessions60})`} />
            <Stat label="Volume डाटा" value={lab.quality.volumeAvailable ? "उपलब्ध" : "उपलब्ध छैन"} />
            <Stat label="Stale डाटा" value={lab.quality.stale ? "हो — पुरानो verified नतिजा राखिएको" : "होइन"} />
            <Stat label="Backtest" value={lab.quality.backtestStatus} />
          </div>
          {lab.quality.notes.length > 0 && (
            <ul className="mt-1 list-inside list-disc text-[10px] text-muted">
              {lab.quality.notes.map((n, i) => <li key={i}>{n}</li>)}
            </ul>
          )}
        </div>
      </section>
    </div>
  );
}

function Stat({ label, value, color }: { label: string; value: string; color?: string }) {
  return (
    <div className="rounded border border-border/60 px-2 py-1">
      <div className="text-[9px] text-muted">{label}</div>
      <div className="text-[11px] font-bold tabular-nums text-foreground" style={color ? { color } : undefined}>{value}</div>
    </div>
  );
}

function scoreLabel(k: string): string {
  const map: Record<string, string> = {
    netPosition: "Net position",
    participation: "Participation",
    persistence: "Persistence",
    concentration: "Concentration",
    volumeRelation: "Volume relation",
    priceStructure: "Price structure",
    technical: "Technical",
    dataQuality: "Data quality",
  };
  return map[k] ?? k;
}
