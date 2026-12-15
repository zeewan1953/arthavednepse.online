import { describe, expect, it } from "vitest";

import { extractUrl } from "@/lib/agent/extract";
import type { FetchLike, FetchResponse } from "@/lib/agent/net";
import { validateBatch } from "@/lib/agent/validate";

type Route = { status: number; body: string; contentType?: string };

function fakeClient(routes: Record<string, Route>, opts: { reject?: string } = {}): FetchLike {
  return async (url) => {
    if (opts.reject) {
      const err = new Error(opts.reject);
      err.name = opts.reject === "timeout" ? "AbortError" : "Error";
      throw err;
    }
    const route = routes[url] ?? { status: 404, body: "" };
    return {
      ok: route.status >= 200 && route.status < 300,
      status: route.status,
      headers: { get: () => route.contentType ?? (route.body.trim().startsWith("{") ? "application/json" : "text/html") },
      text: async () => route.body,
    } satisfies FetchResponse;
  };
}

const JSON_URL = "https://json.example.com/api/bars";
const JSON_BODY = JSON.stringify({
  data: {
    content: [
      { ticker: "NABIL", tradedate: "2026-12-11", open: "500", high: "520", low: "495", close: "510", volume: "1,000" },
      { ticker: "ADBL", tradedate: "2026-12-11", open: "300", high: "310", low: "299", close: "305", volume: "800" },
    ],
  },
});

const TABLE_URL = "https://table.example.com/market";
const TABLE_BODY = `<html><table>
<tr><th>Symbol</th><th>Date</th><th>Open</th><th>High</th><th>Low</th><th>Close</th><th>Volume</th></tr>
<tr><td>NABIL</td><td>2026-12-11</td><td>500</td><td>520</td><td>495</td><td>510</td><td>1,000</td></tr>
</table></html>`;

const now = () => new Date("2026-12-14T12:00:00+05:45").getTime();

describe("JSON API adapter", () => {
  it("extracts and normalises rows", async () => {
    const out = await extractUrl(
      { url: JSON_URL, dataset: "daily-bars" },
      { client: fakeClient({ [JSON_URL]: { status: 200, body: JSON_BODY, contentType: "application/json" } }), now },
    );
    expect(out.ok).toBe(true);
    expect(out.records).toHaveLength(2);
    expect(out.classification.kind).toBe("json-api");
    expect(out.records[0].values.symbol).toBe("NABIL");
    expect(out.records[0].values.close).toBe(510);
    expect(out.records[0].values.volume).toBe(1000);
    expect(out.mapping.confidence).toBe("high");
  });

  it("honours an explicit recordPath and mapping", async () => {
    const url = "https://path.example.com/x";
    const body = JSON.stringify({ payload: { rows: [{ a: "NABIL", b: "2026-12-11", c: 510, d: 1000 }] } });
    const out = await extractUrl(
      {
        url,
        dataset: "daily-bars",
        recordPath: "payload.rows",
        mapping: { symbol: "a", tradeDate: "b", close: "c", volume: "d" },
      },
      { client: fakeClient({ [url]: { status: 200, body, contentType: "application/json" } }), now },
    );
    expect(out.ok).toBe(true);
    expect(out.records[0].values.close).toBe(510);
    expect(out.mapping.notes.join(" ")).toContain("explicit mapping");
  });

  it("stops when the mapping is uncertain", async () => {
    const url = "https://unknown.example.com/x";
    const body = JSON.stringify({ rows: [{ a: "NABIL", b: 510 }] });
    const out = await extractUrl(
      { url, dataset: "daily-bars" },
      { client: fakeClient({ [url]: { status: 200, body, contentType: "application/json" } }), now },
    );
    expect(out.ok).toBe(false);
    expect(out.errorKind).toBe("mapping-required");
    expect(out.records).toHaveLength(0);
  });

  it("reports invalid JSON and an empty record array", async () => {
    const bad = "https://bad.example.com/x";
    const invalid = await extractUrl(
      { url: bad, dataset: "daily-bars" },
      { client: fakeClient({ [bad]: { status: 200, body: "{oops", contentType: "application/json" } }), now },
    );
    expect(invalid.ok).toBe(false);
    expect(invalid.errorKind).toBe("invalid-response");

    const empty = "https://empty.example.com/x";
    const none = await extractUrl(
      { url: empty, dataset: "daily-bars" },
      { client: fakeClient({ [empty]: { status: 200, body: JSON.stringify({ rows: [] }), contentType: "application/json" } }), now },
    );
    expect(none.ok).toBe(false);
    expect(none.errorKind).toBe("invalid-response");
  });

  it("reports a bad recordPath", async () => {
    const url = "https://wrongpath.example.com/x";
    const out = await extractUrl(
      { url, dataset: "daily-bars", recordPath: "nope.rows" },
      { client: fakeClient({ [url]: { status: 200, body: JSON_BODY, contentType: "application/json" } }), now },
    );
    expect(out.ok).toBe(false);
    expect(out.errorKind).toBe("invalid-response");
  });
});

