# AXION setup scanner and paper research

The scanner uses completed daily equity OHLCV and the NEPSE index. Entries use only data available at the signal close. A breakout references the preceding 20 sessions and must close near that resistance with volume confirmation. Pullbacks require a rebound near EMA21. A next-session entry can be missed. The score is a ranking.

## Validation

Run `npm run backtest:scanner` from the project directory. The script reads the configured chart database and recent app index data, then writes `audit/scanner_entry_validation.json`. It uses 2012–2019 for training, 2020–2022 for validation, and 2023 onward for the latest-period diagnostic. The historical split is retrospective. `--cached` reuses the local research snapshot for the same cutoff and should only be used when intentionally rechecking identical data.

The selection rule requires at least 30 trades and profit factor above 1 in both earlier periods. If none qualifies, the baseline is reported for diagnosis. Publication additionally requires at least 30 latest-period trades, a 70% win rate and positive return with profit factor above 1. A rules-version match is required. Signals are withheld when these checks fail.

Paper research uses the same entry rules and portfolio simulator. It records completed sessions in `data/axion_scanner_paper.db`. The older paper ledger is preserved and its timer is no longer started. The new ledger is experimental while validation fails. It does not place live orders. Missing sessions are recorded when available without inventing historical signals. A rules-version mismatch preserves the existing ledger and pauses updates.

## Simulation assumptions

Starting capital is NPR 1,000,000. The simulator permits five positions, up to 10% of equity per position and 0.5% planned risk per trade. It estimates 0.3% fees per side and 0.1% slippage. Entry occurs in the next indexed session within the stated zone. Limit orders reserve cash and slots before their fill is known. Stops take precedence on ambiguous daily bars, targets start after the entry session, and the full position exits at T1 or after ten observed sessions. T2 is informational. New entries pause after a 2% daily loss and halt after 10% drawdown. Backtests liquidate remaining positions at the final mark.

Current listings can introduce survivorship bias. Daily bars cannot establish actual fills. Corporate actions, settlement, price-limit queues, market impact and precise fees are not modeled. Historical results do not guarantee future returns.

## Local operation

The local process checks live data every 20 seconds during market hours using the existing source checks. The scanner refreshes its daily calculation every five minutes and serves the last result while refreshing. The browser checks cached quotes every ten seconds. Feed checks can be delayed by the upstream source. The paper process runs once per minute and only records matching completed sessions with sufficient stock coverage.
