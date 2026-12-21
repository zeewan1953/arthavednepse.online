// ─── Breakout0 presentation (Prompt 1.10 §B + §D) ───────────────────────────
// Breakout0 is now its own deterministic engine (structure.ts + scanner.ts).
// This presentation layer maps STORED signals to compact UI cards: tier/grade,
// zones, one-line reason, 3–4 lights. Hidden (HIDDEN-grade) false breakouts
// are never turned into cards. LT status mapping from 1.9 is kept for the
// Level Trading watchlist section of the page.
// This file must never import AI Analysis (one-way dependency, §C).

import type { RuleId } from "@/lib/level-trading/types";
import type { BreakoutSignal } from "./scanner";

export type BreakoutStatus =
  | "BUY CONFIRMED"
  | "WATCH"
  | "SETUP FORMING"
  | "WAIT"
  | "BLOCKED"
  | "INVALIDATED"
  | "NO CONFIRMED SETUP";

/** The LT status follows the engine's own decision, not a new rule (1.9, kept). */
export function statusForSkipped(rule: RuleId): BreakoutStatus {
  switch (rule) {
    case "R5":
      return "WATCH";
    case "R4":
      return "WAIT";
    default:
      return "BLOCKED";
  }
}

/** §A stage for a stored Level Trading pick (additive, from stored output). */
export function ltStageLabel(pick: { confirm_stage?: { stage?: string } | null } | null): string {
  const s = pick?.confirm_stage?.stage;
  if (s === "CONFIRMED") return "★ पुष्टि (Stage 2)";
  if (s === "WATCH") return "पुष्टि नजिक (WATCH)";
  if (s === "EARLY") return "Stage 1 · EARLY";
  return "—";
}

export const STATUS_ORDER: BreakoutStatus[] = [
  "BUY CONFIRMED",
  "WATCH",
  "SETUP FORMING",
  "WAIT",
  "BLOCKED",
  "INVALIDATED",
  "NO CONFIRMED SETUP",
];

export function statusClass(status: BreakoutStatus): string {
  switch (status) {
    case "BUY CONFIRMED":
      return "bg-[#0f3d2e] text-[#3bdd9a] border-[#1c6b4f]";
    case "WATCH":
      return "bg-[#3a3312] text-[#e2c85a] border-[#6b6122]";
    case "SETUP FORMING":
      return "bg-[#123a44] text-[#5ad2e2] border-[#22606b]";
    case "WAIT":
      return "bg-[#1e2a3a] text-[#9bb3cc] border-[#2e4056]";
    case "INVALIDATED":
      return "bg-[#3a1c22] text-[#f08a96] border-[#6b2b35]";
    default:
      return "bg-[#2a1c1c] text-[#f56565] border-[#5c2a2a]";
  }
}

/** Grade/state badge for a Breakout0 signal card (compact, §D). */
export function boGradeLabel(sig: BreakoutSignal): { text: string; cls: string } {
  if (sig.state === "BREAKOUT" && sig.grade === "A") return { text: "A · ब्रेकआउट", cls: "bg-[#0f3d2e] text-[#3bdd9a] border-[#1c6b4f]" };
  if (sig.state === "BREAKOUT") return { text: "B · ब्रेकआउट", cls: "bg-[#123a44] text-[#5ad2e2] border-[#22606b]" };
  if (sig.state === "PRE_BREAKOUT") return { text: "तयारीमा", cls: "bg-[#3a3312] text-[#e2c85a] border-[#6b6122]" };
  if (sig.state === "FAILED") return { text: "FAILED", cls: "bg-[#3a1c22] text-[#f08a96] border-[#6b2b35]" };
  return { text: "ब्रेकडाउन", cls: "bg-[#2a1c1c] text-[#f56565] border-[#5c2a2a]" };
}

/** 3–4 lights for a Breakout0 card: price structure, volume, confluence, filter. */
export function boLights(sig: BreakoutSignal): Array<{ label_ne: string; on: boolean | null }> {
  const a = sig.assessment;
  const check = (key: string) => a?.checks.find((c) => c.key === key)?.pass ?? null;
  return [
    { label_ne: "संरचना", on: sig.state === "BREAKOUT" ? true : sig.state === "BREAKDOWN" ? false : null },
    { label_ne: "कारोबार", on: sig.volume_factor !== null && sig.volume_factor >= 1.5 },
    { label_ne: "कन्फ्लुएन्स", on: sig.confluence.length > 0 },
    { label_ne: "फिल्टर", on: a ? a.visible && a.hardFailures.length === 0 : null },
  ].map((l, i) => ({ ...l, label_ne: l.label_ne + ["", "", "", ""][i] }));
}

/** One-line reason (compact output, §D). */
export function boOneLine(sig: BreakoutSignal): string {
  const lvl = sig.level !== null ? sig.level.toFixed(2) : "—";
  if (sig.state === "BREAKOUT") return `${sig.symbol}: ${lvl} माथि बन्द (${sig.grade ?? "B"}) — ${sig.level_label_ne ?? ""}।`;
  if (sig.state === "BREAKDOWN") return `${sig.symbol}: ${lvl} तल बन्द — सावधानी।`;
  if (sig.state === "FAILED") return `${sig.symbol}: पिभोट तल बन्द — असफल, सक्रिय सूचीबाट हटाइयो।`;
  return `${sig.symbol}: स्तर ${lvl} नजिक तयारीमा छ।`;
}

