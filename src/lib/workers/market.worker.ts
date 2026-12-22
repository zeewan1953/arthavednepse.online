import { decodeFrame } from "../gateway/binary-frame";

export type ParsedFrame = { kind: "json"; event: string; data: unknown } | { kind: "binary"; frame: unknown } | null;

self.onmessage = (e: MessageEvent) => {
  const msg = e.data as { raw?: string; buf?: ArrayBuffer; id: number };
  const id = msg.id;
  let result: ParsedFrame = null;
  try {
    if (typeof msg.raw === "string") {
      const frame = JSON.parse(msg.raw) as { event?: string; data?: unknown };
      result = { kind: "json", event: String(frame?.event ?? ""), data: frame?.data };
    } else if (msg.buf instanceof ArrayBuffer) {
      const frame = decodeFrame(msg.buf);
      if (frame) result = { kind: "binary", frame };
    }
  } catch {
    result = null;
  }
  (self as unknown as { postMessage: (m: unknown) => void }).postMessage({ id, result });
};
