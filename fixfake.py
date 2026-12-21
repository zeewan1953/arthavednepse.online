import pathlib

def rep(path, old, new):
    p = pathlib.Path(path)
    s = p.read_text(encoding='utf-8')
    assert old in s, (path, old[:90])
    p.write_text(s.replace(old, new, 1), encoding='utf-8')

# ── 1) Desktop stock page: real candles only ──
rep('src/app/stock/[symbol]/page.tsx',
    'import { generateSyntheticCandles } from "@/lib/syntheticCandles";\n', '')

rep('''  const candles: Candle[] = useMemo(() => {
    const real = sorted.map((c) => ({
      high: c.highPrice,
      low: c.lowPrice,
      close: c.closePrice,
      volume: c.totalTradedQuantity,
    }));

    // If we have enough real history (22+ candles), use as-is.
    // Otherwise, augment with synthetic candles so signals/breakout work.
    if (real.length >= 22) return real;

    // Build synthetic candles from today's OHLC + prevClose
    const todayLtp =
      daily?.lastTradedPrice || last?.lastTradedPrice || last?.closePrice || 0;
    const todayPrevClose =
      daily?.previousClose || last?.previousDayClosePrice || 0;
    const todayOpen = daily?.openPrice || last?.openPrice || 0;
    const todayHigh = daily?.highPrice || last?.highPrice || 0;
    const todayLow = daily?.lowPrice || last?.lowPrice || 0;
    const todayVol = daily?.totalTradeQuantity || last?.totalTradedQuantity || 0;

    if (todayLtp > 0 && todayPrevClose > 0) {
      const synthetic = generateSyntheticCandles(
        todayPrevClose,
        todayOpen,
        todayHigh,
        todayLow,
        todayLtp,
        todayVol,
      );
      if (synthetic.length > 0) {
        // Replace last candle with real data, keep synthetics before it
        return [...synthetic.slice(0, -1), ...real.slice(-1)];
      }
    }
    return real;
  }, [sorted, daily, last]);''',
'''  // Real candles only — never fabricated. With fewer than 22 real candles
  // the signal/breakout panels stay hidden (they need real history).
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
  );''')

# Signal/breakout only when enough REAL candles exist (22+).
rep('''  const signal: Signal | null = useMemo(
    () => (candles.length ? generateSignal(candles, ltp) : null),
    [candles, ltp],
  );
  const brk: Breakout | null = useMemo(
    () => (candles.length ? breakout(candles, ltp) : null),
    [candles, ltp],
  );''',
'''  const signal: Signal | null = useMemo(
    () => (candles.length >= 22 ? generateSignal(candles, ltp) : null),
    [candles, ltp],
  );
  const brk: Breakout | null = useMemo(
    () => (candles.length >= 22 ? breakout(candles, ltp) : null),
    [candles, ltp],
  );''')

# ── 2) Mobile stock page: real candles only ──
rep('src/app/m/stock/[symbol]/page.tsx',
    'import { generateSyntheticCandles } from "@/lib/syntheticCandles";\n', '')

rep('''  const candles: Candle[] = useMemo(() => {
    const real = sorted.map((c) => ({
      high: c.highPrice,
      low: c.lowPrice,
      close: c.closePrice,
      volume: c.totalTradedQuantity,
    }));
    if (real.length >= 22) return real;
    const todayLtp = daily?.lastTradedPrice || last?.lastTradedPrice || last?.closePrice || 0;
    const todayPrevClose = daily?.previousClose || last?.previousDayClosePrice || 0;
    const todayOpen = daily?.openPrice || last?.openPrice || 0;
    const todayHigh = daily?.highPrice || last?.highPrice || 0;
    const todayLow = daily?.lowPrice || last?.lowPrice || 0;
    const todayVol = daily?.totalTradeQuantity || last?.totalTradedQuantity || 0;
    if (todayLtp > 0 && todayPrevClose > 0) {
      const synthetic = generateSyntheticCandles(todayPrevClose, todayOpen, todayHigh, todayLow, todayLtp, todayVol);
      if (synthetic.length > 0) {
        return [...synthetic.slice(0, -1), ...real.slice(-1)];
      }
    }
    return real;
  }, [sorted, daily, last]);''',
'''  // Real candles only — never fabricated. Signal/breakout need 22+.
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
  );''')

rep('''  const signal: Signal | null = useMemo(
    () => (candles.length ? generateSignal(candles, ltp) : null),
    [candles, ltp],
  );
  const brk: Breakout | null = useMemo(
    () => (candles.length ? breakout(candles, ltp) : null),
    [candles, ltp],
  );''',
'''  const signal: Signal | null = useMemo(
    () => (candles.length >= 22 ? generateSignal(candles, ltp) : null),
    [candles, ltp],
  );
  const brk: Breakout | null = useMemo(
    () => (candles.length >= 22 ? breakout(candles, ltp) : null),
    [candles, ltp],
  );''')

