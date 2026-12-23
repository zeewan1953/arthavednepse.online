"use client";

/**
 * My Share (MeroShare) login panel.
 *
 * MeroShare is CDSC's system for the shareholder's own account: IPO apply,
 * portfolio, and share transfer. The login always happens on CDSC's site, so
 * this panel only opens it and never asks for the password.
 */

const MEROSHARE_URL = "https://meroshare.cdsc.com.np/#/login";

export default function MySharePanel() {
  const open = () => window.open(MEROSHARE_URL, "_blank", "noopener,noreferrer");

  return (
    <div className="rounded-xl border border-border bg-surface p-4">
      <div className="mb-3">
        <h2 className="text-sm font-bold text-foreground">My Share Login</h2>
        <p className="text-[10px] text-muted">MeroShare · CDSC shareholder account</p>
      </div>

      <div className="space-y-2 rounded-lg border border-border bg-surface-2 p-3">
        <div className="text-[11px] font-bold text-foreground">MeroShare</div>
        <a
          href={MEROSHARE_URL}
          target="_blank"
          rel="noopener noreferrer"
          className="block break-all text-[10px] text-primary underline"
        >
          {MEROSHARE_URL}
        </a>
        <button
          onClick={open}
          className="w-full rounded-lg bg-primary py-2 text-xs font-bold text-text-inverse hover:opacity-90"
        >
          Open My Share login
        </button>
        <p className="text-[9px] text-muted">
          MeroShare opens in a new tab. Pick your DP, then log in with your own username and password. This app never
          asks for them and stores nothing.
        </p>
      </div>
    </div>
  );
}
