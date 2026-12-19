"use client";

import { useCallback, useEffect, useState } from "react";
import { Dialog, Field, Notice, Toggle, inputCls } from "./ui";
import { Icon } from "./icons";
import { deviceUserId } from "./storage";
import type { AlertRecord } from "./types";

type Notif = { id: number; message: string; triggered_at: number; observed_value?: number | null; symbol?: string | null };

const COND_LABEL: Record<string, string> = {
  above: "Greater than (above)",
  below: "Less than (below)",
  crosses_up: "Crosses above",
  crosses_down: "Crosses below",
};

/**
 * Alert manager connected to the existing backend:
 *   GET/POST /api/alerts, PATCH/DELETE /api/alerts/[id], GET /api/notifications
 * The backend evaluates price and supported signal alerts (see alert-engine.ts).
 */
export default function AlertDialog({
  open,
  onClose,
  symbol,
  prefill,
}: {
  open: boolean;
  onClose: () => void;
  symbol: string;
  prefill?: { alert_type?: "price" | "signal"; signal_name?: string; threshold?: number } | null;
}) {
  const [alerts, setAlerts] = useState<AlertRecord[]>([]);
  const [notifs, setNotifs] = useState<Notif[]>([]);
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState("");
  const [ok, setOk] = useState("");

  const [editId, setEditId] = useState<number | null>(null);
  const [sym, setSym] = useState(symbol === "NEPSE INDEX" ? "NEPSE" : symbol);
  const [type, setType] = useState<"price" | "signal">(prefill?.alert_type ?? "price");
  const [signalName, setSignalName] = useState(prefill?.signal_name ?? "cmf");
  const [condition, setCondition] = useState<AlertRecord["condition"]>("above");
  const [threshold, setThreshold] = useState<string>(prefill?.threshold != null ? String(prefill.threshold) : "");
  const [msg, setMsg] = useState("");
  const [freq, setFreq] = useState("once");
  const [expiry, setExpiry] = useState("");
  const [sound, setSound] = useState(false);
  const [email, setEmail] = useState(false);
  const [appNotif, setAppNotif] = useState(true);
  const [tab, setTab] = useState<"create" | "list" | "history">("create");

  const uid = typeof window !== "undefined" ? deviceUserId() : "";

  const load = useCallback(async () => {
    if (!uid) return;
    setLoading(true);
    setErr("");
    try {
      const [a, n] = await Promise.all([
        fetch("/api/alerts", { headers: { "x-user-id": uid }, cache: "no-store" }),
        fetch("/api/notifications", { headers: { "x-user-id": uid }, cache: "no-store" }),
      ]);
      if (a.ok) {
        const j = await a.json();
        setAlerts(Array.isArray(j.alerts) ? j.alerts : []);
      } else setErr("Could not load alerts from the backend.");
      if (n.ok) {
        const j = await n.json();
        setNotifs(Array.isArray(j.notifications) ? j.notifications : []);
      }
    } catch {
      setErr("Network error while loading alerts.");
    } finally {
      setLoading(false);
    }
  }, [uid]);

  useEffect(() => {
    if (!open) return;
    setOk("");
    setErr("");
    setSym(symbol === "NEPSE INDEX" ? "NEPSE" : symbol);
    setType(prefill?.alert_type ?? "price");
    setSignalName(prefill?.signal_name ?? "cmf");
    if (prefill?.threshold != null) setThreshold(String(prefill.threshold));
    void load();
  }, [open, symbol, prefill, load]);

  const resetForm = () => {
    setEditId(null);
    setType("price");
    setThreshold("");
    setCondition("above");
    setSym(symbol === "NEPSE INDEX" ? "NEPSE" : symbol);
  };

  const submit = async () => {
    setErr("");
    setOk("");
    const t = Number(threshold);
    if (!sym.trim()) { setErr("Symbol is required."); return; }
    if (threshold.trim() === "" || !Number.isFinite(t)) { setErr("Threshold must be a valid number."); return; }
    if (!uid) { setErr("User id is not ready."); return; }
    const payload = {
      alert_type: type,
      symbol: sym.trim().toUpperCase() === "NEPSE" ? "NEPSE" : sym.trim().toUpperCase(),
      condition,
      threshold: t,
      ...(type === "signal" ? { signal_name: signalName } : {}),
    };
    try {
      const url = editId ? `/api/alerts/${editId}` : "/api/alerts";
      const res = await fetch(url, {
        method: editId ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json", "x-user-id": uid },
        body: JSON.stringify(payload),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) { setErr(j.error || `Could not save alert (${res.status}).`); return; }
      setOk(editId ? "Alert updated." : "Alert saved to the alert backend.");
      resetForm();
      await load();
      setTab("list");
    } catch {
      setErr("Network error while saving the alert.");
    }
  };

  const togglePause = async (a: AlertRecord) => {
    try {
      const res = await fetch(`/api/alerts/${a.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", "x-user-id": uid },
        body: JSON.stringify({ is_active: a.is_active ? 0 : 1 }),
      });
      if (res.ok) { await load(); } else setErr("Could not update alert.");
    } catch { setErr("Network error while updating alert."); }
  };

  const remove = async (a: AlertRecord) => {
    try {
      const res = await fetch(`/api/alerts/${a.id}`, { method: "DELETE", headers: { "x-user-id": uid } });
      if (res.ok) { await load(); } else setErr("Could not delete alert."); }
    catch { setErr("Network error while deleting alert."); }
  };

  const edit = (a: AlertRecord) => {
    setEditId(a.id);
    setSym(a.symbol ?? (symbol === "NEPSE INDEX" ? "NEPSE" : symbol));
    setType(a.alert_type === "signal" ? "signal" : "price");
    setSignalName(a.signal_name || "cmf");
    setCondition(a.condition);
    setThreshold(String(a.threshold));
    setTab("create");
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      icon="alert"
      title="Alerts"
      subtitle="Price and supported signal alerts use the existing alert backend."
      width={640}
      footer={
        tab === "create" ? (
          <>
            {editId != null && <button type="button" onClick={resetForm} className="mr-auto rounded-md border border-border px-2.5 py-1.5 text-[11px] font-bold hover:bg-black/5">New alert</button>}
            <button type="button" onClick={onClose} className="rounded-md border border-border px-2.5 py-1.5 text-[11px] font-bold hover:bg-black/5">Close</button>
            <button type="button" onClick={submit} className="rounded-md bg-[#2962ff] px-3 py-1.5 text-[11px] font-bold text-white hover:bg-[#1f52d6]">{editId ? "Update alert" : "Create alert"}</button>
          </>
        ) : (
          <button type="button" onClick={onClose} className="rounded-md border border-border px-2.5 py-1.5 text-[11px] font-bold hover:bg-black/5">Close</button>
        )
      }
    >
      <div className="mb-3 flex items-center gap-1 border-b border-border text-[11px] font-bold">
        {([
          ["create", editId ? "Edit alert" : "Create alert"],
          ["list", `My alerts (${alerts.length})`],
          ["history", `History (${notifs.length})`],
        ] as const).map(([t, label]) => (
          <button key={t} type="button" onClick={() => setTab(t)} className={`px-2.5 py-2 ${tab === t ? "border-b-2 border-[#2962ff] text-[#2962ff]" : "text-muted hover:text-foreground"}`}>{label}</button>
        ))}
      </div>

      {err && <div className="mb-2"><Notice tone="warn">{err}</Notice></div>}
      {ok && <div className="mb-2"><Notice tone="ok">{ok}</Notice></div>}

      {tab === "create" && (
        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <Field label="Symbol" hint="NEPSE ticker, e.g. NABIL or NEPSE">
              <input value={sym} onChange={(e) => setSym(e.target.value.toUpperCase())} placeholder="NABIL" className={inputCls} />
            </Field>
            <Field label="Alert type">
              <select value={type} onChange={(e) => setType(e.target.value as "price" | "signal")} className={inputCls}>
                <option value="price">Price</option>
                <option value="signal">Signal indicator (CMF, MFI)</option>
                <option value="indicator" disabled>RSI / MACD / MA crossover (unavailable)</option>
                <option value="volume" disabled>Volume condition (unavailable)</option>
              </select>
            </Field>
            {type === "signal" && (
              <Field label="Signal">
                <select value={signalName} onChange={(e) => setSignalName(e.target.value)} className={inputCls}>
                  <option value="cmf">CMF</option>
                  <option value="mfi">MFI</option>
                  <option value="volume_zscore" disabled>Volume Z-Score (not in chart library)</option>
                </select>
              </Field>
            )}
            <Field label="Condition">
              <select value={condition} onChange={(e) => setCondition(e.target.value as AlertRecord["condition"])} className={inputCls}>
                {Object.entries(COND_LABEL).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
              </select>
            </Field>
            <Field label="Trigger value">
              <input type="number" step="any" value={threshold} onChange={(e) => setThreshold(e.target.value)} placeholder={type === "price" ? "e.g. 550" : "e.g. 0.05"} className={inputCls} />
            </Field>
            <Field label="Message (local only)" hint="Backend builds its own message; custom messages are not stored.">
              <input value={msg} onChange={(e) => setMsg(e.target.value)} disabled placeholder="Not saved by backend" className={inputCls} />
            </Field>
            <Field label="Frequency (not supported)" hint="Backend checks once per day per alert (last_triggered_at).">
              <select value={freq} onChange={(e) => setFreq(e.target.value)} disabled className={inputCls}>
                <option value="once">Once per day (backend fixed)</option>
              </select>
            </Field>
            <Field label="Expiration (not supported)">
              <input type="date" value={expiry} onChange={(e) => setExpiry(e.target.value)} disabled className={inputCls} />
            </Field>
          </div>

          <div className="rounded-lg border border-border bg-surface-2 p-3">
            <p className="mb-1 text-[10px] font-bold uppercase tracking-wide text-muted">Notifications</p>
            <Toggle checked={appNotif} onChange={setAppNotif} disabled label="App push notification" note="The existing alert engine sends push to subscribed devices. It cannot be changed from this dialog." />
            <Toggle checked={sound} onChange={setSound} disabled label="Sound" note="Not supported by the alert backend." />
            <Toggle checked={email} onChange={setEmail} disabled label="Email" note="Not supported by the alert backend." />
          </div>
          <p className="text-[10px] text-muted">Alerts are stored in your account on the server and evaluated by the existing alert engine ({`/api/alerts`}). Indicator crossovers beyond CMF/MFI are not supported by that engine, so they are disabled here.</p>
        </div>
      )}

      {tab === "list" && (
        <div>
          {loading && <p className="py-3 text-[11px] text-muted">Loading alerts…</p>}
          {!loading && alerts.length === 0 && <p className="py-3 text-center text-[11px] text-muted">No alerts saved yet.</p>}
          {alerts.map((a) => (
            <div key={a.id} className="flex flex-wrap items-center gap-2 border-b border-border py-2 last:border-0">
              <span className={`h-2 w-2 rounded-full ${a.is_active ? "bg-[#00b33c]" : "bg-gray-300"}`} />
              <div className="min-w-0 flex-1">
                <p className="text-xs font-bold text-foreground">
                  {a.symbol ?? "—"} · {a.alert_type === "price" ? "Price" : (a.signal_name || "Signal").toUpperCase()} {COND_LABEL[a.condition] ?? a.condition} {a.threshold}
                </p>
                <p className="text-[10px] text-muted">
                  {a.is_active ? "Active" : "Paused"} · created {new Date(a.created_at).toLocaleString("en-GB", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" })}
                  {a.last_triggered_at ? ` · last triggered ${new Date(a.last_triggered_at).toLocaleString("en-GB", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" })}` : ""}
                </p>
              </div>
              <button type="button" title={a.is_active ? "Pause alert" : "Resume alert"} onClick={() => togglePause(a)} className="rounded border border-border p-1.5 text-muted hover:text-foreground">
                <Icon name={a.is_active ? "pause" : "play"} size={12} />
              </button>
              <button type="button" title="Edit alert" onClick={() => edit(a)} className="rounded border border-border p-1.5 text-muted hover:text-foreground">
                <Icon name="edit" size={12} />
              </button>
              <button type="button" title="Delete alert" onClick={() => remove(a)} className="rounded border border-red-200 p-1.5 text-[#e60000] hover:bg-red-50">
                <Icon name="trash" size={12} />
              </button>
            </div>
          ))}
          <button type="button" onClick={() => void load()} className="mt-2 rounded-md border border-border px-2.5 py-1.5 text-[11px] font-bold hover:bg-black/5">Refresh</button>
        </div>
      )}

      {tab === "history" && (
        <div>
          {notifs.length === 0 && <p className="py-3 text-center text-[11px] text-muted">No triggered alerts yet.</p>}
          {notifs.map((n) => (
            <div key={n.id} className="flex items-start justify-between gap-3 border-b border-border py-2 text-[11px] last:border-0">
              <span className="min-w-0">{n.message}</span>
              <span className="shrink-0 text-[10px] text-muted">{new Date(n.triggered_at).toLocaleString("en-GB", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" })}</span>
            </div>
          ))}
        </div>
      )}
    </Dialog>
  );
}
