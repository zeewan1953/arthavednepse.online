import pathlib

p = pathlib.Path("src/components/chart/TradingChart.tsx")
lines = p.read_text(encoding="utf-8").splitlines(keepends=True)

def onebased(n):
    n += 1
    return n

# locate markers by exact content
L = -1
bar = 0
for i, ln in enumerate(lines):
    s = ln.rstrip("\n")
    if s == "      {/* ── toolbar ── */}":
        L = i  # 0-based index of toolbar comment line
    if s == "      {/* chart type menu */}":
        bar = i
    if bar and s == "      {/* chart: small white NEPSE-style box by default; click to expand + unlock */}":
        chart = i
    if bar and s == "      {/* footer note: one short line */}":
        footer = i

print("markers", L, bar, chart, footer)
assert L >= 0 and bar > L and chart > bar and footer > chart

toolbar_raw = "".join(lines[L:bar])
types_raw = "".join(lines[bar:chart])
legend_raw = "".join(lines[chart:footer])
chart_raw_lines = [ln.rstrip("\n") for ln in lines[chart:footer]]
# sanity: legend block must appear before chart div inside this slice? chart_raw here is the CHART div block only
assert '<div ref={holderRef}' in "".join(lines[chart:footer])

# ---- read current chart block & legend block from the ORIGINAL slices ----
# types_raw here wrongly includes legend; split it properly:
legend_start_rel = None
tls = types_raw.splitlines(keepends=True)
for j, ln in enumerate(tls):
    if ln.rstrip("\n") == "      {/* legend + active indicators */}":
        legend_start_rel = j
        break
assert legend_start_rel is not None
types_raw = "".join(tls[:legend_start_rel])
legend_raw = "".join(tls[legend_start_rel:])
chart_raw = "".join(lines[chart:footer])

print("types lines", types_raw.count("\n"), "legend lines", legend_raw.count("\n"), "chart lines", chart_raw.count("\n"))

# ---- 1) height ----
t = p.read_text(encoding="utf-8")
old_h = "const holderHeight = expanded ? 620 : 150;"
assert old_h in t
t = t.replace(old_h, "const holderHeight = expanded ? 620 : 340;", 1)

# ---- 2) btn helper ----
old_btn = """  const btn = (active = false) =>
    `px-2 py-1 rounded text-[11px] font-semibold transition ${
      active
        ? "bg-primary text-text-inverse"
        : dark
          ? "text-muted hover:bg-surface-hover hover:text-foreground"
          : "text-muted hover:bg-surface-hover hover:text-foreground"
    }`;"""
new_btn = """  const btn = (active = false) =>
    `px-1.5 py-1 rounded-[3px] text-[11px] font-medium transition ${
      active
        ? "bg-surface-hover font-bold text-foreground"
        : "text-muted hover:bg-surface-hover hover:text-foreground"
    }`;"""
assert old_btn in t
t = t.replace(old_btn, new_btn, 1)

# ---- 3) toolbar transforms ----
toolbar = toolbar_raw
old_outer = '<div className={`flex flex-wrap items-center gap-1 border-b px-2 py-1.5 border-border`}>'
assert old_outer in toolbar
toolbar = toolbar.replace(old_outer,
    '<div className="absolute inset-x-0 top-0 z-20 flex flex-wrap items-center gap-0.5 border-b border-border/60 bg-surface/90 px-2 py-1 backdrop-blur-sm">', 1)
toolbar = toolbar.replace('<span className="text-primary">⌕</span>', '<span className="text-muted">⌕</span>', 1)

