"use client";

import { useEffect, useState } from "react";
import {
  CURRENT_TERMS_VERSION,
  TERMS_SECTIONS,
  TERMS_LEGAL_NOTICE,
  CONSENT_TEXT,
} from "@/lib/terms";

/**
 * Compact light banner shown on the dashboard until the signed-in user accepts
 * the current Terms & Conditions version. It disappears as soon as the accept
 * call succeeds; the server still records acceptance.
 */
export default function TermsBanner() {
  const [show, setShow] = useState(false);
  const [checked, setChecked] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    fetch("/api/terms/status", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => {
        if (alive && j?.ok && !j.accepted) setShow(true);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);

  async function handleAccept() {
    if (!checked || submitting) return;
    setSubmitting(true);
    setError(null);
    try {
      const r = await fetch("/api/terms/accept", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ termsVersion: CURRENT_TERMS_VERSION }),
      });
      const j = await r.json().catch(() => null);
      if (!r.ok || !j?.ok) {
        setError(j?.error ?? "Save failed. Try again.");
        return;
      }
      setShow(false);
    } catch {
      setError("Could not reach the server. Try again.");
    } finally {
      setSubmitting(false);
    }
  }

  if (!show) return null;

  return (
    <div className="fixed inset-x-2 bottom-16 z-50 mx-auto w-auto max-w-sm sm:inset-x-auto sm:right-4 sm:bottom-4">
      <div className="overflow-hidden rounded-xl border border-[#E2E8F0] bg-white text-[#0F172A] shadow-xl">
        <div className="flex items-center justify-between gap-2 border-b border-[#E2E8F0] px-3 py-1.5">
          <h3 className="text-[11px] font-bold">नियम तथा सर्तहरू</h3>
          <span className="text-[9px] text-[#64748B]">v{CURRENT_TERMS_VERSION}</span>
        </div>

        <div className="max-h-40 overflow-y-auto px-3 py-2 text-[10px] leading-relaxed text-[#334155]">
          {TERMS_SECTIONS.map((s) => (
            <div key={s.heading} className="mb-2">
              <p className="mb-0.5 text-[10px] font-bold text-[#0F172A]">{s.heading}</p>
              <p className="whitespace-pre-line">{s.body}</p>
            </div>
          ))}
          <p className="whitespace-pre-line border-t border-[#E2E8F0] pt-2">{TERMS_LEGAL_NOTICE}</p>
        </div>

        <div className="border-t border-[#E2E8F0] px-3 py-2">
          <label className="flex cursor-pointer items-start gap-2 text-[10px] leading-snug text-[#334155]">
            <input
              type="checkbox"
              checked={checked}
              onChange={(e) => setChecked(e.target.checked)}
              className="mt-0.5 h-3.5 w-3.5 shrink-0 accent-emerald-600"
            />
            <span>{CONSENT_TEXT}</span>
          </label>

          {error && <p className="mt-1 text-[10px] text-red-600">{error}</p>}

          <button
            type="button"
            onClick={handleAccept}
            disabled={!checked || submitting}
            className="mt-2 w-full rounded-lg bg-emerald-600 px-3 py-1.5 text-[11px] font-bold text-white transition hover:bg-emerald-500 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {submitting ? "Saving…" : "स्वीकार गर्नुहोस्"}
          </button>
        </div>
      </div>
    </div>
  );
}
