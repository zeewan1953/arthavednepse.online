"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Icon } from "./icons";
import { Dropdown, Dialog, TBtn, MenuRow, Notice } from "./ui";
import SymbolSearch, { type SymRow } from "./SymbolSearch";
import { TimeframeMenu, ChartTypeMenu, CompareMenu } from "./menus";
import { IndicatorMenu, IndicatorSettingsDialog } from "./IndicatorMenu";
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
  meta: { description?: string; type?: string; sector?: string | null } | null;
  resolution: string;
  onResolution: (id: string) => void;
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

export default function UpperPanel(props: UpperPanelProps) {
  const {
    symbol, meta, resolution, onResolution, chartType, onChartType, lineWidth, onLineWidth,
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
  const [compact, setCompact] = useState(false);
  const [showVolInLegend, setShowVolInLegend] = useState(true);

  const refs = {
    symbol: useRef<HTMLButtonElement>(null),
    timeframe: useRef<HTMLButtonElement>(null),
    chartType: useRef<HTMLButtonElement>(null),
    compare: useRef<HTMLButtonElement>(null),
    indicators: useRef<HTMLButtonElement>(null),
    more: useRef<HTMLButtonElement>(null),
  };
  void showVolInLegend; void setShowVolInLegend;

  // Load persisted panel prefs.
  useEffect(() => {
    setFavSymbols(loadJson<string[]>(LS.favorites, []));
    setRecentSymbols(loadJson<string[]>(LS.recents, []));
    setFavTf(loadJson<string[]>(LS.tfFavorites, ["1D", "15"]));
    setRecentTf(loadJson<string[]>(LS.tfRecents, []));
    setFavInd(loadJson<string[]>(LS.indicatorFavorites, []));
    setRecentInd(loadJson<string[]>(LS.indicatorRecents, []));
    setCompact(loadJson<boolean>("ax-chart-toolbar-compact", false));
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
  const panelDark = settings.theme === "dark";
  const shellCls = panelDark ? "border-slate-700 bg-[#111827]" : "border-border bg-[#f8f9fb]";
  const btnSize = compact ? "h-7 px-1.5" : "h-8 px-2";

  const tfLabel = RESOLUTION_LABEL[resolution] ?? resolution;

  return (
    <>
      <div className={`chart-toolbar flex items-center gap-1 border-b px-1.5 py-1.5 sm:px-2 ${shellCls}`}>
        {/* Horizontally scrollable control strip: mobile keeps chart space, desktop wraps */}
        <div className="flex min-w-0 flex-1 items-center gap-0.5 overflow-x-auto scrollbar-hide lg:flex-wrap lg:overflow-visible">
          {/* 1. Symbol search */}
          <button
            ref={refs.symbol}
            type="button"
            title="Search symbol"
            aria-haspopup="dialog"
            onClick={() => setMenu(menu === "symbol" ? null : "symbol")}
            className={`flex ${btnSize} shrink-0 items-center gap-1.5 rounded-md border border-border bg-white px-2 text-[11px] font-black text-foreground transition-colors hover:border-[#2962ff]`}
          >
            <Icon name="search" size={14} />
            <span>{tickerOf(symbol)}</span>
            <span className="hidden max-w-[110px] truncate text-[10px] font-medium text-muted xl:inline">{meta?.description ?? ""}</span>
            <Icon name="chevronDown" size={11} />
          </button>

          <span className="mx-0.5 h-5 w-px shrink-0 bg-border" />

          {/* 2. Timeframe */}
          <button
            ref={refs.timeframe}
            type="button"
            title="Timeframe"
            aria-haspopup="menu"
            onClick={() => setMenu(menu === "timeframe" ? null : "timeframe")}
            className={`flex ${btnSize} shrink-0 items-center gap-1 rounded-md px-1.5 text-[11px] font-bold text-foreground transition-colors hover:bg-black/5`}
          >
            <Icon name="clock" size={14} />
            <span>{tfLabel}</span>
            <Icon name="chevronDown" size={11} />
          </button>

          {/* 3. Chart type */}
          <button
            ref={refs.chartType}
            type="button"
            title="Chart type"
            aria-haspopup="menu"
            onClick={() => setMenu(menu === "chartType" ? null : "chartType")}
            className={`flex ${btnSize} shrink-0 items-center gap-1 rounded-md px-1.5 text-[11px] font-bold text-foreground transition-colors hover:bg-black/5`}
          >
            <Icon name="chartCandle" size={14} />
            <span className="hidden md:inline">Type</span>
            <Icon name="chevronDown" size={11} />
          </button>

          {/* 4. Compare */}
          <button
            ref={refs.compare}
            type="button"
            title="Compare symbols"
            aria-haspopup="menu"
            onClick={() => setMenu(menu === "compare" ? null : "compare")}
            className={`flex ${btnSize} shrink-0 items-center gap-1 rounded-md px-1.5 text-[11px] font-bold transition-colors hover:bg-black/5 ${compare.length ? "text-[#2962ff]" : "text-foreground"}`}
          >
            <Icon name="compare" size={14} />
            <span className="hidden md:inline">Compare</span>
            {compare.length > 0 && <span className="rounded bg-[#2962ff] px-1 text-[9px] leading-4 text-white">{compare.length}</span>}
          </button>

          {/* 5. Indicators */}
          <button
            ref={refs.indicators}
            type="button"
            title="Indicators"
            aria-haspopup="menu"
            onClick={() => setMenu(menu === "indicators" ? null : "indicators")}
            className={`flex ${btnSize} shrink-0 items-center gap-1 rounded-md px-1.5 text-[11px] font-bold transition-colors hover:bg-black/5 ${indicators.length ? "text-[#2962ff]" : "text-foreground"}`}
          >
            <Icon name="indicator" size={14} />
            <span className="hidden md:inline">Indicators</span>
            {indicators.length > 0 && <span className="rounded bg-[#2962ff] px-1 text-[9px] leading-4 text-white">{indicators.length}</span>}
          </button>

          {/* 6. Alert */}
          <TBtn icon="alert" title="Alerts" className={btnSize} onClick={() => setDialog("alerts")} />

          {/* 7. Bar replay */}
          <TBtn icon="replay" title="Bar replay" className={btnSize} active={replayActive} onClick={() => setDialog("replay")} />

          <span className="mx-0.5 h-5 w-px shrink-0 bg-border" />

          {/* 8-9. Undo / Redo */}
          <TBtn icon="undo" title="Undo (drawing / indicator change)" disabled={!canUndo} onClick={onUndo} className={btnSize} />
          <TBtn icon="redo" title="Redo" disabled={!canRedo} onClick={onRedo} className={btnSize} />

          <span className="mx-0.5 h-5 w-px shrink-0 bg-border" />

          {/* 10. Layout */}
          <TBtn icon="layout" title="Layout manager" className={btnSize} onClick={() => setDialog("layouts")} />

          {/* 11. Save chart */}
          <TBtn icon="save" title="Save chart" className={btnSize} onClick={() => setDialog("save")} />

          {/* 12. Settings */}
          <TBtn icon="settings" title="Chart settings" className={btnSize} onClick={() => setDialog("settings")} />

          {/* 13. Fullscreen */}
          <TBtn icon="fullscreen" title="Fullscreen" className={btnSize} onClick={onFullscreen} />

          {/* 14. Screenshot / export */}
          <TBtn icon="camera" title="Screenshot (PNG)" className={btnSize} onClick={onScreenshot} />

          {/* 15. More actions */}
          <button
            ref={refs.more}
            type="button"
            title="More actions"
            aria-haspopup="menu"
            onClick={() => setMenu(menu === "more" ? null : "more")}
            className={`flex ${btnSize} shrink-0 items-center gap-1 rounded-md px-1.5 text-[11px] font-bold text-foreground transition-colors hover:bg-black/5`}
          >
            <Icon name="more" size={14} />
            <span className="hidden md:inline">More</span>
            <Icon name="chevronDown" size={11} />
          </button>
        </div>
      </div>

      {/* ── Dropdowns ── */}
      <Dropdown open={menu === "symbol"} onClose={() => setMenu(null)} anchorRef={refs.symbol} width={400} role="dialog" ariaLabel="Symbol search">
        <SymbolSearch
          onPick={pickSymbol}
          recents={recentSymbols}
          favorites={favSymbols}
          onToggleFavorite={(s) => toggleFav(favSymbols, setFavSymbols, LS.favorites, s)}
          onClearHistory={() => { setRecentSymbols([]); saveJson(LS.recents, []); }}
        />
      </Dropdown>

      <Dropdown open={menu === "timeframe"} onClose={() => setMenu(null)} anchorRef={refs.timeframe} width={320} role="menu" ariaLabel="Timeframes">
        <TimeframeMenu
          value={resolution}
          onChange={(id) => { onResolution(id); setMenu(null); }}
          favorites={favTf}
          recents={recentTf}
          onToggleFavorite={(id) => toggleFav(favTf, setFavTf, LS.tfFavorites, id)}
        />
      </Dropdown>

      <Dropdown open={menu === "chartType"} onClose={() => setMenu(null)} anchorRef={refs.chartType} width={320} role="menu" ariaLabel="Chart type">
        <ChartTypeMenu value={chartType} onChange={(t) => { onChartType(t); setMenu(null); }} lineWidth={lineWidth} onLineWidth={onLineWidth} />
      </Dropdown>

      <Dropdown open={menu === "compare"} onClose={() => setMenu(null)} anchorRef={refs.compare} width={340} role="dialog" ariaLabel="Compare symbols">
        <CompareMenu items={compare} onAdd={addCompare} onRemove={(s) => onCompare(compare.filter((c) => c.symbol !== s))} onColor={(s, color) => onCompare(compare.map((c) => (c.symbol === s ? { ...c, color } : c)))} normalized={compareNormalized} onNormalized={onCompareNormalized} />
      </Dropdown>

      <Dropdown open={menu === "indicators"} onClose={() => setMenu(null)} anchorRef={refs.indicators} width={360} maxHeight={560} role="dialog" ariaLabel="Indicators">
        <IndicatorMenu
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
      </Dropdown>

      <Dropdown open={menu === "more"} onClose={() => setMenu(null)} anchorRef={refs.more} width={260} align="right" role="menu" ariaLabel="More actions">
        <div className="p-1.5">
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
          <MenuRow icon="layout" active={compact} onClick={() => { const v = !compact; setCompact(v); saveJson("ax-chart-toolbar-compact", v); }}>Compact toolbar</MenuRow>
          <MenuRow icon="info" disabled title="Not built">Trading orders / events (unavailable)</MenuRow>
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
        <div className="flex flex-wrap items-center gap-2 border-b border-amber-200 bg-amber-50 px-2.5 py-1.5 text-[11px] text-amber-900">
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
