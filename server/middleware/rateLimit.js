import { AppError } from "../utils/helpers.js";

/**
 * In-memory sliding-window rate limiter for sensitive authentication endpoints.
 * @param {Object} options
 * @param {number} options.windowMs - Time window in milliseconds (default: 5 min)
 * @param {number} options.max - Maximum allowed requests per window (default: 15)
 * @param {string} options.message - Error message when rate limited
 *
 *
 * @param {Function} options.keyGenerator - Custom key extractor.
 *
 */
export function rateLimiter({
  windowMs = 5 * 60 * 1000,
  max = 20,
  message = "Too many requests. Please try again later.",
  keyGenerator = (req) =>
    req.ip ||
    req.headers["x-forwarded-for"] ||
    req.socket.remoteAddress ||
    "unknown",
} = {}) {
  const store = new Map();

  // Periodic cleanup of expired entries every 2 minutes
  const timer = setInterval(
    () => {
      const now = Date.now();
      for (const [key, record] of store.entries()) {
        if (now > record.resetTime) {
          store.delete(key);
        }
      }
    },
    2 * 60 * 1000,
  );
  if (timer.unref) timer.unref();
  return (req, res, next) => {
    // In test environment, do not throttle unless explicitly enabled
    if (
      process.env.NODE_ENV === "test" &&
      !process.env.ENABLE_TEST_RATE_LIMIT
    ) {
      return next();
    }

    const key = keyGenerator(req);
    const now = Date.now();
    let record = store.get(key);

    if (!record || now > record.resetTime) {
      record = { count: 1, resetTime: now + windowMs };
      store.set(key, record);
    } else {
      record.count += 1;
    }

    const remaining = Math.max(0, max - record.count);
    const retryAfter = Math.ceil((record.resetTime - now) / 1000);

    res.setHeader("X-RateLimit-Limit", max);
    res.setHeader("X-RateLimit-Remaining", remaining);
    res.setHeader("X-RateLimit-Reset", Math.ceil(record.resetTime / 1000));

    if (record.count > max) {
      res.setHeader("Retry-After", retryAfter);
      return next(new AppError(message, 429));
    }

    next();
  };
}

export const authLimiter = rateLimiter({
  windowMs: 5 * 60 * 1000,
  max: 20,
  message:
    "Too many authentication attempts. Please try again after 5 minutes.",
});

export const resendLimiter = rateLimiter({
  windowMs: 5 * 60 * 1000,
  max: 5,
  message:
    "Too many verification code requests. Please wait before trying again.",
  keyGenerator: (req) =>
    `${req.ip || "ip"}:${req.body?.email || req.body?.tempToken || ""}`,
});
