# Fee-Buffered BE Walk-Forward, Sector Concentration & Leave-One-Sector-Out

Generated 2026-12-19T20:37:47.114Z. Runtime 34.8s.

## 1. Fee-buffered BE walk-forward

| Variant | W1 OOS N | W1 OOS PF | W2 OOS N | W2 OOS PF | W3 OOS N | W3 OOS PF | Pooled OOS PF | Pooled OOS Exp | Max DD % | MC p95 DD % | OVERFIT |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| unbuffered_1.0R | 4 | 0.08 | 20 | 0.06 | 16 | 0.55 | 1.20 | 100.69 | 15.2 | 11.45 | YES
| feebuf_1.0R | 4 | 0.08 | 20 | 0.06 | 16 | 0.57 | 1.24 | 114.2 | 14.92 | 10.94 | YES
| feebuf_1.2R | 4 | 0.08 | 20 | 0.06 | 16 | 1.02 | 1.35 | 163.05 | 14.91 | 10.26 | YES
| feebuf_1.5R | 4 | 0.08 | 20 | 0.06 | 15 | 1.04 | 1.35 | 164.85 | 15.04 | 10.22 | YES

unbuffered_1.0R: N 59, Win 38.98%, PF 1.20, Net 5940.75, DD 15.2%. MC p95 11.45%, ruin 0%.
feebuf_1.0R: N 59, Win 38.98%, PF 1.24, Net 6737.83, DD 14.92%. MC p95 10.94%, ruin 0%.
feebuf_1.2R: N 59, Win 40.68%, PF 1.35, Net 9619.84, DD 14.91%. MC p95 10.26%, ruin 0%.
feebuf_1.5R: N 58, Win 41.38%, PF 1.35, Net 9561.05, DD 15.04%. MC p95 10.22%, ruin 0%.

## 2. Sector cap (best variant)

Uncapped: N 59, PF 1.35, DD 14.91%, Net 9619.84.
Cap 2: N 54, PF 1.25, DD 14.73%, Net 6464.24.
Cap 3: N 56, PF 1.26, DD 14.91%, Net 7278.55.
Top 3 sector share (uncapped): 67.8%.

## 3. Leave-one-sector-out (best variant)

| Dropped sector | N | Win % | PF | Max DD % | Net Rs |
| --- | --- | --- | --- | --- | --- |
| Commercial Banks | 47 | 29.79 | 0.82 | 17.95 | -4613.77
| Hydro Power | 51 | 41.18 | 1.19 | 14.76 | 4739.21
| Microfinance | 57 | 43.86 | 1.51 | 12.2 | 12409.64

## 4. Promotion gates (best fee-buffered variant)

Best variant: feebuf_1.2R. Verdict: KEEP_BLOCKED. Failed: OVERFIT_RISK YES.

## 5. Telemetry

Rows written: 59. Total rows now: 951.

## 6. Limitations

- 500-bar cap per symbol (~2 years effective history).
- Fee buffer uses fixed 0.83% round-trip estimate.
- Sector cap counts concurrent open positions by sector in the capital accounting loop.