export const fmt = (n: number | null | undefined): string =>
  n === null || n === undefined || Number.isNaN(n)
    ? "—"
    : n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export const signed = (n: number | null | undefined): string =>
  n === null || n === undefined || Number.isNaN(n) ? "—" : `${n > 0 ? "+" : ""}${n.toFixed(2)}%`;

export type TradeLevel = {
  price: number;
  title: string;
  color: string;
  dashed?: boolean;
};

/** Only the engine fields the chart draws. A pick from any API shape fits. */
export type TradeLevelSource = {
  buy_zone?: { low?: number | null; high?: number | null } | null;
  stop_zone?: { low?: number | null; high?: number | null } | null;
  entry_ref?: number | null;
  do_not_chase?: number | null;
  targets?: Array<{ zone?: { low?: number | null; high?: number | null } | null }> | null;
};

/**
 * Chart lines (drawn only by the Dashboard TradingChart) from the engine's
 * own pick. A level is drawn only when the engine produced the number;
 * nothing is estimated here.
 */
export function tradeLevelsOf(pick: TradeLevelSource | null): TradeLevel[] {
  if (!pick) return [];
  const levels: TradeLevel[] = [];
  const push = (price: number | null | undefined, title: string, color: string, dashed = false) => {
    if (price === null || price === undefined || !Number.isFinite(price)) return;
    levels.push({ price, title, color, dashed });
  };
  push(pick.buy_zone?.low, "BUY ZONE LO", "#3bdd9a", true);
  push(pick.buy_zone?.high, "BUY ZONE HI", "#3bdd9a", true);
  push(pick.entry_ref, "ENTRY REF", "#94e2c2");
  push(pick.stop_zone?.high, "STOP", "#f56565");
  push(pick.targets?.[0]?.zone?.low, "T1", "#d4af37");
  push(pick.targets?.[1]?.zone?.low, "T2", "#d4af37", true);
  push(pick.do_not_chase, "DO NOT CHASE", "#f59e0b", true);
  return levels;
}

/** Breakout0 chart lines from a stored signal (fib extensions + pivot). */
export function boLevelsOf(sig: BreakoutSignal | null): TradeLevel[] {
  if (!sig) return [];
  const levels: TradeLevel[] = [];
  const push = (price: number | null | undefined, title: string, color: string, dashed = false) => {
    if (price === null || price === undefined || !Number.isFinite(price)) return;
    levels.push({ price, title, color, dashed });
  };
  if (sig.fib) {
    push(sig.fib.extensions["1.272"], "FIB 1.272 · T1", "#d4af37");
    push(sig.fib.extensions["1.618"], "FIB 1.618 · T2", "#d4af37", true);
    push(sig.fib.goldenPocket.low, "GOLDEN POCKET", "#5ad2e2", true);
    push(sig.fib.goldenPocket.high, "GOLDEN POCKET", "#5ad2e2", true);
  }
  push(sig.pivots.weeklyClassic?.PP, "WEEKLY PP", "#9bb3cc", true);
  push(sig.level, sig.state === "BREAKDOWN" ? "BREAKDOWN LEVEL" : "BREAKOUT LEVEL", sig.state === "BREAKDOWN" ? "#f56565" : "#3bdd9a");
  return levels;
}

/** R1–R8 as the engine implements them; missing rules stay visible. */
export const RULE_TITLES: Record<RuleId, string> = {
  R1: "Market regime",
  R2: "Tradability",
  R3: "Leader",
  R4: "Entry trigger",
  R5: "Confirmation groups",
  R6: "Risk and zones",
  R7: "Not implemented",
  R8: "Portfolio capacity",
};

export type RuleRowView = {
  rule: RuleId;
  name: string;
  status: "passed" | "failed" | "not_implemented" | "not_emitted";
  value: string;
  threshold: string;
};

export function ruleRows(
  rules: Array<{ rule: string; name: string; pass: boolean; value: string; threshold: string }>,
): RuleRowView[] {
  const byId = new Map(rules.map((r) => [r.rule, r]));
  const ids: RuleId[] = ["R1", "R2", "R3", "R4", "R5", "R6", "R7", "R8"];
  return ids.map((id) => {
    const found = byId.get(id);
    if (!found) {
      return {
        rule: id,
        name: RULE_TITLES[id],
        status: (id === "R7" ? "not_implemented" : "not_emitted") as "not_implemented" | "not_emitted",
        value:
          id === "R7"
            ? "R7 is not implemented in the Level Trading engine (strategy version lt-1.2.0). The engine does not evaluate it."
            : "The engine emitted no row for this rule on this stock. It is not shown as a pass.",
        threshold: "—",
      };
    }
    return {
      rule: id,
      name: found.name,
      status: found.pass ? ("passed" as const) : ("failed" as const),
      value: found.value,
      threshold: found.threshold,
    };
  });
}
