"use client";
import { useState } from "react";

/**
 * ShareHub technical chart — Level Trading iframe.
 *
 * Source URL: https://sharehubnepal.com/technical-chart/NEPSE
 * ShareHub's chart page sends no X-Frame-Options and no frame-ancestors
 * CSP header, so the browser allows embedding it in an iframe.
 * We only embed what ShareHub publicly serves: no scraping, no copied
 * code or data, no re-hosting.
 *
 * sandbox blocks frame popups and top-navigation. Our own headings and
 * external links are not shown; the chart stands alone in the section.
 */

const SRC = "https://sharehubnepal.com/technical-chart/NEPSE";

export default function ShareHubEmbed() {
  const [loaded, setLoaded] = useState(false);
  const [failed, setFailed] = useState(false);

  return (
    <section aria-label="NEPSE Chart" className="mb-4">
      <div className="relative h-[560px] w-full overflow-hidden rounded-xl border border-border bg-white sm:h-[640px]">
        {!loaded && !failed && (
          <div className="absolute inset-0 flex items-center justify-center text-xs text-muted">
            Chart लोड हुँदैछ…
          </div>
        )}
        {failed ? (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 px-4 text-center">
            <p className="text-xs font-semibold text-foreground">Chart लोड हुन सकेन।</p>
            <p className="max-w-[420px] text-[11px] leading-snug text-muted">
              केही समयपछि फेरि प्रयास गर्नुहोस्।
            </p>
            <button
              onClick={() => {
                setFailed(false);
                setLoaded(false);
              }}
              className="rounded-md border border-border px-2.5 py-1 text-[11px] font-semibold text-foreground hover:bg-surface-2"
            >
              Retry
            </button>
          </div>
        ) : (
          <iframe
            title="NEPSE Chart"
            src={SRC}
            width="100%"
            height="100%"
            frameBorder={0}
            loading="lazy"
            onLoad={() => setLoaded(true)}
            onError={() => setFailed(true)}
            sandbox="allow-scripts allow-same-origin"
          />
        )}
      </div>
    </section>
  );
}
