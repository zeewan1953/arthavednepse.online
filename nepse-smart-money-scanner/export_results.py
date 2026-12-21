"""Export scanner Top-N results to JSON for the Next.js Mercury Engine."""
from __future__ import annotations
import json, sys
from datetime import datetime, timezone
from pathlib import Path
BASE = Path(__file__).resolve().parent
sys.path.insert(0, str(BASE))
from scanner.ranking_engine import scan_all

OUT = BASE.parent / "data" / "scanner_results.json"
results = scan_all(top_n=20)
OUT.parent.mkdir(parents=True, exist_ok=True)
payload = {"generated_at": datetime.now(timezone.utc).isoformat(), "count": len(results), "top": results}
OUT.write_text(json.dumps(payload, default=str, indent=2))
print("wrote", OUT, len(results))