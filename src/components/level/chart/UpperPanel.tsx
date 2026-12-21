"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from "react";
import { Icon } from "./icons";
import { Dropdown, MenuRow } from "./ui";
import ChartBottomBar, { type ChartRange } from "./ChartBottomBar";
import { getMarketSession } from "@/lib/market-hours";
import SymbolSearch, { type SymRow } from "./SymbolSearch";
import { TimeframeMenu, ChartTypeMenu, CompareMenu } from "./menus";
import { IndicatorSettingsDialog } from "./IndicatorMenu";
import IndicatorLibrary from "./IndicatorLibrary";
import AlertDialog from "./AlertDialog";
import { SettingsDialog, LayoutDialog, SaveChartDialog, ReplayDialog, ObjectTreeDialog, GoToDateDialog } from "./Dialogs";
import { makeIndicator, defOf, type IndicatorDef } from "./catalog";
import { loadJson, saveJson, LS } from "./storage";
import {
  RESOLUTION_LABEL, type ChartSettings, type ChartType, type CompareItem, type Drawing,
  type IndicatorConfig, type SavedLayout,
} from "./types";

export type ReplayState = { active: boolean; index: number; playing: boolean; speed: number };

export type UpperPanelProps = {
  symbol: string;
  adjust: "adj" | "unadj";
  onAdjust: (value: "adj" | "unadj") => void;
  autoScale: boolean;
  onAutoScale: (value: boolean) => void;
  meta: { description?: string; type?: string; sector?: string | null } | null;
  resolution: string;
  onResolution: (id: string) => void;
  onRange: (range: ChartRange) => Promise<boolean>;
  chartType: ChartType;
  onChartType: (t: ChartType) => void;
  lineWidth: 1 | 2 | 3;
  onLineWidth: (w: 1 | 2 | 3) => void;
  indicators: IndicatorConfig[];
  onIndicators: (next: IndicatorConfig[]) => void;
  alertPrefill: { alert_type: "price" | "signal"; signal_name?: string } | null;
  alertOpenSignal: number;
  compare: CompareItem[];
  compareNormalized: boolean;
  onCompare: (next: CompareItem[]) => void;
  onCompareNormalized: (v: boolean) => void;
  drawings: Drawing[];
  onDrawings: (next: Drawing[]) => void;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  settings: ChartSettings;
  onSettingsChange: (patch: Partial<ChartSettings>) => void;
  onResetSettings: () => void;
  layouts: SavedLayout[];
  currentLayoutName: string;
  onSaveLayout: (name: string) => void;
  onApplyLayout: (layout: SavedLayout) => void;
  onDeleteLayout: (id: string) => void;
  onRenameLayout: (id: string, name: string) => void;
  onDuplicateLayout: (id: string) => void;
  onFullscreen: () => void;
  onScreenshot: () => void;
  onExportCsv: () => void;
  onResetChart: () => void;
  onGoToDate: (tsSec: number) => void;
  onSymbol: (symbol: string, row?: SymRow) => void;
  barsMinTs: number;
  barsMaxTs: number;
  barsCount: number;
  replay: ReplayState;
  onReplayStart: (tsSec: number) => void;
  onReplayExit: () => void;
  onReplayPlayPause: () => void;
  onReplayStep: (delta: number) => void;
  onReplaySpeed: (n: number) => void;
};

type MenuId = "symbol" | "timeframe" | "chartType" | "compare" | "indicators" | "more" | null;

const tickerOf = (s: string) => (s === "NEPSE INDEX" ? "NEPSE" : s);

function RailButton({icon, title, active, disabled, onClick, buttonRef}: {
  icon: string; title: string; active?: boolean; disabled?: boolean;
  onClick: () => void; buttonRef?: RefObject<HTMLButtonElement | null>;
}) {
  return <button ref={buttonRef} type="button" title={title} aria-label={title} aria-pressed={active}
    disabled={disabled} onClick={onClick} className={"chart-rail-button" + (active ? " active" : "")}>
    <Icon name={icon} size={18} />
  </button>;
}

