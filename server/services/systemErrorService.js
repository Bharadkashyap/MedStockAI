import crypto from 'node:crypto';
import mongoose from 'mongoose';
import SystemError from '../models/SystemError.js';

const SENSITIVE_KEYS = new Set([
  'password', 'newpassword', 'currentpassword', 'confirmpassword',
  'token', 'temptoken', 'otp', 'code', 'secret', 'jwt', 'auth',
  'authorization', 'changeticket', 'passwordchangetoken'
]);

export function sanitizePayload(obj) {
  if (!obj || typeof obj !== 'object') return obj;
  if (Array.isArray(obj)) return obj.map(sanitizePayload);
  const clean = {};
  for (const [k, v] of Object.entries(obj)) {
    if (SENSITIVE_KEYS.has(k.toLowerCase())) {
      clean[k] = '[REDACTED]';
    } else if (typeof v === 'object' && v !== null) {
      clean[k] = sanitizePayload(v);
    } else {
      clean[k] = v;
    }
  }
  return clean;
}

export function detectModule(endpoint) {
  if (!endpoint) return 'System';
  const p = endpoint.toLowerCase();
  if (p.includes('/api/auth')) return 'Authentication';
  if (p.includes('/api/medicines') || p.includes('/api/batches') || p.includes('/api/inventory') || p.includes('/api/stock') || p.includes('/api/expiry') || p.includes('/api/low-stock')) return 'Inventory';
  if (p.includes('/api/billing') || p.includes('/api/sales')) return 'Billing & Sales';
  if (p.includes('/api/blood')) return 'Blood Bank';
  if (p.includes('/api/exchange') || p.includes('/api/requests')) return 'Emergency Resource Exchange';
  if (p.includes('/api/purchase-orders') || p.includes('/api/suppliers')) return 'Procurement';
  if (p.includes('/api/reports') || p.includes('/api/ai')) return 'Reports & Analytics';
  if (p.includes('/api/hospitals') || p.includes('/api/admin-users') || p.includes('/api/users') || p.includes('/api/staff')) return 'Hospital & User Management';
  if (p.includes('/api/settings')) return 'Settings';
  if (p.includes('/api/system-errors/client') || p.includes('client')) return 'Frontend UI';
  return 'System Core';
}

export function detectSeverity(statusCode, err) {
  if (statusCode >= 500) {
    if (
      err?.name === 'MongoServerError' ||
      err?.name === 'MongooseServerSelectionError' ||
      (err?.message && err.message.toLowerCase().includes('client must be connected'))
    ) {
      return 'critical';
    }
    return statusCode >= 503 ? 'critical' : 'high';
  }
  if (statusCode === 401 || statusCode === 403) return 'medium';
  if (statusCode === 404) return 'low';
  if (statusCode >= 400) return 'medium';
  return 'low';
}

export function computeErrorFingerprint({ method, endpoint, errorType, message, stackTrace }) {
  const normEndpoint = (endpoint || '').split('?')[0].replace(/[0-9a-f]{24}/gi, ':id');
  const firstStackFrame = (stackTrace || '').split('\n')[1]?.trim() || '';
  const str = `${method || 'GET'}|${normEndpoint}|${errorType || 'Error'}|${message || ''}|${firstStackFrame}`;
  return crypto.createHash('sha256').update(str).digest('hex').slice(0, 32);
}

export function getDatabaseStatus() {
  const state = mongoose.connection?.readyState;
  const states = {
    0: 'disconnected',
    1: 'connected',
    2: 'connecting',
    3: 'disconnecting',
  };
  return states[state] || 'unknown';
}

export function generateIncidentId() {
  const year = new Date().getFullYear();
  const rand = crypto.randomBytes(3).toString('hex').toUpperCase();
  return `ERR-${year}-${rand}`;
}

/**
 * Persistently records a system error in MongoDB Atlas with intelligent grouping.
 */
export async function logSystemError({
  err,
  statusCode = 500,
  req = null,
  clientReport = false,
  customDetails = {},
}) {
  try {
    if (mongoose.connection?.readyState !== 1) return null;

    const method = customDetails.method || req?.method || 'GET';
    const endpoint = customDetails.endpoint || req?.originalUrl || req?.url || '/';
    const errorType = err?.name || customDetails.errorType || 'Error';
    const message = err?.message || customDetails.message || 'Unknown server error';
    const stackTrace = err?.stack || customDetails.stack || '';
    const requestId = req?.id || req?.headers?.['x-request-id'] || customDetails.requestId || crypto.randomUUID();

    let durationMs = 0;
    if (req?.startTime) {
      durationMs = Number(process.hrtime.bigint() - req.startTime) / 1e6;
    } else if (customDetails.durationMs) {
      durationMs = Number(customDetails.durationMs);
    }

    const severity = customDetails.severity || detectSeverity(statusCode, err);
    const moduleName = customDetails.module || detectModule(endpoint);
    const fingerprint = computeErrorFingerprint({ method, endpoint, errorType, message, stackTrace });

    const user = req?.user;
    const hospital = user?.hospital?._id || user?.hospital || null;
    const hospitalName = user?.hospital?.name || customDetails.hospitalName || (hospital ? 'Hospital Partner' : null);

    // Grouping check: Look for an unresolved incident with matching fingerprint within the last 24 hours
    const windowStart = new Date(Date.now() - 24 * 60 * 60 * 1000);
    const existing = await SystemError.findOne({
      fingerprint,
      status: { $in: ['unresolved', 'investigating'] },
      lastSeenAt: { $gte: windowStart },
    });

    if (existing) {
      existing.occurrenceCount += 1;
      existing.lastSeenAt = new Date();
      existing.durationMs = durationMs || existing.durationMs;
      if (user && !existing.user) {
        existing.user = user._id;
        existing.userRole = user.role;
        existing.userEmail = user.email;
      }
      if (hospital && !existing.hospital) {
        existing.hospital = hospital;
        existing.hospitalName = hospitalName;
      }
      await existing.save();
      return existing;
    }

    // Otherwise create a fresh incident
    const incidentId = generateIncidentId();
    const newIncident = await SystemError.create({
      incidentId,
      fingerprint,
      statusCode,
      errorType,
      message,
      severity,
      status: 'unresolved',
      endpoint,
      method,
      requestId,
      module: moduleName,
      operation: customDetails.operation || `${method} ${endpoint}`,
      user: user?._id || null,
      userRole: user?.role || null,
      userEmail: user?.email || null,
      hospital,
      hospitalName,
      stackTrace,
      serverEnv: process.env.NODE_ENV || 'production',
      nodeVersion: process.version,
      databaseStatus: getDatabaseStatus(),
      durationMs: Math.round(durationMs * 100) / 100,
      requestBody: req?.body ? sanitizePayload(req.body) : null,
      requestQuery: req?.query ? sanitizePayload(req.query) : null,
      ipAddress: req?.ip || req?.headers?.['x-forwarded-for'] || req?.socket?.remoteAddress || null,
      userAgent: req?.headers?.['user-agent'] || customDetails.userAgent || null,
      occurrenceCount: 1,
      firstSeenAt: new Date(),
      lastSeenAt: new Date(),
      history: [
        {
          previousStatus: 'created',
          newStatus: 'unresolved',
          note: 'Incident detected and logged automatically',
          changedByName: 'System Monitor',
          changedAt: new Date(),
        },
      ],
    });

    return newIncident;
  } catch (logErr) {
    // Non-blocking: Logging failure should never crash the main application
    console.error('[SystemErrorService] Failed to record error incident:', logErr.message);
    return null;
  }
}
