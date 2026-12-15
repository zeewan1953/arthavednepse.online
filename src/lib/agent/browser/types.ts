/**
 * Browser engine contract (step 3).
 *
 * The extraction code never imports Playwright directly. It calls this small
 * interface, so tests can use a fake engine and the real engine runs in a
 * separate worker process.
 */

export type BrowserPage = { url: string; html: string };

export type BrowserRenderRequest = {
  url: string;
  timeoutMs?: number;
  /** Wait for this selector before reading the page. */
  waitForSelector?: string;
  /** Extra settle time after load (JS pages often fill a table late). */
  waitMs?: number;
  pagination?: { nextSelector: string; maxPages: number };
};

export type BrowserRenderResult = {
  ok: boolean;
  pages: BrowserPage[];
  error?: string;
  errorKind?: "timeout" | "blocked" | "unsupported" | "launch" | "worker";
  notes: string[];
};

export type BrowserEngine = (request: BrowserRenderRequest) => Promise<BrowserRenderResult>;
