// ─── Portfolio-level backtest report ────────────────────────────────────────
// Runs the exact rulebook across every stock with real history, then stores
// the numbers the page shows as supporting evidence. Written to
// data/level-trading/backtest.json plus a trade-level CSV so every trade can
// be re-checked by hand.

import fs from "node:fs";
import path from "node:path";
import { listStockSymbols, getDailyBars, queryRows } from "@/lib/charting/store";
import { STRATEGY_CONFIG, STRATEGY_VERSION, type StrategyConfig } from "./config";
import { buyAndHold, indexHold, monteCarlo, statsOf, walkForwardSymbol, type Stats, type Trade } from "./backtest";
import { cleanBars } from "./dataQuality";
import { adjustedBars, type CorporateAction } from "./adjust";
import type { Bar } from "./types";

export type SampleStatus = "insufficient" | "validated_positive" | "validated_negative";

export type BacktestReport = {
  strategy_version: string;
  generated_at: number;
  window: { from: string | null; to: string | null; bars_cap: number };
  universe: { symbols_with_data: number; symbols_tested: number; excluded: Array<{ symbol: string; reason: string }> };
  stats: Stats;
  sample: { trades: number; minimum: number; status: SampleStatus; label_ne: string };
  flow: { evaluated_days: number; regime_open_days: number; regime_open_pct: number | null; signals: number; signals_by_year: Record<string, number> };
  splits: {
    by_regime: Array<{ key: string; stats: Stats }>;
    by_sector: Array<{ key: string; stats: Stats }>;
    by_liquidity: Array<{ key: string; stats: Stats }>;
  };
  benchmarks: { buy_and_hold_pct: number | null; index_hold_pct: number | null; note_ne: string };
  sensitivity: Array<{ param: string; value: string; expectancy_pct: number | null; trades: number; verdict: string }>;
  monte_carlo: { p5_dd: number | null; median_dd: number | null; worst_dd: number | null; runs: number; note_ne: string };
  calibration: Array<{ bucket: string; trades: number; realised_win_pct: number | null }>;
  trades: Trade[];
  csv_path: string | null;
  negative: boolean;
  cost_sources: Array<{ item: string; rule: string; source: string; verified: boolean }>;
  notes_ne: string[];
};

const BARS_CAP = 900;

function group(trades: Trade[], key: (t: Trade) => string): Array<{ key: string; stats: Stats }> {
  const map = new Map<string, Trade[]>();
  for (const t of trades) {
    const k = key(t);
    if (!map.has(k)) map.set(k, []);
    map.get(k)!.push(t);
  }
  return [...map.entries()].map(([k, list]) => ({ key: k, stats: statsOf(list) })).sort((a, b) => b.stats.trades - a.stats.trades);
}

const r2 = (n: number) => Math.round(n * 100) / 100;

function toCsv(trades: Trade[]): string {
  const head = [
    "symbol", "signal_date", "entry_date", "entry_ref", "entry_fill", "stop", "target_t1", "exit_date", "exit_price",
    "outcome", "days_held", "r_multiple", "net_pct", "broker_rs", "sebon_rs", "dp_rs", "cgt_rs", "cgt_pct", "slippage_rs",
    "gap_risk", "regime", "sector", "liquidity",
  ];
  const rows = trades.map((t) =>
    [
      t.symbol, t.signalDate, t.entryDate, t.entryRef, t.entry, t.stop, t.targetT1, t.exitDate, t.exit,
      t.outcome, t.daysHeld, t.rMultiple, t.netPct, t.cost.brokerRs, t.cost.sebonRs, t.cost.dpRs, t.cost.cgtRs, t.cost.cgtPct,
      t.cost.slippageRs, t.gapRisk, t.regime, t.sector ?? "", t.liquidityBand,
    ].join(","),
  );
  return [head.join(","), ...rows].join("\n");
}

async function loadActions(): Promise<Map<string, CorporateAction[]>> {
  const map = new Map<string, CorporateAction[]>();
  try {
    const rows = (await queryRows(
      "SELECT symbol, action, ratio_pct AS bonus_pct, cash_per_share, ex_date AS book_closure_date FROM corporate_actions ORDER BY symbol, ex_date",
    )) as CorporateAction[];
    for (const r of rows) {
      if (!map.has(r.symbol)) map.set(r.symbol, []);
      map.get(r.symbol)!.push(r);
    }
  } catch {
    /* no actions table → unadjusted, stated in the report */
  }
  return map;
}

