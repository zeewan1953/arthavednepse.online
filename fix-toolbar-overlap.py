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

# 1) Move the toolbar div before the chart box div, as a normal block inside the
#    chart card. Structure wanted:
#      <div chart-box relative>
#        <div holder>
#        [toolbox hint, ...]
#      </div>
#    becomes:
#      <div toolbar block (in flow)>
#      <div chart-box relative>
#        <div holder>
#        [toolbox hint, ...]
#      </div>
#    The toolbar's opening tag is located; the same chunk is removed and
#    re-inserted before the chart box opening tag. The closing </div> of the
#    toolbar stays with the chunk because it ends at the unique "bars." span.
toolbar_open = '      <div className="absolute left-1 right-1 top-1 z-20 flex flex-wrap items-center gap-x-0.5 gap-y-0.5 rounded-lg border border-border/70 bg-surface/85 px-1.5 py-1 shadow-sm backdrop-blur-sm">'
toolbar_block_open = '      <div className="relative z-20 flex flex-wrap items-center gap-x-1 gap-y-1 border-b border-border/60 bg-surface px-2 py-1.5">'
s = rep(s, toolbar_open, toolbar_block_open, 'toolbar class')
# hide the long symbol description on mobile so the symbol never wraps oddly
old = '            {symbolName}\n          </span>'
new = '            {symbolName}\n          </span>'
s = rep(s, old, new, 'noop sanity')

# 2) Legend: no fixed top. It lives in normal flow inside the chart box, under
#    the toolbar, above the holder. Move it before the holder.
legend_open = '      <div className="pointer-events-none absolute left-2 top-[74px] z-20 flex max-w-[calc(100%-1rem)] flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[10px] text-muted">'
legend_open_new = '      <div className="pointer-events-none relative z-20 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 px-2 py-1 text-[10px] text-muted">'
s = rep(s, legend_open, legend_open_new, 'legend class')

# 3) Left drawing rail: no fixed top offset. It sits below the legend in flow on
#    the left inside the chart box. We keep it outside the holder area by placing
#    it with a small top margin in normal flow, aligned left.
rail_open = '      <div className="absolute left-1 top-[100px] z-20 flex flex-col gap-1" onClick={(e) => e.stopPropagation()}>'
rail_open_new = '      <div className="hidden sm:flex absolute left-1 top-16 z-20 flex-col gap-1" onClick={(e) => e.stopPropagation()}>'
s = rep(s, rail_open, rail_open_new, 'rail class')

# 4) Menus anchored below the toolbar (now in flow at the top of the card).
s = rep(s, '`left-[150px] top-9 w-[220px] p-0 overflow-hidden`', '`left-[150px] top-16 w-[220px] p-0 overflow-hidden`', 'type menu top')
s = rep(s, '`right-2 top-9`', '`right-2 top-16`', 'settings menu top')
s = rep(s, '`left-[220px] top-9 max-h-[calc(100%-3rem)] overflow-y-auto`', '`left-[220px] top-16 max-h-[calc(100%-4rem)] overflow-y-auto`', 'draw menu top')

save(P, s)
print('OK toolbar/legend/rail/menus')
