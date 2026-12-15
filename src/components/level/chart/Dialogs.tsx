"use client";

import { useState } from "react";
import { Dialog, Field, Notice, Toggle, inputCls } from "./ui";
import { Icon } from "./icons";
import { DEFAULT_SETTINGS, type ChartSettings, type Drawing, type SavedLayout } from "./types";
import { loadJson, saveJson, LS } from "./storage";

/* ───────────────────────── Settings center ───────────────────────── */

const SETTING_TABS = [
  ["symbol", "Symbol"], ["status", "Status line"], ["scales", "Scales"], ["appearance", "Appearance"],
  ["trading", "Trading"], ["events", "Events"], ["canvas", "Canvas"],
] as const;
type SettingTab = typeof SETTING_TABS[number][0];

export function SettingsDialog({
  open, onClose, settings, onChange, onReset, symbolLabel, symbolDescription,
}: {
  open: boolean;
  onClose: () => void;
  settings: ChartSettings;
  onChange: (patch: Partial<ChartSettings>) => void;
  onReset: () => void;
  symbolLabel: string;
  symbolDescription?: string;
}) {
  const [tab, setTab] = useState<SettingTab>("symbol");
  const [quote, setQuote] = useState("2 decimals");
  const set = <K extends keyof ChartSettings>(k: K, v: ChartSettings[K]) => onChange({ [k]: v } as Partial<ChartSettings>);

  void quote;
  return (
    <Dialog
      open={open}
      onClose={onClose}
      icon="settings"
      title="Chart settings"
      subtitle="Controls are applied to the chart and saved on this device."
      width={680}
      footer={
        <>
          <button type="button" onClick={() => { onChange(DEFAULT_SETTINGS); onReset(); }} className="mr-auto rounded-md border border-border px-2.5 py-1.5 text-[11px] font-bold hover:bg-black/5">Reset defaults</button>
          <button type="button" onClick={onClose} className="rounded-md bg-[#2962ff] px-3 py-1.5 text-[11px] font-bold text-white hover:bg-[#1f52d6]">Done</button>
        </>
      }
    >
      <div className="mb-3 flex flex-wrap gap-1 border-b border-border text-[11px] font-bold">
        {SETTING_TABS.map(([id, label]) => (
          <button key={id} type="button" onClick={() => setTab(id)} className={`px-2.5 py-1.5 ${tab === id ? "border-b-2 border-[#2962ff] text-[#2962ff]" : "text-muted hover:text-foreground"}`}>{label}</button>
        ))}
      </div>

      {tab === "symbol" && (
        <div className="space-y-3">
          <div className="rounded-lg border border-border bg-[#f8f9fb] p-3 text-xs">
            <p className="font-black text-foreground">{symbolLabel}</p>
            <p className="text-[11px] text-muted">{symbolDescription || "—"}</p>
            <p className="mt-1 text-[11px] text-muted">Exchange NEPSE · Timezone Asia/Kathmandu · Prices in NPR</p>
          </div>
          <Toggle checked={settings.showSymbolInfo} onChange={(v) => set("showSymbolInfo", v)} label="Symbol name and description on chart" />
          <Field label="Price display">
            <select value={quote} onChange={(e) => setQuote(e.target.value)} className={inputCls}>
              <option value="2 decimals">2 decimals (NEPSE pricescale 100)</option>
              <option value="auto" disabled>Automatic precision from data (unavailable)</option>
            </select>
          </Field>
          <Notice>Symbol description and exchange come from our stored symbol table, not typed by hand.</Notice>
        </div>
      )}

      {tab === "status" && (
        <div>
          <Toggle checked={settings.showOHLC} onChange={(v) => set("showOHLC", v)} label="OHLC values" note="Open, high, low, close in the chart legend." />
          <Toggle checked={settings.showVolumeValue} onChange={(v) => set("showVolumeValue", v)} label="Volume value" note="Shows “-” when stored volume is unknown." />
          <Toggle checked={settings.showIndicatorLegend} onChange={(v) => set("showIndicatorLegend", v)} label="Indicator legend" note="Names and parameters of active indicators." />
        </div>
      )}

      {tab === "scales" && (
        <div className="space-y-2">
          <p className="text-[11px] text-muted">Choose how the price axis is scaled.</p>
          {([
            ["auto", "Auto scale", "Normal price axis fitted to visible bars"],
            ["percent", "Percentage", "Axis shows % change from first visible bar"],
            ["log", "Logarithmic", "Log price scale for large price ranges"],
            ["indexed100", "Indexed to 100", "Axis shows index value with first bar = 100"],
            ["reverse", "Reverse", "Invert price axis (high at bottom)"],
          ] as Array<[ChartSettings["scaleMode"], string, string]>).map(([id, name, desc]) => (
            <label key={id} className={`flex cursor-pointer items-start gap-2 rounded-md border p-2.5 text-xs ${settings.scaleMode === id ? "border-[#2962ff] bg-[#f3f7ff]" : "border-border hover:bg-black/[0.02]"}`}>
              <input type="radio" name="scaleMode" checked={settings.scaleMode === id} onChange={() => set("scaleMode", id)} className="mt-0.5 accent-[#2962ff]" />
              <span><b>{name}</b><span className="block text-[10px] text-muted">{desc}</span></span>
            </label>
          ))}
          <div className="border-t border-border pt-1">
            <Toggle checked={settings.showRightScale} onChange={(v) => set("showRightScale", v)} label="Show price scale" />
            <Toggle checked={settings.showTimeScale} onChange={(v) => set("showTimeScale", v)} label="Show time scale" />
          </div>
          <Notice>Indexed-to-100 rescales chart prices to base 100. It changes display only; stored prices are not modified.</Notice>
        </div>
      )}

      {tab === "appearance" && (
        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <Field label="Background">
              <div className="flex gap-2">
                <input type="color" value={settings.bgColor} onChange={(e) => set("bgColor", e.target.value)} className="h-8 w-10 cursor-pointer rounded border border-border p-0.5" />
                <input value={settings.bgColor} onChange={(e) => set("bgColor", e.target.value)} className={inputCls} />
              </div>
            </Field>
            <Field label="Text color">
              <div className="flex gap-2">
                <input type="color" value={settings.textColor} onChange={(e) => set("textColor", e.target.value)} className="h-8 w-10 cursor-pointer rounded border border-border p-0.5" />
                <input value={settings.textColor} onChange={(e) => set("textColor", e.target.value)} className={inputCls} />
              </div>
            </Field>
            <Field label="Grid color">
              <div className="flex gap-2">
                <input type="color" value={settings.gridColor} onChange={(e) => set("gridColor", e.target.value)} className="h-8 w-10 cursor-pointer rounded border border-border p-0.5" />
                <input value={settings.gridColor} onChange={(e) => set("gridColor", e.target.value)} className={inputCls} />
              </div>
            </Field>
            <Field label="Crosshair color">
              <div className="flex gap-2">
                <input type="color" value={settings.crosshairColor} onChange={(e) => set("crosshairColor", e.target.value)} className="h-8 w-10 cursor-pointer rounded border border-border p-0.5" />
                <input value={settings.crosshairColor} onChange={(e) => set("crosshairColor", e.target.value)} className={inputCls} />
              </div>
            </Field>
            <Field label="Borders & separators">
              <input type="color" value={settings.borderColor} onChange={(e) => set("borderColor", e.target.value)} className="h-8 w-10 cursor-pointer rounded border border-border p-0.5" />
            </Field>
            <Field label="Crosshair">
              <select value={settings.crosshairMode} onChange={(e) => set("crosshairMode", e.target.value as ChartSettings["crosshairMode"])} className={inputCls}>
                <option value="normal">Normal</option>
                <option value="magnet">Magnet</option>
                <option value="hidden">Hidden</option>
              </select>
            </Field>
          </div>
          <Toggle checked={settings.gridVisible} onChange={(v) => set("gridVisible", v)} label="Show grid lines" />
          <Field label="Watermark text" hint="Empty = no watermark. Shown faintly behind candles.">
            <input value={settings.watermark} onChange={(e) => set("watermark", e.target.value)} maxLength={30} placeholder="e.g. NEPAL AXION" className={inputCls} />
          </Field>
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium">Theme</span>
            <div className="flex gap-1">
              {(["light", "dark"] as const).map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => {
                    if (t === "light") onChange({ theme: "light", bgColor: "#ffffff", textColor: "#374151", gridColor: "#f0f3f6", borderColor: "#e5e7eb", crosshairColor: "#9ca3af" });
                    else onChange({ theme: "dark", bgColor: "#0f172a", textColor: "#cbd5e1", gridColor: "#1e293b", borderColor: "#334155", crosshairColor: "#94a3b8" });
                  }}
                  className={`rounded-md px-3 py-1.5 text-[11px] font-bold capitalize ${settings.theme === t ? "bg-[#2962ff] text-white" : "border border-border hover:bg-black/5"}`}
                >{t}</button>
              ))}
            </div>
          </div>
        </div>
      )}

      {tab === "trading" && (
        <div>
          <Toggle checked={settings.showTradingObjects} onChange={(v) => set("showTradingObjects", v)} label="Show orders, positions and executions" note="This chart has no broker order/position feed connected. Nothing to show; setting is saved for future use." />
          <Notice tone="warn">No trading backend is connected to this chart. Order, position and execution overlays are unavailable, so none are drawn.</Notice>
        </div>
      )}

      {tab === "events" && (
        <div>
          <Toggle checked={settings.showEvents} onChange={(v) => set("showEvents", v)} label="Show dividends, splits and earnings" note="Corporate action and dividend markers are not rendered on this chart yet." />
          <Notice tone="warn">Event markers (dividend, split, earnings) are not built in this engine. The stored corporate-action table exists, but this chart does not draw markers yet.</Notice>
        </div>
      )}

      {tab === "canvas" && (
        <div className="space-y-3">
          <Field label={`Right margin: ${settings.rightMargin} bars`} hint="Empty bars kept to the right of the latest candle.">
            <input type="range" min={0} max={30} value={settings.rightMargin} onChange={(e) => set("rightMargin", Number(e.target.value))} className="w-full accent-[#2962ff]" />
          </Field>
          <Field label="Candle / line width">
            <div className="flex gap-1.5">
              {([1, 2, 3] as const).map((w) => (
                <button key={w} type="button" onClick={() => set("lineWidth", w)} className={`rounded-md px-3 py-1.5 text-[11px] font-bold ${settings.lineWidth === w ? "bg-[#2962ff] text-white" : "border border-border hover:bg-black/5"}`}>{w}px</button>
              ))}
            </div>
          </Field>
          <Toggle checked={settings.showDrawings} onChange={(v) => set("showDrawings", v)} label="Show drawings" />
          <Notice>Crosshair type and colors are applied immediately. Canvas margins update after the next redraw.</Notice>
        </div>
      )}
    </Dialog>
  );
}

