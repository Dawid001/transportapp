/**
 * Limiet op het aantal verzoeken ("token bucket"): een bezoeker mag `burst` verzoeken ineens doen en
 * daarna `perMinute` per minuut. Houdt alles in het geheugen; oude bezoekers worden vanzelf vergeten.
 */
export type RateLimiter = {
  /** 0 = mag door, anders het aantal seconden wachten. */
  take: (key?: string) => number;
};

export function createRateLimiter({ perMinute, burst = perMinute, now = Date.now }: { perMinute: number; burst?: number; now?: () => number }): RateLimiter {
  const buckets = new Map<string, { tokens: number; at: number }>();
  const perMs = perMinute / 60_000;
  const refillMs = burst / perMs;
  let lastSweep = now();

  return {
    take(key = "") {
      const t = now();
      // Wie zo lang weg is dat zijn limiet weer vol is, hoeven we niet te onthouden.
      if (t - lastSweep > 60_000) {
        for (const [k, b] of buckets) if (t - b.at > refillMs) buckets.delete(k);
        lastSweep = t;
      }
      const b = buckets.get(key) ?? { tokens: burst, at: t };
      b.tokens = Math.min(burst, b.tokens + (t - b.at) * perMs);
      b.at = t;
      buckets.set(key, b);
      if (b.tokens < 1) return Math.max(1, Math.ceil((1 - b.tokens) / perMs / 1000));
      b.tokens -= 1;
      return 0;
    },
  };
}
