import pathlib

p = pathlib.Path("src/components/chart/TradingChart.tsx")
lines = p.read_text(encoding="utf-8").splitlines(keepends=True)

def find_all(pred):
    return [i for i, ln in enumerate(lines) if pred(ln.rstrip("\n"))]

# first occurrence of the top-level (non-inside-chart) type and settings blocks:
# they sit BEFORE the chart div block. The chart div begins at the "chart: small white" comment.
chart_i = next(i for i, ln in enumerate(lines) if "chart: small white NEPSE-style box" in ln)
print("chart comment line:", chart_i + 1)

def block_end(i):
    # menu block ends at the line containing only "      )}" following a "      {openMenu" block
    # find the next line that is exactly "      )}" after i
    for j in range(i + 2, min(len(lines), i + 60)):
        if lines[j].rstrip("\n") == "      )}":
            return j
    raise SystemExit("no end")

idxs = [i for i, ln in enumerate(lines) if ln.rstrip("\n") == "      {/* chart type menu */}"]
print("type menu starts:", [i + 1 for i in idxs])
assert len(idxs) == 2
dup = idxs[0]  # the top-level duplicate (before the chart block)
dup_end = block_end(dup)
print("removing lines", dup + 1, "to", dup_end + 1)

# also remove the settings duplicate that precedes it? No - settings top-level is fine (it anchors right-2 top-9 inside section; but section overflow hidden; keep only chart-inside one?). Decide:
# We keep BOTH settings? That duplicates too. Find settings starts and remove the one before chart comment.
sidxs = [i for i, ln in enumerate(lines) if ln.rstrip("\n") == "      {/* settings menu */}"]
print("settings starts:", [i + 1 for i in sidxs])
# remove the one before chart comment (dup region) if present
remove_ranges = [(dup, dup_end)]
if len(sidxs) == 2:
    s0 = sidxs[0]
    if s0 < chart_i:
        s_end = block_end(s0)
        # but settings block is AFTER type block; ensure range does not overlap type range
        assert s0 > dup_end, (s0, dup_end)
        remove_ranges.append((s0, s_end))
        print("removing settings lines", s0 + 1, "to", s_end + 1)

new = list(lines)
for a, b in sorted(remove_ranges, reverse=True):
    del new[a:b + 1]

text = "".join(new)
assert text.count('aria-label="Chart type"') == 1, text.count('aria-label="Chart type"')
p.write_text(text, encoding="utf-8")
print("DEDUPE_OK")
print("type menus:", text.count('aria-label="Chart type"'))
print("toolbar count:", text.count("absolute inset-x-0 top-0 z-20"))
