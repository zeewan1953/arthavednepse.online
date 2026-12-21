import pathlib

def rep(path, old, new):
    p = pathlib.Path(path)
    s = p.read_text(encoding='utf-8')
    assert old in s, (path, old[:70])
    p.write_text(s.replace(old, new, 1), encoding='utf-8')

# route: expose Claude/template explanation, keep nepaliText for detail.
rep('src/app/api/trade-plan/[symbol]/route.ts',
    'import { recordPlan } from "@/lib/tradePlanLedger";',
    'import { recordPlan } from "@/lib/tradePlanLedger";\nimport { explainPlan } from "@/lib/planExplain";')
rep('src/app/api/trade-plan/[symbol]/route.ts',
    ''' * All numbers are deterministic from real stored candles. The LLM layer is
 * not called here; the text below is the existing template explanation only.''',
    ''' * All numbers are deterministic from real stored candles. The explanation
 * layer (Claude when ANTHROPIC_API_KEY is set, otherwise the deterministic
 * Nepali template) only explains the JSON; it never changes a number.''')
rep('src/app/api/trade-plan/[symbol]/route.ts',
    '    return Response.json(\n      { plan, scenarios, nepaliText },',
    '    const explanation = plan.status === "NO_DATA" ? null : await explainPlan(plan).catch(() => null);\n    return Response.json(\n      { plan, scenarios, nepaliText, explanation },')

# ai-analysis page: Nepali notices in the loading steps.
rep('src/app/ai-analysis/page.tsx', 'const STEPS = ["Loading real candles", "Computing indicators", "Checking gate", "Running backtest"];',
    'const STEPS = ["वास्तविक मूल्य तथ्याङ्क लोड हुँदै", "सूचकहरू हिसाब हुँदै", "नियमहरू जाँच हुँदै", "विगतको परीक्षण हुँदै"];')

print('edits ok')
