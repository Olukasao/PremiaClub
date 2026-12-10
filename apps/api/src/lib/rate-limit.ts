/** Token bucket em memória (um processo). Documentado em KNOWN_LIMITATIONS. */
export class RateLimiter {
  private buckets = new Map<string, { tokens: number; at: number }>();
  constructor(private capacity: number, private refillPerSec: number) {}
  take(key: string, cost = 1): boolean {
    const now = Date.now();
    const b = this.buckets.get(key) ?? { tokens: this.capacity, at: now };
    b.tokens = Math.min(this.capacity, b.tokens + ((now - b.at) / 1000) * this.refillPerSec);
    b.at = now;
    if (this.buckets.size > 50_000) this.buckets.clear();
    if (b.tokens < cost) { this.buckets.set(key, b); return false; }
    b.tokens -= cost; this.buckets.set(key, b); return true;
  }
}
