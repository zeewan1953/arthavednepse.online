import "server-only";

/**
 * One tiny signal between the writers (live-sync, the NEPSE Alpha worker) and
 * the market gateway.
 *
 * The writers call `marketWriteHappened("merolagani")` after they store new
 * rows. The gateway registers one listener and ticks at once, so a stored
 * change reaches every socket in milliseconds instead of waiting for the next
 * timer. This file has no imports from either side, so there is no cycle.
 */

type NotifyFn = (source: string) => void;

const holder = globalThis as typeof globalThis & {
  __nepseMarketWriteListener?: NotifyFn;
};

export function onMarketWrite(fn: NotifyFn): void {
  holder.__nepseMarketWriteListener = fn;
}

export function marketWriteHappened(source: string): void {
  holder.__nepseMarketWriteListener?.(source);
}
