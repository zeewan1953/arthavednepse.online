"use client";

import { useMemo, useState } from "react";
import { Icon } from "./icons";
import { Dialog, Field, MenuRow, Notice, Toggle, inputCls } from "./ui";
import { INDICATOR_CATALOG, INDICATOR_CATEGORIES, defOf, type IndicatorDef } from "./catalog";
import type { IndicatorConfig } from "./types";

/* ───────────────────────── Indicator library menu ───────────────────────── */

export function IndicatorMenu({
  configs,
  favorites,
  recents,
  onAdd,
  onRemove,
  onToggleVisible,
  onEdit,
  onDuplicate,
  onToggleFavorite,
}: {
  configs: IndicatorConfig[];
  favorites: string[];
  recents: string[];
  onAdd: (def: IndicatorDef) => void;
  onRemove: (id: string) => void;
  onToggleVisible: (id: string) => void;
  onEdit: (cfg: IndicatorConfig) => void;
  onDuplicate: (cfg: IndicatorConfig) => void;
  onToggleFavorite: (key: string) => void;
}) {
  const [query, setQuery] = useState("");
  const [cat, setCat] = useState<string>("All");
  const [menu, setMenu] = useState<string | null>(null); // config id row menu

  const q = query.trim().toLowerCase();
  const list = useMemo(() => INDICATOR_CATALOG.filter((d) => {
    if (cat !== "All" && d.category !== cat) return false;
    if (!q) return true;
    return `${d.name} ${d.key} ${d.category} ${d.desc}`.toLowerCase().includes(q);
  }), [q, cat]);

  return (
    <div className="flex max-h-[inherit] flex-col">
      <div className="border-b border-border p-2.5">
        <div className="flex items-center gap-1.5 rounded-lg border border-border bg-surface-2 px-2 focus-within:border-[#2962ff]">
          <Icon name="search" size={13} className="text-muted" />
          <input autoFocus value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search indicators…" aria-label="Search indicators" className="min-w-0 flex-1 bg-transparent py-1.5 text-xs outline-none" />
        </div>
        <div className="mt-2 flex flex-wrap gap-1">
          {["All", ...INDICATOR_CATEGORIES].map((c) => (
            <button key={c} type="button" onClick={() => setCat(c)} className={`rounded-full px-2 py-0.5 text-[10px] font-bold transition-colors ${cat === c ? "bg-[#2962ff] text-white" : "bg-black/[0.04] text-muted hover:text-foreground"}`}>{c}</button>
          ))}
        </div>
      </div>

      {configs.length > 0 && (
        <div className="border-b border-border p-1.5">
          <p className="px-1.5 py-1 text-[9px] font-bold uppercase tracking-wide text-muted">On chart ({configs.length})</p>
          {configs.map((c) => (
            <div key={c.id} className="rounded-md">
              <div className="flex items-center gap-1 rounded-md px-1.5 py-1 hover:bg-black/[0.03]">
                <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: c.color }} />
                <button type="button" onClick={() => onEdit(c)} className={`min-w-0 flex-1 truncate text-left text-[11px] font-bold ${c.visible ? "text-foreground" : "text-muted line-through"}`}>
                  {c.label}{Object.keys(c.params).length > 0 ? ` ${Object.values(c.params).join(", ")}` : ""}
                </button>
                <button type="button" aria-label={`Hide ${c.label}`} title={c.visible ? "Hide" : "Show"} onClick={() => onToggleVisible(c.id)} className="rounded p-0.5 text-muted hover:text-foreground">
                  <Icon name={c.visible ? "eye" : "eyeOff"} size={12} />
                </button>
                <button type="button" aria-label={`Settings for ${c.label}`} title="Settings" onClick={() => onEdit(c.id ? c : c)} className="rounded p-0.5 text-muted hover:text-foreground"><Icon name="settings" size={12} /></button>
                <button type="button" aria-label={`More for ${c.label}`} title="More" onClick={() => setMenu(menu === c.id ? null : c.id)} className="rounded p-0.5 text-muted hover:text-foreground"><Icon name="more" size={12} /></button>
              </div>
              {menu === c.id && (
                <div className="mx-1.5 mb-1 rounded-md border border-border bg-surface-2 p-1">
                  <MenuRow icon="edit" onClick={() => { onEdit(c); setMenu(null); }}>Edit settings</MenuRow>
                  <MenuRow icon="copy" onClick={() => { onDuplicate(c); setMenu(null); }}>Duplicate</MenuRow>
                  <MenuRow icon="trash" danger onClick={() => { onRemove(c.id); setMenu(null); }}>Remove</MenuRow>
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {!q && recents.length > 0 && (
        <div className="border-b border-border px-2.5 py-2">
          <p className="mb-1 text-[9px] font-bold uppercase tracking-wide text-muted">Recent</p>
          <div className="flex flex-wrap gap-1">
            {recents.map((k) => {
              const d = defOf(k);
              if (!d) return null;
              return (
                <button key={k} type="button" disabled={!d.supported} onClick={() => onAdd(d)} className="rounded border border-border px-1.5 py-0.5 text-[10px] hover:border-[#2962ff] disabled:opacity-40">{d.name}</button>
              );
            })}
          </div>
        </div>
      )}

      <div className="min-h-0 flex-1 overflow-y-auto p-1.5">
        {list.length === 0 && <p className="px-2 py-3 text-center text-[11px] text-muted">No indicator matches “{query.trim()}”.</p>}
        {list.map((d) => {
          const fav = favorites.includes(d.key);
          return (
            <div key={d.key} className={`flex items-start gap-2 rounded-md px-2 py-1.5 ${d.supported ? "hover:bg-black/[0.03]" : "opacity-55"}`}>
              <span className="mt-0.5 h-2 w-2 shrink-0 rounded-full" style={{ background: d.color }} />
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5">
                  <span className="text-xs font-bold text-foreground">{d.name}</span>
                  <span className="rounded bg-black/[0.05] px-1 text-[8px] uppercase text-muted">{d.category}</span>
                  {!d.supported && <span className="rounded bg-black/[0.06] px-1 text-[8px] font-bold uppercase text-muted">Unavailable</span>}
                </div>
                <p className="text-[10px] leading-snug text-muted">{d.supported ? d.desc : d.note}</p>
              </div>
              {d.supported && (
                <>
                  <button type="button" aria-label={fav ? `Remove ${d.name} from favorites` : `Favorite ${d.name}`} onClick={() => onToggleFavorite(d.key)} className={`rounded p-1 ${fav ? "text-amber-500" : "text-muted hover:text-amber-500"}`}>
                    <Icon name="star" size={12} />
                  </button>
                  <button type="button" title={`Add ${d.name} to chart`} onClick={() => onAdd(d)} className="rounded bg-[#e8f0ff] p-1 text-[#2962ff] transition-colors hover:bg-[#2962ff] hover:text-white">
                    <Icon name="plus" size={12} />
                  </button>
                </>
              )}
            </div>
          );
        })}
      </div>
      <div className="border-t border-border px-2.5 py-1.5 text-[9px] text-muted">
        Unavailable indicators are listed but not shown as working. No fake calculations.
      </div>
    </div>
  );
}

/* ───────────────────────── Indicator settings dialog ───────────────────────── */

export function IndicatorSettingsDialog({
  cfg,
  onClose,
  onSave,
  onDuplicate,
  onRemove,
  onAlert,
}: {
  cfg: IndicatorConfig | null;
  onClose: () => void;
  onSave: (next: IndicatorConfig) => void;
  onDuplicate: (cfg: IndicatorConfig) => void;
  onRemove: (id: string) => void;
  onAlert?: (cfg: IndicatorConfig) => void;
}) {
  const def = cfg ? defOf(cfg.key) : undefined;
  const [draft, setDraft] = useState<IndicatorConfig | null>(cfg);
  const [tab, setTab] = useState<"inputs" | "style" | "visibility">("inputs");
  const [prevId, setPrevId] = useState<string | null>(cfg?.id ?? null);

  // reset draft when a different indicator is opened
  if ((cfg?.id ?? null) !== prevId) {
    setPrevId(cfg?.id ?? null);
    setDraft(cfg);
    setTab("inputs");
  }

  if (!cfg || !draft || !def) return <Dialog open={false} onClose={onClose} title=""><span /></Dialog>;

  const alertKeys = ["cmf", "mfi"];
  const alertAvailable = alertKeys.includes(cfg.key);

  return (
    <Dialog
      open={Boolean(cfg)}
      onClose={onClose}
      icon="indicator"
      title={`${cfg.label} settings`}
      subtitle={def.desc}
      width={520}
      footer={
        <>
          <button type="button" onClick={() => { onDuplicate(draft); onClose(); }} className="mr-auto rounded-md border border-border px-2.5 py-1.5 text-[11px] font-bold text-foreground hover:bg-black/5">Duplicate</button>
          <button type="button" onClick={() => { onRemove(cfg.id); onClose(); }} className="rounded-md border border-red-200 px-2.5 py-1.5 text-[11px] font-bold text-[#e60000] hover:bg-red-50">Remove</button>
          <button type="button" onClick={onClose} className="rounded-md border border-border px-2.5 py-1.5 text-[11px] font-bold text-foreground hover:bg-black/5">Cancel</button>
          <button type="button" onClick={() => { onSave(draft); onClose(); }} className="rounded-md bg-[#2962ff] px-3 py-1.5 text-[11px] font-bold text-white hover:bg-[#1f52d6]">Apply</button>
        </>
      }
    >
      <div className="mb-3 flex gap-1 border-b border-border text-[11px] font-bold">
        {(["inputs", "style", "visibility"] as const).map((t) => (
          <button key={t} type="button" onClick={() => setTab(t)} className={`px-3 py-1.5 capitalize ${tab === t ? "border-b-2 border-[#2962ff] text-[#2962ff]" : "text-muted hover:text-foreground"}`}>{t}</button>
        ))}
      </div>

      {tab === "inputs" && (
        <div className="space-y-3">
          {draft.params && Object.keys(draft.params).length === 0 && <p className="text-[11px] text-muted">This indicator has no editable numeric inputs.</p>}
          <div className="grid grid-cols-2 gap-3">
            {def.params.map((p) => (
              <Field key={p.key} label={p.label} hint={`${p.min}–${p.max}`}>
                <input
                  type="number"
                  min={p.min}
                  max={p.max}
                  step={p.def < 1 ? 0.01 : 1}
                  value={draft.params[p.key] ?? p.def}
                  onChange={(e) => {
                    const v = Number(e.target.value);
                    const clamped = Number.isFinite(v) ? Math.min(p.max, Math.max(p.min, v)) : p.def;
                    setDraft({ ...draft, params: { ...draft.params, [p.key]: clamped } });
                  }}
                  className={inputCls}
                />
              </Field>
            ))}
            {["sma", "ema", "wma"].includes(cfg.key) && (
              <Field label="Source">
                <select
                  value={draft.source ?? "close"}
                  onChange={(e) => setDraft({ ...draft, source: e.target.value as IndicatorConfig["source"] })}
                  className={inputCls}
                >
                  <option value="close">Close</option>
                  <option value="open">Open</option>
                  <option value="high">High</option>
                  <option value="low">Low</option>
                </select>
              </Field>
            )}
          </div>
          <div className="rounded-lg border border-border bg-surface-2 p-2.5">
            <p className="mb-1 text-[10px] font-bold uppercase tracking-wide text-muted">Alert on {cfg.label}</p>
            {alertAvailable ? (
              <button type="button" onClick={() => { onAlert?.(draft); onClose(); }} className="rounded-md border border-border bg-white px-2.5 py-1.5 text-[11px] font-bold text-foreground hover:border-[#2962ff]">Create alert…</button>
            ) : (
              <p className="text-[10px] text-muted">Alert conditions for {cfg.label} are not supported by the alert backend. Price, CMF and MFI alerts are available.</p>
            )}
          </div>
        </div>
      )}

      {tab === "style" && (
        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <Field label={def.color2 ? "Primary color" : "Line color"}>
              <div className="flex items-center gap-2">
                <input type="color" value={draft.color} onChange={(e) => setDraft({ ...draft, color: e.target.value })} className="h-8 w-10 cursor-pointer rounded border border-border bg-white p-0.5" />
                <input value={draft.color} onChange={(e) => setDraft({ ...draft, color: e.target.value })} className={inputCls} />
              </div>
            </Field>
            {def.color2 && (
              <Field label="Secondary color">
                <div className="flex items-center gap-2">
                  <input type="color" value={draft.color2 ?? def.color2} onChange={(e) => setDraft({ ...draft, color2: e.target.value })} className="h-8 w-10 cursor-pointer rounded border border-border bg-white p-0.5" />
                  <input value={draft.color2 ?? def.color2} onChange={(e) => setDraft({ ...draft, color2: e.target.value })} className={inputCls} />
                </div>
              </Field>
            )}
          </div>
          <div>
            <p className="mb-1 text-xs font-bold text-foreground">Line width</p>
            <div className="flex gap-1.5">
              {([1, 2, 3] as const).map((w) => (
                <button key={w} type="button" onClick={() => setDraft({ ...draft, width: w })} className={`rounded-md px-3 py-1.5 text-[11px] font-bold ${draft.width === w ? "bg-[#2962ff] text-white" : "border border-border hover:bg-black/5"}`}>{w}px</button>
              ))}
            </div>
          </div>
          <Notice>Style changes apply to every line of this indicator. Colors use hex values.</Notice>
        </div>
      )}

      {tab === "visibility" && (
        <div>
          <Toggle checked={draft.visible} onChange={(v) => setDraft({ ...draft, visible: v })} label="Show on chart" note="Hidden indicators stay in the list and can be shown again." />
          <p className="mt-2 text-[10px] text-muted">Pane: {draft.pane === "overlay" ? "Price overlay on main chart" : "Lower indicator pane"}. Category: {draft.category}.</p>
        </div>
      )}
    </Dialog>
  );
}
