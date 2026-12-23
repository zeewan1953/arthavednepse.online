import { gzipSync } from "node:zlib";

/**
 * JSON response with gzip for large payloads.
 *
 * Next compresses responses in production, but the dev server does not, and a
 * few market endpoints return 70–180 KB. This helper gzips only when the body
 * is big enough to gain from it and the client asked for it. Small responses
 * and clients without gzip keep the plain body.
 */
export function jsonCompressed(
  data: unknown,
  init: { status?: number; acceptEncoding?: string | null; headers?: Record<string, string> } = {},
): Response {
  const body = JSON.stringify(data);
  const acceptsGzip = /\bgzip\b/i.test(init.acceptEncoding ?? "");
  const headers: Record<string, string> = {
    "content-type": "application/json; charset=utf-8",
    vary: "Accept-Encoding",
    ...init.headers,
  };
  if (acceptsGzip && body.length >= 4096) {
    const packed = gzipSync(body);
    headers["content-encoding"] = "gzip";
    headers["content-length"] = String(packed.byteLength);
    return new Response(packed, { status: init.status ?? 200, headers });
  }
  headers["content-length"] = String(Buffer.byteLength(body));
  return new Response(body, { status: init.status ?? 200, headers });
}
