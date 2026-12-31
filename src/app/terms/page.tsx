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
    <main className="min-h-screen bg-slate-50 px-3 py-5 sm:px-6 sm:py-8 lg:px-8">
      <div className="mx-auto flex w-full max-w-5xl flex-col">
        <header className="mb-5 flex flex-col items-center gap-2 text-center sm:mb-6">
          <div className="relative h-12 w-12 sm:h-14 sm:w-14">
            <Image src="/arthaved-nepse-mark.webp" alt="Arthaved Nepse" fill className="object-contain" priority />
          </div>
          <p className="text-[10px] uppercase tracking-[0.25em] text-emerald-700/80 sm:text-xs">{TERMS_SUBTITLE}</p>
          <h1 className="text-xl font-bold text-slate-950 sm:text-2xl">{TERMS_TITLE}</h1>
        </header>

        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xl">
          <div className="max-h-[58vh] overflow-y-auto px-5 py-5 text-sm leading-7 text-slate-700 sm:max-h-[62vh] sm:px-8 sm:py-7 sm:text-[15px]">
            <p className="mb-3 font-medium">{TERMS_WELCOME.split("\n\n")[0]}</p>
            {TERMS_WELCOME.split("\n\n").slice(1).map((p, i) => (
              <p key={i} className="mb-3">{p}</p>
            ))}
            {TERMS_SECTIONS.map((s) => (
              <section key={s.heading} className="mb-5">
                <h2 className="mb-1 text-base font-bold text-emerald-700 sm:text-[17px]">{s.heading}</h2>
                {s.body.split("\n\n").map((para, i) => (
                  <p key={i} className="mb-2 whitespace-pre-line">{para}</p>
                ))}
              </section>
            ))}
            <section className="rounded-xl border border-amber-300 bg-amber-50 p-4 sm:p-5">
              <h2 className="mb-2 text-base font-bold text-amber-700">कानुनी आधारसम्बन्धी सूचना</h2>
              {TERMS_LEGAL_NOTICE.split("\n\n").map((para, i) => (
                <p key={i} className="mb-2 whitespace-pre-line">{para}</p>
              ))}
            </section>
          </div>

          <div className="sticky bottom-0 border-t border-slate-200 bg-white px-5 py-4 shadow-[0_-8px_24px_rgba(15,23,42,0.06)] sm:px-8">
            <label className="flex cursor-pointer items-start gap-3 text-sm leading-relaxed text-slate-700">
              <input
                type="checkbox"
                checked={accepted}
                onChange={(e) => setAccepted(e.target.checked)}
                className="mt-1 h-5 w-5 shrink-0 accent-emerald-600"
              />
              <span>{CONSENT_TEXT}</span>
            </label>

            {error && <p className="mt-2 text-sm text-red-600">{error}</p>}

            <button
              type="button"
              onClick={handleAccept}
              disabled={!accepted || submitting}
              className="mt-4 min-h-12 w-full rounded-xl bg-emerald-600 px-5 py-3 text-base font-bold text-white transition hover:bg-emerald-500 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {submitting ? "Saving…" : "स्वीकार गर्नुहोस्"}
            </button>
          </div>
        </div>

        <p className="mt-4 text-center text-xs text-slate-500">
          Version {CURRENT_TERMS_VERSION} · © {new Date().getFullYear()} Arthaved Nepse
        </p>
      </div>
    </main>
  );
}