/* ───────────────────────── Layout manager ───────────────────────── */

type LayoutSync = { symbol: boolean; timeframe: boolean; crosshair: boolean; drawings: boolean; range: boolean };
const DEFAULT_SYNC: LayoutSync = { symbol: true, timeframe: true, crosshair: true, drawings: false, range: true };

export function LayoutDialog({
  open, onClose, layouts, onSave, onApply, onDelete, onRename, onDuplicate, currentLayoutName, onOpenSave,
}: {
  open: boolean;
  onClose: () => void;
  layouts: SavedLayout[];
  onSave: (name: string) => void;
  onApply: (layout: SavedLayout) => void;
  onDelete: (id: string) => void;
  onRename: (id: string, name: string) => void;
  onDuplicate: (id: string) => void;
  currentLayoutName: string;
  onOpenSave: () => void;
}) {
  const [name, setName] = useState("");
  const [renaming, setRenaming] = useState<string | null>(null);
  const [renameVal, setRenameVal] = useState("");
  const [grid, setGrid] = useState("1");
  const [sync, setSync] = useState<LayoutSync>(() => ({ ...DEFAULT_SYNC, ...loadJson<Partial<LayoutSync>>("ax-chart-layout-sync", {}) }));
  const [err, setErr] = useState("");

  const updateSync = (patch: Partial<LayoutSync>) => {
    const next = { ...sync, ...patch };
    setSync(next);
    saveJson("ax-chart-layout-sync", next);
  };

  const save = () => {
    const n = name.trim();
    if (!n) { setErr("Layout name is required."); return; }
    if (layouts.some((l) => l.name.toLowerCase() === n.toLowerCase())) { setErr("A layout with this name already exists."); return; }
    setErr("");
    onSave(n);
    setName("");
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      icon="layout"
      title="Layout manager"
      subtitle="Saved chart layouts and multi-chart layout options."
      width={640}
      footer={
        <>
          <button type="button" onClick={() => { onClose(); onOpenSave(); }} className="mr-auto rounded-md border border-border px-2.5 py-1.5 text-[11px] font-bold hover:bg-black/5">Save current chart…</button>
          <button type="button" onClick={onClose} className="rounded-md bg-[#2962ff] px-3 py-1.5 text-[11px] font-bold text-white hover:bg-[#1f52d6]">Done</button>
        </>
      }
    >
      <div className="space-y-4">
        <div>
          <p className="mb-1.5 text-[10px] font-bold uppercase tracking-wide text-muted">Chart grid</p>
          <div className="grid grid-cols-4 gap-1.5 sm:grid-cols-7">
            {["1", "2", "3", "4", "6", "8"].map((g) => (
              <button key={g} type="button" onClick={() => setGrid(g)} className={`rounded-md border px-2 py-2 text-[11px] font-bold ${grid === g ? "border-[#2962ff] bg-[#e8f0ff] text-[#2962ff]" : "border-border hover:bg-black/5"}`}>{g} chart{g !== "1" ? "s" : ""}</button>
            ))}
            <button type="button" disabled title="Custom grid builder is not built" className="cursor-not-allowed rounded-md border border-border px-2 py-2 text-[11px] font-bold text-muted opacity-45">Custom</button>
          </div>
          {grid !== "1" && <div className="mt-2"><Notice tone="warn">{grid}-chart split view is not built in this single-chart engine yet. Chart grid selection is saved, but only one chart renders. Use saved single-chart layouts to restore symbol, indicators, drawings and settings.</Notice></div>}
        </div>

        <div>
          <p className="mb-1 text-[10px] font-bold uppercase tracking-wide text-muted">Synchronization (for future multi-chart view)</p>
          <div className="grid grid-cols-2 gap-x-4">
            <Toggle checked={sync.symbol} onChange={(v) => updateSync({ symbol: v })} label="Symbol" />
            <Toggle checked={sync.timeframe} onChange={(v) => updateSync({ timeframe: v })} label="Timeframe" />
            <Toggle checked={sync.crosshair} onChange={(v) => updateSync({ crosshair: v })} label="Crosshair" />
            <Toggle checked={sync.drawings} onChange={(v) => updateSync({ drawings: v })} label="Drawings" />
            <Toggle checked={sync.range} onChange={(v) => updateSync({ range: v })} label="Date range" />
          </div>
        </div>

        <div className="border-t border-border pt-3">
          <p className="mb-1.5 text-[10px] font-bold uppercase tracking-wide text-muted">Saved layouts ({layouts.length})</p>
          <div className="mb-2 flex gap-1.5">
            <input value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") save(); }} placeholder="New layout name" className={inputCls} />
            <button type="button" onClick={save} className="shrink-0 rounded-md bg-[#2962ff] px-3 py-1.5 text-[11px] font-bold text-white hover:bg-[#1f52d6]">Save</button>
          </div>
          {err && <p className="mb-1 text-[10px] text-[#e60000]">{err}</p>}
          {layouts.length === 0 && <p className="py-2 text-[11px] text-muted">No saved layouts yet. Save the current chart to restore it later.</p>}
          {layouts.map((l) => (
            <div key={l.id} className="flex flex-wrap items-center gap-1.5 border-b border-border py-2 last:border-0">
              {renaming === l.id ? (
                <>
                  <input value={renameVal} onChange={(e) => setRenameVal(e.target.value)} className={`${inputCls} max-w-[180px]`} autoFocus />
                  <button type="button" onClick={() => { const v = renameVal.trim(); if (v) onRename(l.id, v); setRenaming(null); }} className="rounded bg-[#2962ff] px-2 py-1 text-[10px] font-bold text-white">Save</button>
                  <button type="button" onClick={() => setRenaming(null)} className="rounded border border-border px-2 py-1 text-[10px] font-bold">Cancel</button>
                </>
              ) : (
                <>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-xs font-bold text-foreground">{l.name}{l.name === currentLayoutName ? <span className="ml-1 rounded bg-[#e8f0ff] px-1 text-[9px] text-[#2962ff]">current</span> : null}</p>
                    <p className="text-[10px] text-muted">{l.state.symbol} · {l.state.resolution} · {new Date(l.savedAt).toLocaleString("en-GB", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" })}</p>
                  </div>
                  <button type="button" onClick={() => { onApply(l); onClose(); }} className="rounded border border-border px-2 py-1 text-[10px] font-bold hover:border-[#2962ff]">Restore</button>
                  <button type="button" title="Rename" onClick={() => { setRenaming(l.id); setRenameVal(l.name); }} className="rounded border border-border p-1 text-muted hover:text-foreground"><Icon name="edit" size={11} /></button>
                  <button type="button" title="Duplicate" onClick={() => onDuplicate(l.id)} className="rounded border border-border p-1 text-muted hover:text-foreground"><Icon name="copy" size={11} /></button>
                  <button type="button" title="Delete" onClick={() => onDelete(l.id)} className="rounded border border-red-200 p-1 text-[#e60000] hover:bg-red-50"><Icon name="trash" size={11} /></button>
                </>
              )}
            </div>
          ))}
        </div>
      </div>
    </Dialog>
  );
}

/* ───────────────────────── Save chart dialog ───────────────────────── */

export function SaveChartDialog({ open, onClose, defaultName, onSave }: { open: boolean; onClose: () => void; defaultName: string; onSave: (name: string) => void }) {
  const [name, setName] = useState(defaultName);
  const [err, setErr] = useState("");
  const submit = () => {
    const n = name.trim();
    if (!n) { setErr("Enter a name for this chart layout."); return; }
    if (n.length > 48) { setErr("Name must be 48 characters or fewer."); return; }
    setErr("");
    onSave(n);
    onClose();
  };
  return (
    <Dialog
      open={open}
      onClose={onClose}
      icon="save"
      title="Save chart"
      subtitle="Saves symbol, timeframe, chart type, indicators, compare list, drawings and settings on this device."
      width={420}
      footer={
        <>
          <button type="button" onClick={onClose} className="rounded-md border border-border px-2.5 py-1.5 text-[11px] font-bold hover:bg-black/5">Cancel</button>
          <button type="button" onClick={submit} className="rounded-md bg-[#2962ff] px-3 py-1.5 text-[11px] font-bold text-white hover:bg-[#1f52d6]">Save</button>
        </>
      }
    >
      <Field label="Layout name" hint="Saved layouts are listed in Layout manager and restored from there.">
        <input autoFocus value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") submit(); }} className={inputCls} />
      </Field>
      {err && <p className="mt-1 text-[10px] text-[#e60000]">{err}</p>}
    </Dialog>
  );
}

/* ───────────────────────── Bar replay dialog ───────────────────────── */

export function ReplayDialog({
  open, onClose, minTs, maxTs, barsCount, replay,
  onStart, onExit, onPlayPause, onStep, onSpeed,
}: {
  open: boolean;
  onClose: () => void;
  minTs: number;
  maxTs: number;
  barsCount: number;
  replay: { active: boolean; index: number; playing: boolean; speed: number };
  onStart: (tsSec: number) => void;
  onExit: () => void;
  onPlayPause: () => void;
  onStep: (delta: number) => void;
  onSpeed: (n: number) => void;
}) {
  const toLocalInput = (sec: number) => {
    const d = new Date((sec + 20700) * 1000); // show NPT in UTC fields
    return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-${String(d.getUTCDate()).padStart(2, "0")}T${String(d.getUTCHours()).padStart(2, "0")}:${String(d.getUTCMinutes()).padStart(2, "0")}`;
  };
  const fromLocalInput = (v: string): number => {
    const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(v);
    if (!m) return NaN;
    return Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4]), Number(m[5])) / 1000 - 20700;
  };
  const minStr = minTs ? toLocalInput(minTs) : "";
  const maxStr = maxTs ? toLocalInput(maxTs) : "";
  const [start, setStart] = useState("");
  const [err, setErr] = useState("");

  const startReplay = () => {
    const ts = fromLocalInput(start);
    if (!Number.isFinite(ts)) { setErr("Pick a start date and time."); return; }
    if (ts < minTs || ts > maxTs) { setErr("Start time must be inside the loaded history range."); return; }
    if (barsCount < 3) { setErr("Not enough stored bars for replay."); return; }
    setErr("");
    onStart(ts);
  };

  void barsCount;

  return (
    <Dialog
      open={open}
      onClose={onClose}
      icon="replay"
      title="Bar replay"
      subtitle="Replays stored candles only. No future candle is shown before its time."
      width={420}
      footer={<button type="button" onClick={onClose} className="rounded-md bg-[#2962ff] px-3 py-1.5 text-[11px] font-bold text-white hover:bg-[#1f52d6]">Done</button>}
    >
      {!replay.active ? (
        <div className="space-y-3">
          <Field label="Start date and time (NPT)" hint={minTs ? `Available: ${minStr.replace("T", " ")} to ${maxStr.replace("T", " ")} NPT` : "Load a chart with stored bars first."}>
            <input type="datetime-local" min={minStr} max={maxStr} value={start || (maxTs ? toLocalInput(maxTs - 20 * 86400) : "")} onChange={(e) => setStart(e.target.value)} className={inputCls} disabled={!minTs} />
          </Field>
          {err && <p className="text-[10px] text-[#e60000]">{err}</p>}
          <button type="button" disabled={!minTs} onClick={startReplay} className="flex items-center gap-1.5 rounded-md bg-[#2962ff] px-3 py-1.5 text-[11px] font-bold text-white hover:bg-[#1f52d6] disabled:opacity-40">
            <Icon name="play" size={13} /> Start replay
          </button>
          <Notice>Replay works on the current symbol and timeframe. The chart hides all bars after the replay point. Exit replay to restore live/history view.</Notice>
        </div>
      ) : (
        <div className="space-y-3">
          <div className="flex items-center justify-between rounded-lg border border-border bg-[#f8f9fb] p-2.5 text-xs">
            <span className="font-bold">Replay bar {replay.index + 1} / {barsCount}</span>
            <span className="text-[10px] text-muted">{replay.playing ? "Playing" : "Paused"}</span>
          </div>
          <div className="flex items-center justify-center gap-2">
            <button type="button" title="Previous candle" onClick={() => onStep(-1)} className="rounded-md border border-border p-2 hover:bg-black/5"><Icon name="stepBack" size={15} /></button>
            <button type="button" title={replay.playing ? "Pause" : "Play"} onClick={onPlayPause} className="rounded-md bg-[#2962ff] p-2 text-white hover:bg-[#1f52d6]"><Icon name={replay.playing ? "pause" : "play"} size={15} /></button>
            <button type="button" title="Next candle" onClick={() => onStep(1)} className="rounded-md border border-border p-2 hover:bg-black/5"><Icon name="stepForward" size={15} /></button>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold">Speed</span>
            <div className="flex gap-1">
              {[0.5, 1, 2, 4].map((s) => (
                <button key={s} type="button" onClick={() => onSpeed(s)} className={`rounded px-2 py-1 text-[10px] font-bold ${replay.speed === s ? "bg-[#2962ff] text-white" : "border border-border hover:bg-black/5"}`}>{s}×</button>
              ))}
            </div>
          </div>
          <button type="button" onClick={() => { onExit(); }} className="w-full rounded-md border border-red-200 px-2.5 py-1.5 text-[11px] font-bold text-[#e60000] hover:bg-red-50">Exit replay</button>
        </div>
      )}
      <p className="mt-3 text-[10px] text-muted">Replay speed is time per bar: 1× = 1 second per candle. Indicators are recalculated from the visible replay bars only.</p>
    </Dialog>
  );
}

/* ───────────────────────── Object tree & go-to-date ───────────────────────── */

const TOOL_LABEL: Record<string, string> = { trend: "Trend line", hline: "Horizontal line", rect: "Rectangle", fib: "Fib retracement" };

export function ObjectTreeDialog({
  open, onClose, drawings, onToggleVisible, onToggleLock, onDelete, onDeleteAll,
}: {
  open: boolean;
  onClose: () => void;
  drawings: Drawing[];
  onToggleVisible: (id: string) => void;
  onToggleLock: (id: string) => void;
  onDelete: (id: string) => void;
  onDeleteAll: () => void;
}) {
  return (
    <Dialog open={open} onClose={onClose} icon="layers" title="Object tree" subtitle="Drawings on this chart." width={460} footer={<button type="button" onClick={onClose} className="rounded-md bg-[#2962ff] px-3 py-1.5 text-[11px] font-bold text-white hover:bg-[#1f52d6]">Done</button>}>
      {drawings.length === 0 && <p className="py-3 text-center text-[11px] text-muted">No drawings yet. Pick a drawing tool from the left toolbar.</p>}
      {drawings.map((d) => (
        <div key={d.id} className="flex items-center gap-2 border-b border-border py-2 last:border-0">
          <span className="h-3 w-3 rounded-full" style={{ background: d.color }} />
          <span className="min-w-0 flex-1 text-[11px]"><b>{TOOL_LABEL[d.tool] ?? d.tool}</b><span className="block text-[10px] text-muted">price {d.p1} · {d.p2 != null ? `price ${d.p2}` : "single level"} · {new Date(d.t1 * 1000).toISOString().slice(0, 10)}</span></span>
          <button type="button" title={d.visible ? "Hide" : "Show"} onClick={() => onToggleVisible(d.id)} className="rounded border border-border p-1 text-muted hover:text-foreground"><Icon name={d.visible ? "eye" : "eyeOff"} size={12} /></button>
          <button type="button" title={d.locked ? "Unlock" : "Lock"} onClick={() => onToggleLock(d.id)} className="rounded border border-border p-1 text-muted hover:text-foreground"><Icon name={d.locked ? "lock" : "unlock"} size={12} /></button>
          <button type="button" title="Delete" onClick={() => onDelete(d.id)} className="rounded border border-red-200 p-1 text-[#e60000] hover:bg-red-50"><Icon name="trash" size={12} /></button>
        </div>
      ))}
      {drawings.length > 0 && <button type="button" onClick={onDeleteAll} className="mt-2 rounded-md border border-red-200 px-2.5 py-1.5 text-[11px] font-bold text-[#e60000] hover:bg-red-50">Delete all drawings</button>}
    </Dialog>
  );
}

export function GoToDateDialog({ open, onClose, minTs, maxTs, onGo }: { open: boolean; onClose: () => void; minTs: number; maxTs: number; onGo: (tsSec: number) => void }) {
  const fmt = (sec: number) => new Date((sec + 20700) * 1000).toISOString().slice(0, 10);
  const [date, setDate] = useState("");
  const [err, setErr] = useState("");
  const submit = () => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) { setErr("Pick a date."); return; }
    // NPT midnight of that date
    const ts = Date.parse(`${date}T00:00:00+05:45`) / 1000;
    if (!Number.isFinite(ts) || ts < minTs - 86400 || ts > maxTs + 86400) { setErr(`Date must be within loaded history (${minTs ? fmt(minTs) : "—"} to ${maxTs ? fmt(maxTs) : "—"}).`); return; }
    setErr("");
    onGo(ts);
    onClose();
  };
  return (
    <Dialog open={open} onClose={onClose} icon="calendar" title="Go to date" subtitle="Centers the chart on the selected NEPSE trading date." width={380} footer={<><button type="button" onClick={onClose} className="rounded-md border border-border px-2.5 py-1.5 text-[11px] font-bold hover:bg-black/5">Cancel</button><button type="button" onClick={submit} className="rounded-md bg-[#2962ff] px-3 py-1.5 text-[11px] font-bold text-white hover:bg-[#1f52d6]">Go</button></>}>
      <Field label="Date (NPT)" hint={minTs ? `Loaded range: ${fmt(minTs)} to ${fmt(maxTs)}` : "Load stored bars first."}>
        <input type="date" value={date} min={minTs ? fmt(minTs) : undefined} max={maxTs ? fmt(maxTs) : undefined} onChange={(e) => setDate(e.target.value)} className={inputCls} />
      </Field>
      {err && <p className="mt-1 text-[10px] text-[#e60000]">{err}</p>}
    </Dialog>
  );
}

export { LS };
