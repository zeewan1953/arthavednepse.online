"use client";

import { decodeFrame } from "./gateway/binary-frame";


type Pending = { resolve: (v: ParsedFrame) => void };

let worker: Worker | null = null;
let workerFailed = false;
let nextId = 1;
const pending = new Map<number, Pending>();

function getWorker(): Worker | null {
  if (workerFailed) return null;
  if (worker) return worker;
  if (typeof window === "undefined" || typeof Worker === "undefined") {
    workerFailed = true;
    return null;
  }
  try {
    // Next.js supports importing a worker via the constructor with a URL.
    worker = new Worker(new URL("./workers/market.worker.ts", import.meta.url));
    worker.onmessage = (e: MessageEvent) => {
      const { id, result } = e.data as { id: number; result: ParsedFrame };
      const p = pending.get(id);
      if (p) {
        pending.delete(id);
        p.resolve(result);
      }
    };
    worker.onerror = () => {
      workerFailed = true;
      worker = null;
      // Resolve all pending with null so callers fall back.
      for (const p of pending.values()) p.resolve(null);
      pending.clear();
    };
    return worker;
  } catch {
    workerFailed = true;
    return null;
  }
}

export type ParsedFrame =
  | { kind: "json"; event: string; data: unknown }
  | { kind: "binary"; frame: unknown }
  | null;

export function parseMarketFrame(raw: string): Promise<ParsedFrame> {
  const w = getWorker();
  if (!w) {
    try {
      const frame = JSON.parse(raw) as { event?: string; data?: unknown };
      return Promise.resolve({ kind: "json", event: String(frame?.event ?? ""), data: frame?.data });
    } catch {
      return Promise.resolve(null);
    }
  }
  return new Promise<ParsedFrame>((resolve) => {
    const id = nextId++;
    pending.set(id, { resolve: (v) => resolve(v as ParsedFrame) });
    try {
      w.postMessage({ raw, id });
    } catch {
      pending.delete(id);
      try {
        const frame = JSON.parse(raw) as { event?: string; data?: unknown };
        resolve({ kind: "json", event: String(frame?.event ?? ""), data: frame?.data });
      } catch {
        resolve(null);
      }
    }
  });
}

export function parseMarketBuffer(buf: ArrayBuffer): Promise<ParsedFrame> {
  const w = getWorker();
  if (!w) {
    try {
      const frame = decodeFrame(buf);
      return Promise.resolve(frame ? { kind: "binary", frame } : null);
    } catch {
      return Promise.resolve(null);
    }
  }
  return new Promise<ParsedFrame>((resolve) => {
    const id = nextId++;
    pending.set(id, { resolve: (v) => resolve(v as ParsedFrame) });
    try {
      w.postMessage({ buf, id }, [buf]);
    } catch {
      pending.delete(id);
      resolve(null);
    }
  });
}
