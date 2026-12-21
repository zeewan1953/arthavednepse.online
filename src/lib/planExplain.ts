// ─── Claude explanation layer (AI Analysis v2) ─────────────────────────────
// Input: the structured plan JSON only. Output: short, simple, pure Nepali.
// The model may only explain numbers that exist in the input. Every number
// in its text is checked against the input; on any mismatch (or any API
// failure) the deterministic Nepali template below is used instead.
//
// Prompt rules (kept in code so they are reviewable):
// - Write in short, simple, pure Nepali for a non-expert.
// - At most 5 short bullets + a 1–2 sentence summary.
// - No jargon: "backtest" = "विगतको परीक्षण", "regime" = "बजारको अवस्था",
//   "stop loss" = "स्टप लस (घाटा रोक्ने तह)" explained once.
// - No new numbers or facts. Numbers must be copied exactly from the input.
// - No certainty language. Keep "यो विश्लेषण मात्र हो, लगानी सल्लाह होइन।"

import type { TradePlan } from "./tradePlanTypes";

export type PlanExplanation = {
  summary: string;
  bullets: string[];
  source: "claude" | "template";
};

const fmt = (n: number | null | undefined) =>
  n === null || n === undefined || Number.isNaN(n) ? "—" : n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** Deterministic Nepali template. Uses only numbers already in the plan. */
export function templateExplanation(plan: TradePlan): PlanExplanation {
  const bullets: string[] = [];
  const add = (t: string | null | undefined) => {
    const v = (t ?? "").trim();
    if (v && v !== "—") bullets.push(v);
  };

  const sig = plan.signal;
  if (sig) {
    const above = (v: number | null) => v !== null && plan.ltp !== null && plan.ltp > v;
    const below = (v: number | null) => v !== null && plan.ltp !== null && plan.ltp < v;
    const mas = [sig.sma200, sig.sma50, sig.ema20].filter((v) => v !== null) as number[];
    if (mas.length && mas.every((v) => plan.ltp !== null && plan.ltp > v)) add("मूल्य सबै अवधिको औसतभन्दा माथि छ — मूल्यको दिशा माथि तर्फ छ।");
    else if (mas.length && mas.every((v) => plan.ltp !== null && plan.ltp < v)) add("मूल्य सबै अवधिको औसतभन्दा तल छ — मूल्यको दिशा तल तर्फ छ।");
    else if (mas.length) add(`मूल्य औसत ${fmt(mas[0])} को वरिपरि छ — दिशा अझै स्पष्ट छैन।`);

    const bull = sig.factors.filter((f) => f.verdict === "Bullish").length;
    const bear = sig.factors.filter((f) => f.verdict === "Bearish").length;
    if (bull > bear + 2) add(`किन्ने सोच भएका संकेत ${bull} वटा छन्, बेच्ने सोच भएका ${bear} वटा मात्र।`);
    else if (bear > bull + 2) add(`बेच्ने दबाब ${bear} वटा संकेतमा देखिन्छ, किन्ने संकेत ${bull} वटा मात्र।`);
    else add(`किन्ने र बेच्ने दुवै संकेत मिसिएका छन् (${bull} / ${bear}) — दिशा स्पष्ट छैन।`);

    if (sig.rsi !== null && sig.rsi > 70) add(`मूल्य धेरै छिटो माथि गएको छ (सूचक ${sig.rsi.toFixed(0)}) — अलि तल झर्न सक्छ, सावधान हुनुहोस्।`);
    else if (sig.rsi !== null && sig.rsi < 30) add(`मूल्य धेरै छिटो तल झरेको छ (सूचक ${sig.rsi.toFixed(0)}) — अलि माथि उचालिन सक्छ।`);
  }

  if (plan.regime === "bear") add("समग्र बजार कमजोर छ — यस्तो बेलामा खरिदमा कडा नियम लाग्छ।");
  else if (plan.regime === "bull") add("समग्र बजार राम्रो छ — खरिदका लागि वातावरण अनुकूल छ।");
  else if (plan.regime === "choppy") add("समग्र बजार अर्कोले चलिरहेको छ — दिशा स्पष्ट छैन।");

  if (plan.liquidity.thin) add("यो शेयरमा कारोबार कम छ — बेच्न चाहँदा केही दिन लाग्न सक्छ।");
  if (plan.backtest.samples < 30) add("यस्तो अवस्थाको विगतको परीक्षण पर्याप्त छैन — विश्वास जाँच भएको छैन।");

  if (plan.status === "OK" && plan.riskReward1 !== null) {
    add(plan.riskReward1 >= 1.5
      ? `जोखिमभन्दा सम्भावित नाफा राम्रो छ (अनुपात १ : ${plan.riskReward1.toFixed(2)})।`
      : `जोखिम र नाफाको अनुपात कम छ (अनुपात १ : ${plan.riskReward1.toFixed(2)})।`);
  }

  const verdict =
    plan.bias === "Buy" && plan.status === "OK" ? "खरिद अनुकूल देखिन्छ"
    : plan.bias === "Sell-Reduce" ? "मूल्य कमजोर छ — नयाँ खरिद नगर्नुहोस्"
    : plan.bias === "Hold" ? "होल्ड / निगरानी गर्नुहोस्"
    : "कुर्नुहोस् — नयाँ खरिद नगर्नुहोस्";
  const summary = `${plan.symbol} — ${verdict}। मूल्य ${fmt(plan.ltp)} छ। यो विश्लेषण मात्र हो, लगानी सल्लाह होइन।`;
  return { summary, bullets: bullets.slice(0, 5), source: "template" };
}

