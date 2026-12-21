"use client";

import { use, useEffect, useMemo, useState } from "react";
import Link from "next/link";

type Zone = { low: number; high: number };
type Bar = { date: string; open: number; high: number; low: number; close: number; volume: number };
type Rule = { rule: string; name: string; pass: boolean; value: string; threshold: string };
type Pick = {
  symbol: string;
  name: string;
  sector: string | null;
  strategy_version: string;
  status: "experimental" | "verified";
  grade: "A" | "B" | "C";
  buy_zone: Zone;
  do_not_chase: number;
  stop_zone: Zone;
  targets: Array<{ label: string; zone: Zone; reachRatePct: number | null; reachSamples: number | null }>;
  reward_risk: number | null;
  hold_min_days: number;
  hold_target_days: [number, number];
  time_stop_days: number;
  valid_until: string;
  confidence_pct: number | null;
  confidence_note_ne: string;
  reasons_ne: string[];
  risks_ne: string[];
  scenarios: Array<{ kind: string; text_ne: string }>;
  key_levels: Array<{ label_ne: string; price: number | null }>;
  backtest: {
    setupType: string;
    trades: number;
    winRatePct: number | null;
    expectancyPct: number | null;
    profitFactor: number | null;
    maxDrawdownPct: number | null;
    avgHoldDays: number | null;
    hitRateT1Pct: number | null;
    hitRateT2Pct: number | null;
    note_ne: string;
  } | null;
  evidence: { id: string; scanDate: string; rules: Rule[] };
};
type Analysis = {
  symbol: string;
  name: string;
  sector: string | null;
  as_of: string | null;
  quality: { pct: number; ok: boolean; bars: number; note: string };
  pick: Pick | null;
  rules: Rule[];
  abstain_reason_ne: string | null;
  bars: Bar[];
  strategy_version: string;
  /** Prompt 1.10 §A stage evidence (additive). */
  confirm_stage?: {
    stage: "EARLY" | "WATCH" | "CONFIRMED" | "NONE";
    cross: { pass: boolean | null; cross_date: string | null; days_since_cross: number | null; window_days: number; note_ne: string };
    supertrend: { pass: boolean | null; line: number | null; close: number | null; note_ne: string };
    obv: { pass: boolean | null; note_ne: string };
    missing: string[];
    note_ne: string;
  };
  explanation: {
    summary: string;
    reasons: string[];
    risks: string[];
    changeView: string;
    plan: string;
    source: "claude" | "template";
  } | null;
  disclaimer_ne: string;
};

const fmt = (n: number | null | undefined) =>
  n === null || n === undefined || Number.isNaN(n) ? "—" : n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

function ZoneChart({ bars, pick }: { bars: Bar[]; pick: Pick | null }) {
  const data = bars.slice(-90);
  if (data.length < 5) return <div className="rounded-xl border border-border bg-surface p-6 text-center text-xs text-muted">चार्टका लागि पर्याप्त तथ्याङ्क छैन</div>;
  const W = 720;
  const H = 260;
  const padL = 8;
  const padR = 62;
  const padY = 12;
  const zonePrices = pick
    ? [pick.buy_zone.low, pick.buy_zone.high, pick.stop_zone.low, pick.stop_zone.high, pick.targets[0]?.zone.high, pick.targets[1]?.zone.high]
    : [];
  const all = [...data.flatMap((b) => [b.high, b.low]), ...zonePrices].filter((v) => Number.isFinite(v));
  const max = Math.max(...all);
  const min = Math.min(...all);
  const span = max - min || 1;
  const y = (p: number) => padY + ((max - p) / span) * (H - padY * 2);
  const bw = (W - padL - padR) / data.length;

  return (
    <div className="overflow-hidden rounded-xl border border-border bg-surface">
      <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full" role="img" aria-label="मूल्य चार्ट र क्षेत्रहरू">
        {pick && (
          <>
            <rect x={padL} y={y(pick.buy_zone.high)} width={W - padL - padR} height={Math.max(1, y(pick.buy_zone.low) - y(pick.buy_zone.high))} fill="rgba(59,221,154,0.16)" />
            <rect x={padL} y={y(pick.stop_zone.high)} width={W - padL - padR} height={Math.max(1, y(pick.stop_zone.low) - y(pick.stop_zone.high))} fill="rgba(245,101,101,0.18)" />
            {pick.targets.map((t) => (
              <rect
                key={t.label}
                x={padL}
                y={y(t.zone.high)}
                width={W - padL - padR}
                height={Math.max(1, y(t.zone.low) - y(t.zone.high))}
                fill="rgba(212,175,55,0.13)"
              />
            ))}
            {pick.targets.map((t) => (
              <text key={`${t.label}-l`} x={W - padR + 4} y={y(t.zone.low) + 3} fill="#d4af37" fontSize="9" fontWeight="700">
                {t.label} {t.zone.low.toFixed(0)}
              </text>
            ))}
            <text x={W - padR + 4} y={y(pick.buy_zone.high) + 3} fill="#3bdd9a" fontSize="9" fontWeight="700">किन्ने</text>
            <text x={W - padR + 4} y={y(pick.stop_zone.high) + 3} fill="#f56565" fontSize="9" fontWeight="700">स्टप</text>
          </>
        )}
        {data.map((b, i) => {
          const x = padL + i * bw + bw / 2;
          const up = b.close >= b.open;
          const col = up ? "#3bdd9a" : "#f56565";
          return (
            <g key={b.date}>
              <line x1={x} x2={x} y1={y(b.high)} y2={y(b.low)} stroke={col} strokeWidth="1" />
              <rect x={x - bw * 0.32} y={y(Math.max(b.open, b.close))} width={bw * 0.64} height={Math.max(1, Math.abs(y(b.open) - y(b.close)))} fill={col} />
            </g>
          );
        })}
      </svg>
      <div className="flex items-center justify-between px-3 pb-2 text-[9px] text-muted">
        <span>{data[0]?.date}</span>
        <span>{data[data.length - 1]?.date}</span>
      </div>
    </div>
  );
}

