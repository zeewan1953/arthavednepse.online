import snapshot from "./validation-snapshot.json";
import { DEFAULT_ENTRY_POLICY, SCANNER_RULES_VERSION } from "./entry";

export function scannerValidation() {
  const fail={passed:false,policy:DEFAULT_ENTRY_POLICY.id,targetWinPct:70,reason:"Matching historical validation is unavailable."};
  try {
    const report=snapshot;
    if(report.rulesVersion!==SCANNER_RULES_VERSION||report.selectedPolicy!==DEFAULT_ENTRY_POLICY.id)return fail;
    const h=report.holdout;
    const passed=report.selectionPassed===true&&h.trades>=30&&h.winPct>=70&&h.portfolioReturnPct>0&&(h.profitFactor??0)>1;
    return {passed,policy:report.selectedPolicy,targetWinPct:70,
      reason:passed?"Historical thresholds met.":"No policy passed the earlier-period selection and 70% holdout goal.",
      holdout:{from:h.from,to:h.to,trades:h.trades,winPct:h.winPct,portfolioReturnPct:h.portfolioReturnPct,
        profitFactor:h.profitFactor,maxDrawdownPct:h.maxDrawdownPct,haltedOn:h.haltedOn}};
  } catch {return fail;}
}