describe("HTML table adapter", () => {
  it("extracts rows from a table", async () => {
    const out = await extractUrl(
      { url: TABLE_URL, dataset: "daily-bars" },
      { client: fakeClient({ [TABLE_URL]: { status: 200, body: TABLE_BODY, contentType: "text/html" } }), now },
    );
    expect(out.ok).toBe(true);
    expect(out.method).toBe("html");
    expect(out.records).toHaveLength(1);
    expect(out.records[0].values.symbol).toBe("NABIL");
    expect(out.records[0].values.volume).toBe(1000);
  });

  it("asks for a mapping when headers do not match", async () => {
    const url = "https://weird.example.com/t";
    const body = `<table><tr><th>A</th><th>B</th><th>C</th></tr><tr><td>1</td><td>2</td><td>3</td></tr></table>`;
    const out = await extractUrl(
      { url, dataset: "daily-bars" },
      { client: fakeClient({ [url]: { status: 200, body, contentType: "text/html" } }), now },
    );
    expect(out.ok).toBe(false);
    expect(out.errorKind).toBe("mapping-required");
  });

  it("reports a missing table", async () => {
    const url = "https://notable.example.com/t";
    const out = await extractUrl(
      { url, dataset: "daily-bars", tableIndex: 3 },
      { client: fakeClient({ [url]: { status: 200, body: TABLE_BODY, contentType: "text/html" } }), now },
    );
    expect(out.ok).toBe(false);
    expect(out.errorKind).toBe("invalid-response");
  });
});

