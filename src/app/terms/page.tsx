"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Image from "next/image";
import {
  CURRENT_TERMS_VERSION,
  TERMS_TITLE,
  TERMS_BRAND,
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
      router.replace(next && next.startsWith("/") ? next : "/");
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
      router.replace(next && next.startsWith("/") ? next : "/");
      router.refresh();
    } catch {
      setError("Could not reach the server. Please try again.");
    } finally {
      setSubmitting(false);
    }
  }

  // Block browser back / escape is handled by not providing any close control.
  // Prevent accidental navigation away via beforeunload? Keep simple: no.

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#0b1220] text-white">
        <span className="text-sm opacity-70">Loading…</span>
      </div>
    );
  }

  if (alreadyAccepted) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#0b1220] text-white">
        <span className="text-sm opacity-70">Redirecting…</span>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#0b1220] text-white flex flex-col">
      <header className="flex flex-col items-center gap-1 px-4 pt-6 pb-3 text-center">
        <div className="relative h-12 w-12">
          <Image src="/arthaved-nepse-mark.webp" alt="Arthaved Nepse" fill className="object-contain" priority />
        </div>
        <h1 className="text-lg font-black tracking-wide">ARTHAVED NEPSE</h1>
        <p className="text-[10px] uppercase tracking-[0.25em] text-emerald-300/80">{TERMS_SUBTITLE}</p>
        <h2 className="mt-3 text-xl font-bold">{TERMS_TITLE}</h2>
        <p className="mt-1 max-w-xl text-xs text-white/70">{TERMS_WELCOME.split("\n\n")[0]}</p>
      </header>

      <main className="flex-1 px-4 pb-4">
        <div className="mx-auto max-w-3xl rounded-2xl border border-white/10 bg-[#111a2e] shadow-2xl">
          <div className="max-h-[52vh] overflow-y-auto px-5 py-5 text-sm leading-relaxed">
            {TERMS_WELCOME.split("\n\n").slice(1).map((p, i) => (
              <p key={i} className="mb-3 text-white/80">{p}</p>
            ))}
            {TERMS_SECTIONS.map((s) => (
              <section key={s.heading} className="mb-5">
                <h3 className="mb-1.5 text-base font-bold text-emerald-300">{s.heading}</h3>
                {s.body.split("\n\n").map((para, i) => (
                  <p key={i} className="mb-2 whitespace-pre-line text-white/85">{para}</p>
                ))}
              </section>
            ))}
            <section className="mb-2 rounded-xl border border-amber-400/30 bg-amber-400/5 p-4">
              <h3 className="mb-1.5 text-base font-bold text-amber-300">कानुनी आधारसम्बन्धी सूचना</h3>
              {TERMS_LEGAL_NOTICE.split("\n\n").map((para, i) => (
                <p key={i} className="mb-2 text-white/85">{para}</p>
              ))}
            </section>
          </div>

          <div className="border-t border-white/10 px-5 py-4">
            <label className="flex cursor-pointer items-start gap-3 text-sm">
              <input
                type="checkbox"
                checked={accepted}
                onChange={(e) => setAccepted(e.target.checked)}
                className="mt-0.5 h-4 w-4 accent-emerald-500"
              />
              <span className="text-white/90">{CONSENT_TEXT}</span>
            </label>

            {error && <p className="mt-2 text-xs text-red-400">{error}</p>}

            <button
              type="button"
              onClick={handleAccept}
              disabled={!accepted || submitting}
              className="mt-4 w-full rounded-xl bg-emerald-500 px-4 py-3 text-sm font-bold text-white transition hover:bg-emerald-400 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {submitting ? "Saving…" : "स्वीकार गर्नुहोस् र अगाडि बढ्नुहोस्"}
            </button>
          </div>
        </div>
      </main>

      <footer className="px-4 py-3 text-center text-[10px] text-white/40">
        Version {CURRENT_TERMS_VERSION} · © {new Date().getFullYear()} Arthaved Nepse
      </footer>
    </div>
  );
}
