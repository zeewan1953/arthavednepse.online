"use client";
import { useState } from "react";

/**
 * nepsealpha को आफ्नै chart — उनीहरूले दिएको free embed बाट।
 *
 * Source: https://nepsealpha.com/widgets/guide
 * Pattern: <iframe src="https://nepsealpha.com/broker-widget/[widget-name]">
 * Trading Chart widget loads nepsealpha's own TradingView chart
 * (/trading/chart?mobile_app=1&symbol=NEPSE&theme=Light) with their own
 * data. No our-data, no scraping, no copied files. Verified in browser:
 * the frame renders the full chart (toolbars, volume pane, OHLC legend).
 *
 * The widget sometimes shows a "Free Login For Live Chart" bar. That is
 * nepsealpha's own widget behaviour, not ours to remove.
 */

const SRC =
  "https://nepsealpha.com/broker-widget/trading-chart?symbol=NEPSE&theme=Light";

export default function NepseAlphaEmbed() {
  const [loaded, setLoaded] = useState(false);
  const [failed, setFailed] = useState(false);

  return (
    <section aria-label="NEPSE Chart (nepsealpha)" className="mb-4">
      <div className="mb-1 flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-sm font-bold text-foreground">
          NEPSE Chart{" "}
          <span className="font-normal text-muted">— nepsealpha.com को आफ्नै chart</span>
        </h2>
        <a
          href="https://nepsealpha.com/nepse-chart"
          target="_blank"
          rel="noopener noreferrer"
          className="text-[11px] font-semibold text-primary hover:underline"
        >
          nepsealpha.com मा खोल्नुहोस् →
        </a>
      </div>

      <div className="relative h-[560px] w-full overflow-hidden rounded-xl border border-border bg-white sm:h-[640px]">
        {!loaded && !failed && (
          <div className="absolute inset-0 flex items-center justify-center text-xs text-muted">
            nepsealpha chart लोड हुँदैछ…
          </div>
        )}
        {failed ? (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 px-4 text-center">
            <p className="text-xs font-semibold text-foreground">Chart लोड हुन सकेन।</p>
            <p className="max-w-[420px] text-[11px] leading-snug text-muted">
              nepsealpha.com ले widget block गरेको हुन सक्छ।{" "}
              <a
                href="https://nepsealpha.com/nepse-chart"
                target="_blank"
                rel="noopener noreferrer"
                className="font-semibold text-primary hover:underline"
              >
                nepsealpha.com/nepse-chart
              </a>{" "}
              मा गएर हेर्नुहोस्।
            </p>
          </div>
        ) : (
          <iframe
            title="NEPSE Chart — nepsealpha.com"
            src={SRC}
            width="100%"
            height="100%"
            frameBorder={0}
            loading="lazy"
            onLoad={() => setLoaded(true)}
            onError={() => setFailed(true)}
            sandbox="allow-scripts allow-same-origin allow-popups allow-forms"
          />
        )}
      </div>

      <p className="mt-1 text-[10px] leading-snug text-muted">
        Chart, UI र data सबै nepsealpha.com को हो। हामीले हाम्रो data हालेका छैनौं।
        कहिले कहिले nepsealpha ले “Free Login For Live Chart” bar देखाउन सक्छ — त्यो उनीहरूको widget को व्यवहार हो।
      </p>
    </section>
  );
}
