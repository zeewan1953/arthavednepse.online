from pathlib import Path
import json
for route,view in [("earth","EARTH"),("mercury","MERCURY"),("venus","VENUS")]:
 Path("src/app/"+route+"/page.tsx").write_text('import EngineWorkspace from "@/components/engines/EngineWorkspace";\n\nexport default function Page() {\n  return <EngineWorkspace view="'+view+'" />;\n}\n',encoding="utf-8")
p=Path("src/app/paper-trading/page.tsx");s=p.read_text(encoding="utf-8-sig")
s=s.replace('import { Logo } from "@/components/Logo";','import { Logo } from "@/components/Logo";\nimport EnginePaperPanel from "@/components/engines/EnginePaperPanel";')
s=s.replace('export default function PaperTradingPage() {','function ManualPaperTradingPage() {',1)
s+='\nexport default function PaperTradingPage() {\n  return <><EnginePaperPanel/><ManualPaperTradingPage/></>;\n}\n'
p.write_text(s,encoding="utf-8")
p=Path("src/components/cosmic/planets.ts");s=p.read_text(encoding="utf-8-sig").replace('label: "Engine (soon)"','label: "Engine"').replace('Venus SMC engine','Venus indicator engine').replace('Paper trading, scanner, scan board, worker health','Mercury and Venus signals, paper trading')
p.write_text(s,encoding="utf-8")
p=Path("src/instrumentation.ts");s=p.read_text(encoding="utf-8-sig").replace('    const { startScannerPaper } = await import("./lib/scanner2/paper-service");\n    startScannerPaper();\n','')
p.write_text(s,encoding="utf-8")
p=Path("src/app/api/cron/scan-execute/route.ts");s=p.read_text(encoding="utf-8-sig")
s=s.replace('import { autoCreatePaperOrders } from "@/lib/monitoring/auto-execute";','import { tickEnginePaper } from "@/lib/engines/paper";')
s=s.replace('const auto = await autoCreatePaperOrders();','const auto = await tickEnginePaper();')
p.write_text(s,encoding="utf-8")
p=Path("vercel.json");v=json.loads(p.read_text(encoding="utf-8-sig"))
v["crons"].append({"path":"/api/cron/engine-paper","schedule":"30 11 * * 1-5"})
p.write_text(json.dumps(v,indent=2)+"\n",encoding="utf-8")
p=Path("src/components/engines/EngineWorkspace.tsx");s=p.read_text(encoding="utf-8-sig").replace('grid items-start gap-4 lg:grid-cols-2','grid items-start gap-4 md:grid-cols-2')
p.write_text(s,encoding="utf-8")

