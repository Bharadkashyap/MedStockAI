import mongoose from 'mongoose';
import { RETENTION_DEFAULTS, RETENTION_LIMITS } from '../config/retention.js';
import { SystemRecordBase } from './_collections.js';

// ONE system-wide document, managed by the Super Admin (not tenant-scoped, stored in `systemrecords`).
// Holds defaults for new hospitals, notification rules, alert thresholds, and retention policy.
const systemSettingSchema = new mongoose.Schema({
  key: { type: String, default: 'system' },
  // defaults copied into a hospital's own settings when it is approved
  defaultNearExpiryDays: { type: Number, default: 90, min: 1 },
  defaultCriticalExpiryDays: { type: Number, default: 30, min: 1 },
  // blood alert thresholds (apply to every hospital)
  bloodLowStockThreshold: { type: Number, default: 5, min: 0 }, // available units per blood group
  bloodNearExpiryDays: { type: Number, default: 7, min: 1 },
  // notification rules
  notifyOnLowStock: { type: Boolean, default: true },
  notifyOnExpiry: { type: Boolean, default: true },
  notifyOnBloodShortage: { type: Boolean, default: true },
  notifyOnNewRequest: { type: Boolean, default: true },
  pendingRequestAlertHours: { type: Number, default: 24, min: 1 }, // a request pending longer than this is flagged "overdue"
  requireAdminApprovalForTransfers: { type: Boolean, default: true }, // policy (always on in this version, shown for transparency)
  requestSeq: { type: Number, default: 0 },
  lastAlertScanAt: Date,

  // Centralized Data Retention & Cleanup Configuration (Phase 2)
  userActivityLogRetentionDays: {
    type: Number,
    default: RETENTION_DEFAULTS.userActivityLogRetentionDays,
    min: RETENTION_LIMITS.userActivityLogRetentionDays.min,
    max: RETENTION_LIMITS.userActivityLogRetentionDays.max,
  },
  systemAuditLogRetentionDays: {
    type: Number,
    default: RETENTION_DEFAULTS.systemAuditLogRetentionDays,
    min: RETENTION_LIMITS.systemAuditLogRetentionDays.min,
    max: RETENTION_LIMITS.systemAuditLogRetentionDays.max,
  },
  resolvedIssueRetentionDays: {
    type: Number,
    default: RETENTION_DEFAULTS.resolvedIssueRetentionDays,
    min: RETENTION_LIMITS.resolvedIssueRetentionDays.min,
    max: RETENTION_LIMITS.resolvedIssueRetentionDays.max,
  },
  softDeleteGraceDays: {
    type: Number,
    default: RETENTION_DEFAULTS.softDeleteGraceDays,
    min: RETENTION_LIMITS.softDeleteGraceDays.min,
    max: RETENTION_LIMITS.softDeleteGraceDays.max,
  },

  // Cleanup Execution Telemetry & Concurrency Lock
  lastCleanupAt: { type: Date, default: null },
  lastCleanupStatus: { type: String, enum: ['idle', 'running', 'success', 'failed'], default: 'idle' },
  lastCleanupError: { type: String, default: null },
  lastCleanupTrigger: { type: String, enum: ['scheduled', 'manual', null], default: null },
  nextScheduledCleanupAt: { type: Date, default: null },
  totalRecordsSoftDeleted: { type: Number, default: 0 },
  totalRecordsHardDeleted: { type: Number, default: 0 },
  lastCleanupSummary: { type: mongoose.Schema.Types.Mixed, default: null },
  cleanupInProgress: { type: Boolean, default: false },
  cleanupLockStartedAt: { type: Date, default: null },
});

systemSettingSchema.index(
  { key: 1 },
  { unique: true, partialFilterExpression: { recordType: 'system_setting' } }
);

export default mongoose.models.SystemSetting || SystemRecordBase.discriminator('SystemSetting', systemSettingSchema, 'system_setting');
