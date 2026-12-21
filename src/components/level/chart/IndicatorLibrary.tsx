"use client";

import { useEffect, useMemo, useState } from "react";
import { Dialog } from "./ui";
import { Icon } from "./icons";
import { INDICATOR_CATALOG, INDICATOR_CATEGORIES, type IndicatorDef } from "./catalog";
import type { IndicatorConfig } from "./types";

export default function IndicatorLibrary({ open, onClose, configs, favorites, recents, onAdd, onRemove,
  onToggleVisible, onEdit, onDuplicate, onToggleFavorite }: {
  open: boolean; onClose: () => void; configs: IndicatorConfig[]; favorites: string[]; recents: string[];
  onAdd: (def: IndicatorDef) => void; onRemove: (id: string) => void; onToggleVisible: (id: string) => void;
  onEdit: (cfg: IndicatorConfig) => void; onDuplicate: (cfg: IndicatorConfig) => void;
  onToggleFavorite: (key: string) => void;
}) {
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("Built-in");
  useEffect(() => { if (open) { setQuery(""); setCategory("Built-in"); } }, [open]);
  const categories = ["Built-in", "Favorites", "Recent", "On chart", ...INDICATOR_CATEGORIES];
  const list = useMemo(() => {
    const q = query.trim().toLowerCase();
    return INDICATOR_CATALOG.filter(d => {
      if (!d.supported) return false;
      if (category === "Favorites" && !favorites.includes(d.key)) return false;
      if (category === "Recent" && !recents.includes(d.key)) return false;
      if (!["Built-in", "Favorites", "Recent", "On chart"].includes(category) && d.category !== category) return false;
      return !q || [d.name, d.key, d.category, d.desc].join(" ").toLowerCase().includes(q);
    });
  }, [category, favorites, query, recents]);
  const chartConfigs = configs.filter(c => !query.trim() || c.label.toLowerCase().includes(query.trim().toLowerCase()));
  return <Dialog open={open} onClose={onClose} title="Indicators, metrics and strategies" width={850}>
    <div className="chart-indicator-library">
      <label className="chart-indicator-search">
        <Icon name="search" size={17} />
        <input value={query} onChange={e => setQuery(e.target.value)} placeholder="Search" aria-label="Search indicators" />
        {query && <button type="button" onClick={() => setQuery("")} aria-label="Clear search"><Icon name="close" size={15} /></button>}
      </label>
      <div className="chart-indicator-body">
        <nav className="chart-indicator-categories" aria-label="Indicator categories">
          {categories.map(c => <button type="button" key={c} className={category === c ? "selected" : ""}
            onClick={() => setCategory(c)}>{c}{c === "On chart" ? ` (${configs.length})` : ""}</button>)}
        </nav>
        <div className="chart-indicator-results">
          <h3>{category}</h3>
          {category === "On chart" ? <>
            {!chartConfigs.length && <p className="chart-indicator-empty">No indicators on the chart.</p>}
            {chartConfigs.map(c => <div className="chart-indicator-row" key={c.id}>
              <i style={{background: c.color}} />
              <button type="button" className="chart-indicator-name" onClick={() => onEdit(c)}>
                <strong>{c.label}</strong><small>{Object.values(c.params).join(" · ")}</small>
              </button>
              <button type="button" title={c.visible ? "Hide" : "Show"} aria-label={(c.visible ? "Hide " : "Show ") + c.label}
                onClick={() => onToggleVisible(c.id)}><Icon name={c.visible ? "eye" : "eyeOff"} size={17} /></button>
              <button type="button" title="Settings" onClick={() => onEdit(c)}><Icon name="settings" size={17} /></button>
              <button type="button" title="Duplicate" onClick={() => onDuplicate(c)}><Icon name="copy" size={17} /></button>
              <button type="button" title="Remove" onClick={() => onRemove(c.id)}><Icon name="trash" size={17} /></button>
            </div>)}
          </> : <>
            {!list.length && <p className="chart-indicator-empty">No matching indicators.</p>}
            {list.map(d => <div className="chart-indicator-row" key={d.key}>
              <button type="button" className={"chart-indicator-favorite" + (favorites.includes(d.key) ? " selected" : "")}
                aria-label={(favorites.includes(d.key) ? "Remove " : "Favorite ") + d.name + (favorites.includes(d.key) ? " from favorites" : "")}
                onClick={() => onToggleFavorite(d.key)}><Icon name="star" size={16} /></button>
              <button type="button" className="chart-indicator-name" title={`Add ${d.name} to chart`} onClick={() => onAdd(d)}>
                <strong>{d.name}</strong><small>{d.desc}</small>
              </button>
              <button type="button" title={`Add ${d.name} to chart`} aria-label={`Add ${d.name} to chart`} onClick={() => onAdd(d)}>
                <Icon name="plus" size={17} />
              </button>
            </div>)}
          </>}
        </div>
      </div>
    </div>
  </Dialog>;
}
