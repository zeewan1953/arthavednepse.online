"use client";

import { useEffect, useMemo, useState } from "react";

/**
 * TMS login panel.
 *
 * TMS is the Nepal Stock Exchange Trade Management System. Every broker has
 * its own number and its own TMS address (tms01 … tms92). The person types or
 * picks a broker number here; the broker's TMS opens with one click. The last
 * choice is remembered, so the same broker opens next time.
 */

type Broker = { code: string; name: string; tmsUrl?: string | null };

const STORE_KEY = "paper:tms:broker";

/** "tms01.nepsetms.com.np" -> "https://tms01.nepsetms.com.np" */
function tmsHref(b: Broker): string {
  const raw = (b.tmsUrl ?? "").trim();
  if (raw) return /^https?:\/\//i.test(raw) ? raw : `https://${raw.replace(/^\/+/, "")}`;
  return `https://tms${String(b.code).padStart(2, "0")}.nepsetms.com.np`;
}

export default function TmsPanel() {
  const [brokers, setBrokers] = useState<Broker[]>([]);
  const [query, setQuery] = useState("");
  const [code, setCode] = useState<string>("");
  const [error, setError] = useState("");

  useEffect(() => {
    let alive = true;
    fetch("/api/broker-history/brokers")
      .then((r) => r.json())
      .then((d: { brokers?: Broker[] }) => {
        if (!alive) return;
        const list = (d.brokers ?? []).filter((b) => b.code);
        setBrokers(list);
        // No default broker: the user must pick one (or type it).
      })
      .catch(() => { if (alive) setError("Broker list is not available."); });
    try {
      const saved = localStorage.getItem(STORE_KEY);
      if (saved) setCode(saved);
    } catch { /* private mode */ }
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // The code the user is actually working with: a picked broker, or the
  // number they just typed (so typing "2" immediately targets broker 02).
  const effectiveCode = useMemo(() => {
    if (code) return code;
    const q = query.trim();
    if (/^\d{1,2}$/.test(q)) return q.padStart(2, "0");
    return "";
  }, [code, query]);

  const selected = useMemo(
    () => (code ? brokers.find((b) => b.code === code) ?? null : null),
    [brokers, code],
  );

  const effectiveBroker = useMemo<Broker | null>(() => {
    if (selected) return selected;
    if (!effectiveCode) return null;
    return { code: effectiveCode, name: `Broker ${effectiveCode}`, tmsUrl: null };
  }, [selected, effectiveCode]);

  const matches = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return brokers;
    return brokers.filter((b) => b.code === q || b.code.padStart(2, "0") === q || b.name.toLowerCase().includes(q));
  }, [brokers, query]);

  const pick = (n: string) => {
    setCode(n);
    setQuery("");
    try { localStorage.setItem(STORE_KEY, n); } catch { /* private mode */ }
  };

  const openTms = () => {
    if (!effectiveBroker) return;
    window.open(tmsHref(effectiveBroker), "_blank", "noopener,noreferrer");
  };



  return (
    <div className="rounded-xl border border-border bg-surface p-4">
      <div className="mb-3 flex items-start justify-between gap-3">
        <div>
          <h2 className="text-sm font-bold text-foreground">TMS Login</h2>
          <p className="text-[10px] text-muted">Nepal Stock Exchange Trade Management System · pick your broker</p>
        </div>
        {effectiveBroker && (
          <span className="rounded-md border border-border px-2 py-1 text-[10px] font-bold text-foreground">
            Broker {effectiveBroker.code.padStart(2, "0")}
          </span>
        )}
      </div>

      <input
        type="text"
        value={query}
        onChange={(e) => {
          const v = e.target.value;
          setQuery(v);
          const q = v.trim().padStart(2, "0");
          const exact = brokers.find((b) => b.code.padStart(2, "0") === q);
          if (exact) setCode(exact.code); // keep the typed text visible
        }}
        placeholder="Type broker no. or name (e.g. 58)"
        className="w-full rounded-lg border border-border bg-background px-3 py-2 text-xs outline-none focus:border-primary placeholder:text-muted"
        aria-label="Broker number"
      />

      <div className="mt-2 max-h-[150px] overflow-y-auto rounded-lg border border-border">
        {error ? (
          <p className="px-3 py-4 text-center text-[10px] text-muted">{error}</p>
        ) : matches.length === 0 ? (
          <p className="px-3 py-4 text-center text-[10px] text-muted">No broker matches this number.</p>
        ) : (
          <div className="grid grid-cols-2 gap-px bg-border sm:grid-cols-3">
            {matches.map((b) => (
              <button
                key={b.code}
                onClick={() => pick(b.code)}
                className={`bg-surface px-2 py-1.5 text-left text-[10px] hover:bg-surface-2 ${b.code === code ? "font-bold text-primary" : "text-foreground"}`}
              >
                <span className="tabular-nums">{b.code.padStart(2, "0")}</span>
                <span className="ml-1 truncate text-muted">{b.name}</span>
              </button>
            ))}
          </div>
        )}
      </div>

      {effectiveBroker && (
        <div className="mt-3 space-y-2 rounded-lg border border-border bg-surface-2 p-3">
          <div className="text-[11px] font-bold text-foreground">{effectiveBroker.name}</div>
          <a
            href={tmsHref(effectiveBroker)}
            target="_blank"
            rel="noopener noreferrer"
            className="block break-all text-[10px] text-primary underline"
          >
            {tmsHref(effectiveBroker)}
          </a>
          <button
            onClick={openTms}
            className="w-full rounded-lg bg-primary py-2 text-xs font-bold text-text-inverse hover:opacity-90"
          >
            Open TMS login
          </button>
          <p className="text-[9px] text-muted">
            The login page of broker {effectiveBroker?.code ?? ""} opens in a new tab. Log in with your own TMS
            username and password. This app never asks for them.
          </p>
          <button
            onClick={() => { try { window.location.href = "/orderflow"; } catch { /* ignore */ } }}
            className="w-full rounded-lg border border-border bg-surface py-2 text-xs font-bold text-foreground hover:bg-surface-2"
          >
            I have logged in — return to app
          </button>
        </div>
      )}


    </div>
  );
}
