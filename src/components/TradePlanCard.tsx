"use client";
import { useCallback, useState } from "react";
import type { TradePlan } from "@/lib/tradePlanTypes";
import type { PlanExplanation } from "@/lib/planExplain";
import type { PlanLevel } from "@/components/chart/TradingChart";

const fmt = (n: number | null | undefined, dp = 2) =>
  n === null || n === undefined || Number.isNaN(n) ? "—" : n.toLocaleString("en-IN", { minimumFractionDigits: dp, maximumFractionDigits: dp });
const pct = (n: number | null | undefined) => (n === null || n === undefined ? "—" : `${n > 0 ? "+" : ""}${n.toFixed(1)}%`);

export type SynthesisView = {
  bias_tier_ne?: string;
  holder_guidance_ne?: string | null;
  changed_last_1_3d_ne?: string[];
  early_turn_ne?: string | null;
  distribution_start_ne?: string | null;
  agreeing_ne?: string;
  groups?: Array<{ label_ne: string; verdict: string; note_ne: string }>;
  orderflow_note_ne?: string;
  scenario_ne?: string[];
  watch_ne?: string[];
};

export type TradePlanResponse = {
  plan: TradePlan;
  scenarios: Array<{ kind: "base" | "bull" | "bear"; trigger: string; meaning: string; action: string }>;
  nepaliText: string | null;
  explanation?: PlanExplanation | null;
  /** Prompt 1.10 §C synthesis verdict (stored-output reader). */
  synthesis?: SynthesisView | null;
};

/** Parse "**bold**" lines only — the same safe rendering the stock page uses. */
function renderInline(text: string): React.ReactNode {
  const parts = text.split(/(\*\*[^*]+\*\*)/);
  return parts.map((p, i) => (p.startsWith("**") && p.endsWith("**") ? <strong key={i}>{p.slice(2, -2)}</strong> : p));
}

/** Long-form detail text renderer. Empty bullets are never rendered. */
function NepaliText({ text }: { text: string }) {
  const lines = text
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l.length > 0 && l !== "—" && l !== "-");
  return (
    <div className="space-y-1.5 text-xs leading-relaxed text-foreground-secondary">
      {lines.map((line, i) => {
        if (line.startsWith("### ")) return <h3 key={i} className="mt-3 font-bold text-foreground">{renderInline(line.slice(4))}</h3>;
        if (line.startsWith("## ")) return <h2 key={i} className="mt-4 text-sm font-extrabold text-foreground">{renderInline(line.slice(3))}</h2>;
        if (/^---+$/.test(line)) return <hr key={i} className="my-2 border-border" />;
        if (/^[-*] /.test(line)) {
          const body = line.slice(2).trim();
          return body ? <div key={i} className="flex gap-1.5"><span>•</span><span>{renderInline(body)}</span></div> : null;
        }
        if (line.startsWith("**") && line.endsWith("**") && line.length > 4) return <p key={i} className="font-bold text-foreground">{line.slice(2, -2)}</p>;
        return <p key={i}>{renderInline(line)}</p>;
      })}
    </div>
  );
}

type Verdict = { text: string; cls: string };
function verdictOf(plan: TradePlan): Verdict {
  if (plan.status === "OK" && plan.bias === "Buy")
    return { text: "खरिद अनुकूल", cls: "bg-up-bg text-up border-up/40" };
  if (plan.bias === "Sell-Reduce")
    return { text: "टाढै बस्नुहोस्", cls: "bg-down-bg text-down border-down/40" };
  if (plan.bias === "Hold")
    return { text: "होल्ड / निगरानी", cls: "bg-warning-bg text-warning border-warning/40" };
  return { text: "कुर्नुहोस् (नयाँ खरिद नगर्नुहोस्)", cls: "bg-warning-bg text-warning border-warning/40" };
}