function TopButton({ icon, title, label, chevron, active, disabled, onClick, buttonRef }: {
  icon?: string; title: string; label?: string; chevron?: boolean; active?: boolean; disabled?: boolean;
  onClick: () => void; buttonRef?: RefObject<HTMLButtonElement | null>;
}) {
  return <button ref={buttonRef} type="button" title={title} aria-label={title} aria-pressed={active}
    disabled={disabled} onClick={onClick} className={"chart-top-button" + (active ? " active" : "")}>
    {icon && <Icon name={icon} size={19} />}{label && <span>{label}</span>}{chevron && <Icon name="chevronDown" size={13} />}
  </button>;
}

function MarketStatus() {
  const [session, setSession] = useState<ReturnType<typeof getMarketSession> | null>(null);
  useEffect(() => {
    const update = () => setSession(getMarketSession());
    update();
    const timer = setInterval(update, 30000);
    return () => clearInterval(timer);
  }, []);
  const label = session === "open" ? "Market Open" : session === "pre-open" ? "Pre-Open" : session === "closed" ? "Market Closed" : "—";
  return <span className={"chart-market-status " + (session ?? "")}><i />{label}</span>;
}

export default function UpperPanel(props: UpperPanelProps) {
  const {
    symbol, adjust, onAdjust, autoScale, onAutoScale, meta, resolution, onResolution, onRange, chartType, onChartType, lineWidth, onLineWidth,
    indicators, onIndicators, compare, compareNormalized, onCompare, onCompareNormalized,
    drawings, onDrawings, canUndo, canRedo, onUndo, onRedo,
    settings, onSettingsChange, onResetSettings, layouts, currentLayoutName,
    onSaveLayout, onApplyLayout, onDeleteLayout, onRenameLayout, onDuplicateLayout,
    onFullscreen, onScreenshot, onExportCsv, onResetChart, onGoToDate, onSymbol,
    barsMinTs, barsMaxTs, barsCount, replay, onReplayStart, onReplayExit, onReplayPlayPause, onReplayStep, onReplaySpeed,
  } = props;

  const [menu, setMenu] = useState<MenuId>(null);
  const [dialog, setDialog] = useState<null | "alerts" | "settings" | "layouts" | "save" | "replay" | "objects" | "goto">(null);
  const [editing, setEditing] = useState<IndicatorConfig | null>(null);
  const [alertPrefill, setAlertPrefill] = useState<{ alert_type: "price" | "signal"; signal_name?: string } | null>(null);
  const [alertOpenSignal, setAlertOpenSignal] = useState(0);
  const [favSymbols, setFavSymbols] = useState<string[]>([]);
  const [recentSymbols, setRecentSymbols] = useState<string[]>([]);
  const [favTf, setFavTf] = useState<string[]>([]);
  const [recentTf, setRecentTf] = useState<string[]>([]);
  const [favInd, setFavInd] = useState<string[]>([]);
  const [recentInd, setRecentInd] = useState<string[]>([]);
  const [sidePanel, setSidePanel] = useState<"watchlist" | "market" | "scale" | null>(null);
  const [moverSort, setMoverSort] = useState<"gainers" | "losers" | "volume">("gainers");
  const [quotes, setQuotes] = useState<Record<string, {symbol: string; ltp: number | null; changePct: number | null; volume: number | null; closeDate: string | null; status: string}>>({});
  const [quoteError, setQuoteError] = useState(false);

  const refs = {
    symbol: useRef<HTMLButtonElement>(null),
    timeframe: useRef<HTMLButtonElement>(null),
    chartType: useRef<HTMLButtonElement>(null),
    compare: useRef<HTMLButtonElement>(null),
    indicators: useRef<HTMLButtonElement>(null),
    more: useRef<HTMLButtonElement>(null),
  };


  // Load persisted panel prefs.
  useEffect(() => {
    setFavSymbols(loadJson<string[]>(LS.favorites, []));
    setRecentSymbols(loadJson<string[]>(LS.recents, []));
    setFavTf(loadJson<string[]>(LS.tfFavorites, ["1D", "15"]));
    setRecentTf(loadJson<string[]>(LS.tfRecents, []));
    setFavInd(loadJson<string[]>(LS.indicatorFavorites, []));
    setRecentInd(loadJson<string[]>(LS.indicatorRecents, []));

  }, []);

  // Track recent timeframes.
  useEffect(() => {
    if (!resolution) return;
    setRecentTf((prev) => {
      const next = [resolution, ...prev.filter((x) => x !== resolution)].slice(0, 6);
      saveJson(LS.tfRecents, next);
      return next;
    });
    saveJson(LS.tfLast, resolution);
  }, [resolution]);

  const toggleFav = useCallback((list: string[], setList: (v: string[]) => void, key: string, value: string) => {
    const next = list.includes(value) ? list.filter((x) => x !== value) : [...list, value];
    setList(next);
    saveJson(key, next);
  }, []);

  const pickSymbol = (s: string, row?: SymRow) => {
    const canonical = s === "NEPSE" ? "NEPSE INDEX" : s;
    setRecentSymbols((prev) => {
      const next = [s, ...prev.filter((x) => x !== s)].slice(0, 10);
      saveJson(LS.recents, next);
      return next;
    });
    setMenu(null);
    onSymbol(canonical, row);
  };

  const addIndicator = (def: IndicatorDef) => {
    const cfg = makeIndicator(def);
    onIndicators([...indicators, cfg]);
    setRecentInd((prev) => {
      const next = [def.key, ...prev.filter((x) => x !== def.key)].slice(0, 8);
      saveJson(LS.indicatorRecents, next);
      return next;
    });
  };

  const updateIndicator = (next: IndicatorConfig) => {
    onIndicators(indicators.map((c) => (c.id === next.id ? next : c)));
  };
  const removeIndicator = (id: string) => onIndicators(indicators.filter((c) => c.id !== id));
  const duplicateIndicator = (cfg: IndicatorConfig) => {
    const copy = { ...cfg, id: `${cfg.key}-${Date.now().toString(36)}-${Math.floor(Math.random() * 1e4)}` };
    onIndicators([...indicators, copy]);
  };
  const toggleIndicatorVisible = (id: string) => onIndicators(indicators.map((c) => (c.id === id ? { ...c, visible: !c.visible } : c)));

  const addCompare = (sym: string) => {
    if (compare.length >= 4 || compare.some((c) => c.symbol === sym)) return;
    const palette = ["#f59e0b", "#8b5cf6", "#ec4899", "#0891b2", "#84cc16", "#f97316"];
    onCompare([...compare, { symbol: sym, color: palette[compare.length % palette.length] }]);
  };

  const replayActive = replay.active;
  const tfLabel = RESOLUTION_LABEL[resolution] ?? resolution;
  const watchSymbols = useMemo(() => [...new Set([symbol, ...favSymbols])], [symbol, favSymbols]);
  useEffect(() => {
    if (sidePanel !== "watchlist" && sidePanel !== "market") return;
    let active = true;
    const refresh = () => {
      fetch("/api/market-all", {cache: "no-store"}).then(r => {
        if (!r.ok) throw new Error("Unavailable");
        return r.json();
      }).then((j: {data?: Array<{symbol: string; ltp: number | null; changePct: number | null; volume: number | null; closeDate: string | null; status: string}>}) => {
        if (!active) return;
        setQuotes(Object.fromEntries((j.data ?? []).map(q => [q.symbol, q])));
        setQuoteError(false);
      }).catch(() => { if (active) setQuoteError(true); });
    };
    refresh();
    const timer = setInterval(refresh, 60000);
    return () => { active = false; clearInterval(timer); };
  }, [sidePanel]);
  const toggleSide = (panel: "watchlist" | "market" | "scale") => {
    setMenu(null);
    setSidePanel(old => old === panel ? null : panel);
  };
  const openMenu = (id: Exclude<MenuId, null>) => setMenu(menu === id ? null : id);
  const movers = useMemo(() => Object.values(quotes)
    .filter(q => q.status === "live" && (moverSort === "volume" ? q.volume != null && q.volume > 0 : q.changePct != null))
    .sort((a, b) => moverSort === "volume" ? (b.volume ?? 0) - (a.volume ?? 0)
      : moverSort === "gainers" ? (b.changePct ?? 0) - (a.changePct ?? 0) : (a.changePct ?? 0) - (b.changePct ?? 0))
    .slice(0, 30), [quotes, moverSort]);

  return (
    <>
      <div className="chart-topbar" role="toolbar" aria-label="Chart toolbar">
        <TopButton icon="search" label={tickerOf(symbol)} title="Search symbol" buttonRef={refs.symbol} active={menu === "symbol"} onClick={() => openMenu("symbol")} />
        <TopButton icon="plus" title="Compare symbols" buttonRef={refs.compare} active={menu === "compare"} onClick={() => openMenu("compare")} />
        <span className="chart-top-divider" />
        <TopButton label={resolution === "1D" ? "D" : tfLabel} title={"Timeframe · " + tfLabel} chevron buttonRef={refs.timeframe} active={menu === "timeframe"} onClick={() => openMenu("timeframe")} />
        <TopButton icon={chartType === "line" ? "line" : chartType === "area" ? "area" : chartType === "bars" ? "bars" : "chartCandle"} title="Chart type" chevron buttonRef={refs.chartType} active={menu === "chartType"} onClick={() => openMenu("chartType")} />
        <span className="chart-top-divider" />
        <TopButton icon="grid" title="Chart layouts" onClick={() => setDialog("layouts")} />
        <TopButton icon="indicator" label="Indicators" chevron title="Indicators" buttonRef={refs.indicators} active={menu === "indicators"} onClick={() => openMenu("indicators")} />
        <TopButton icon={settings.theme === "light" ? "moon" : "sun"} title="Toggle chart theme" onClick={() => onSettingsChange(settings.theme === "light"
          ? {theme: "dark", bgColor: "#131722", textColor: "#d1d4dc", gridColor: "#242836", borderColor: "#2a2e39", crosshairColor: "#787b86"}
          : {theme: "light", bgColor: "#ffffff", textColor: "#131722", gridColor: "#f0f1f3", borderColor: "#e0e3eb", crosshairColor: "#9b9fa9"})} />
        <TopButton icon="sliders" title="Chart settings" onClick={() => setDialog("settings")} />
        <span className="chart-top-divider" />
        <a className="chart-top-button" href="/orderflow" title="Order flow" aria-label="Order flow">FP</a>
        <MarketStatus />
        <TopButton label={adjust === "unadj" ? "Unadj" : "Adj"} title="Toggle price adjustment" onClick={() => onAdjust(adjust === "unadj" ? "adj" : "unadj")} />
        <TopButton icon="replay" title="Bar replay" onClick={() => setDialog("replay")} />
        <a className="chart-top-button" href="/floorsheet-live" title="Live floorsheet" aria-label="Live floorsheet">FS</a>
        <span className="chart-top-divider" />
        <TopButton icon="fullscreen" title="Fullscreen" onClick={onFullscreen} />
        <TopButton icon="undo" title="Undo" disabled={!canUndo} onClick={onUndo} />
        <TopButton icon="redo" title="Redo" disabled={!canRedo} onClick={onRedo} />
        <TopButton icon="camera" title="Take screenshot" onClick={onScreenshot} />
        <TopButton icon="more" title="More actions" buttonRef={refs.more} active={menu === "more"} onClick={() => openMenu("more")} />
      </div>
      <aside className="chart-side-rail" aria-label="Chart side panels">
        <RailButton icon="bookmark" title="Watchlist" active={sidePanel === "watchlist"} onClick={() => toggleSide("watchlist")} />
        <RailButton icon="trendingUp" title="Market movers" active={sidePanel === "market"} onClick={() => toggleSide("market")} />
        <RailButton icon="bell" title="Alerts" onClick={() => setDialog("alerts")} />
        <RailButton icon="layers" title="Object tree" onClick={() => setDialog("objects")} />
        <RailButton icon="target" title="Price scale and adjustments" active={sidePanel === "scale"} onClick={() => toggleSide("scale")} />
        <a className="chart-rail-link" href="/market" title="Market" aria-label="Market"><Icon name="globe" size={19} /></a>
        <a className="chart-rail-link" href="/floorsheet" title="Floorsheet" aria-label="Floorsheet"><Icon name="layout" size={19} /></a>
        <a className="chart-rail-link" href="/news" title="Market news" aria-label="Market news"><Icon name="inbox" size={19} /></a>
        <a className="chart-rail-link" href="/portfolio" title="Portfolio" aria-label="Portfolio"><Icon name="wallet" size={19} /></a>
      </aside>
      {sidePanel && <aside className="chart-detail-side" aria-label={sidePanel === "watchlist" ? "Watchlist" : sidePanel === "market" ? "Market movers" : "Price scale"}>
        <div className="chart-side-heading">
          <strong>{sidePanel === "watchlist" ? "Watchlist" : sidePanel === "market" ? "Market movers" : "Price scale"}</strong>
          <RailButton icon="close" title="Close side panel" onClick={() => setSidePanel(null)} />
        </div>
        {sidePanel === "watchlist" ? <div className="chart-side-content">
          <button className="chart-side-action" onClick={() => toggleFav(favSymbols, setFavSymbols, LS.favorites, symbol)}>
            <Icon name="star" size={16} /> {favSymbols.includes(symbol) ? "Remove current symbol" : "Add current symbol"}
          </button>
          {quoteError && <p role="status">Quotes are temporarily unavailable.</p>}
          {watchSymbols.map(s => {
            const q = quotes[s === "NEPSE INDEX" ? "NEPSE" : s];
            return <button key={s} className={"chart-watch-row " + (s === symbol ? "selected" : "")} onClick={() => pickSymbol(s)}>
              <span><b>{tickerOf(s)}</b><small>{q?.status === "live" ? "Live" : q?.closeDate ?? "No quote"}</small></span>
              <span>{q?.ltp != null ? q.ltp.toLocaleString("en-IN", {maximumFractionDigits: 2}) : "—"}</span>
            </button>;
          })}
        </div> : sidePanel === "market" ? <div className="chart-side-content">
          <div className="chart-mover-tabs">{(["gainers", "losers", "volume"] as const).map(sort =>
            <button key={sort} className={moverSort === sort ? "selected" : ""} onClick={() => setMoverSort(sort)}>{sort}</button>)}</div>
          {quoteError && <p role="status">Quotes are temporarily unavailable.</p>}
          {!quoteError && !movers.length && <p role="status">No current market quotes available.</p>}
          {movers.map(q => <button key={q.symbol} className="chart-watch-row" onClick={() => pickSymbol(q.symbol)}>
            <span><b>{q.symbol}</b><small>{q.ltp?.toLocaleString("en-IN") ?? "—"}</small></span>
            <span className={moverSort === "volume" ? "" : (q.changePct ?? 0) >= 0 ? "text-[#26a69a]" : "text-[#ef5350]"}>
              {moverSort === "volume" ? q.volume?.toLocaleString("en-IN") : q.changePct != null ? q.changePct.toFixed(2) + "%" : "—"}
            </span>
          </button>)}
        </div> : <div className="chart-side-content">
          <label className="chart-side-label"><input type="checkbox" checked={autoScale} onChange={e => onAutoScale(e.target.checked)} /> Auto scale</label>
          <label className="chart-side-label">Price adjustment
            <select value={adjust} onChange={e => onAdjust(e.target.value as "adj" | "unadj")}>
              <option value="unadj">Unadjusted</option><option value="adj">Adjusted</option>
            </select>
          </label>
          <label className="chart-side-label">Scale mode
            <select value={settings.scaleMode} onChange={e => onSettingsChange({scaleMode: e.target.value as ChartSettings["scaleMode"]})}>
              <option value="auto">Regular</option><option value="log">Logarithmic</option>
              <option value="percent">Percentage</option><option value="indexed100">Indexed to 100</option><option value="reverse">Invert</option>
            </select>
          </label>
          <button className="chart-side-action" onClick={onResetChart}>Reset chart scale</button>
        </div>}
      </aside>}

      <ChartBottomBar onRange={onRange} onGoTo={() => setDialog("goto")} onWorkspace={() => setDialog("layouts")}
        onScale={mode => onSettingsChange({scaleMode: mode})} scaleMode={settings.scaleMode}
        autoScale={autoScale} onAutoScale={() => onAutoScale(!autoScale)} />

      {/* ── Dropdowns ── */}
      <Dropdown open={menu === "symbol"} onClose={() => setMenu(null)} anchorRef={refs.symbol} align="left" width={400} role="dialog" ariaLabel="Symbol search">
        <SymbolSearch
          onPick={pickSymbol}
          recents={recentSymbols}
          favorites={favSymbols}
          onToggleFavorite={(s) => toggleFav(favSymbols, setFavSymbols, LS.favorites, s)}
          onClearHistory={() => { setRecentSymbols([]); saveJson(LS.recents, []); }}
        />
      </Dropdown>

      <Dropdown open={menu === "timeframe"} onClose={() => setMenu(null)} anchorRef={refs.timeframe} align="left" width={320} role="menu" ariaLabel="Timeframes">
        <TimeframeMenu
          value={resolution}
          onChange={(id) => { onResolution(id); setMenu(null); }}
          favorites={favTf}
          recents={recentTf}
          onToggleFavorite={(id) => toggleFav(favTf, setFavTf, LS.tfFavorites, id)}
        />
      </Dropdown>

      <Dropdown open={menu === "chartType"} onClose={() => setMenu(null)} anchorRef={refs.chartType} align="left" width={320} role="menu" ariaLabel="Chart type">
        <ChartTypeMenu value={chartType} onChange={(t) => { onChartType(t); setMenu(null); }} lineWidth={lineWidth} onLineWidth={onLineWidth} />
      </Dropdown>

      <Dropdown open={menu === "compare"} onClose={() => setMenu(null)} anchorRef={refs.compare} align="left" width={340} role="dialog" ariaLabel="Compare symbols">
        <CompareMenu items={compare} onAdd={addCompare} onRemove={(s) => onCompare(compare.filter((c) => c.symbol !== s))} onColor={(s, color) => onCompare(compare.map((c) => (c.symbol === s ? { ...c, color } : c)))} normalized={compareNormalized} onNormalized={onCompareNormalized} />
      </Dropdown>

        <IndicatorLibrary open={menu === "indicators"} onClose={() => setMenu(null)}
          configs={indicators}
          favorites={favInd}
          recents={recentInd}
          onAdd={addIndicator}
          onRemove={removeIndicator}
          onToggleVisible={toggleIndicatorVisible}
          onEdit={(cfg) => { setEditing(cfg); setMenu(null); }}
          onDuplicate={duplicateIndicator}
          onToggleFavorite={(key) => toggleFav(favInd, setFavInd, LS.indicatorFavorites, key)}
        />

      <Dropdown open={menu === "more"} onClose={() => setMenu(null)} anchorRef={refs.more} width={260} align="right" role="menu" ariaLabel="More actions">
        <div className="p-1.5">
          <MenuRow icon="alert" onClick={() => { setMenu(null); setDialog("alerts"); }}>Alerts</MenuRow>
          <MenuRow icon="replay" onClick={() => { setMenu(null); setDialog("replay"); }}>Bar replay</MenuRow>
          <MenuRow icon="undo" disabled={!canUndo} onClick={() => { setMenu(null); onUndo(); }}>Undo</MenuRow>
          <MenuRow icon="redo" disabled={!canRedo} onClick={() => { setMenu(null); onRedo(); }}>Redo</MenuRow>
          <MenuRow icon="layout" onClick={() => { setMenu(null); setDialog("layouts"); }}>Chart layouts</MenuRow>
          <MenuRow icon="settings" onClick={() => { setMenu(null); setDialog("settings"); }}>Chart settings</MenuRow>
          <MenuRow icon="save" onClick={() => { setMenu(null); setDialog("save"); }}>Save chart…</MenuRow>
          <MenuRow icon="camera" onClick={() => { setMenu(null); onScreenshot(); }}>Take screenshot (PNG)</MenuRow>
          <MenuRow icon="download" onClick={() => { setMenu(null); onExportCsv(); }}>Export chart data (CSV)</MenuRow>
          <MenuRow icon="layers" onClick={() => { setMenu(null); setDialog("objects"); }}>Object tree</MenuRow>
          <MenuRow icon="calendar" onClick={() => { setMenu(null); setDialog("goto"); }}>Go to date…</MenuRow>
          <div className="my-1 h-px bg-border" />
          <MenuRow icon={settings.showDrawings ? "eyeOff" : "eye"} onClick={() => { onSettingsChange({ showDrawings: !settings.showDrawings }); }}>{settings.showDrawings ? "Hide drawings" : "Show drawings"}</MenuRow>
          <MenuRow icon={settings.lockDrawings ? "unlock" : "lock"} onClick={() => { onSettingsChange({ lockDrawings: !settings.lockDrawings }); }}>{settings.lockDrawings ? "Unlock drawings" : "Lock drawings"}</MenuRow>
          <MenuRow icon="reset" onClick={() => { setMenu(null); onResetChart(); }}>Reset chart</MenuRow>
          <MenuRow icon="fullscreen" onClick={() => { setMenu(null); onFullscreen(); }}>Fullscreen</MenuRow>
          <div className="my-1 h-px bg-border" />

        </div>
      </Dropdown>

      {/* ── Dialogs ── */}
      <IndicatorSettingsDialog
        cfg={editing}
        onClose={() => setEditing(null)}
        onSave={updateIndicator}
        onDuplicate={duplicateIndicator}
        onRemove={removeIndicator}
        onAlert={(cfg) => { setAlertPrefill({ alert_type: "signal", signal_name: cfg.key }); setDialog("alerts"); setAlertOpenSignal((n) => n + 1); }}
      />

      <AlertDialog
        open={dialog === "alerts"}
        onClose={() => setDialog(null)}
        symbol={symbol}
        prefill={alertPrefill}
      />
      {/* key remount when prefilled from an indicator */}
      <span className="hidden" data-alert-signal={alertOpenSignal} />

      <SettingsDialog
        open={dialog === "settings"}
        onClose={() => setDialog(null)}
        settings={settings}
        onChange={onSettingsChange}
        onReset={onResetSettings}
        symbolLabel={`${tickerOf(symbol)}${meta?.description ? ` — ${meta.description}` : ""}`}
        symbolDescription={meta?.description}
      />

      <LayoutDialog
        open={dialog === "layouts"}
        onClose={() => setDialog(null)}
        layouts={layouts}
        onSave={(n) => onSaveLayout(n)}
        onApply={onApplyLayout}
        onDelete={onDeleteLayout}
        onRename={onRenameLayout}
        onDuplicate={onDuplicateLayout}
        currentLayoutName={currentLayoutName}
        onOpenSave={() => setDialog("save")}
      />

      <SaveChartDialog open={dialog === "save"} onClose={() => setDialog(null)} defaultName={`${tickerOf(symbol)} ${tfLabel}`} onSave={(n) => onSaveLayout(n)} />

      <ReplayDialog
        open={dialog === "replay"}
        onClose={() => setDialog(null)}
        minTs={barsMinTs}
        maxTs={barsMaxTs}
        barsCount={barsCount}
        replay={replay}
        onStart={(ts) => onReplayStart(ts)}
        onExit={() => { onReplayExit(); setDialog(null); }}
        onPlayPause={onReplayPlayPause}
        onStep={onReplayStep}
        onSpeed={onReplaySpeed}
      />

      <ObjectTreeDialog
        open={dialog === "objects"}
        onClose={() => setDialog(null)}
        drawings={drawings}
        onToggleVisible={(id) => onDrawings(drawings.map((d) => (d.id === id ? { ...d, visible: !d.visible } : d)))}
        onToggleLock={(id) => onDrawings(drawings.map((d) => (d.id === id ? { ...d, locked: !d.locked } : d)))}
        onDelete={(id) => onDrawings(drawings.filter((d) => d.id !== id))}
        onDeleteAll={() => onDrawings([])}
      />

      <GoToDateDialog open={dialog === "goto"} onClose={() => setDialog(null)} minTs={barsMinTs} maxTs={barsMaxTs} onGo={onGoToDate} />

      {replayActive && (
        <div className="chart-replay-controls flex flex-wrap items-center gap-2 border-b border-amber-200 bg-amber-50 px-2.5 py-1.5 text-[11px] text-amber-900">
          <span className="font-bold">REPLAY</span>
          <span>bar {replay.index + 1}/{barsCount}</span>
          <button type="button" onClick={onReplayPlayPause} className="rounded border border-amber-300 bg-white px-2 py-0.5 text-[10px] font-bold hover:bg-amber-100">{replay.playing ? "Pause" : "Play"}</button>
          <button type="button" onClick={() => onReplayStep(-1)} className="rounded border border-amber-300 bg-white px-2 py-0.5 text-[10px] font-bold hover:bg-amber-100">Prev</button>
          <button type="button" onClick={() => onReplayStep(1)} className="rounded border border-amber-300 bg-white px-2 py-0.5 text-[10px] font-bold hover:bg-amber-100">Next</button>
          <span>{replay.speed}×</span>
          <button type="button" onClick={onReplayExit} className="ml-auto rounded border border-amber-300 bg-white px-2 py-0.5 text-[10px] font-bold text-[#b45309] hover:bg-amber-100">Exit replay</button>
        </div>
      )}
    </>
  );
}

export { defOf };
