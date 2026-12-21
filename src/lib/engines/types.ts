import type { EntryDecision } from "../scanner2/entry";
export type EngineName="MERCURY"|"VENUS";
export type MercurySetup="LIQUIDITY_SWEEP";
export type EngineSignal={engine:EngineName;symbol:string;sector:string;decision:Omit<EntryDecision,"setup"> & {setup:EntryDecision["setup"]|MercurySetup};observedAt:string;approved:boolean};
export type ValidationSummary={passed:boolean;trades:number;winPct:number;returnPct:number;profitFactor:number|null;drawdownPct:number;from:string;to:string};
export type LegacyObservation={symbol:string;sector:string;close:number;date:string;events:string[];structure:string[]};
export type EngineOverview={
  generatedAt:string;dataDate:string|null;completedThrough:string;indexDate:string|null;universe:number;
  mercury:{validation:ValidationSummary;signals:EngineSignal[]};
  venus:{validation:ValidationSummary;signals:EngineSignal[]};
  observations:LegacyObservation[];fresh:boolean;
};
export type PaperPosition={symbol:string;setup:string;quantity:number;entry:number;stop:number;target:number;opened:string;age:number;mark:number;
  signalDate?:string;observedAt?:string;reasons?:string[]};
export type PaperTrade={symbol:string;setup:string;opened:string;closed:string;net:number;reason:string;quantity?:number;entry?:number;exit?:number;
  fees?:number;signalDate?:string;observedAt?:string;reasons?:string[]};
export type EngineBook={engine:EngineName;summary:import("../scanner2/portfolio").PortfolioResult|null;trades:PaperTrade[];positions:PaperPosition[]};
export type PaperOverview={available:boolean;message:string;lastDate:string|null;updatedAt:string|null;books:EngineBook[]};