/** Group signal factors into at most 5 plain Nepali sentences. */
function whyBullets(plan: TradePlan): string[] {
  const out: string[] = [];
  const add = (t: string | null | undefined) => {
    const v = (t ?? "").trim();
    if (v && v !== "—" && !out.includes(v)) out.push(v);
  };
  const sig = plan.signal;
  if (sig) {
    const above = (v: number | null) => v !== null && plan.ltp !== null && plan.ltp > v;
    const below = (v: number | null) => v !== null && plan.ltp !== null && plan.ltp < v;
    const mas = [
      { v: sig.sma200, name: "लामो अवधि" },
      { v: sig.sma50, name: "मध्यम अवधि" },
      { v: sig.ema20, name: "छोटो अवधि" },
    ].filter((m) => m.v !== null);
    if (mas.length && mas.every((m) => above(m.v))) add("मूल्य सबै अवधिको औसतभन्दा माथि छ — मूल्यको दिशा माथि तर्फ छ।");
    else if (mas.length && mas.every((m) => below(m.v))) add("मूल्य सबै अवधिको औसतभन्दा तल छ — मूल्यको दिशा तल तर्फ छ।");
    else if (mas.length) add("मूल्य औसतको वरिपरि छ — दिशा अझै स्पष्ट छैन।");

    // Flow / pressure from the OBV, Volume, VWAP factor notes.
    const flow = sig.factors.filter((f) => ["OBV", "Volume", "VWAP"].includes(f.category));
    const flowBull = flow.filter((f) => f.verdict === "Bullish").length;
    const flowBear = flow.filter((f) => f.verdict === "Bearish").length;
    if (flowBull > flowBear) add("किन्ने दबाब बढी देखिन्छ — खरिदबिक्रीमा किन्ने पक्ष बलियो छ।");
    else if (flowBear > flowBull) add("बेच्ने दबाब बढी देखिन्छ — धेरैले बेच्न खोजिरहेका छन्।");

    const bull = sig.factors.filter((f) => f.verdict === "Bullish").length;
    const bear = sig.factors.filter((f) => f.verdict === "Bearish").length;
    if (out.length < 2) {
      if (bull > bear + 2) add(`किन्ने संकेत धेरै छन् (${bull} वटा), बेच्ने संकेत थोरै छन् (${bear} वटा)।`);
      else if (bear > bull + 2) add(`बेच्ने संकेत धेरै छन् (${bear} वटा), किन्ने संकेत थोरै छन् (${bull} वटा)।`);
      else add(`किन्ने र बेच्ने संकेत मिसिएका छन् (${bull} / ${bear}) — दिशा स्पष्ट छैन।`);
    }

    if (sig.rsi !== null && sig.rsi > 70) add("मूल्य धेरै छिटो माथि गएको छ — अलि तल झर्न सक्छ, सावधान हुनुहोस्।");
    else if (sig.rsi !== null && sig.rsi < 30) add("मूल्य धेरै छिटो तल झरेको छ — अलि उचालिन सक्छ।");
  }
  if (plan.regime === "bear") add("समग्र बजार कमजोर छ — यस्तो बेलामा खरिदमा कडा नियम लाग्छ।");
  else if (plan.regime === "bull") add("समग्र बजार राम्रो छ — खरिदका लागि वातावरण अनुकूल छ।");
  else if (plan.regime === "choppy") add("समग्र बजार अर्कोले चलिरहेको छ — दिशा स्पष्ट छैन।");
  if (plan.liquidity.thin) add("यो शेयरमा कारोबार कम छ — बेच्न चाहँदा केही दिन लाग्न सक्छ।");
  if (plan.backtest.samples < 30) add("यस्तो अवस्थाको विगतको परीक्षण पर्याप्त छैन — विश्वास जाँच भएको छैन।");
  if (plan.riskReward1 !== null && plan.status === "OK") {
    add(plan.riskReward1 >= 1.5
      ? `जोखिमभन्दा सम्भावित नाफा राम्रो छ (अनुपात १ : ${plan.riskReward1.toFixed(2)})।`
      : `जोखिम र नाफाको अनुपात कम छ (अनुपात १ : ${plan.riskReward1.toFixed(2)})।`);
  }
  return out.slice(0, 5);
}

