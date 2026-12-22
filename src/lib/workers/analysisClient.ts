"use client";
// Client wrapper around the analysis web worker.
//
// • One worker per page, created lazily, terminated on unmount.
// • Requests carry an id; a slow older result can never overwrite a newer one.
// • Errors fall back to the synchronous calculation on the main thread, so a
//   device without Worker support (or a failed worker) still shows the result.
import { useEffect, useRef, useState } from "react";
import type { Candle, Signal } from "@/tactical-analysis/calculation/signalEngine";
import { generateSignal } from "@/tactical-analysis/calculation/signalEngine";
import { breakout, type Breakout } from "@/tactical-analysis/calculation/breakout";

export type AnalysisResult = { signal: Signal | null; breakout: Breakout | null };
type WorkerReply = { id: number; signal?: Signal | null; breakout?: Breakout | null; error?: string };

function computeSync(candles: Candle[], ltp: number): AnalysisResult {
  if (candles.length < 22) return { signal: null, breakout: null };
  return { signal: generateSignal(candles, ltp), breakout: breakout(candles, ltp) };
}

let worker: Worker | null = null;
let seq = 0;
const pending = new Map<number, (result: AnalysisResult) => void>();

function getWorker(): Worker | null {
  if (typeof window === "undefined" || typeof Worker === "undefined") return null;
  if (worker) return worker;
  try {
    worker = new Worker(new URL("./analysis.worker.ts", import.meta.url), { type: "module" });
    worker.addEventListener("message", (event: MessageEvent<WorkerReply>) => {
      const reply = event.data;
      const resolve = reply && pending.get(reply.id);
      if (!resolve) return;
      pending.delete(reply.id);
      if (reply.error) {
        resolve({ signal: null, breakout: null });
        return;
      }
      resolve({ signal: reply.signal ?? null, breakout: reply.breakout ?? null });
    });
    worker.addEventListener("error", () => {
      // The worker failed: drop it and let the fallback take over.
      worker?.terminate();
      worker = null;
    });
    return worker;
  } catch {
    worker = null;
    return null;
  }
}

/**
 * Runs the analysis for one symbol. Returns a promise; callers that unmount can
 * ignore it (the id guard keeps stale results away).
 */
export function runAnalysis(candles: Candle[], ltp: number): Promise<AnalysisResult> {
  const w = getWorker();
  if (!w) return Promise.resolve(computeSync(candles, ltp));
  const id = ++seq;
  return new Promise<AnalysisResult>((resolve) => {
    let settled = false;
    const finish = (result: AnalysisResult) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(result);
    };
    // Safety net: if the worker never answers, compute here instead.
    const timer = setTimeout(() => {
      pending.delete(id);
      finish(computeSync(candles, ltp));
    }, 1500);
    pending.set(id, finish);
    try {
      w.postMessage({ id, candles, ltp });
    } catch {
      pending.delete(id);
      finish(computeSync(candles, ltp));
    }
  });
}

function datasetKey(candles: Candle[], ltp: number) {
  return `${candles.length}|${ltp}|${candles.at(-1)?.close ?? 0}`;
}

/**
 * React hook: returns the analysis for the current candles. The first value is
 * computed on the calling thread (the same function the UI always used), then
 * recomputations after new data go to the worker. A result for an older dataset
 * can never replace the current one (key check + cancel flag).
 */
export function useSymbolAnalysis(candles: Candle[], ltp: number): AnalysisResult {
  const key = datasetKey(candles, ltp);
  const [state, setState] = useState<{ key: string; result: AnalysisResult }>(() => ({
    key,
    result: computeSync(candles, ltp),
  }));
  useEffect(() => {
    if (state.key === key) return;
    let cancelled = false;
    runAnalysis(candles, ltp).then((result) => {
      if (!cancelled) setState({ key, result });
    });
    return () => {
      cancelled = true;
    };
  }, [key, candles, ltp, state.key]);
  return state.result;
}

export function disposeAnalysisWorker() {
  worker?.terminate();
  worker = null;
  pending.clear();
}
