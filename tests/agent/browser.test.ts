import { afterAll, beforeAll, describe, expect, it } from "vitest";

import type { BrowserEngine } from "@/lib/agent/browser/types";
import { extractUrl } from "@/lib/agent/extract";
import type { FetchLike, FetchResponse } from "@/lib/agent/net";
import { validateBatch } from "@/lib/agent/validate";

type Route = { status: number; body: string; contentType?: string };

function fakeClient(routes: Record<string, Route>): FetchLike {
  return async (url) => {
    const route = routes[url] ?? { status: 404, body: "" };
    return {
      ok: route.status >= 200 && route.status < 300,
      status: route.status,
      headers: { get: () => route.contentType ?? "text/html" },
      text: async () => route.body,
    } satisfies FetchResponse;
  };
}

const TABLE = `<table>
<tr><th>Symbol</th><th>Date</th><th>Open</th><th>High</th><th>Low</th><th>Close</th><th>Volume</th></tr>
<tr><td>NABIL</td><td>2026-12-11</td><td>500</td><td>520</td><td>495</td><td>510</td><td>1,000</td></tr>
</table>`;

const TABLE_2 = `<table>
<tr><th>Symbol</th><th>Date</th><th>Open</th><th>High</th><th>Low</th><th>Close</th><th>Volume</th></tr>
<tr><td>ADBL</td><td>2026-12-11</td><td>300</td><td>310</td><td>299</td><td>305</td><td>800</td></tr>
</table>`;
const JS_PAGE = `<html><body><div id="__next">loading</div><noscript>Please enable JavaScript</noscript></body></html>`;
const ROBOTS = "User-agent: *\nDisallow: /private";

const now = () => new Date("2026-12-14T12:00:00+05:45").getTime();

function engineReturning(pages: Array<{ url: string; html: string }>, patch: Partial<Awaited<ReturnType<BrowserEngine>>> = {}): BrowserEngine {
  return async () => ({ ok: true, pages, notes: ["fake engine"], ...patch });
}