export default function TradePlanCard({ resp, symbol }: { resp: TradePlanResponse; symbol: string }) {
  const { plan } = resp;
  const [alertMsg, setAlertMsg] = useState<string | null>(null);
  const v = verdictOf(plan);
  const isValidLong = plan.status === "OK" && plan.bias === "Buy" && !!plan.entryZone && !!plan.stopLoss && plan.targets.length > 0;

  const createAlert = useCallback(
    async (side: "above" | "below", threshold: number, label: string) => {
      setAlertMsg(null);
      try {
        const uid = localStorage.getItem("axion-user-id") || `device-${Math.random().toString(36).slice(2, 10)}`;
        const res = await fetch("/api/alerts", {
          method: "POST",
          headers: { "Content-Type": "application/json", "x-user-id": uid },
          body: JSON.stringify({ alert_type: "price", symbol: plan.symbol, condition: side === "above" ? "crosses_up" : "crosses_down", threshold }),
        });
        setAlertMsg(res.ok ? `सूचना सेट भयो: ${label}` : "सूचना सेट भएन। सूचना पृष्ठबाट फेरि प्रयास गर्नुहोस्।");
      } catch {
        setAlertMsg("सूचना सेट भएन। सूचना पृष्ठबाट फेरि प्रयास गर्नुहोस्।");
      }
    },
    [plan.symbol],
  );

  const confidenceText =
    plan.confidence !== null ? `विश्वास: ${plan.confidence}% (विगतको परीक्षणबाट)` : "विश्वास: जाँच भएको छैन";
  // One "किन" list only: the explanation layer (Claude/template) when present,
  // otherwise the local grouping. Never render both — that duplicated bullets.
  const whyList = [...new Set((resp.explanation?.bullets?.filter(Boolean).length ? resp.explanation.bullets : whyBullets(plan)).map((b) => b.trim()).filter(Boolean))].slice(0, 5);
  const gradeText = plan.grade !== "WAIT" ? `स्तर: ${plan.grade}` : "स्तर: —";
  const support = plan.keyLevels.find((k) => k.label.startsWith("Support"))?.price ?? null;
  const resistance = plan.keyLevels.find((k) => k.label.startsWith("Resistance"))?.price ?? null;

  return (
    <div className="space-y-3">
      {/* ── 1–3. Title, verdict, why ── */}
      <div className="space-y-2">
        <h2 className="text-base font-extrabold text-foreground">{plan.symbol} — आजको सारांश</h2>
        <div className="flex flex-wrap items-center gap-2">
          <span className={`inline-block rounded-md border px-2.5 py-1 text-xs font-bold ${v.cls}`}>{v.text}</span>
          <span className="text-xs text-muted">{gradeText} · {confidenceText}</span>
        </div>
        {plan.status === "NO_DATA" ? (
          <p className="text-xs leading-relaxed text-warning">
            {plan.symbol} को लागि पर्याप्त वास्तविक तथ्याङ्क छैन (कम्तीमा २० दिनको मूल्य चाहिन्छ)। अनुमान गरेर केही भनिएको छैन।
          </p>
        ) : (
          <>
            <div className="text-xs font-bold uppercase tracking-wider text-muted">किन</div>
            <ul className="space-y-1.5 text-xs leading-relaxed">
              {whyList.map((b, i) => (
                <li key={i} className="flex gap-2"><span className="mt-1.5 h-1 w-1 shrink-0 rounded-full bg-muted" /><span>{b}</span></li>
              ))}
            </ul>
          </>
        )}
      </div>

      {/* ── 4. Valid long plan only ── */}
      {isValidLong && (
        <div className="rounded-lg border border-border bg-surface-2/40 p-3 space-y-2 text-sm">
          <div className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1.5">
            <span className="text-muted">किन्ने क्षेत्र</span>
            <span className="font-bold tabular-nums">{fmt(plan.entryZone?.[0])} – {fmt(plan.entryZone?.[1])}</span>
            <span className="text-muted">स्टप लस (घाटा रोक्ने तह)</span>
            <span className="font-bold tabular-nums text-down">{fmt(plan.stopLoss)} — यहाँ भत्किए निस्कने</span>
            {plan.targets.map((t) => (
              <span key={t.label} className="contents">
                <span className="text-muted">लक्ष्य {t.label === "T1" ? "१" : t.label === "T2" ? "२" : "३"}</span>
                <span className="tabular-nums">
                  <strong>{fmt(t.price)}</strong> ({pct(t.gainPct)})
                  {t.reachRate !== null ? ` — विगतमा ${t.reachRate}% पटक यो तह पुगेको थियो` : " — प्रमाण छैन"}
                  {t.rr !== null ? ` · जोखिम : नाफा १ : ${t.rr.toFixed(2)}` : ""}
                </span>
              </span>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-1.5 border-t border-border/60 pt-2">
            {plan.alertLevels.map((a, i) => (
              <button key={i} onClick={() => createAlert(a.side, a.price, a.label)} className="rounded-md border border-border bg-surface-2 px-2 py-1 text-xs font-bold min-h-[36px] px-2.5 hover:border-primary/50" title="यो सूचना सेट गर्नुहोस्">
                🔔 {a.label}
              </button>
            ))}
            {alertMsg && <span className="text-xs text-muted">{alertMsg}</span>}
          </div>
        </div>
      )}

      {/* ── 5–6. Watch levels + re-check ── */}
      {plan.status !== "NO_DATA" && (
        <div className="space-y-1.5 text-xs leading-relaxed">
          <div>
            <span className="font-bold">निगरानी तह:</span>{" "}
            माथिल्लो तह <span className="tabular-nums font-bold">{fmt(resistance)}</span> — यो नाघेमा मूल्य माथि जान सक्छ।{" "}
            तल्लो तह <span className="tabular-nums font-bold">{fmt(support)}</span> — यो भत्किएमा मूल्य कमजोर हुन्छ।
          </div>
          <div>
            <span className="font-bold">फेरि हेर्ने:</span> अर्को बजार बन्द भएपछि हेर्नुहोस्। मूल्य माथि/तलका तहमा पुगेमा तुरुन्त हेर्नुहोस्।
            {(plan.liquidity.circuitLockedDays20 >= 3 || plan.risks.some((r) => /circuit/i.test(r))) && (
              <span className="text-warning"> चेतावनी: यो शेयर धेरै दिन सर्किटमा बन्द भएको थियो — यस्तो बेलामा स्टप लसले काम नगर्न सक्छ।</span>
            )}
          </div>
          {plan.holding && (
            <div>
              <span className="font-bold">तपाईंको पेपर होल्डिङ:</span> {plan.holding.qty} कित्ता @ {fmt(plan.holding.avgCost)} ({pct(plan.holding.pnlPct)}) — {plan.holding.note}
            </div>
          )}
        </div>
      )}

      {/* ── Prompt 1.10 §C: synthesis — early changes FIRST ── */}
      {resp.synthesis && (
        <div className="rounded-lg border border-border bg-surface-2/40 p-3 space-y-1.5 text-xs leading-relaxed">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-bold">संश्लेषण:</span>
            <span className="font-bold">{resp.synthesis.bias_tier_ne ?? "—"}</span>
            {resp.synthesis.holder_guidance_ne && <span className="text-muted">होल्डर: {resp.synthesis.holder_guidance_ne}</span>}
          </div>
          {resp.synthesis.changed_last_1_3d_ne && resp.synthesis.changed_last_1_3d_ne.length > 0 && (
            <div>
              <span className="font-bold">पछिल्लो १–३ दिनमा के बद्लियो:</span>
              <ul className="mt-0.5 space-y-0.5">
                {resp.synthesis.changed_last_1_3d_ne.map((c, i) => <li key={i}>• {c}</li>)}
              </ul>
            </div>
          )}
          {resp.synthesis.early_turn_ne && <div className="text-up">⚡ {resp.synthesis.early_turn_ne}</div>}
          {resp.synthesis.distribution_start_ne && <div className="text-warning">⚠ {resp.synthesis.distribution_start_ne}</div>}
          {resp.synthesis.agreeing_ne && <div className="text-muted">{resp.synthesis.agreeing_ne}</div>}
          {resp.synthesis.groups && resp.synthesis.groups.length > 0 && (
            <div className="flex flex-wrap gap-1">
              {resp.synthesis.groups.map((g, i) => (
                <span key={i} className={`rounded border px-1.5 py-0.5 text-[10px] font-bold ${g.verdict === "bullish" ? "bg-up-bg text-up border-up/40" : g.verdict === "bearish" ? "bg-down-bg text-down border-down/40" : "bg-surface-2 text-muted border-border"}`} title={g.note_ne}>
                  {g.label_ne}: {g.verdict}
                </span>
              ))}
            </div>
          )}
          {resp.synthesis.orderflow_note_ne && <div className="text-xs text-muted">{resp.synthesis.orderflow_note_ne}</div>}
        </div>
      )}

      {/* ── Detail toggle (closed by default) ── */}
      <details className="rounded-lg border border-border bg-surface-2/40 px-3 py-2">
        <summary className="cursor-pointer text-xs font-bold min-h-[36px] flex items-center">विस्तृत विवरण</summary>
        <div className="space-y-3 pt-2 text-xs leading-relaxed">
          {resp.explanation?.summary && <p className="text-foreground-secondary">{resp.explanation.summary}</p>}
          {plan.status === "OK" ? (
            <div className="space-y-1">
              <div className="font-bold">योजना नम्बरहरू</div>
              <div>किन्ने क्षेत्र: <strong className="tabular-nums">{fmt(plan.entryZone?.[0])} – {fmt(plan.entryZone?.[1])}</strong></div>
              <div>स्टप लस: <strong className="tabular-nums text-down">{fmt(plan.stopLoss)}</strong> ({plan.stopReason ?? "—"})</div>
              {plan.targets.map((t) => (
                <div key={t.label} className="tabular-nums">{t.label}: {fmt(t.price)} ({pct(t.gainPct)}, RR {t.rr !== null ? t.rr.toFixed(2) : "—"}, पहुँच {t.reachRate !== null ? `${t.reachRate}%` : "—"}) — {t.reason}</div>
              ))}
              <div>जोखिम : नाफा (पहिलो लक्ष्य): १ : {plan.riskReward1 !== null ? plan.riskReward1.toFixed(2) : "—"}</div>
              <div className="text-muted">{plan.trailingRule}</div>
              {plan.partialPlan.filter(Boolean).map((p, i) => <div key={i}>• {p}</div>)}
            </div>
          ) : plan.status === "WAIT" ? (
            <div className="space-y-1">
              <div className="font-bold">किन कुर्ने? (नियमहरू)</div>
              {plan.gates.filter((g) => !g.pass).map((g, i) => <div key={i}>• {g.name}: {g.detail}</div>)}
              <div className="text-muted">सबै नियम पास नभएसम्म नयाँ खरिद बन्द छ।</div>
            </div>
          ) : null}
          <div className="grid gap-2 sm:grid-cols-2">
            <div>
              <div className="font-bold text-up">किन्ने पक्षका संकेत</div>
              {plan.bullishFactors.filter(Boolean).length ? plan.bullishFactors.filter(Boolean).map((f, i) => <div key={i}>🟢 {f}</div>) : <div className="text-muted">छैन।</div>}
              <div className="font-bold text-down pt-1">बेच्ने पक्षका संकेत</div>
              {plan.bearishFactors.filter(Boolean).length ? plan.bearishFactors.filter(Boolean).map((f, i) => <div key={i}>🔴 {f}</div>) : <div className="text-muted">छैन।</div>}
            </div>
            <div>
              <div className="font-bold text-warning">जोखिमहरू</div>
              {plan.risks.filter(Boolean).length ? plan.risks.filter(Boolean).map((f, i) => <div key={i}>• {f}</div>) : <div className="text-muted">विशेष जोखिम देखिएन।</div>}
              {plan.events.filter(Boolean).length > 0 && <><div className="font-bold pt-1">आगामी कार्यक्रम</div>{plan.events.filter(Boolean).map((f, i) => <div key={i}>• {f}</div>)}</>}
              <div className="font-bold pt-1">मुख्य तहहरू</div>
              <div className="flex flex-wrap gap-x-3 gap-y-0.5">
                {plan.keyLevels.map((k) => <span key={k.label} className="tabular-nums">{k.label} <strong>{fmt(k.price)}</strong></span>)}
              </div>
              <div className="pt-1">
                <div className="font-bold">परिदृश्यहरू</div>
                {resp.scenarios.map((sc, i) => (
                  <div key={i} className="mt-1 rounded-md border border-border bg-surface px-2 py-1.5">
                    <div className="font-bold capitalize">{sc.kind} case</div>
                    <div><span className="font-bold">Trigger:</span> {sc.trigger}</div>
                    <div><span className="font-bold">Meaning:</span> {sc.meaning}</div>
                    <div><span className="font-bold">Action:</span> {sc.action}</div>
                  </div>
                ))}
              </div>
            </div>
          </div>
          {resp.nepaliText && (
            <div>
              <div className="font-bold">नेपाली विवरण (लामो)</div>
              <div className="max-h-[320px] overflow-y-auto pt-1"><NepaliText text={resp.nepaliText} /></div>
            </div>
          )}
          <div className="text-muted">
            विगतको परीक्षण: {plan.backtest.samples} वटा नमुना
            {plan.backtest.winRate !== null ? `, जित दर ${plan.backtest.winRate}%` : ", जित दर —"}
            {plan.backtest.expectancyPct !== null ? `, औसत नतिजा ${plan.backtest.expectancyPct}%` : ", औसत नतिजा —"}
            {plan.backtest.maxDrawdownPct !== null ? `, सबैभन्दा ठूलो घाटा ${plan.backtest.maxDrawdownPct}%` : ", सबैभन्दा ठूलो घाटा —"}।
            {" "}{(plan.backtest.avgDaysHeld !== null ? `औसत ${plan.backtest.avgDaysHeld} दिन समातिएको थियो।` : "समातिएको दिन —।")}
          </div>
        </div>
      </details>

      <p className="border-t border-border pt-2 text-[10px] leading-relaxed text-muted">
        यो विश्लेषण मात्र हो, लगानी सल्लाह होइन। लक्ष्यहरू अनुमान होइनन् — विगतमा पुगेको दर सहितका तहहरू मात्र हुन्। (est.) चिन्ह भएका तथ्याङ्क टिक नियमबाट अनुमान गरिएको हो।
      </p>
    </div>
  );
}

export function planLevelsOf(plan: TradePlan | null): PlanLevel[] {
  if (!plan || plan.status !== "OK") return [];
  const out: PlanLevel[] = [];
  if (plan.entryZone) out.push({ price: plan.entryZone[0], title: "Plan entry", color: "#2563EB" }, { price: plan.entryZone[1], title: "Plan entry", color: "#2563EB" });
  if (plan.stopLoss) out.push({ price: plan.stopLoss, title: "Plan stop", color: "#DC2626" });
  for (const t of plan.targets) if (t.price) out.push({ price: t.price, title: `Plan ${t.label}`, color: "#059669" });
  return out;
}
