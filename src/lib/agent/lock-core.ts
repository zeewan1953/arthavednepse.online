/**
 * Lease logic over a tiny key/value store, so two jobs never write the same
 * day at the same time. Pure rules live here; the real store is in lock.ts.
 *
 * Lease value format: "<owner>|<expiresAtMs>".
 */

export type LeaseRow = { value: string; updatedAt: number } | null;

export interface LeaseStore {
  get: (key: string) => Promise<LeaseRow>;
  put: (key: string, value: string, updatedAt: number) => Promise<void>;
  remove: (key: string) => Promise<void>;
  /**
   * Optional atomic claim: write the value only when the key is free, in one
   * guarded statement. The database store provides this, so two processes can
   * never both pass the get-then-put check. Returns true when claimed.
   */
  claimIfFree?: (key: string, value: string, updatedAt: number) => Promise<boolean>;
}

export function parseLease(value: string | null): { owner: string; expiresAt: number } | null {
  if (!value) return null;
  const cut = value.lastIndexOf("|");
  if (cut < 1) return null;
  const owner = value.slice(0, cut);
  const expiresAt = Number(value.slice(cut + 1));
  if (!owner || !Number.isFinite(expiresAt)) return null;
  return { owner, expiresAt };
}

export function leaseState(row: LeaseRow, now: number): "free" | "held" | "expired" | "broken" {
  if (!row) return "free";
  const parsed = parseLease(row.value);
  if (!parsed) return "broken";
  return now >= parsed.expiresAt ? "expired" : "held";
}

/** Try to take the lease. A free, expired or broken lease can be taken. */
export async function tryAcquire(
  store: LeaseStore,
  key: string,
  owner: string,
  ttlMs: number,
  now = Date.now(),
): Promise<{ acquired: boolean; heldBy?: string }> {
  const row = await store.get(key);
  const state = leaseState(row, now);
  if (state === "held") {
    return { acquired: false, heldBy: parseLease(row!.value)?.owner };
  }
  const value = `${owner}|${now + Math.max(1_000, ttlMs)}`;
  if (store.claimIfFree) {
    // One guarded statement: a racing process either wins or loses here, and
    // the loser must not treat the other owner's lease as its own.
    const claimed = await store.claimIfFree(key, value, now);
    if (!claimed) {
      const fresh = await store.get(key);
      return { acquired: false, heldBy: parseLease(fresh?.value ?? null)?.owner };
    }
    return { acquired: true };
  }
  await store.put(key, value, now);
  return { acquired: true };
}

/** Release only when this owner still holds the lease. */
export async function tryRelease(store: LeaseStore, key: string, owner: string): Promise<boolean> {
  const row = await store.get(key);
  const parsed = parseLease(row?.value ?? null);
  if (parsed && parsed.owner !== owner) return false;
  await store.remove(key);
  return true;
}

/**
 * Release a lease from every store that may hold it (for example the database
 * store plus the in-process fallback). A failure in one store never stops the
 * others. Returns true when at least one store released it.
 */
export async function tryReleaseEverywhere(
  stores: LeaseStore[],
  key: string,
  owner: string,
): Promise<boolean> {
  let released = false;
  for (const store of stores) {
    try {
      if (await tryRelease(store, key, owner)) released = true;
    } catch {
      /* keep releasing the remaining stores */
    }
  }
  return released;
}