describe("browser adapter", () => {
  let calls = 0;
  const engine: BrowserEngine = async () => {
    calls++;
    return { ok: true, pages: [{ url: "https://js.example.com/x", html: `<html><body>${TABLE}</body></html>` }], notes: [] };
  };

  beforeAll(() => {
    calls = 0;
  });
  afterAll(() => {
    calls = 0;
  });

  it("renders a JavaScript page and extracts its table", async () => {
    const url = "https://js.example.com/x";
    const out = await extractUrl(
      { url, method: "browser", dataset: "daily-bars" },
      { client: fakeClient({ [url]: { status: 200, body: JS_PAGE } }), now, browser: engine, skipRobots: true },
    );
    expect(out.ok).toBe(true);
    expect(out.method).toBe("browser");
    expect(out.records).toHaveLength(1);
    expect(out.records[0].values.close).toBe(510);
    expect(calls).toBe(1);
  });

  it("falls back to the browser when the page needs JavaScript", async () => {
    const url = "https://js2.example.com/x";
    const out = await extractUrl(
      { url, dataset: "daily-bars" },
      { client: fakeClient({ [url]: { status: 200, body: JS_PAGE } }), now, browser: engine, skipRobots: true },
    );
    expect(out.ok).toBe(true);
    expect(out.method).toBe("browser");
    expect(out.records).toHaveLength(1);
  });

  it("does not call the browser when browser use is off", async () => {
    const url = "https://js3.example.com/x";
    const localCalls = { n: 0 };
    const counting: BrowserEngine = async () => {
      localCalls.n++;
      return { ok: true, pages: [], notes: [] };
    };
    const out = await extractUrl(
      { url, dataset: "daily-bars", allowBrowser: false },
      { client: fakeClient({ [url]: { status: 200, body: JS_PAGE } }), now, browser: counting, skipRobots: true },
    );
    expect(out.ok).toBe(false);
    expect(out.errorKind).toBe("unsupported");
    expect(localCalls.n).toBe(0);
  });

  it("merges permitted pagination pages and removes duplicates later", async () => {
    const url = "https://paged.example.com/x";
    const paged = engineReturning([
      { url: `${url}?page=1`, html: `<html><body>${TABLE}</body></html>` },
      { url: `${url}?page=2`, html: `<html><body>${TABLE_2}</body></html>` },
    ]);
    const out = await extractUrl(
      { url, method: "browser", dataset: "daily-bars", pagination: { nextSelector: "a.next", maxPages: 2 } },
      { client: fakeClient({ [url]: { status: 200, body: JS_PAGE } }), now, browser: paged, skipRobots: true },
    );
    expect(out.ok).toBe(true);
    expect(out.records).toHaveLength(2);
    expect(out.records.map((r) => r.values.symbol)).toEqual(["NABIL", "ADBL"]);
    expect(validateBatch(out.records, now()).accepted).toHaveLength(2);
  });

  it("follows paging for a plain HTML table through the browser", async () => {
    const url = "https://paged2.example.com/x";
    const paged = engineReturning([
      { url: `${url}?page=1`, html: `<html><body>${TABLE}</body></html>` },
      { url: `${url}?page=2`, html: `<html><body>${TABLE_2}</body></html>` },
    ]);
    const out = await extractUrl(
      { url, dataset: "daily-bars", pagination: { nextSelector: "a.next", maxPages: 2 } },
      { client: fakeClient({ [url]: { status: 200, body: `<html><body>${TABLE}</body></html>` } }), now, browser: paged, skipRobots: true },
    );
    expect(out.ok).toBe(true);
    expect(out.method).toBe("browser");
    expect(out.records).toHaveLength(2);
  });

  it("reports a browser timeout", async () => {
    const url = "https://slow.example.com/x";
    const timeoutEngine: BrowserEngine = async () => ({ ok: false, pages: [], error: "page.goto timeout", errorKind: "timeout", notes: [] });
    const out = await extractUrl(
      { url, method: "browser", dataset: "daily-bars" },
      { client: fakeClient({ [url]: { status: 200, body: JS_PAGE } }), now, browser: timeoutEngine, skipRobots: true },
    );
    expect(out.ok).toBe(false);
    expect(out.errorKind).toBe("timeout");
  });

  it("reports a browser access wall as blocked", async () => {
    const url = "https://wall.example.com/x";
    const blockedEngine: BrowserEngine = async () => ({ ok: false, pages: [], error: "page shows a captcha wall", errorKind: "blocked", notes: [] });
    const out = await extractUrl(
      { url, method: "browser", dataset: "daily-bars" },
      { client: fakeClient({ [url]: { status: 200, body: JS_PAGE } }), now, browser: blockedEngine, skipRobots: true },
    );
    expect(out.ok).toBe(false);
    expect(out.errorKind).toBe("blocked");
  });

  it("never launches the browser when robots.txt disallows the path", async () => {
    const url = "https://robots.example.com/private/data";
    let launched = 0;
    const engine: BrowserEngine = async () => {
      launched++;
      return { ok: true, pages: [{ url, html: `<html><body>${TABLE}</body></html>` }], notes: [] };
    };
    const out = await extractUrl(
      { url, method: "browser", dataset: "daily-bars" },
      {
        client: fakeClient({
          "https://robots.example.com/robots.txt": { status: 200, body: ROBOTS, contentType: "text/plain" },
          [url]: { status: 200, body: JS_PAGE },
        }),
        now,
        browser: engine,
      },
    );
    expect(out.ok).toBe(false);
    expect(out.errorKind).toBe("robots");
    expect(launched).toBe(0);
  });

  it("keeps missing fields missing and lets validation reject them", async () => {
    const url = "https://nodate.example.com/x";
    const noDate = `<table><tr><th>Symbol</th><th>Open</th><th>High</th><th>Low</th><th>Close</th><th>Volume</th></tr>
<tr><td>NABIL</td><td>500</td><td>520</td><td>495</td><td>510</td><td>1000</td></tr></table>`;
    const engine = engineReturning([{ url, html: `<html><body>${noDate}</body></html>` }]);
    const out = await extractUrl(
      { url, method: "browser", dataset: "daily-bars", mapping: { symbol: "Symbol", open: "Open", high: "High", low: "Low", close: "Close", volume: "Volume" } },
      { client: fakeClient({ [url]: { status: 200, body: JS_PAGE } }), now, browser: engine, skipRobots: true },
    );
    expect(out.ok).toBe(true);
    expect(out.records[0].values.tradeDate).toBeUndefined();
    const batch = validateBatch(out.records, now());
    expect(batch.accepted).toHaveLength(0);
    expect(batch.rejected[0].issue).toContain("missing_tradeDate");
  });

  it("extracts a JSON-LD page through the html path", async () => {
    const url = "https://ld.example.com/x";
    const ld = `<html><body><script type="application/ld+json">
{"@type":"ItemList","itemListElement":[{"@type":"Product","name":"NABIL","tradeDate":"2026-12-11","offers":{"price":"510"}}]}
</script></body></html>`;
    const out = await extractUrl(
      { url, dataset: "daily-bars", mapping: { symbol: "name", tradeDate: "tradeDate", close: "offers.price" } },
      { client: fakeClient({ [url]: { status: 200, body: ld } }), now, skipRobots: true },
    );
    expect(out.ok).toBe(true);
    expect(out.records[0].values.close).toBe(510);
    expect(out.method).toBe("dataset");
  });
});
