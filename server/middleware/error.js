import { logSystemError } from '../services/systemErrorService.js';

export const notFound = (req, res, next) => {
  const err = new Error(`Route not found: ${req.method} ${req.originalUrl}`);
  err.statusCode = 404;
  next(err);
};

// Central error handler: converts any error into a clean JSON response and logs to SystemError.
export const errorHandler = (err, req, res, next) => {
  let status = err.statusCode || 500;
  let message = err.message || 'Server error';

  if (err.name === 'ValidationError') {
    status = 400;
    message = Object.values(err.errors).map((e) => e.message).join(', ');
  } else if (err.name === 'CastError') {
    status = 400;
    message = `Invalid ${err.path}`;
  } else if (err.code === 11000) {
    status = 409;
    const field = Object.keys(err.keyPattern || {})[0] || 'value';
    message = `A record with this ${field} already exists`;
  } else if (err.name === 'JsonWebTokenError' || err.name === 'TokenExpiredError') {
    status = 401;
    message = 'Session expired. Please log in again.';
  }

  if (status === 500) console.error(err);

  // Asynchronously log to SystemError without delaying the response
  logSystemError({ err, statusCode: status, req }).catch(() => {});

  res.status(status).json({
    success: false,
    message,
    requestId: req.id || undefined,
  });
};
