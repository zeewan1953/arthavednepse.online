import numpy as np
import pandas as pd
import pytest

from indicators.trend_engine import compute_trend
from indicators.fibonacci import compute_fib
from indicators.volume_obv import compute_volume_obv
from indicators.price_action import compute_price_action
from indicators.relative_strength import compute_rs


def make_df(n=120, trend=1.0):
    rng = np.random.default_rng(0)
    close = 100 + np.cumsum(rng.normal(0.1 * trend, 1, n))
    high = close + rng.uniform(0, 2, n)
    low = close - rng.uniform(0, 2, n)
    vol = rng.integers(1000, 5000, n)
    return pd.DataFrame({"close": close, "high": high, "low": low, "volume": vol})


def test_trend_available():
    df = make_df()
    r = compute_trend(df)
    assert r["available"] is True
    assert 0 <= r["score"] <= 20


def test_fib():
    df = make_df()
    r = compute_fib(df)
    assert r["available"] is True
    assert "levels" in r


def test_volume():
    df = make_df()
    r = compute_volume_obv(df)
    assert r["available"] is True
    assert 0 <= r["score"] <= 10


def test_price_action():
    df = make_df()
    r = compute_price_action(df)
    assert r["available"] is True
    assert 0 <= r["score"] <= 5


def test_rs():
    s = make_df(trend=1.2)
    i = make_df(trend=0.5)
    r = compute_rs(s, i)
    assert r["available"] is True
    assert 0 <= r["score"] <= 25


def test_missing_data():
    empty = pd.DataFrame()
    assert compute_trend(empty)["available"] is False
    assert compute_fib(empty)["available"] is False
    assert compute_volume_obv(empty)["available"] is False
    assert compute_price_action(empty)["available"] is False
    assert compute_rs(empty, empty)["available"] is False