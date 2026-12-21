import { describe, expect, it } from "vitest";

import {
  classifyBody,
  detectDatasets,
  findRecordArray,
  parseJsonLd,
  parseTables,
  parseTableRows,
  stripHtml,
} from "@/lib/agent/classify";

const JSON_BODY = JSON.stringify({
  success: true,
  data: {
    content: [
      { symbol: "NABIL", date: "2026-12-11", open: 500, high: 520, low: 495, close: 510, volume: 1000 },
      { symbol: "ADBL", date: "2026-12-11", open: 300, high: 310, low: 299, close: 305, volume: 800 },
    ],
  },
});

const TABLE_HTML = `<html><body>
<table><thead><tr><th>Symbol</th><th>Date</th><th>Open</th><th>High</th><th>Low</th><th>Close</th><th>Volume</th></tr></thead>
<tbody><tr><td>NABIL</td><td>2026-12-11</td><td>500</td><td>520</td><td>495</td><td>510</td><td>1,000</td></tr></tbody></table>
</body></html>`;

describe("stripHtml and tables", () => {
  it("strips tags and decodes basic entities", () => {
    expect(stripHtml("<b>A&amp;B</b> <i>x</i>")).toBe("A&B x");
  });

  it("reads every table with its header and rows", () => {
    const tables = parseTables(TABLE_HTML);
    expect(tables).toHaveLength(1);
    expect(tables[0].headers).toContain("Symbol");
    expect(tables[0].rowCount).toBe(1);
    const full = parseTableRows(TABLE_HTML, 0);
    expect(full?.rows[0][0]).toBe("NABIL");
  });

  it("returns null for a missing table index", () => {
    expect(parseTableRows(TABLE_HTML, 5)).toBeNull();
  });
});

describe("JSON helpers", () => {
  it("finds the largest record array and its path", () => {
    const found = findRecordArray(JSON.parse(JSON_BODY));
    expect(found?.path).toBe("data.content");
    expect(found?.records).toHaveLength(2);
  });

  it("returns null when there is no record array", () => {
    expect(findRecordArray({ a: 1, b: "x" })).toBeNull();
  });

  it("reads JSON-LD types", () => {
    const html = `<script type="application/ld+json">{"@type":"Organization","name":"X"}</script>`;
    expect(parseJsonLd(html).types).toEqual(["Organization"]);
  });

  it("skips a broken JSON-LD block", () => {
    const html = `<script type="application/ld+json">{not json}</script>`;
    expect(parseJsonLd(html).types).toEqual([]);
  });
});

describe("detectDatasets", () => {
  it("detects daily bars, broker totals and floorsheet fields", () => {
    expect(detectDatasets(["symbol", "date", "open", "high", "low", "close", "volume"])).toContain("daily-bars");
    expect(detectDatasets(["brokerCode", "purchaseAmt", "sellAmt"])).toContain("broker-summary");
    expect(detectDatasets(["buyerMemberId", "sellerMemberId", "contractQuantity"])).toContain("floorsheet");
  });

  it("returns nothing for unrelated fields", () => {
    expect(detectDatasets(["title", "body", "author"])).toEqual([]);
  });
});

describe("classifyBody", () => {
  it("classifies a JSON API with a record array", () => {
    const c = classifyBody({ url: "https://example.com/api", status: 200, contentType: "application/json", body: JSON_BODY });
    expect(c.kind).toBe("json-api");
    expect(c.datasets).toContain("daily-bars");
    expect(c.confidence).toBe("high");
    expect(c.json?.recordCount).toBe(2);
  });

  it("classifies an HTML table", () => {
    const c = classifyBody({ url: "https://example.com/page", status: 200, contentType: "text/html", body: TABLE_HTML });
    expect(c.kind).toBe("html-table");
    expect(c.tables[0].headers).toContain("Close");
  });

  it("reports JSON that does not parse", () => {
    const c = classifyBody({ url: "https://example.com", status: 200, contentType: "application/json", body: "{oops" });
    expect(c.kind).toBe("error");
  });

  it("reports JSON without a record array as unsupported", () => {
    const c = classifyBody({ url: "https://example.com", status: 200, contentType: "application/json", body: JSON.stringify({ a: 1 }) });
    expect(c.kind).toBe("unsupported");
  });

  it("reports a JS-built page as requires-browser", () => {
    const c = classifyBody({
      url: "https://example.com",
      status: 200,
      contentType: "text/html",
      body: `<html><body><div id="__next"></div><noscript>Please enable JavaScript</noscript></body></html>`,
    });
    expect(c.kind).toBe("requires-browser");
  });

  it("reports a plain page as unsupported and JSON-LD separately", () => {
    const plain = classifyBody({ url: "https://example.com", status: 200, contentType: "text/html", body: "<html><p>hello</p></html>" });
    expect(plain.kind).toBe("unsupported");
    const ld = classifyBody({
      url: "https://example.com",
      status: 200,
      contentType: "text/html",
      body: `<html><script type="application/ld+json">{"@type":"Organization"}</script></html>`,
    });
    expect(ld.kind).toBe("json-ld");
  });

  it("marks a table with unclear columns as needing a mapping", () => {
    const c = classifyBody({
      url: "https://example.com",
      status: 200,
      contentType: "text/html",
      body: "<table><tr><th>A</th><th>B</th></tr><tr><td>1</td><td>2</td></tr></table>",
    });
    expect(c.kind).toBe("html-table");
    expect(c.needsMapping).toBe(true);
    expect(c.confidence).toBe("low");
  });

  it("reports blocked responses", () => {
    expect(classifyBody({ url: "https://example.com", status: 403, contentType: "", body: "" }).kind).toBe("blocked");
    expect(classifyBody({ url: "https://example.com", status: 500, contentType: "", body: "" }).kind).toBe("error");
  });
});
