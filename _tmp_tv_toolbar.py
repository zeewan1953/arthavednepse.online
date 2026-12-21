import pathlib

p = pathlib.Path("src/components/chart/TradingChart.tsx")
t = p.read_text(encoding="utf-8")

toolbar_start = t.index("      {/* ── toolbar ── */}")
type_start = t.index("      {/* chart type menu */}")
ind_start = t.index("      {/* indicator menu */}")
legend_start = t.index("      {/* legend + active indicators */}")
chart_start = t.index("      {/* chart: small white")
footer_start = t.index("      {/* footer note:")

toolbar = t[toolbar_start:type_start]
type_draw = t[type_start:ind_start]
ind_search = t[ind_start:legend_start]
legend = t[legend_start:chart_start]
chart = t[chart_start:footer_start]

# --- small chart height: overlay header needs room ---
old_h = "const holderHeight = expanded ? 620 : 150;"
assert old_h in t
t = t.replace(old_h, "const holderHeight = expanded ? 620 : 340;", 1)

# refresh chart segment after height change (same text otherwise)
chart = chart.replace("<div ref={holderRef} style={{ height: holderHeight }} />",
                      "<div ref={holderRef} style={{ height: holderHeight }} />", 1)

# --- flat TV-style button helper ---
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
assert old_btn in t, "btn helper not found"
t = t.replace(old_btn, new_btn, 1)

# --- toolbar becomes a floating header INSIDE the chart ---
old_outer = '<div className={`flex flex-wrap items-center gap-1 border-b px-2 py-1.5 border-border`}>'
assert old_outer in toolbar, "toolbar outer not found"
toolbar = toolbar.replace(
    old_outer,
    '<div className="absolute inset-x-0 top-0 z-20 flex flex-wrap items-center gap-0.5 border-b border-border/60 bg-surface/90 px-2 py-1 backdrop-blur-sm">',
    1,
)

# search icon: plain muted, not blue pill look
toolbar = toolbar.replace('<span className="text-primary">⌕</span>',
                          '<span className="text-muted">⌕</span>', 1)

# timeframe: dropdown -> inline TV row of text buttons
tf_start = toolbar.index('        <div className="relative">')
tf_end_marker = '        <button onClick={() => setOpenMenu(openMenu === "type"'
tf_end = toolbar.index(tf_end_marker)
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
toolbar = toolbar[:tf_start] + new_tf + toolbar[tf_end:]

# chart type button: icon only (TV style), name in title
type_btn_start = toolbar.index(tf_end_marker)
ind_btn_marker = '        <button onClick={() => setOpenMenu(openMenu === "ind"'
type_btn_end = toolbar.index(ind_btn_marker)
new_type_btn = """        <button onClick={() => setOpenMenu(openMenu === "type" ? null : "type")} className={btn()} title={chartTypeName(chartType)} aria-label={`Chart type: ${chartTypeName(chartType)}`}>
          <ChartTypeIcon t={chartType} active={false} /><span className="text-[8px]">▾</span>
        </button>

"""
toolbar = toolbar[:type_btn_start] + new_type_btn + toolbar[type_btn_end:]

# --- menus anchor inside the chart, under the floating header ---
assert "left-[200px] top-[38px]" in type_draw
type_draw = type_draw.replace("left-[200px] top-[38px]", "left-[150px] top-9", 1)
assert "right-2 top-[38px]" in type_draw
type_draw = type_draw.replace("right-2 top-[38px]", "right-2 top-9", 1)
old_draw_menu = '<div className={`${menu} top-[38px]`}>'
assert old_draw_menu in type_draw
type_draw = type_draw.replace(
    old_draw_menu,
    '<div className={`${menu} left-[220px] top-9 max-h-[calc(100%-3rem)] overflow-y-auto`}>',
    1,
)

# --- legend becomes a floating overlay under the header (TV style) ---
leg_outer_start = legend.index('<div className={`flex flex-wrap items-center gap-x-3')
leg_outer_end = legend.index('text-muted`}>', leg_outer_start) + len('text-muted`}>')
new_leg_outer = '<div className="pointer-events-none absolute left-2 top-[54px] z-20 flex max-w-[calc(100%-1rem)] flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[10px] text-muted sm:top-9">'
legend = legend[:leg_outer_start] + new_leg_outer + legend[leg_outer_end:]
old_chip = 'className="rounded px-1 hover:bg-primary/15"'
assert old_chip in legend
legend = legend.replace(old_chip, 'className="pointer-events-auto rounded px-1 hover:bg-primary/15"', 1)

# --- assemble: floating header + legend + menus go INSIDE the chart box ---
insert_after = "<div ref={holderRef} style={{ height: holderHeight }} />"
assert insert_after in chart
inserts = insert_after + "\n\n" + toolbar.rstrip() + "\n\n" + type_draw.rstrip() + "\n\n" + legend.rstrip()
chart = chart.replace(insert_after, inserts, 1)

new_t = t[:toolbar_start] + ind_search + chart + t[footer_start:]
assert new_t.count("holderHeight = expanded ? 620 : 340;") == 1
assert new_t.index("absolute inset-x-0 top-0 z-20 flex flex-wrap") > new_t.index("{/* chart: small white")
p.write_text(new_t, encoding="utf-8")
print("TV_TOOLBAR_OK")
print("toolbar inside chart:", new_t.index("absolute inset-x-0 top-0 z-20") > new_t.index("{/* chart: small white"))
