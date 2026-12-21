import numpy as np
import pandas as pd
from scanner.risk_manager import compute_risk


def make_df(n=60):
    close = np.linspace(100, 120, n)
    high = close + 2
    low = close - 2
    return pd.DataFrame({"close": close, "high": high, "low": low, "volume": np.ones(n) * 1000})


def test_risk():
    df = make_df()
    pa = {"support": 95.0, "resistance": 125.0}
    fib = {"available": True, "levels": {"0.618": 118.0, "0.50": 110.0}}
    r = compute_risk(df, fib, pa)
    assert r["available"] is True
    assert r["stop_loss"] < r["entry"]
    assert r["target1"] > r["entry"]
    assert r["risk_reward"] > 0