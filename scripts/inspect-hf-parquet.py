import io, urllib.request, sys
import pyarrow.parquet as pq

urls = {
    "2026-12-11": "https://huggingface.co/datasets/AnkitSanjyal/nepse-market-data/resolve/main/bars_1m/business_date=2026-12-11/part-0.parquet",
    "2026-08-19": "https://huggingface.co/datasets/AnkitSanjyal/nepse-market-data/resolve/main/bars_1m/business_date=2026-08-19/part-0.parquet",
}
for date, url in urls.items():
    req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
    data = urllib.request.urlopen(req, timeout=120).read()
    print(date, "bytes", len(data))
    pf = pq.ParquetFile(io.BytesIO(data))
    print("schema:", pf.schema_arrow)
    print("rows:", pf.metadata.num_rows)
    t = pf.read()
    d = t.to_pylist()
    print("sample:", d[:3])
    print("last:", d[-1:])
    syms = sorted(set(r.get("symbol") or r.get("scrip") or "" for r in d[:5000]))
    print("distinct symbols (first 5000 rows):", len(syms), syms[:10])
    cols = t.column_names
    print("columns:", cols)
    # NEPSE index present?
    for c in cols:
        if "symbol" in c.lower() or "scrip" in c.lower():
            vals = t.column(c).to_pylist()
            idx = [v for v in vals if v and "NEPSE" in str(v).upper() and len(str(v)) < 20]
            print("index-like symbols:", sorted(set(idx))[:20])