# ── 3) deep-research API: real candles from the chart store, else skip ──
p = pathlib.Path('src/app/api/deep-research/route.ts')
s = p.read_text(encoding='utf-8')
i0 = s.index('// ─── Generate Synthetic Candles')
i1 = s.index('// ─── Main API')
s = s[:i0] + '''// ─── Real candles from the chart store (never fabricated) ────────────────────
// Signals are only produced for stocks with at least 22 real daily bars.
// Stocks without real history are skipped, not padded with invented candles.
async function realCandles(symbol: string): Promise<Candle[]> {
  try {
    const { getDailyBars } = await import("@/lib/charting/store");
    const rows = await getDailyBars(symbol.toUpperCase(), 0, 0, 260);
    return rows
      .filter((r) => r.close != null && Number(r.close) > 0)
      .map((r) => ({
        time: Date.parse(`${r.tradeDate}T00:00:00Z`),
        open: Number(r.open ?? r.close),
        high: Number(r.high ?? r.close),
        low: Number(r.low ?? r.close),
        close: Number(r.close),
        volume: r.volume ?? 0,
      }));
  } catch {
    return [];
  }
}

''' + s[i1:]

old_layer = '''    // Layer 2 & 3: Analyze each stock and generate signals
    const signals: Signal[] = stocks.map(stock => {
      const candles = syntheticCandles(stock.ltp, stock.change, 60);
      return generateSignal(
        stock.symbol,
        stock.securityName || stock.symbol,
        stock.ltp,
        stock.change,
        stock.percentageChange,
        candles
      );
    });'''
new_layer = '''    // Layer 2 & 3: Analyze each stock from its REAL stored candles.
    // Stocks with fewer than 22 real daily bars are skipped entirely —
    // no signal is invented for them.
    const signalList: Signal[] = [];
    for (const stock of stocks) {
      const candles = await realCandles(stock.symbol);
      if (candles.length < 22) continue;
      signalList.push(generateSignal(
        stock.symbol,
        stock.securityName || stock.symbol,
        stock.ltp,
        stock.change,
        stock.percentageChange,
        candles
      ));
    }
    const signals = signalList;'''
assert old_layer in s
s = s.replace(old_layer, new_layer, 1)
p.write_text(s, encoding='utf-8')

# ── 4) udf.ts intraday: drop the one-candle-per-day invention ──
p = pathlib.Path('src/lib/charting/udf.ts')
s = p.read_text(encoding='utf-8')

old_fn_start = s.index('/**\n * Full intraday series:')
old_fn_end = s.index('function intradayPayload')
old_fn = s[old_fn_start:old_fn_end]
new_fn = '''/**
 * Full intraday series from REAL minute candles only:
 *  - today's session ticks from the NEPSE graph (grouped to the requested
 *    minute size), merged with the 30s live-sync candles in the DB;
 *  - earlier days contribute ONLY their real accumulated minute candles.
 *
 * No day candle is ever placed on the intraday chart and no bar is
 * invented: a minute with no real tick does not exist in the output.
 * `want` keeps only the newest bars, so the caller can ask for 5000+
 * candles and still only carry real rows that exist.
 */
async function buildFullIntraday(opts: {
  symbol: string;
  kind: string | null;
  minutes: number;
  todayBars: AggBar[];
  fromSec: number;
  toSec: number;
  countback?: number;
  dayRows?: BarRow[];
}): Promise<AggBar[]> {
  const { symbol, minutes, todayBars, fromSec, toSec, countback } = opts;
  void symbol;
  const want = countback && countback > 0 ? countback : 5000;
  const todayStart = todayBars.length ? nptDayStartUtcSec(todayBars[0].t) : 0;

  // Real accumulated minute candles from earlier days (live sync writes
  // them). Days without minute candles simply do not appear — the chart
  // is never padded with a fabricated day candle.
  let pastMinutes: Array<{ ts: number; open: number; high: number; low: number; close: number; volume: number }> = [];
  try {
    const raw = await getIntradayCandles(symbol.toUpperCase(), undefined, todayStart ? todayStart - 1 : undefined, 40000);
    pastMinutes = raw
      .map((r) => ({ ts: r.ts, open: r.open, high: r.high, low: r.low, close: r.close, volume: r.volume }))
      .filter((r) => Number.isFinite(r.close) && r.close > 0);
  } catch {
    pastMinutes = [];
  }
  const pastAgg = pastMinutes.length ? aggregateIntraday(pastMinutes, minutes) : [];

  let bars = [...pastAgg, ...todayBars].sort((a, b) => a.t - b.t);

  // de-dup on identical timestamps
  const seen = new Map<number, AggBar>();
  for (const b of bars) {
    const cur = seen.get(b.t);
    if (!cur) seen.set(b.t, { ...b });
    else {
      cur.h = Math.max(cur.h, b.h);
      cur.l = Math.min(cur.l, b.l);
      cur.c = b.c;
      cur.v = cur.v == null || b.v == null ? cur.v ?? b.v : cur.v + b.v;
    }
  }
  bars = [...seen.values()].sort((a, b) => a.t - b.t);

  if (fromSec > 0) bars = bars.filter((b) => b.t + minutes * 60 > fromSec);
  if (toSec > 0) bars = bars.filter((b) => b.t <= toSec);
  if (bars.length > want) bars = bars.slice(-want);
  return bars;
}

'''
s = s[:old_fn_start] + new_fn + s[old_fn_end:]
p.write_text(s, encoding='utf-8')
print('fixfake ok')
