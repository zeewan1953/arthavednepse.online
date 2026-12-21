import { describe, expect, it } from "vitest";

import { collectJsonLdObjects, extractJsonLd } from "@/lib/agent/jsonld";

const PRICE_LD = `<html><head>
<script type="application/ld+json">
{
  "@type": "ItemList",
  "itemListElement": [
    { "@type": "Product", "name": "NABIL", "tradeDate": "2026-12-11", "offers": { "price": "510", "priceCurrency": "NPR" } },
    { "@type": "Product", "name": "ADBL", "tradeDate": "2026-12-11", "offers": { "price": "305" } }
  ]
}
</script></head><body>hi</body></html>`;

describe("collectJsonLdObjects", () => {
  it("flattens itemListElement and nested offers", () => {
    const { objects, types } = collectJsonLdObjects(PRICE_LD);
    expect(types).toContain("ItemList");
    expect(objects.length).toBeGreaterThanOrEqual(4);
    expect(objects.some((o) => o.name === "NABIL")).toBe(true);
  });

  it("skips a broken block", () => {
    const { objects } = collectJsonLdObjects(`<script type="application/ld+json">{bad}</script>`);
    expect(objects).toEqual([]);
  });
});

describe("extractJsonLd", () => {
  it("uses an explicit mapping with a dot path", () => {
    const out = extractJsonLd(PRICE_LD, "daily-bars", "https://example.com/ld", {
      symbol: "name",
      tradeDate: "tradeDate",
      close: "offers.price",
    });
    expect(out.ok).toBe(true);
    const nabil = out.records.find((r) => r.values.symbol === "NABIL");
    expect(nabil?.values.close).toBe(510);
    expect(nabil?.values.tradeDate).toBe("2026-12-11");
  });

  it("stops when the mapping is uncertain", () => {
    const out = extractJsonLd(PRICE_LD, "daily-bars", "https://example.com/ld");
    expect(out.ok).toBe(false);
    expect(out.errorKind).toBe("mapping-required");
    expect(out.records).toEqual([]);
  });

  it("reports a page with no JSON-LD", () => {
    const out = extractJsonLd("<html></html>", "daily-bars", "https://example.com");
    expect(out.ok).toBe(false);
    expect(out.errorKind).toBe("invalid-response");
  });

  it("reports objects that carry none of the mapped values", () => {
    const html = `<script type="application/ld+json">{"@type":"Organization","name":"X"}</script>`;
    const out = extractJsonLd(html, "daily-bars", "https://example.com", { symbol: "symbol", close: "close" });
    expect(out.ok).toBe(false);
    expect(out.errorKind).toBe("invalid-response");
  });
});