tf_s = toolbar.index('        <div className="relative">')
type_btn_marker = '        <button onClick={() => setOpenMenu(openMenu === "type"'
tf_e = toolbar.index(type_btn_marker)
new_tf = """        <div className="ml-1 flex items-center" role="group" aria-label="Timeframe">
          {TIMEFRAMES.map((tf) => {
            const disabled = !tf.enabled || (kind === "index" && isIntradayRes(tf.key));
            const active = resolution === tf.key;
            return (
              <button
                key={tf.key}
                disabled={disabled}
                title={disabled ? "Not available for this chart" : tf.label}
                onClick={() => { if (!disabled) { setResolution(tf.key as Resolution); setOpenMenu(null); } }}
                className={`px-1.5 py-0.5 text-[11px] ${
                  active
                    ? "font-bold text-primary underline underline-offset-4"
                    : "text-muted hover:text-foreground"
                } ${disabled ? "cursor-not-allowed opacity-30" : ""}`}
              >
                {tf.label}
              </button>
            );
          })}
        </div>
        <span className="mx-1 hidden h-4 w-px bg-border sm:block" />

"""
toolbar = toolbar[:tf_s] + new_tf + toolbar[tf_e:]

ind_marker = '        <button onClick={() => setOpenMenu(openMenu === "ind"'
tb_s = toolbar.index(type_btn_marker)
tb_e = toolbar.index(ind_marker)
new_type_btn = """        <button onClick={() => setOpenMenu(openMenu === "type" ? null : "type")} className={btn()} title={chartTypeName(chartType)} aria-label={`Chart type: ${chartTypeName(chartType)}`}>
          <ChartTypeIcon t={chartType} active={false} /><span className="text-[8px]">▾</span>
        </button>

"""
toolbar = toolbar[:tb_s] + new_type_btn + toolbar[tb_e:]

# ---- 4) menus anchor inside chart ----
assert "left-[200px] top-[38px]" in types_raw
types_raw = types_raw.replace("left-[200px] top-[38px]", "left-[150px] top-9", 1)
assert "right-2 top-[38px]" in types_raw
types_raw = types_raw.replace("right-2 top-[38px]", "right-2 top-9", 1)
old_draw = '<div className={`${menu} top-[38px]`}>'
assert old_draw in types_raw
types_raw = types_raw.replace(old_draw,
    '<div className={`${menu} left-[220px] top-9 max-h-[calc(100%-3rem)] overflow-y-auto`}>', 1)

# ---- 5) legend overlay ----
leg_s = legend_raw.index('<div className={`flex flex-wrap items-center gap-x-3')
leg_e_marker = 'text-muted`}>'
leg_e = legend_raw.index(leg_e_marker, leg_s) + len(leg_e_marker)
legend_raw = legend_raw[:leg_s] + '<div className="pointer-events-none absolute left-2 top-[54px] z-20 flex max-w-[calc(100%-1rem)] flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[10px] text-muted sm:top-9">' + legend_raw[leg_e:]
assert 'className="rounded px-1 hover:bg-primary/15"' in legend_raw
legend_raw = legend_raw.replace('className="rounded px-1 hover:bg-primary/15"',
                                'className="pointer-events-auto rounded px-1 hover:bg-primary/15"', 1)

# ---- 6) assemble ----
holder = "<div ref={holderRef} style={{ height: holderHeight }} />"
assert holder in chart_raw
inserts = holder + "\n\n" + toolbar.rstrip() + "\n\n" + types_raw.rstrip() + "\n\n" + legend_raw.rstrip()
chart_raw = chart_raw.replace(holder, inserts, 1)

prefix = "".join(lines[:L])
suffix = "".join(lines[footer:])
new_t = prefix
# indicator/search blocks live between bar and legend in original order: bar -> ind/search -> legend -> chart
# types_raw currently holds: type+settings+draw+indicator+search  (everything from bar to legend exclusive)
# So: keep prefix..(original bar..legend) removed; insert ind/search (from inside types_raw) at top level BEFORE chart block
interior = types_raw
new_t = prefix + "\n" + interior + "\n" + chart_raw + "\n" + suffix
assert "absolute inset-x-0 top-0 z-20" in new_t
assert new_t.index("absolute inset-x-0 top-0 z-20") > new_t.index("{/* chart: small white")
assert new_t.count("absolute inset-x-0 top-0 z-20") == 1
p.write_text(new_t, encoding="utf-8")
print("TV2_OK")
print("lines", new_t.count("\n") + 1)
