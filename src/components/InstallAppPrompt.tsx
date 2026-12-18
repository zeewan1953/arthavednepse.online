"use client";

import { useEffect, useState } from "react";

type BeforeInstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
};

export default function InstallAppPrompt() {
  const [evt, setEvt] = useState<BeforeInstallPromptEvent | null>(null);
  const [show, setShow] = useState(false);

  useEffect(() => {
    // Don't show if already installed (standalone mode).
    if (window.matchMedia("(display-mode: standalone)").matches) return;
    // Don't show if dismissed recently.
    try {
      const dismissed = localStorage.getItem("ax-install-dismissed");
      if (dismissed && Date.now() - Number(dismissed) < 7 * 24 * 60 * 60 * 1000) return;
    } catch { /* ignore */ }

    const handler = (e: Event) => {
      e.preventDefault();
      setEvt(e as BeforeInstallPromptEvent);
      setShow(true);
    };
    window.addEventListener("beforeinstallprompt", handler);
    return () => window.removeEventListener("beforeinstallprompt", handler);
  }, []);

  if (!show || !evt) return null;

  const install = async () => {
    try { await evt.prompt(); await evt.userChoice; } catch { /* ignore */ }
    setShow(false);
    setEvt(null);
  };
  const dismiss = () => {
    setShow(false);
    try { localStorage.setItem("ax-install-dismissed", String(Date.now())); } catch { /* ignore */ }
  };

  return (
    <div className="fixed bottom-16 left-1/2 z-50 w-[92%] max-w-sm -translate-x-1/2 rounded-xl border border-border bg-surface p-3 shadow-lg md:bottom-3">
      <div className="flex items-start gap-2">
        <div className="flex-1">
          <div className="text-[12px] font-bold text-foreground">Install App</div>
          <div className="text-[10px] text-muted">Install ARTHAVED NEPSE for faster access.</div>
        </div>
        <button onClick={dismiss} className="text-[10px] text-muted">✕</button>
      </div>
      <div className="mt-2 flex gap-2">
        <button onClick={install} className="flex-1 rounded-lg bg-primary px-3 py-1.5 text-[11px] font-bold text-white">Install</button>
        <button onClick={dismiss} className="rounded-lg border border-border px-3 py-1.5 text-[11px] font-bold text-muted">Later</button>
      </div>
    </div>
  );
}
