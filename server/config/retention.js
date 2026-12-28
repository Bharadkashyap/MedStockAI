// Single source of truth for MedStock AI Data Retention & Automatic Cleanup rules.

export const RETENTION_DEFAULTS = Object.freeze({
  userActivityLogRetentionDays: 60,
  systemAuditLogRetentionDays: 60,
  resolvedIssueRetentionDays: 30,
  softDeleteGraceDays: 30,
});

export const RETENTION_LIMITS = Object.freeze({
  userActivityLogRetentionDays: { min: 1, max: 3650, label: 'User Activity Log Retention' },
  systemAuditLogRetentionDays: { min: 1, max: 3650, label: 'System Audit Log Retention' },
  resolvedIssueRetentionDays: { min: 1, max: 3650, label: 'Resolved Issue Retention' },
  softDeleteGraceDays: { min: 1, max: 365, label: 'Soft Delete Grace Period' },
});

export const RETENTION_KEYS = Object.freeze(Object.keys(RETENTION_LIMITS));

// Cleanup scheduler checks hourly whether the daily 24-hour execution window is due.
export const CLEANUP_INTERVAL_MS = 24 * 60 * 60 * 1000;
export const CLEANUP_CHECK_INTERVAL_MS = 60 * 60 * 1000;
export const CLEANUP_LOCK_TIMEOUT_MS = 30 * 60 * 1000;

const SYSTEM_AUDIT_ACTION_RE = /^(system\.|hospital\.|user\.|settings\.|retention\.|auth\.password_)/;
const PLATFORM_HOSPITAL_LIFECYCLE_RE = /^hospital\.(register|create|approved|rejected|suspended|deactivated)$/;
const PLATFORM_SYSTEM_ACTION_RE = /^(system\.|retention\.)/;
const HOSPITAL_STAFF_ROLES = ['hospital_admin', 'pharmacist', 'blood_bank_staff'];

export const USER_ACTIVITY_MATCH = Object.freeze({
  $or: [
    { logCategory: 'user_activity' },
    {
      logCategory: null,
      hospital: { $ne: null },
      role: { $ne: 'super_admin' },
      action: { $not: SYSTEM_AUDIT_ACTION_RE },
    },
  ],
});

export const SYSTEM_AUDIT_MATCH = Object.freeze({
  $or: [
    { logCategory: 'system_audit' },
    {
      logCategory: null,
      $or: [
        { hospital: null },
        { role: 'super_admin' },
        { action: SYSTEM_AUDIT_ACTION_RE },
      ],
    },
  ],
});

/**
 * Strictly matches platform-level audit events visible to Super Admin:
 * - Super Admin actions, platform settings/retention/system events, hospital registration/approval lifecycle,
 *   and unscoped platform security events.
 * Explicitly excludes hospital employees' logins, user-management, settings, billing, medicine, or stock logs.
 */
export const PLATFORM_AUDIT_MATCH = Object.freeze({
  $and: [
    SYSTEM_AUDIT_MATCH,
    {
      $or: [
        { role: 'super_admin' },
        { action: PLATFORM_SYSTEM_ACTION_RE },
        { action: PLATFORM_HOSPITAL_LIFECYCLE_RE },
        {
          hospital: null,
          role: { $nin: HOSPITAL_STAFF_ROLES },
        },
      ],
    },
  ],
});

export function isPlatformAuditDoc(doc = {}) {
  const cat = classifyAuditCategory(doc);
  if (cat !== 'system_audit') return false;
  if (doc.role === 'super_admin') return true;
  const action = String(doc.action || '');
  if (PLATFORM_SYSTEM_ACTION_RE.test(action) || PLATFORM_HOSPITAL_LIFECYCLE_RE.test(action)) return true;
  return !doc.hospital && !HOSPITAL_STAFF_ROLES.includes(doc.role);
}

export const CLEANUP_AUDIT_MAX_RETAIN_DAYS = 365;
export const CLEANUP_AUDIT_KEEP_RECENT = 100;

/**
 * Classifies an AuditLog document into 'system_audit' vs 'user_activity'.
 * Keeps system/platform-wide, Super Admin, security, and administrative audit actions
 * separated from ordinary hospital user operational activity.
 */
export function classifyAuditCategory(doc = {}) {
  if (doc.logCategory === 'system_audit' || doc.logCategory === 'user_activity') {
    return doc.logCategory;
  }
  if (!doc.hospital || doc.role === 'super_admin' || SYSTEM_AUDIT_ACTION_RE.test(String(doc.action || ''))) {
    return 'system_audit';
  }
  return 'user_activity';
}

/**
 * Validates partial or full retention settings input strictly as positive integers within bounds.
 * Returns sanitized integer map or throws a descriptive Error with statusCode 400.
 */
export function validateRetentionInput(payload = {}) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    const err = new Error('Invalid retention settings payload');
    err.statusCode = 400;
    throw err;
  }

  const parsed = {};
  for (const key of RETENTION_KEYS) {
    if (payload[key] === undefined) continue;
    const raw = payload[key];
    const limit = RETENTION_LIMITS[key];

    if (raw === null || raw === '' || typeof raw === 'boolean' || typeof raw === 'object') {
      const err = new Error(`${limit.label} must be a whole number between ${limit.min} and ${limit.max} days`);
      err.statusCode = 400;
      throw err;
    }

    const num = Number(raw);
    if (!Number.isFinite(num) || !Number.isInteger(num) || num < limit.min || num > limit.max) {
      const err = new Error(`${limit.label} must be a whole number between ${limit.min} and ${limit.max} days`);
      err.statusCode = 400;
      throw err;
    }
    parsed[key] = num;
  }

  return parsed;
}
