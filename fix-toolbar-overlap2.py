import io, sys

P = 'src/components/chart/TradingChart.tsx'

def load(p):
    return io.open(p, encoding='utf-8').read().replace('\r\n', '\n')

def save(p, s):
    io.open(p, 'w', encoding='utf-8', newline='').write(s.replace('\n', '\r\n'))

def rep(s, old, new, label):
    if old not in s:
        print('NOT FOUND:', label)
        sys.exit(1)
    return s.replace(old, new, 1)

s = load(P)

# --- 0) guard: must be inside the chart card section ---
if 'ref={wrapRef}' not in s:
    print('wrapRef missing'); sys.exit(1)

# --- 1) toolbar class: floating absolute -> normal block at top of the card ---
s = rep(
    s,
    '<div className="absolute left-1 right-1 top-1 z-20 flex flex-wrap items-center gap-x-0.5 gap-y-0.5 rounded-lg border border-border/70 bg-surface/85 px-1.5 py-1 shadow-sm backdrop-blur-sm">',
    '<div className="relative z-20 flex flex-wrap items-center gap-x-1 gap-y-1 border-b border-border/60 bg-surface px-2 py-1.5">',
    'toolbar class',
)

# hide the long company name on small screens so the symbol row stays short
s = rep(
    s,
    'className={`max-w-[160px] truncate text-[10px] font-normal text-muted`}',
    'className={`hidden max-w-[160px] truncate text-[10px] font-normal text-muted sm:inline`}',
    'symbol name mobile',
)

# --- 2) move the toolbar block before the chart box (top of the card) ---
tb_start = s.find('      {/* ── toolbar ── */}')
tb_endmark = '\n      {/* chart type menu */}'
tb_end = s.find(tb_endmark, tb_start)
if tb_start < 0 or tb_end < 0:
    print('toolbar block markers not found'); sys.exit(1)
toolbar_seg = s[tb_start:tb_end].rstrip('\n')
s = s[:tb_start] + s[tb_end + 1:]
chart_box_mark = '      {/* chart: small white'
pos = s.find(chart_box_mark)
if pos < 0:
    print('chart box marker not found'); sys.exit(1)
s = s[:pos] + toolbar_seg + '\n\n' + s[pos:]

# --- 3) legend class: fixed top -> normal line inside the chart box ---
s = rep(
    s,
    '<div className="pointer-events-none absolute left-2 top-[74px] z-20 flex max-w-[calc(100%-1rem)] flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[10px] text-muted">',
    '<div className="pointer-events-none relative z-20 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 px-2 py-1 text-[10px] text-muted">',
    'legend class',
)

# --- 4) move the legend block before the holder (just under the toolbar) ---
lg_start = s.find('      {/* legend + active indicators */}')
lg_endmark = '\n        <svg'
lg_end = s.find(lg_endmark, lg_start)
if lg_start < 0 or lg_end < 0:
    print('legend block markers not found'); sys.exit(1)
legend_seg = s[lg_start:lg_end].rstrip('\n')
s = s[:lg_start] + s[lg_end + 1:]
holder_mark = '        <div ref={holderRef}'
pos = s.find(holder_mark)
if pos < 0:
    print('holder marker not found'); sys.exit(1)
s = s[:pos] + legend_seg + '\n' + s[pos:]

# --- 5) left drawing rail: hide on mobile (the Draw menu covers it); on desktop
#        keep it below the toolbar + legend ---
s = rep(
    s,
    '<div className="absolute left-1 top-[100px] z-20 flex flex-col gap-1" onClick={(e) => e.stopPropagation()}>',
    '<div className="absolute left-1 top-[104px] z-20 hidden flex-col gap-1 md:flex" onClick={(e) => e.stopPropagation()}>',
    'rail class',
)

# --- 6) dropdown menus now anchor to the chart box top (below toolbar+legend) ---
s = rep(s, '`left-[150px] top-9 w-[220px] p-0 overflow-hidden`',
           '`left-2 top-10 w-[220px] max-w-[calc(100%-1rem)] p-0 overflow-hidden`', 'type menu')
s = rep(s, '`right-2 top-9`', '`right-2 top-10`', 'settings menu')
s = rep(s, '`left-[220px] top-9 max-h-[calc(100%-3rem)] overflow-y-auto`',
           '`left-2 top-10 max-h-[calc(100%-3rem)] overflow-y-auto`', 'draw menu')

save(P, s)
print('OK')
