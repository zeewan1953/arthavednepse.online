import pathlib

p = pathlib.Path("src/components/chart/TradingChart.tsx")
lines = p.read_text(encoding="utf-8").splitlines(keepends=True)

def block_end(i):
    for j in range(i + 2, min(len(lines), i + 60)):
        if lines[j].rstrip("\n") == "      )}":
            return j
    raise SystemExit("no end")

idxs = [i for i, ln in enumerate(lines) if ln.rstrip("\n") == "      {/* draw menu */}"]
print("draw starts:", [i + 1 for i in idxs])
assert len(idxs) == 2
dup = idxs[0]
end = block_end(dup)
print("removing", dup + 1, "to", end + 1)
del lines[dup:end + 1]
text = "".join(lines)
assert text.count('openMenu === "draw"') == 1
p.write_text(text, encoding="utf-8")
print("DRAW_DEDUPE_OK")
for marker in ["Chart type", "settings menu", "draw menu", "indicator menu", "symbol search"]:
    print(marker, text.count(marker))
