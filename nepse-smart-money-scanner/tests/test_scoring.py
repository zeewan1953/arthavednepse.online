from scanner.scoring_engine import compute_score


def test_full_score():
    comps = {
        "relative_strength": {"available": True, "score": 20, "max": 25},
        "broker_accumulation": {"available": True, "score": 20, "max": 25},
        "trend": {"available": True, "score": 15, "max": 20},
        "fibonacci": {"available": True, "score": 10, "max": 15},
        "volume_obv": {"available": True, "score": 8, "max": 10},
        "price_action": {"available": True, "score": 4, "max": 5},
    }
    r = compute_score(comps)
    assert r["total_score"] > 70
    assert r["signal"] in ("STRONG BUY", "BUY")
    assert r["missing"] == []


def test_missing_redistribution():
    comps = {
        "relative_strength": {"available": True, "score": 20, "max": 25},
        "broker_accumulation": {"available": False, "score": 0, "max": 25},
        "trend": {"available": True, "score": 15, "max": 20},
        "fibonacci": {"available": True, "score": 10, "max": 15},
        "volume_obv": {"available": True, "score": 8, "max": 10},
        "price_action": {"available": True, "score": 4, "max": 5},
    }
    r = compute_score(comps)
    assert "broker_accumulation" in r["missing"]
    assert r["normalized"] is True
    assert 0 <= r["total_score"] <= 100


def test_all_missing():
    comps = {k: {"available": False, "score": 0, "max": 1} for k in ["relative_strength", "trend"]}
    r = compute_score(comps)
    assert r["total_score"] == 0
    assert r["signal"] == "WEAK / SELL"