/** Every number token in the model text must exist in the input JSON text. */
export function numbersMatch(inputJson: string, output: string): boolean {
  const allowed = new Set<string>();
  for (const m of inputJson.match(/-?\d[\d,]*(?:\.\d+)?/g) ?? []) allowed.add(m.replace(/,/g, ""));
  for (const m of output.match(/-?\d[\d,]*(?:\.\d+)?/g) ?? []) {
    const v = m.replace(/,/g, "");
    if (!allowed.has(v)) {
      // A rounded form of an allowed number is still a new number.
      const n = Number(v);
      if (![...allowed].some((a) => Math.abs(Number(a) - n) < 0.005)) return false;
    }
  }
  return true;
}

const SYSTEM_PROMPT = `तिमी नेपाली शेयर बजारका लागि सरल विश्लेषक हौ।
नियमहरू (कडा):
- छोटो, सरल, शुद्ध नेपालीमा लेख। सामान्य मानिसले बुझ्ने भाषा।
- बढीमा ५ वटा छोटा बुँदाहरू र १–२ वाक्यको सारांश मात्र।
- अङ्ग्रेजी शब्द (जर्गन) प्रयोग नगर। "backtest" लाई "विगतको परीक्षण", "regime" लाई "बजारको अवस्था" भन। "stop loss" पहिलो पटक "स्टप लस (घाटा रोक्ने तह)" भनेर व्याख्या गर, त्यसपछि "स्टप लस" मात्र भन।
- दिइएको JSON बाहिरका नयाँ नम्बर वा तथ्य कहिल्यै नथप। नम्बरहरू ठ्याक्कै JSON बाटै सार। प्रमाण छैन भने "प्रमाण छैन" भन।
- निश्चित भाषा प्रयोग नगर ("पक्का", "अवश्य" होइन)। मूल्य भनेको अनुमान होइन, तह मात्र हो।
- अन्तमा: "यो विश्लेषण मात्र हो, लगानी सल्लाह होइन।"
Output strict JSON only: {"summary": string, "bullets": string[]}`;

/**
 * Ask Claude to explain the plan. Returns null on any failure or mismatch.
 * Set ANTHROPIC_API_KEY to enable; without it the template is always used.
 */
export async function claudeExplanation(plan: TradePlan): Promise<PlanExplanation | null> {
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) return null;
  const inputJson = JSON.stringify(plan);
  try {
    const res = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      // Hard timeout: a slow AI call must never hang the analysis page.
      signal: AbortSignal.timeout(12000),
      headers: {
        "Content-Type": "application/json",
        "x-api-key": key,
        "anthropic-version": "2023-06-01",
      },
      body: JSON.stringify({
        model: process.env.ANTHROPIC_MODEL || "claude-sonnet-4-5",
        max_tokens: 600,
        system: SYSTEM_PROMPT,
        messages: [{ role: "user", content: `यो JSON योजना मात्र व्याख्या गर:\n${inputJson}` }],
      }),
    });
    if (!res.ok) return null;
    const j = (await res.json()) as { content?: Array<{ type?: string; text?: string }> };
    const text = (j.content ?? []).filter((c) => c.type === "text").map((c) => c.text ?? "").join("").trim();
    if (!text) return null;
    const parsed = JSON.parse(text) as { summary?: string; bullets?: string[] };
    const summary = (parsed.summary ?? "").trim();
    const bullets = (parsed.bullets ?? []).map((b) => String(b).trim()).filter(Boolean).slice(0, 5);
    if (!summary || !bullets.length) return null;
    if (!numbersMatch(inputJson, `${summary}\n${bullets.join("\n")}`)) return null;
    return { summary, bullets, source: "claude" };
  } catch {
    return null;
  }
}

/** Claude when configured and valid; otherwise the complete-sentence template. */
export async function explainPlan(plan: TradePlan): Promise<PlanExplanation> {
  return (await claudeExplanation(plan)) ?? templateExplanation(plan);
}
