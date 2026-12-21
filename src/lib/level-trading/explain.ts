// ─── Claude explanation layer for Level Trading ─────────────────────────────
// Input: structured pick JSON only. Output: strict JSON in simple pure Nepali.
// Every number in the answer must already exist in the input. On mismatch or
// API failure a complete Nepali template is used, so the page is never empty.

import type { LevelPick } from "./types";

export type PickExplanation = { summary: string; reasons: string[]; risks: string[]; changeView: string; plan: string; source: "claude" | "template" };

const fmt = (n: number | null | undefined) =>
  n === null || n === undefined || Number.isNaN(n) ? "—" : n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export function templatePickExplanation(p: LevelPick): PickExplanation {
  const t1 = p.targets[0];
  const t2 = p.targets[1];
  return {
    summary: `${p.symbol} आज ${p.grade} श्रेणीको प्रयोगात्मक सिफारिस हो। ${p.reason_one_line_ne}`,
    reasons: p.reasons_ne.slice(0, 5),
    risks: p.risks_ne.slice(0, 5),
    changeView: `मूल्य ${fmt(p.stop_zone.high)} भन्दा तल बन्द भएमा वा नेप्से सूचकाङ्क आफ्नो २०० दिनको औसतभन्दा तल गएमा यो विचार बदलिन्छ।`,
    plan: `किन्ने क्षेत्र ${fmt(p.buy_zone.low)}–${fmt(p.buy_zone.high)}। ${fmt(p.do_not_chase)} भन्दा माथि नताक्नुहोस्। स्टप क्षेत्र ${fmt(p.stop_zone.low)}–${fmt(p.stop_zone.high)}। पहिलो लक्ष्य ${fmt(t1?.zone.low)}${t2 ? `, दोस्रो ${fmt(t2.zone.low)}` : ""}। कम्तीमा ${p.hold_min_days} कारोबार दिन होल्ड गर्ने नियम हो।`,
    source: "template",
  };
}

function numbersOk(inputJson: string, output: string): boolean {
  const allowed = new Set<string>();
  for (const m of inputJson.match(/-?\d[\d,]*(?:\.\d+)?/g) ?? []) allowed.add(m.replace(/,/g, ""));
  for (const m of output.match(/-?\d[\d,]*(?:\.\d+)?/g) ?? []) {
    const v = m.replace(/,/g, "");
    if (allowed.has(v)) continue;
    const n = Number(v);
    if (![...allowed].some((a) => Math.abs(Number(a) - n) < 0.005)) return false;
  }
  return true;
}

const SYSTEM = `तिमी नेपाली शेयर बजारका सामान्य लगानीकर्तालाई सरल नेपालीमा बुझाउने सहायक हौ।
नियम (कडा):
- छोटो, सरल, शुद्ध नेपाली। अङ्ग्रेजी जर्गन नचलाऊ। "स्टप लस" पहिलो पटक "स्टप लस (घाटा रोक्ने तह)" भनेर बुझाऊ।
- JSON बाहिरको कुनै नयाँ नम्बर वा तथ्य नथप। नम्बर ठ्याक्कै JSON बाट सार।
- "पक्का", "अवश्य", "ग्यारेन्टी" जस्ता शब्द नचलाऊ। यो विश्लेषण मात्र हो भन्ने कुरा सारांशमा राख।
- शेयर बेच्न सुझाव (short) कहिल्यै नदेऊ। बजार नकारात्मक भए "नकिन्नु" वा "छ भने घटाउने" भन।
Output strict JSON मात्र:
{"summary": string, "reasons": string[], "risks": string[], "changeView": string, "plan": string}`;

export async function explainPick(p: LevelPick): Promise<PickExplanation> {
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) return templatePickExplanation(p);
  const inputJson = JSON.stringify(p);
  try {
    const res = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-api-key": key, "anthropic-version": "2023-06-01" },
      body: JSON.stringify({
        model: process.env.ANTHROPIC_MODEL || "claude-sonnet-4-5",
        max_tokens: 800,
        system: SYSTEM,
        messages: [{ role: "user", content: `यो सिफारिस JSON मात्र व्याख्या गर:\n${inputJson}` }],
      }),
    });
    if (!res.ok) return templatePickExplanation(p);
    const j = (await res.json()) as { content?: Array<{ type?: string; text?: string }> };
    const text = (j.content ?? []).filter((c) => c.type === "text").map((c) => c.text ?? "").join("").trim();
    if (!text) return templatePickExplanation(p);
    const parsed = JSON.parse(text) as Partial<PickExplanation>;
    const summary = (parsed.summary ?? "").trim();
    const reasons = (parsed.reasons ?? []).map(String).filter(Boolean).slice(0, 5);
    const risks = (parsed.risks ?? []).map(String).filter(Boolean).slice(0, 5);
    const changeView = (parsed.changeView ?? "").trim();
    const plan = (parsed.plan ?? "").trim();
    if (!summary || !reasons.length || !risks.length || !plan) return templatePickExplanation(p);
    if (!numbersOk(inputJson, [summary, ...reasons, ...risks, changeView, plan].join("\n"))) return templatePickExplanation(p);
    return { summary, reasons, risks, changeView, plan, source: "claude" };
  } catch {
    return templatePickExplanation(p);
  }
}