describe("access rules and failures", () => {
  it("refuses a path disallowed by robots.txt", async () => {
    const url = "https://robots.example.com/private/data";
    const client = fakeClient({
      "https://robots.example.com/robots.txt": { status: 200, body: "User-agent: *\nDisallow: /private", contentType: "text/plain" },
      [url]: { status: 200, body: JSON_BODY, contentType: "application/json" },
    });
    const out = await extractUrl({ url, dataset: "daily-bars" }, { client, now });
    expect(out.ok).toBe(false);
    expect(out.errorKind).toBe("robots");
  });

  it("allows a path when robots.txt only disallows another path", async () => {
    const url = "https://robots2.example.com/public/data";
    const client = fakeClient({
      "https://robots2.example.com/robots.txt": { status: 200, body: "User-agent: *\nDisallow: /private", contentType: "text/plain" },
      [url]: { status: 200, body: JSON_BODY, contentType: "application/json" },
    });
    const out = await extractUrl({ url, dataset: "daily-bars" }, { client, now });
    expect(out.ok).toBe(true);
  });

  it("reports 403 as blocked and never bypasses it", async () => {
    const url = "https://blocked.example.com/x";
    const out = await extractUrl(
      { url, dataset: "daily-bars" },
      { client: fakeClient({ [url]: { status: 403, body: "forbidden" } }), now },
    );
    expect(out.ok).toBe(false);
    expect(out.errorKind).toBe("blocked");
  });

  it("reports a login wall and a CAPTCHA page as blocked", async () => {
    const url = "https://captcha.example.com/x";
    const out = await extractUrl(
      { url, dataset: "daily-bars" },
      { client: fakeClient({ [url]: { status: 200, body: "<div class='g-recaptcha'></div>", contentType: "text/html" } }), now },
    );
    expect(out.ok).toBe(false);
    expect(out.errorKind).toBe("blocked");
    expect(out.error).toContain("CAPTCHA");
  });

  it("reports a timeout", async () => {
    const out = await extractUrl(
      { url: "https://slow.example.com/x", dataset: "daily-bars" },
      { client: fakeClient({}, { reject: "timeout" }), now },
    );
    expect(out.ok).toBe(false);
    expect(out.errorKind).toBe("timeout");
  });

  it("reports an unsupported website", async () => {
    const url = "https://plain.example.com/x";
    const out = await extractUrl(
      { url, dataset: "daily-bars" },
      { client: fakeClient({ [url]: { status: 200, body: "<html><p>hello</p></html>", contentType: "text/html" } }), now },
    );
    expect(out.ok).toBe(false);
    expect(out.errorKind).toBe("unsupported");
  });

  it("reports a JS-built page when browser use is off", async () => {
    const url = "https://spa.example.com/x";
    const out = await extractUrl(
      { url, dataset: "daily-bars", allowBrowser: false },
      { client: fakeClient({ [url]: { status: 200, body: "<html><div id='__next'></div></html>", contentType: "text/html" } }), now },
    );
    expect(out.errorKind).toBe("unsupported");
    expect(out.error).toContain("JavaScript");
  });

  it("rejects a non-http url", async () => {
    const out = await extractUrl({ url: "ftp://example.com/x", dataset: "daily-bars" }, { client: fakeClient({}), now });
    expect(out.ok).toBe(false);
    expect(out.errorKind).toBe("unsupported");
  });
});

describe("validation pipeline", () => {
  it("accepts good rows, rejects a bad row and counts duplicates", async () => {
    const url = "https://validate.example.com/x";
    const body = JSON.stringify({
      rows: [
        { symbol: "NABIL", tradeDate: "2026-12-11", open: 500, high: 520, low: 495, close: 510, volume: 1000 },
        { symbol: "NABIL", tradeDate: "2026-12-11", open: 500, high: 520, low: 495, close: 511, volume: 1000 },
        { symbol: "BAD", tradeDate: "2026-12-11", open: 500, high: 520, low: 495, close: 0, volume: 10 },
        { symbol: "OLD", tradeDate: "2026-12-11", open: 1, high: 1, low: 1, volume: 10 },
      ],
    });
    const out = await extractUrl(
      { url, dataset: "daily-bars" },
      { client: fakeClient({ [url]: { status: 200, body, contentType: "application/json" } }), now },
    );
    expect(out.ok).toBe(true);
    const batch = validateBatch(out.records, now());
    expect(batch.accepted).toHaveLength(1);
    expect(batch.accepted[0].values.close).toBe(511);
    expect(batch.duplicates).toBe(1);
    expect(batch.rejected.map((r) => r.issue).join(" ")).toContain("close_not_positive");
    expect(batch.rejected.map((r) => r.issue).join(" ")).toContain("missing_close");
  });

  it("rejects a future date", async () => {
    const url = "https://future.example.com/x";
    const body = JSON.stringify({
      rows: [{ symbol: "NABIL", tradeDate: "2027-01-01", open: 1, high: 1, low: 1, close: 1, volume: 1 }],
    });
    const out = await extractUrl(
      { url, dataset: "daily-bars" },
      { client: fakeClient({ [url]: { status: 200, body, contentType: "application/json" } }), now },
    );
    const batch = validateBatch(out.records, now());
    expect(batch.accepted).toHaveLength(0);
    expect(batch.rejected[0].issue).toContain("future_date");
  });
});
