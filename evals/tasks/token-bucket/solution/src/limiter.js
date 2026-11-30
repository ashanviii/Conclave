export function createRateLimiter({ capacity, refillPerSecond, now = Date.now }) {
  if (!(capacity > 0)) throw new RangeError('capacity must be positive');
  if (!(refillPerSecond >= 0)) throw new RangeError('refillPerSecond must not be negative');
  let tokens = capacity;
  let last = now();
  const refill = () => {
    const t = now();
    tokens = Math.min(capacity, tokens + ((t - last) / 1000) * refillPerSecond);
    last = t;
  };
  return {
    tryRemove(n = 1) {
      refill();
      if (tokens < n) return false;
      tokens -= n;
      return true;
    },
    available() {
      refill();
      return Math.floor(tokens);
    },
  };
}