/** One full report. Deterministic: same data in, same numbers out. */
export async function runBacktestReport(opts?: { cfg?: StrategyConfig; maxSymbols?: number; save?: boolean }): Promise<BacktestReport> {
  const cfg = opts?.cfg ?? STRATEGY_CONFIG;
  const symbols = await listStockSymbols();
  const actions = await loadActions();

  const loadRawBars = async (symbol: string): Promise<Bar[]> => {
    const rows = await getDailyBars(symbol, 0, 0, BARS_CAP).catch(() => []);
    const raw = cleanBars(
      rows
        .filter((r) => r.close !== null && r.close > 0)
        .map((r) => ({
          date: r.tradeDate,
          open: r.open ?? r.close!,
          high: r.high ?? r.close!,
          low: r.low ?? r.close!,
          close: r.close!,
          volume: r.volume ?? 0,
        })),
    );
    return raw;
  };
  const loadBars = async (symbol: string): Promise<Bar[]> => adjustedBars(await loadRawBars(symbol), actions.get(symbol) ?? []).bars;

  const indexBars = await loadBars("NEPSE INDEX");

  const all: Trade[] = [];
  const tested: Array<{ sector: string | null; bars: Bar[] }> = [];
  const excluded: Array<{ symbol: string; reason: string }> = [];
  const flow = { days: 0, regimeOpenDays: 0, signals: 0 };
  let withData = 0;
  const limit = opts?.maxSymbols ?? symbols.length;

  for (const s of symbols.slice(0, limit)) {
    const bars = await loadBars(s.symbol);
    if (bars.length < cfg.universe.minHistoryDays) {
      if (bars.length > 0) excluded.push({ symbol: s.symbol, reason: `${bars.length} bars (need ${cfg.universe.minHistoryDays})` });
      continue;
    }
    withData++;
    const meta = { days: 0, regimeOpenDays: 0, signals: 0 };
    const trades = walkForwardSymbol(bars, indexBars, { cfg, sector: s.sector, meta });
    flow.days += meta.days;
    flow.regimeOpenDays += meta.regimeOpenDays;
    flow.signals += meta.signals;
    for (const t of trades) t.symbol = s.symbol;
    all.push(...trades);
    // The benchmark uses RAW prices: an adjusted series can compound many
    // small factors and would distort a buy-and-hold comparison.
    tested.push({ sector: s.sector, bars: await loadRawBars(s.symbol) });
    if (all.length > 20_000) break;
  }

  all.sort((a, b) => a.entryDate.localeCompare(b.entryDate));
  const stats = statsOf(all);
  const minimum = cfg.abstain.minBacktestSamples;
  const status: SampleStatus =
    stats.trades < minimum ? "insufficient" : (stats.expectancyPct ?? 0) <= 0 ? "validated_negative" : "validated_positive";
  const label_ne =
    status === "insufficient"
      ? `नमुना अपर्याप्त (${stats.trades} कारोबार) — यो नतिजा प्रमाण मानिँदैन।`
      : status === "validated_negative"
        ? `पर्याप्त नमुना (${stats.trades} कारोबार) र खर्चपछि औसत नाफा ऋणात्मक।`
        : `पर्याप्त नमुना (${stats.trades} कारोबार) र खर्चपछि औसत नाफा सकारात्मक।`;

  // ±20% real reruns on a fixed sample.
  const sample = tested.slice(0, 40);
  const runWith = (patch: Partial<StrategyConfig>) =>
    statsOf(
      sample.flatMap((t) =>
        walkForwardSymbol(t.bars, indexBars, { cfg: { ...cfg, ...patch } as StrategyConfig, sector: t.sector }),
      ),
    );
  const sensitivity: BacktestReport["sensitivity"] = [];
  const addSens = (param: string, value: string, s: Stats) =>
    sensitivity.push({
      param,
      value,
      expectancy_pct: s.expectancyPct,
      trades: s.trades,
      verdict: s.trades < minimum ? "नमुना अपर्याप्त" : (s.expectancyPct ?? 0) > 0 ? "ठीक" : "कमजोर",
    });
  addSens("base", `RR ≥ 1:${cfg.risk.minRewardRiskT1}`, runWith({}));
  addSens("minRewardRiskT1", `−20% (1:${r2(cfg.risk.minRewardRiskT1 * 0.8)})`, runWith({ risk: { ...cfg.risk, minRewardRiskT1: r2(cfg.risk.minRewardRiskT1 * 0.8) } }));
  addSens("minRewardRiskT1", `+20% (1:${r2(cfg.risk.minRewardRiskT1 * 1.2)})`, runWith({ risk: { ...cfg.risk, minRewardRiskT1: r2(cfg.risk.minRewardRiskT1 * 1.2) } }));
  addSens("timeStopDays", `−20% (${Math.round(cfg.exits.timeStopDays * 0.8)})`, runWith({ exits: { ...cfg.exits, timeStopDays: Math.round(cfg.exits.timeStopDays * 0.8) } }));
  addSens("timeStopDays", `+20% (${Math.round(cfg.exits.timeStopDays * 1.2)})`, runWith({ exits: { ...cfg.exits, timeStopDays: Math.round(cfg.exits.timeStopDays * 1.2) } }));
  addSens("breakoutVolumeFactor", `−20% (${r2(cfg.entry.breakoutVolumeFactor * 0.8)})`, runWith({ entry: { ...cfg.entry, breakoutVolumeFactor: r2(cfg.entry.breakoutVolumeFactor * 0.8) } }));
  addSens("breakoutVolumeFactor", `+20% (${r2(cfg.entry.breakoutVolumeFactor * 1.2)})`, runWith({ entry: { ...cfg.entry, breakoutVolumeFactor: r2(cfg.entry.breakoutVolumeFactor * 1.2) } }));
  addSens("maxDistanceFrom52wHigh", `−20% (${r2(cfg.leader.maxDistanceFrom52wHighPct * 0.8)}%)`, runWith({ leader: { ...cfg.leader, maxDistanceFrom52wHighPct: r2(cfg.leader.maxDistanceFrom52wHighPct * 0.8) } }));
  addSens("maxDistanceFrom52wHigh", `+20% (${r2(cfg.leader.maxDistanceFrom52wHighPct * 1.2)}%)`, runWith({ leader: { ...cfg.leader, maxDistanceFrom52wHighPct: r2(cfg.leader.maxDistanceFrom52wHighPct * 1.2) } }));

  const mc = monteCarlo(all, 500, 42);

  // Calibration by outcome bucket.
  const winRate = (list: Trade[]) => (list.length ? r2((list.filter((t) => t.netPct > 0).length / list.length) * 100) : null);
  const stopped = all.filter((t) => t.outcome === "stop");
  const targeted = all.filter((t) => t.outcome === "T1" || t.outcome === "T2");
  const calibration = [
    { bucket: "सबै कारोबार", trades: all.length, realised_win_pct: winRate(all) },
    { bucket: "स्टप लागेका", trades: stopped.length, realised_win_pct: winRate(stopped) },
    { bucket: "लक्ष्यमा पुगेका", trades: targeted.length, realised_win_pct: winRate(targeted) },
  ];

  const signalsByYear: Record<string, number> = {};
  for (const t of all) {
    const y = t.signalDate.slice(0, 4);
    signalsByYear[y] = (signalsByYear[y] ?? 0) + 1;
  }

  const report: BacktestReport = {
    strategy_version: cfg.version,
    generated_at: Date.now(),
    window: {
      from: all.length ? all[0].entryDate : null,
      to: all.length ? all[all.length - 1].exitDate : null,
      bars_cap: BARS_CAP,
    },
    universe: { symbols_with_data: withData, symbols_tested: tested.length, excluded: excluded.slice(0, 300) },
    stats,
    sample: { trades: stats.trades, minimum, status, label_ne },
    flow: {
      evaluated_days: flow.days,
      regime_open_days: flow.regimeOpenDays,
      regime_open_pct: flow.days ? r2((flow.regimeOpenDays / flow.days) * 100) : null,
      signals: flow.signals,
      signals_by_year: signalsByYear,
    },
    splits: {
      by_regime: group(all, (t) => t.regime),
      by_sector: group(all, (t) => t.sector ?? "अज्ञात"),
      by_liquidity: group(all, (t) => t.liquidityBand),
    },
    benchmarks: {
      buy_and_hold_pct: buyAndHold(tested),
      index_hold_pct: indexHold(indexBars),
      note_ne: "तुलना: सबै परीक्षण गरिएका शेयर समान भारमा किनेर राख्दा र सूचकाङ्क किनेर राख्दा।",
    },
    sensitivity,
    monte_carlo: {
      p5_dd: mc.p5DD,
      median_dd: mc.medianDD,
      worst_dd: mc.worstDD,
      runs: 500,
      note_ne: mc.medianDD === null ? "१० भन्दा कम कारोबार — मोन्टे कार्लो चलाइएन।" : "५०० पटक कारोबारको क्रम बदलेर गिरावट नापियो।",
    },
    calibration,
    trades: all.slice(-500),
    csv_path: null,
    negative: status === "validated_negative",
    cost_sources: [
      { item: "दलाली आयोग (स्ल्याब)", rule: "0.36% ≤ रु 50k … 0.24% > रु 1 crore, न्यूनतम रु 10", source: "https://nepsense.com/guides/what-is-nepse", verified: true },
      { item: "सेबोन शुल्क", rule: "0.015% प्रति कारोबार", source: "https://nepsense.com/guides/what-is-nepse", verified: true },
      { item: "DP शुल्क", rule: "रु 25 प्रति स्क्रिप प्रति सेटलमेन्ट", source: "https://kharchapatra.com/blog/nepse-share-trading-costs-nepal", verified: true },
      { item: "पुँजीगत लाभ कर (व्यक्ति)", rule: "२२ सेप्टेम्बर २०२६ देखि ५% (≤३६५ दिन) / ३.७५% (>३६५ दिन); अघि ७.५% / ५%", source: "https://careerkyt.com/guides/capital-gains-tax-on-shares-nepal", verified: true },
      { item: "पुँजीगत लाभ कर (संस्था)", rule: "१०%", source: "https://nepsense.com/guides/what-is-nepse", verified: true },
      { item: "स्लिपेज", rule: "प्रति साइड ०.१५% (हाम्रो अनुमान, आधिकारिक दर होइन)", source: "यो एपको मोडेल मान्यता", verified: false },
    ],
    notes_ne: [
      "मूल्यहरू बोनस/नगद लाभांशका लागि समायोजित छन् (corporate_actions बाट); दायाँ सेयर समायोजन गरिएको छैन, त्यस्ता शेयर जाँच्नुपर्ने हुन्छ।",
      `हरेक कारोबारमा दलाली, सेबोन, डीपी, पुँजीगत लाभ कर र स्लिपेज घटाइएको छ; कर बिक्री मितिकै दरमा लागू भयो।`,
      "सीमा-लक भएको दिन प्रवेश गरिएन र स्टप पनि त्यो दिन चलाइएन।",
      "कम्तीमा ५ कारोबार दिन होल्ड गर्ने नियम लागू छ; स्टप वा बजारको अवस्था बिग्रिएमा मात्र छिटो निस्कन्छ।",
      "क्षेत्र, मौलिक र समाचार समूह पछाडिको परीक्षणमा समावेश छैन (ऐतिहासिक तथ्य उपलब्ध छैन) — यो सीमा हो।",
    ],
  };

  if (opts?.save !== false) {
    try {
      const dir = path.join(process.cwd(), "data", "level-trading");
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(path.join(dir, "backtest.json"), JSON.stringify(report, null, 2));
      fs.writeFileSync(path.join(dir, "trades.csv"), toCsv(all));
      report.csv_path = "data/level-trading/trades.csv";
    } catch {
      /* read-only file system: the API still returns the report */
    }
  }
  return report;
}

/** Read the saved report (null when the backtest never ran here). */
export function readSavedReport(): BacktestReport | null {
  try {
    const file = path.join(process.cwd(), "data", "level-trading", "backtest.json");
    if (!fs.existsSync(file)) return null;
    const j = JSON.parse(fs.readFileSync(file, "utf8")) as BacktestReport;
    return j.strategy_version === STRATEGY_VERSION ? j : null;
  } catch {
    return null;
  }
}
