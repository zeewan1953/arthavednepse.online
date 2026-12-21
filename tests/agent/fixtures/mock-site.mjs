/**
 * Local mock market website for the browser tests.
 * It has no external dependency and listens on a random free port.
 */

import http from "node:http";

const table = (rows, next = null) => `<table>
<tr><th>Symbol</th><th>Date</th><th>Open</th><th>High</th><th>Low</th><th>Close</th><th>Volume</th></tr>
${rows
  .map(
    (r) =>
      `<tr><td>${r.symbol}</td><td>${r.date}</td><td>${r.open}</td><td>${r.high}</td><td>${r.low}</td><td>${r.close}</td><td>${r.volume}</td></tr>`,
  )
  .join("\n")}
</table>${next ? `<a class="next" href="${next}">Next</a>` : ""}`;

const page = (body) => `<!doctype html><html><head><title>Mock market</title></head><body>${body}</body></html>`;

const ROWS_A = [{ symbol: "NABIL", date: "2026-12-11", open: 500, high: 520, low: 495, close: 510, volume: 1000 }];
const ROWS_B = [{ symbol: "ADBL", date: "2026-12-11", open: 300, high: 310, low: 299, close: 305, volume: 800 }];

export async function startMockSite() {
  const server = http.createServer((req, res) => {
    const url = new URL(req.url ?? "/", "http://127.0.0.1");

    if (url.pathname === "/robots.txt") {
      res.writeHead(200, { "content-type": "text/plain" });
      res.end("User-agent: *\nDisallow: /private\n");
      return;
    }
    if (url.pathname === "/forbidden") {
      res.writeHead(403, { "content-type": "text/html" });
      res.end("<html><body>forbidden</body></html>");
      return;
    }
    if (url.pathname === "/private/data") {
      res.writeHead(200, { "content-type": "text/html" });
      res.end(page(table(ROWS_A)));
      return;
    }
    // A page that builds its table in JavaScript: only a browser can read it.
    if (url.pathname === "/js") {
      res.writeHead(200, { "content-type": "text/html" });
      res.end(
        page(`<div id="__next">loading</div><noscript>Please enable JavaScript</noscript>
<script>
setTimeout(function () {
  document.getElementById("__next").innerHTML = ${JSON.stringify(table(ROWS_A))};
}, 30);
</script>`),
      );
      return;
    }
    // Two pages with a next link.
    if (url.pathname === "/paged") {
      const which = url.searchParams.get("page") === "2" ? 2 : 1;
      res.writeHead(200, { "content-type": "text/html" });
      res.end(page(which === 1 ? table(ROWS_A, "/paged?page=2") : table(ROWS_B, null)));
      return;
    }
    if (url.pathname === "/ld") {
      res.writeHead(200, { "content-type": "text/html" });
      res.end(
        page(`<script type="application/ld+json">
{"@type":"ItemList","itemListElement":[{"@type":"Product","name":"NABIL","tradeDate":"2026-12-11","offers":{"price":"510"}}]}
</script>`),
      );
      return;
    }
    res.writeHead(404, { "content-type": "text/html" });
    res.end("<html><body>not found</body></html>");
  });

  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  const port = typeof address === "object" && address ? address.port : 0;

  return {
    base: `http://127.0.0.1:${port}`,
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}
