"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Image from "next/image";
import {
  CURRENT_TERMS_VERSION,
  TERMS_TITLE,
  TERMS_SUBTITLE,
  TERMS_WELCOME,
  TERMS_SECTIONS,
  TERMS_LEGAL_NOTICE,
  CONSENT_TEXT,
} from "@/lib/terms";

export default function TermsPage() {
  const router = useRouter();
  const [accepted, setAccepted] = useState(false);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [alreadyAccepted, setAlreadyAccepted] = useState(false);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const r = await fetch("/api/terms/status", { cache: "no-store" });
        const j = await r.json();
        if (!alive) return;
        if (j?.ok && j.accepted) {
          setAlreadyAccepted(true);
        }
      } catch {
        // keep page usable; accept will fail server-side if needed
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => { alive = false; };
  }, []);

  useEffect(() => {
    if (alreadyAccepted) {
      const next = typeof window !== "undefined" ? new URLSearchParams(window.location.search).get("next") : null;
      router.replace(next && next.startsWith("/") ? next : "/dashboard");
    }
  }, [alreadyAccepted, router]);

  async function handleAccept() {
    if (!accepted || submitting) return;
    setSubmitting(true);
    setError(null);
    try {
      const r = await fetch("/api/terms/accept", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ termsVersion: CURRENT_TERMS_VERSION }),
      });
      const j = await r.json();
      if (!r.ok || !j?.ok) {
        setError(j?.error ?? "Could not save acceptance. Please try again.");
        return;
      }
      const next = new URLSearchParams(window.location.search).get("next");
      router.replace(next && next.startsWith("/") ? next : "/dashboard");
      router.refresh();
    } catch {
      setError("Could not reach the server. Please try again.");
    } finally {
      setSubmitting(false);
    }
  }

  if (loading || alreadyAccepted) {
    return (
      <div className="min-h-[60vh] flex items-center justify-center bg-white text-[#334155]">
        <span className="text-xs opacity-70">{alreadyAccepted ? "Redirecting…" : "Loading…"}</span>
      </div>
    );
  }

  return (
    <div className="min-h-[60vh] flex items-start justify-center bg-white px-3 py-6 text-[#0F172A]">
      <div className="w-full max-w-md">
        <header className="mb-3 flex flex-col items-center gap-1 text-center">
          <div className="relative h-8 w-8">
            <Image src="/arthaved-nepse-mark.webp" alt="Arthaved Nepse" fill className="object-contain" priority />
          </div>
          <p className="text-[8px] uppercase tracking-[0.2em] text-emerald-700/80">{TERMS_SUBTITLE}</p>
          <h1 className="text-sm font-bold">{TERMS_TITLE}</h1>
        </header>

        <div className="overflow-hidden rounded-xl border border-[#E2E8F0] bg-white shadow-md">
          <div className="max-h-[42vh] overflow-y-auto px-3 py-2.5 text-[10px] leading-relaxed text-[#334155]">
            <p className="mb-2 text-[10px]">{TERMS_WELCOME.split("\n\n")[0]}</p>
            {TERMS_WELCOME.split("\n\n").slice(1).map((p, i) => (
              <p key={i} className="mb-2">{p}</p>
            ))}
            {TERMS_SECTIONS.map((s) => (
              <section key={s.heading} className="mb-2.5">
                <h2 className="mb-0.5 text-[11px] font-bold text-emerald-700">{s.heading}</h2>
                {s.body.split("\n\n").map((para, i) => (
                  <p key={i} className="mb-1 whitespace-pre-line">{para}</p>
                ))}
              </section>
            ))}
            <section className="rounded-lg border border-amber-300 bg-amber-50 p-2">
              <h2 className="mb-0.5 text-[11px] font-bold text-amber-700">कानुनी आधारसम्बन्धी सूचना</h2>
              {TERMS_LEGAL_NOTICE.split("\n\n").map((para, i) => (
                <p key={i} className="mb-1 whitespace-pre-line">{para}</p>
              ))}
            </section>
          </div>

          <div className="border-t border-[#E2E8F0] px-3 py-2.5">
            <label className="flex cursor-pointer items-start gap-2 text-[10px] leading-snug text-[#334155]">
              <input
                type="checkbox"
                checked={accepted}
                onChange={(e) => setAccepted(e.target.checked)}
                className="mt-0.5 h-3.5 w-3.5 shrink-0 accent-emerald-600"
              />
              <span>{CONSENT_TEXT}</span>
            </label>

            {error && <p className="mt-1.5 text-[10px] text-red-600">{error}</p>}

            <button
              type="button"
              onClick={handleAccept}
              disabled={!accepted || submitting}
              className="mt-2 w-full rounded-lg bg-emerald-600 px-3 py-1.5 text-[11px] font-bold text-white transition hover:bg-emerald-500 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {submitting ? "Saving…" : "स्वीकार गर्नुहोस्"}
            </button>
          </div>
        </div>

        <p className="mt-2 text-center text-[9px] text-[#94A3B8]">
          Version {CURRENT_TERMS_VERSION} · © {new Date().getFullYear()} Arthaved Nepse
        </p>
      </div>
    </div>
  );
}
