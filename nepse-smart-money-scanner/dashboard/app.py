"""Streamlit dashboard for NEPSE Smart Money Scanner Pro."""
from __future__ import annotations

import os
import sys
from pathlib import Path

BASE = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(BASE))

import pandas as pd
import streamlit as st

from scanner.ranking_engine import scan_all, scan_symbol

st.set_page_config(page_title="NEPSE Smart Money Scanner Pro", layout="wide")

# query param handling for stock detail
params = st.query_params
view = params.get("view", "dashboard")
symbol_param = params.get("symbol")

st.title("NEPSE Smart Money Scanner Pro")

if view == "stock" and symbol_param:
    st.subheader(f"Stock Detail: {symbol_param}")
    data = scan_symbol(symbol_param.upper())
    st.json(data)
    if st.button("Back to Dashboard"):
        st.query_params.clear()
        st.rerun()
    st.stop()

st.sidebar.header("Scan")
top_n = st.sidebar.slider("Top N", 5, 50, 20)
run = st.sidebar.button("Run Scan")

if "results" not in st.session_state:
    st.session_state.results = None

if run:
    with st.spinner("Scanning market..."):
        st.session_state.results = scan_all(top_n=top_n)

res = st.session_state.results
if res is None:
    st.info("Click 'Run Scan' to scan the market.")
    st.stop()

# counts
all_syms = [r.get("symbol") for r in res]
st.metric("Scanned (Top)", len(res))
cats = {}
for r in res:
    cats[r.get("signal", "WEAK / SELL")] = cats.get(r.get("signal"), 0) + 1
cols = st.columns(len(cats) or 1)
for i, (k, v) in enumerate(cats.items()):
    cols[i].metric(k, v)

# build table
rows = []
for r in res:
    risk = r.get("risk", {}) or {}
    rows.append({
        "Symbol": r.get("symbol"),
        "Company": r.get("company_name"),
        "LTP": r.get("last_close"),
        "Daily %": r.get("daily_change_pct"),
        "Score": r.get("score"),
        "Signal": r.get("signal"),
        "RS": (r.get("indicators", {}).get("relative_strength", {}) or {}).get("score"),
        "Broker Net": (r.get("indicators", {}).get("broker_accumulation", {}) or {}).get("total_net_qty"),
        "EMA Trend": (r.get("indicators", {}).get("trend", {}) or {}).get("direction"),
        "Fib": (r.get("indicators", {}).get("fibonacci", {}) or {}).get("in_golden_zone"),
        "Volume": (r.get("indicators", {}).get("volume_obv", {}) or {}).get("obv_trend"),
        "Entry": risk.get("entry"),
        "SL": risk.get("stop_loss"),
        "T1": risk.get("target1"),
        "Chart": f"?view=stock&symbol={r.get('symbol')}",
    })
df = pd.DataFrame(rows)
st.dataframe(
    df,
    use_container_width=True,
    column_config={
        "Chart": st.column_config.LinkColumn("Chart", display_text="Chart"),
    },
    hide_index=True,
)

st.subheader("Stock Detail")
sel = st.selectbox("Select stock", [r.get("symbol") for r in res])
if sel:
    d = scan_symbol(sel)
    st.write(d)
    st.link_button("Open Chart", f"?view=stock&symbol={sel}")
