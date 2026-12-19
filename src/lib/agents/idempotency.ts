const seen = new Set<string>();

export function makeKey(parts: (string | number)[]): string {
  return parts.join("|");
}

export function alreadyProcessed(key: string): boolean {
  return seen.has(key);
}

export function markProcessed(key: string): void {
  seen.add(key);
}

export function resetIdempotency(): void {
  seen.clear();
}