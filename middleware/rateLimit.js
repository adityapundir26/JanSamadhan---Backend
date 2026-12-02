// Lightweight per-process limiter for public authentication endpoints.
// For multi-instance deployments, replace the Map store with shared Redis storage.
const buckets = new Map();

module.exports = function rateLimit({ windowMs = 15 * 60 * 1000, max = 20 } = {}) {
  return (req, res, next) => {
    const now = Date.now();
    const key = req.ip || req.socket.remoteAddress || 'unknown';
    let bucket = buckets.get(key);
    if (!bucket || bucket.resetAt <= now) {
      bucket = { count: 0, resetAt: now + windowMs };
      buckets.set(key, bucket);
    }
    bucket.count += 1;
    res.set('RateLimit-Limit', String(max));
    res.set('RateLimit-Remaining', String(Math.max(0, max - bucket.count)));
    res.set('RateLimit-Reset', String(Math.ceil(bucket.resetAt / 1000)));
    if (bucket.count > max) {
      res.set('Retry-After', String(Math.max(1, Math.ceil((bucket.resetAt - now) / 1000))));
      return res.status(429).json({ message: 'Too many authentication requests. Try again later.' });
    }

    // Opportunistically discard expired entries to keep memory bounded.
    if (buckets.size > 1000) {
      for (const [ip, entry] of buckets) if (entry.resetAt <= now) buckets.delete(ip);
    }
    next();
  };
};
