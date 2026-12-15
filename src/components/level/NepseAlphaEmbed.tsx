"use client";
import { useState } from "react";

/**
 * nepsealpha को आफ्नै chart — उनीहरूले दिएको free embed बाट।
 *
 * Source: https://nepsealpha.com/widgets/guide
 * Pattern: <iframe src="https://nepsealpha.com/broker-widget/[widget-name]">
 * Trading Chart widget loads nepsealpha's own TradingView chart with
 * their own data. No our-data, no scraping, no copied files.
 *
 * Branding policy in this app:
 * - Our own heading, source note and nepsealpha.com link are removed.
 *   The chart stands alone in the app, framed only by the section box.
 * - sandbox blocks top-navigation and popups from the frame, so frame
 *   popups/menus cannot open new windows or leave the app.
 * - Inside the cross-origin frame we cannot hide nepsealpha's own login
 *   bar ("Free Login For Live Chart") or any promo it draws; that needs
 *   their paid/partner terms. Nothing here mislabels their chart as ours.
 */

const SRC =
  "https://nepsealpha.com/broker-widget/trading-chart?symbol=NEPSE&theme=Light";

export default function NepseAlphaEmbed() {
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
