"use client";

/**
 * ShareHub technical chart — iframe test embed.
 * URL: https://sharehubnepal.com/technical-chart/<SYMBOL>
 * Test only: ShareHub's own page controls the chart and may show its own
 * popup/login UI inside the iframe. We do not bypass login, paywall or
 * CAPTCHA, and we do not scrape.
 */
export default function ShareHubEmbed({ symbol = "NEPSE" }: { symbol?: string }) {
  const clean = encodeURIComponent(symbol.trim().toUpperCase() || "NEPSE");
  return (
    <section aria-label="ShareHub Technical Chart" className="mb-4 overflow-hidden rounded-xl border border-border bg-surface">
      <iframe
        key={clean}
        src={`https://sharehubnepal.com/technical-chart/${clean}`}
        title={`ShareHub Technical Chart ${clean}`}
        className="h-[70vh] min-h-[560px] w-full border-0"
        allow="fullscreen; clipboard-write"
      />
    </section>
  );
}