export default function LevelTradingSymbolPage({ params }: { params: Promise<{ symbol: string }> }) {
  const { symbol } = use(params);
  const sym = decodeURIComponent(symbol).toUpperCase();
  const [data, setData] = useState<Analysis | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    fetch(`/api/level-trading/${encodeURIComponent(sym)}`, { cache: "no-store" })
      .then((r) => r.json().then((j) => ({ ok: r.ok, j })))
      .then(({ ok, j }) => {
        if (!alive) return;
        if (!ok) setError(j?.error ?? "विश्लेषण हुन सकेन");
        else setData(j as Analysis);
      })
      .catch((e) => alive && setError((e as Error).message))
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, [sym]);

  const rules = useMemo(() => data?.rules ?? [], [data]);
  const pick = data?.pick ?? null;

  if (loading) {
    return <div className="mx-auto max-w-[1100px] px-3 py-10 text-center text-sm text-muted">विश्लेषण हुँदैछ…</div>;
  }
  if (error || !data) {
    return (
      <div className="mx-auto max-w-[1100px] px-3 py-10 text-center">
        <p className="text-sm font-bold text-down">{error ?? "विश्लेषण भेटिएन"}</p>
        <Link href="/level-trading" className="mt-3 inline-block rounded-lg bg-primary px-3 py-1.5 text-xs font-bold text-text-inverse">
          फर्कनुहोस्
        </Link>
      </div>
    );
  }

  return (
    <div className="mx-auto w-full max-w-[1100px] px-3 pb-16 pt-3 sm:px-0">
      <Link href="/level-trading" className="text-[11px] font-semibold text-primary hover:underline">← Level Trading</Link>

      {/* Header */}
      <div className="mt-2 mb-3 flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-1.5">
            <h1 className="text-xl font-black text-foreground sm:text-2xl">{data.symbol}</h1>
            {pick && <span className="rounded-full bg-surface-2 px-1.5 py-0.5 text-[9px] font-bold text-muted">ग्रेड {pick.grade}</span>}
            <span className={`rounded-full px-1.5 py-0.5 text-[9px] font-bold ${pick?.status === "verified" ? "bg-up-bg text-up" : "bg-[#d4af37]/15 text-[#d4af37]"}`}>
              {pick?.status === "verified" ? "प्रमाणित" : "प्रयोगात्मक"}
            </span>
          </div>
          <p className="truncate text-[11px] text-muted">{data.name} · {data.sector ?? "क्षेत्र अज्ञात"} · अन्तिम तथ्याङ्क {data.as_of ?? "—"}</p>
        </div>
        <div className="text-right text-[10px] text-muted">
          <p>तथ्याङ्क {data.quality.pct}% पूर्ण ({data.quality.bars} दिन)</p>
          <p>{data.strategy_version}</p>
        </div>
      </div>

      {!pick && (
        <div className="mb-3 rounded-xl border border-warning/50 bg-warning-bg p-3">
          <p className="text-sm font-bold text-warning">आज कुनै राम्रो सेटअप छैन</p>
          <p className="mt-1 text-[11px] leading-snug text-muted">{data.abstain_reason_ne ?? "नियम पूरा भएन।"}</p>
        </div>
      )}

      {pick && data.explanation && (
        <div className="mb-3 rounded-xl border border-[#d4af37]/40 bg-surface p-3">
          <p className="text-sm font-bold leading-snug text-foreground">{data.explanation.summary}</p>
          <div className="mt-2 grid gap-2 md:grid-cols-2">
            <div>
              <p className="text-[10px] font-bold uppercase tracking-wide text-muted">किन सिफारिस गरियो</p>
              <ul className="mt-1 space-y-1">
                {data.explanation.reasons.map((r, i) => (
                  <li key={i} className="text-[11px] leading-snug text-foreground">• {r}</li>
                ))}
              </ul>
            </div>
            <div>
              <p className="text-[10px] font-bold uppercase tracking-wide text-muted">जोखिम</p>
              <ul className="mt-1 space-y-1">
                {data.explanation.risks.map((r, i) => (
                  <li key={i} className="text-[11px] leading-snug text-muted">• {r}</li>
                ))}
              </ul>
            </div>
          </div>
          <div className="mt-2 space-y-1 border-t border-border pt-2">
            <p className="text-[11px] leading-snug"><span className="font-bold text-foreground">योजना: </span>{data.explanation.plan}</p>
            <p className="text-[11px] leading-snug"><span className="font-bold text-foreground">विचार कहिले बदलिन्छ: </span>{data.explanation.changeView}</p>
          </div>
        </div>
      )}

      {pick && (
        <div className="mb-3 grid grid-cols-2 gap-2 text-[11px] sm:grid-cols-4">
          <Cell label="किन्ने क्षेत्र" value={`${fmt(pick.buy_zone.low)}–${fmt(pick.buy_zone.high)}`} cls="text-up" />
          <Cell label="नताक्ने तह" value={fmt(pick.do_not_chase)} />
          <Cell label="स्टप क्षेत्र" value={`${fmt(pick.stop_zone.low)}–${fmt(pick.stop_zone.high)}`} cls="text-down" />
          <Cell label="जोखिम:नाफा" value={`१:${pick.reward_risk?.toFixed(2) ?? "—"}`} />
          <Cell label="T1 (पुग्ने दर)" value={`${fmt(pick.targets[0]?.zone.low)} (${pick.targets[0]?.reachRatePct !== null && pick.targets[0]?.reachRatePct !== undefined ? `${pick.targets[0].reachRatePct}%` : "—"})`} />
          <Cell label="T2 (पुग्ने दर)" value={`${fmt(pick.targets[1]?.zone.low)} (${pick.targets[1]?.reachRatePct !== null && pick.targets[1]?.reachRatePct !== undefined ? `${pick.targets[1].reachRatePct}%` : "—"})`} />
          <Cell label="होल्ड" value={`${pick.hold_min_days}–${pick.hold_target_days[1]} दिन`} />
          <Cell label="क्षेत्र मान्य" value={pick.valid_until} />
        </div>
      )}

      <div className="mb-3">
        <ZoneChart bars={data.bars} pick={pick} />
      </div>

      {pick && (
        <div className="mb-3 grid gap-2 md:grid-cols-3">
          {pick.scenarios.map((s) => (
            <div key={s.kind} className="rounded-xl border border-border bg-surface p-2.5">
              <p className="text-[10px] font-bold uppercase tracking-wide text-muted">
                {s.kind === "base" ? "आधारभूत" : s.kind === "bull" ? "राम्रो अवस्था" : "असफल अवस्था"}
              </p>
              <p className="mt-1 text-[11px] leading-snug text-foreground">{s.text_ne}</p>
            </div>
          ))}
        </div>
      )}

      {/* Prompt 1.10 §A — Stage 1 EARLY / Stage 2 CONFIRMED evidence */}
      {data.confirm_stage && (
        <div className="mb-3 rounded-xl border border-border bg-surface p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-[10px] font-bold uppercase tracking-wide text-muted">पुष्टि चरण (Stage)</p>
            <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${data.confirm_stage.stage === "CONFIRMED" ? "bg-up-bg text-up" : data.confirm_stage.stage === "WATCH" ? "bg-warning-bg text-warning" : "bg-surface-2 text-muted"}`}>
              {data.confirm_stage.stage === "CONFIRMED" ? "★ CONFIRMED (Stage 2)" : data.confirm_stage.stage === "WATCH" ? "WATCH — पुष्टि नजिक" : data.confirm_stage.stage === "EARLY" ? "Stage 1 · EARLY" : "—"}
            </span>
          </div>
          <div className="mt-2 grid gap-1.5 text-[11px] sm:grid-cols-3">
            <StageCell label="DMA × TMA क्रस" pass={data.confirm_stage.cross.pass} detail={`क्रस ${data.confirm_stage.cross.cross_date ?? "—"} · ${data.confirm_stage.cross.days_since_cross ?? "—"} दिन अघि (K=${data.confirm_stage.cross.window_days})`} />
            <StageCell label="Supertrend 10 / 1.4" pass={data.confirm_stage.supertrend.pass} detail={`लाइन ${data.confirm_stage.supertrend.line !== null ? data.confirm_stage.supertrend.line.toFixed(2) : "—"} · बन्द ${data.confirm_stage.supertrend.close !== null ? data.confirm_stage.supertrend.close.toFixed(2) : "—"}`} />
            <StageCell label="OBV पुष्टि" pass={data.confirm_stage.obv.pass} detail={data.confirm_stage.obv.note_ne} />
          </div>
          {data.confirm_stage.missing.length > 0 && (
            <p className="mt-1.5 text-[11px] text-warning">हराएको शर्त: {data.confirm_stage.missing.join(", ")}।</p>
          )}
          <p className="mt-1 text-[11px] text-muted">{data.confirm_stage.note_ne}</p>
          {data.confirm_stage.stage === "WATCH" && (
            <button
              onClick={async () => {
                try {
                  const uid = localStorage.getItem("axion-user-id") || `device-${Math.random().toString(36).slice(2, 10)}`;
                  localStorage.setItem("axion-user-id", uid);
                  await fetch("/api/alerts", { method: "POST", headers: { "Content-Type": "application/json", "x-user-id": uid }, body: JSON.stringify({ alert_type: "price", symbol: data.symbol, condition: "crosses_up", threshold: null }) });
                } catch {}
              }}
              className="mt-2 rounded-lg border border-warning/50 bg-warning-bg px-2.5 py-1.5 text-[11px] font-bold text-warning"
            >
              🔔 यो WATCH का लागि एक-ट्याप सचेतना सेट गर्नुहोस्
            </button>
          )}
        </div>
      )}

      {/* R1–R8 checklist */}
      <div className="mb-3 rounded-xl border border-border bg-surface p-3">
        <p className="mb-2 text-[10px] font-bold uppercase tracking-wide text-muted">नियम जाँच R1–R8</p>
        <div className="space-y-1.5">
          {rules.map((r) => (
            <div key={r.rule} className="rounded-lg bg-surface-2 px-2.5 py-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-bold text-foreground">{r.rule} · {r.name}</span>
                <span className={`rounded-full px-1.5 py-0.5 text-[9px] font-bold ${r.pass ? "bg-up-bg text-up" : "bg-down-bg text-down"}`}>
                  {r.pass ? "पास" : "फेल"}
                </span>
              </div>
              <p className="mt-0.5 text-[10px] leading-snug text-muted">{r.value}</p>
              <p className="text-[9px] leading-snug text-muted">सीमा: {r.threshold}</p>
            </div>
          ))}
        </div>
      </div>

      {pick?.backtest && (
        <div className="mb-3 rounded-xl border border-border bg-surface p-3">
          <p className="text-[10px] font-bold uppercase tracking-wide text-muted">प्रमाण — विगतको परीक्षण</p>
          <div className="mt-1.5 grid grid-cols-2 gap-2 text-[11px] sm:grid-cols-4">
            <Cell label="कारोबार" value={String(pick.backtest.trades)} />
            <Cell label="जित्ने दर" value={pick.backtest.winRatePct !== null ? `${pick.backtest.winRatePct}%` : "—"} />
            <Cell label="औसत नाफा" value={pick.backtest.expectancyPct !== null ? `${pick.backtest.expectancyPct}%` : "—"} />
            <Cell label="उच्च गिरावट" value={pick.backtest.maxDrawdownPct !== null ? `−${pick.backtest.maxDrawdownPct}%` : "—"} />
          </div>
          <p className="mt-1.5 text-[10px] leading-snug text-muted">{pick.backtest.note_ne} यो समर्थन प्रमाण मात्र हो, ग्यारेन्टी होइन।</p>
        </div>
      )}

      <p className="rounded-xl border border-border bg-surface px-3 py-2 text-[10px] leading-snug text-muted">{data.disclaimer_ne}</p>
    </div>
  );
}

function StageCell({ label, pass, detail }: { label: string; pass: boolean | null; detail: string }) {
  return (
    <div className="rounded-lg bg-surface-2 px-2 py-1.5">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[10px] font-bold text-foreground">{label}</span>
        <span className={`rounded-full px-1.5 py-0.5 text-[9px] font-bold ${pass === true ? "bg-up-bg text-up" : pass === false ? "bg-down-bg text-down" : "bg-surface-2 text-muted"}`}>{pass === true ? "पास" : pass === false ? "फेल" : "—"}</span>
      </div>
      <p className="mt-0.5 text-[10px] leading-snug text-muted">{detail}</p>
    </div>
  );
}

function Cell({ label, value, cls = "" }: { label: string; value: string; cls?: string }) {
  return (
    <div className="rounded-lg border border-border bg-surface p-2">
      <p className="text-[9px] uppercase tracking-wide text-muted">{label}</p>
      <p className={`mt-0.5 text-[11px] font-bold tabular-nums ${cls}`}>{value}</p>
    </div>
  );
}
