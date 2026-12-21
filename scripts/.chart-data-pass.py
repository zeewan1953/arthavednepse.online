from pathlib import Path
p=Path("src/lib/engines/service.ts");s=p.read_text(encoding="utf-8-sig").replace('const v=scannerValidation(),h=v.holdout;','const v=scannerValidation(),h="holdout" in v?v.holdout:undefined;')
s=s.replace('const points=indicatorPoints(bars),decision=evaluateVenus(bars,points,bars.length-1,market.get(last.date));','const points=indicatorPoints(s.bars),decision=evaluateVenus(s.bars,points,s.bars.length-1,market.get(last.date));')
p.write_text(s,encoding="utf-8")
p=Path("src/lib/scanner2/portfolio.ts");s=p.read_text(encoding="utf-8-sig").replace('date+"T10:00:00+05:45"','date+"T11:00:00+05:45"');p.write_text(s,encoding="utf-8")
p=Path("src/components/cosmic/CosmicUniverse.tsx");s=p.read_text(encoding="utf-8-sig")
a=s.index('type DisplaySettings =');b=s.index('export default function CosmicUniverse',a);s=s[:a]+s[b:]
s=s.replace('  const [settings, setSettings] = useState<DisplaySettings>(defaults);\n  const [loaded, setLoaded] = useState(false);\n','')
s=s.replace('  const motion = settings.motion && !reduced;','  const motion = !reduced;')
a=s.index('    try {\n      const saved = JSON.parse(localStorage');b=s.index('    const media =',a);s=s[:a]+s[b:]
a=s.index('  useEffect(() => {\n    if (loaded)');b=s.index('  const cancel =',a);s=s[:a]+s[b:]
a=s.index('        <details className={styles.displayControls}>');b=s.index('        </details>',a)+len('        </details>');s=s[:a]+s[b:]
s=s.replace('settings.brightness / 100','0.7')
p.write_text(s,encoding="utf-8")
p=Path("src/lib/charting/nepse-direct.ts");s=p.read_text(encoding="utf-8-sig")
s=s.replace('''        const open = positive(r.openPrice) ?? close;
        const high = positive(r.highPrice) ?? close;
        const low = positive(r.lowPrice) ?? close;''','''        const open = positive(r.openPrice);
        const high = positive(r.highPrice);
        const low = positive(r.lowPrice);
        if (open == null || high == null || low == null || high < Math.max(open, close) || low > Math.min(open, close)) continue;''')
s=s.replace('''        out.push({
          tradeDate: date,
          open: positive(r.openIndex) ?? close,
          high: positive(r.highIndex) ?? close,
          low: positive(r.lowIndex) ?? close,''','''        const open=positive(r.openIndex),high=positive(r.highIndex),low=positive(r.lowIndex);
        if(open==null||high==null||low==null||high<Math.max(open,close)||low>Math.min(open,close))continue;
        out.push({
          tradeDate: date,
          open,
          high,
          low,''')
p.write_text(s,encoding="utf-8")
p=Path("src/lib/dual-source.ts");s=p.read_text(encoding="utf-8-sig")
s=s.replace('''    if (!Number.isFinite(ts) || !Number.isFinite(close) || close <= 0) continue;
    out.push({
      ts: Math.floor(ts),
      open: Number(r.open) > 0 ? Number(r.open) : close,
      high: Number(r.high) > 0 ? Number(r.high) : close,
      low: Number(r.low) > 0 ? Number(r.low) : close,''','''    const open=Number(r?.open),high=Number(r?.high),low=Number(r?.low);
    if (!Number.isFinite(ts) || ![open,high,low,close].every(n=>Number.isFinite(n)&&n>0) ||
      high<Math.max(open,close)||low>Math.min(open,close)) continue;
    out.push({
      ts: Math.floor(ts),
      open,
      high,
      low,''')
p.write_text(s,encoding="utf-8")
p=Path("src/lib/charting/index-history.ts");s=p.read_text(encoding="utf-8-sig")
s=s.replace('''        o: num(r.open) ?? num(r.close) ?? 0,
        h: num(r.high) ?? num(r.close) ?? 0,
        l: num(r.low) ?? num(r.close) ?? 0,''','''        o: num(r.open) ?? 0,
        h: num(r.high) ?? 0,
        l: num(r.low) ?? 0,''')
s=s.replace('.filter((b) => b.c > 0 && isNepseTradingDay(b.date))','.filter((b) => b.o>0&&b.l>0&&b.c>0&&b.h>=Math.max(b.o,b.c)&&b.l<=Math.min(b.o,b.c)&&isNepseTradingDay(b.date))',1)
p.write_text(s,encoding="utf-8")

