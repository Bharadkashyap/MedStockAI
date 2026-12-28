export const DAY = 24 * 60 * 60 * 1000;
export const TZ = process.env.TZ_NAME || 'Asia/Kolkata';

// Custom error with an HTTP status code. Thrown in controllers, caught by errorHandler.
export class AppError extends Error {
  constructor(message, statusCode = 400) {
    super(message);
    this.statusCode = statusCode;
  }
}

// Wraps async controllers so errors go to the error middleware (no try/catch everywhere).
export const asyncHandler = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

export const round2 = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;
export const escapeRegex = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// "YYYY-MM-DD" for a date in the pharmacy's timezone
export const dayKey = (d) => new Date(d).toLocaleDateString('en-CA', { timeZone: TZ });

export const startOfToday = () => {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  return d;
};

export const ok = (res, data, message, status = 200) => res.status(status).json({ success: true, message, data });
