import mongoose from 'mongoose';
import AuditLog from '../models/AuditLog.js';
import SystemError from '../models/SystemError.js';
import EmailLog from '../models/EmailLog.js';
import AIPredictionLog from '../models/AIPredictionLog.js';
import Task from '../models/Task.js';
import Notification from '../models/Notification.js';
import SystemSetting from '../models/SystemSetting.js';
import {
  CLEANUP_AUDIT_KEEP_RECENT,
  CLEANUP_AUDIT_MAX_RETAIN_DAYS,
  CLEANUP_CHECK_INTERVAL_MS,
  CLEANUP_INTERVAL_MS,
  CLEANUP_LOCK_TIMEOUT_MS,
  RETENTION_DEFAULTS,
  RETENTION_KEYS,
  RETENTION_LIMITS,
  SYSTEM_AUDIT_MATCH,
  USER_ACTIVITY_MATCH,
  validateRetentionInput,
} from '../config/retention.js';
import { getSystemSettings } from '../utils/inventory.js';
import { AppError, DAY } from '../utils/helpers.js';
import { unscoped } from '../lib/tenant.js';
import { logSystemError } from './systemErrorService.js';

let activeCleanupPromise = null;
let cleanupTimer = null;

function resolveRetentionDays(sys, key) {
  const val = Number(sys?.[key]);
  const limit = RETENTION_LIMITS[key];
  if (!Number.isInteger(val) || val < limit.min || val > limit.max) {
    return RETENTION_DEFAULTS[key];
  }
  return val;
}

function resolveIp(req) {
  return req?.headers?.['x-forwarded-for']?.split(',')[0]?.trim() || req?.ip || null;
}

/**
 * Returns full retention configuration, execution schedule, cumulative totals, and live record counts.
 */
export async function getRetentionOverview() {
  return unscoped(async () => {
    const sys = await getSystemSettings();

    const [
      activeUserActivityLogs,
      activeSystemAuditLogs,
      activeResolvedIssues,
      activeUnresolvedIssues,
      pendingAuditDeletes,
      pendingIssueDeletes,
      pendingEmailDeletes,
      pendingAiDeletes,
      pendingTaskDeletes,
      pendingNotificationDeletes,
    ] = await Promise.all([
      AuditLog.countDocuments({ ...USER_ACTIVITY_MATCH }),
      AuditLog.countDocuments({ ...SYSTEM_AUDIT_MATCH }),
      SystemError.countDocuments({ status: 'resolved' }),
      SystemError.countDocuments({ status: { $in: ['unresolved', 'investigating', 'ignored'] } }),
      AuditLog.countDocuments({ isDeleted: true }).setOptions({ includeDeleted: true }),
      SystemError.countDocuments({ isDeleted: true }).setOptions({ includeDeleted: true }),
      EmailLog.countDocuments({ isDeleted: true }).setOptions({ includeDeleted: true }),
      AIPredictionLog.countDocuments({ isDeleted: true }).setOptions({ includeDeleted: true }),
      Task.countDocuments({ isDeleted: true }).setOptions({ includeDeleted: true }),
      Notification.countDocuments({ isDeleted: true }).setOptions({ includeDeleted: true }),
    ]);

    const pendingHardDeleteCount =
      pendingAuditDeletes +
      pendingIssueDeletes +
      pendingEmailDeletes +
      pendingAiDeletes +
      pendingTaskDeletes +
      pendingNotificationDeletes;

    return {
      config: {
        userActivityLogRetentionDays: resolveRetentionDays(sys, 'userActivityLogRetentionDays'),
        systemAuditLogRetentionDays: resolveRetentionDays(sys, 'systemAuditLogRetentionDays'),
        resolvedIssueRetentionDays: resolveRetentionDays(sys, 'resolvedIssueRetentionDays'),
        softDeleteGraceDays: resolveRetentionDays(sys, 'softDeleteGraceDays'),
      },
      defaults: RETENTION_DEFAULTS,
      limits: RETENTION_LIMITS,
      schedule: {
        intervalHours: Math.round(CLEANUP_INTERVAL_MS / 3600000),
        lastCleanupAt: sys.lastCleanupAt || null,
        lastCleanupStatus: sys.lastCleanupStatus || 'idle',
        lastCleanupError: sys.lastCleanupError || null,
        lastCleanupTrigger: sys.lastCleanupTrigger || null,
        nextScheduledCleanupAt: sys.nextScheduledCleanupAt || null,
        isRunning: Boolean(activeCleanupPromise || sys.cleanupInProgress),
        schedulerActive: Boolean(cleanupTimer),
      },
      totals: {
        totalRecordsSoftDeleted: sys.totalRecordsSoftDeleted || 0,
        totalRecordsHardDeleted: sys.totalRecordsHardDeleted || 0,
        pendingHardDeleteCount,
        pendingBreakdown: {
          auditLogs: pendingAuditDeletes,
          resolvedIssues: pendingIssueDeletes,
          emailLogs: pendingEmailDeletes,
          aiLogs: pendingAiDeletes,
          tasks: pendingTaskDeletes,
          notifications: pendingNotificationDeletes,
        },
        activeCounts: {
          userActivityLogs: activeUserActivityLogs,
          systemAuditLogs: activeSystemAuditLogs,
          resolvedIssues: activeResolvedIssues,
          unresolvedIssues: activeUnresolvedIssues,
        },
        lastCleanupSummary: sys.lastCleanupSummary || null,
      },
    };
  });
}

/**
 * Updates centralized retention settings in MongoDB and records a protected System Audit Log entry.
 */
export async function updateRetentionSettings(payload, { user = null, req = null, requireAtLeastOne = true } = {}) {
  const parsed = validateRetentionInput(payload);
  const changedKeys = Object.keys(parsed);

  if (requireAtLeastOne && changedKeys.length === 0) {
    throw new AppError('Provide at least one retention setting to update', 400);
  }

  return unscoped(async () => {
    const sys = await getSystemSettings();
    const before = {};
    const after = {};
    let modified = false;

    for (const key of RETENTION_KEYS) {
      before[key] = resolveRetentionDays(sys, key);
      if (parsed[key] !== undefined && parsed[key] !== sys[key]) {
        sys[key] = parsed[key];
        modified = true;
      }
      after[key] = resolveRetentionDays(sys, key);
    }

    await sys.save();

    if (modified || requireAtLeastOne) {
      await AuditLog.create({
        user: user?._id || req?.user?._id || null,
        userName: user?.name || req?.user?.name || 'Super Admin',
        role: user?.role || req?.user?.role || 'super_admin',
        action: 'system.retention_settings_update',
        logCategory: 'system_audit',
        entity: 'SystemSetting',
        entityId: String(sys._id),
        summary: `Updated data retention policy (Activity: ${after.userActivityLogRetentionDays}d, System Audit: ${after.systemAuditLogRetentionDays}d, Resolved Issues: ${after.resolvedIssueRetentionDays}d, Grace: ${after.softDeleteGraceDays}d)`,
        details: { before, after, changedKeys },
        ip: resolveIp(req),
        isProtected: true,
        protectionReason: 'Compliance audit log for data retention configuration changes',
      }).catch((e) => console.error('[Retention] Failed to audit settings change:', e.message));
    }

    return getRetentionOverview();
  });
}

async function executeCleanupCycle({ trigger = 'scheduled', triggeredBy = null, req = null, now = new Date() }) {
  const runAt = now instanceof Date && !Number.isNaN(now.getTime()) ? now : new Date();

  const sys = await getSystemSettings();
  const userActivityDays = resolveRetentionDays(sys, 'userActivityLogRetentionDays');
  const systemAuditDays = resolveRetentionDays(sys, 'systemAuditLogRetentionDays');
  const resolvedIssueDays = resolveRetentionDays(sys, 'resolvedIssueRetentionDays');
  const graceDays = resolveRetentionDays(sys, 'softDeleteGraceDays');

  const userActivityCutoff = new Date(runAt.getTime() - userActivityDays * DAY);
  const systemAuditCutoff = new Date(runAt.getTime() - systemAuditDays * DAY);
  const resolvedIssueCutoff = new Date(runAt.getTime() - resolvedIssueDays * DAY);
  const graceCutoff = new Date(runAt.getTime() - graceDays * DAY);

  // ------------------------------------------------------------------
  // Phase 3: Soft-delete active records whose retention period expired
  // ------------------------------------------------------------------
  // Note: $type: 'date' ensures records with missing/null/invalid timestamps are never touched.
  const [
    userActivitySoftRes,
    systemAuditSoftRes,
    emailLogsSoftRes,
    aiLogsSoftRes,
    resolvedIssuesSoftRes,
  ] = await Promise.all([
    AuditLog.updateMany(
      {
        isDeleted: { $ne: true },
        isProtected: { $ne: true },
        createdAt: { $type: 'date', $lte: userActivityCutoff },
        ...USER_ACTIVITY_MATCH,
      },
      {
        $set: {
          isDeleted: true,
          deletedAt: runAt,
          deletionReason: `User activity log retention expired (${userActivityDays} days)`,
        },
      },
      { includeDeleted: true }
    ),
    AuditLog.updateMany(
      {
        isDeleted: { $ne: true },
        isProtected: { $ne: true },
        createdAt: { $type: 'date', $lte: systemAuditCutoff },
        ...SYSTEM_AUDIT_MATCH,
      },
      {
        $set: {
          isDeleted: true,
          deletedAt: runAt,
          deletionReason: `System audit log retention expired (${systemAuditDays} days)`,
        },
      },
      { includeDeleted: true }
    ),
    EmailLog.updateMany(
      {
        isDeleted: { $ne: true },
        createdAt: { $type: 'date', $lte: userActivityCutoff },
      },
      {
        $set: {
          isDeleted: true,
          deletedAt: runAt,
          deletionReason: `Email log retention expired (${userActivityDays} days)`,
        },
      },
      { includeDeleted: true }
    ),
    AIPredictionLog.updateMany(
      {
        isDeleted: { $ne: true },
        createdAt: { $type: 'date', $lte: userActivityCutoff },
      },
      {
        $set: {
          isDeleted: true,
          deletedAt: runAt,
          deletionReason: `AI prediction log retention expired (${userActivityDays} days)`,
        },
      },
      { includeDeleted: true }
    ),
    SystemError.updateMany(
      {
        isDeleted: { $ne: true },
        isProtected: { $ne: true },
        status: 'resolved',
        resolvedAt: { $type: 'date', $lte: resolvedIssueCutoff },
      },
      {
        $set: {
          isDeleted: true,
          deletedAt: runAt,
          deletionReason: `Resolved issue retention expired (${resolvedIssueDays} days after resolution)`,
        },
      },
      { includeDeleted: true }
    ),
  ]);

  // ------------------------------------------------------------------
  // Phase 4: Permanently hard-delete records past soft-delete grace period
  // ------------------------------------------------------------------
  // Records just soft-deleted above have deletedAt === runAt (> graceCutoff since graceDays >= 1),
  // so grace period is strictly enforced even on manual triggers.
  const [
    auditLogsHardRes,
    resolvedIssuesHardRes,
    emailLogsHardRes,
    aiLogsHardRes,
    tasksHardRes,
    notificationsHardRes,
  ] = await Promise.all([
    AuditLog.deleteMany({
      isDeleted: true,
      isProtected: { $ne: true },
      deletedAt: { $type: 'date', $lte: graceCutoff },
    }).setOptions({ includeDeleted: true }),
    SystemError.deleteMany({
      isDeleted: true,
      isProtected: { $ne: true },
      status: 'resolved',
      resolvedAt: { $type: 'date' },
      deletedAt: { $type: 'date', $lte: graceCutoff },
    }).setOptions({ includeDeleted: true }),
    EmailLog.deleteMany({
      isDeleted: true,
      deletedAt: { $type: 'date', $lte: graceCutoff },
    }).setOptions({ includeDeleted: true }),
    AIPredictionLog.deleteMany({
      isDeleted: true,
      deletedAt: { $type: 'date', $lte: graceCutoff },
    }).setOptions({ includeDeleted: true }),
    Task.deleteMany({
      isDeleted: true,
      deletedAt: { $type: 'date', $lte: graceCutoff },
    }).setOptions({ includeDeleted: true }),
    Notification.deleteMany({
      isDeleted: true,
      deletedAt: { $type: 'date', $lte: graceCutoff },
    }).setOptions({ includeDeleted: true }),
  ]);

  const softDeleted = {
    userActivityLogs: userActivitySoftRes.modifiedCount || 0,
    systemAuditLogs: systemAuditSoftRes.modifiedCount || 0,
    resolvedIssues: resolvedIssuesSoftRes.modifiedCount || 0,
    emailLogs: emailLogsSoftRes.modifiedCount || 0,
    aiLogs: aiLogsSoftRes.modifiedCount || 0,
  };
  const totalSoftDeletedRun = Object.values(softDeleted).reduce((sum, n) => sum + n, 0);

  const hardDeleted = {
    auditLogs: auditLogsHardRes.deletedCount || 0,
    resolvedIssues: resolvedIssuesHardRes.deletedCount || 0,
    emailLogs: emailLogsHardRes.deletedCount || 0,
    aiLogs: aiLogsHardRes.deletedCount || 0,
    tasks: tasksHardRes.deletedCount || 0,
    notifications: notificationsHardRes.deletedCount || 0,
  };
  const totalHardDeletedRun = Object.values(hardDeleted).reduce((sum, n) => sum + n, 0);

  const nextScheduledCleanupAt = new Date(runAt.getTime() + CLEANUP_INTERVAL_MS);
  const summary = {
    executedAt: runAt,
    trigger,
    retentionApplied: {
      userActivityLogRetentionDays: userActivityDays,
      systemAuditLogRetentionDays: systemAuditDays,
      resolvedIssueRetentionDays: resolvedIssueDays,
      softDeleteGraceDays: graceDays,
    },
    softDeleted,
    hardDeleted,
    totalSoftDeletedRun,
    totalHardDeletedRun,
  };

  await SystemSetting.updateOne(
    { key: 'system' },
    {
      $set: {
        lastCleanupAt: runAt,
        lastCleanupStatus: 'success',
        lastCleanupError: null,
        lastCleanupTrigger: trigger,
        nextScheduledCleanupAt,
        lastCleanupSummary: summary,
        cleanupInProgress: false,
        cleanupLockStartedAt: null,
      },
      $inc: {
        totalRecordsSoftDeleted: totalSoftDeletedRun,
        totalRecordsHardDeleted: totalHardDeletedRun,
      },
    }
  );

  if (trigger === 'manual' || totalSoftDeletedRun > 0 || totalHardDeletedRun > 0) {
    await AuditLog.create({
      user: triggeredBy?._id || req?.user?._id || null,
      userName: triggeredBy?.name || req?.user?.name || 'System Retention Scheduler',
      role: triggeredBy?.role || req?.user?.role || 'super_admin',
      action: 'system.cleanup_executed',
      logCategory: 'system_audit',
      entity: 'SystemSetting',
      entityId: String(sys._id),
      summary: `Executed ${trigger} retention cleanup: ${totalSoftDeletedRun} soft-deleted, ${totalHardDeletedRun} permanently deleted`,
      details: summary,
      ip: resolveIp(req),
      isProtected: true,
      protectionReason: 'Compliance audit trail for database retention cleanup',
    }).catch((e) => console.error('[Retention] Failed to write cleanup audit log:', e.message));
  }

  // Bound automated cleanup audit log storage: keep at least CLEANUP_AUDIT_KEEP_RECENT entries
  // and everything within max(CLEANUP_AUDIT_MAX_RETAIN_DAYS, systemAuditDays) days.
  // Never removes any other isProtected audit records.
  const cleanupAuditRetainDays = Math.max(CLEANUP_AUDIT_MAX_RETAIN_DAYS, systemAuditDays);
  const cleanupAuditCutoff = new Date(runAt.getTime() - cleanupAuditRetainDays * DAY);
  const recentCleanupIds = await AuditLog.find({ action: 'system.cleanup_executed' })
    .setOptions({ includeDeleted: true })
    .sort({ createdAt: -1 })
    .limit(CLEANUP_AUDIT_KEEP_RECENT)
    .select('_id')
    .lean();

  if (recentCleanupIds.length >= CLEANUP_AUDIT_KEEP_RECENT) {
    await AuditLog.deleteMany({
      action: 'system.cleanup_executed',
      _id: { $nin: recentCleanupIds.map((d) => d._id) },
      createdAt: { $type: 'date', $lte: cleanupAuditCutoff },
    }).setOptions({ includeDeleted: true });
  }

  return summary;
}

/**
 * Runs centralized retention cleanup safely with both in-process and DB-level concurrency locks.
 */
export async function runRetentionCleanup({ trigger = 'scheduled', triggeredBy = null, req = null, now = new Date() } = {}) {
  if (mongoose.connection?.readyState !== 1) {
    return { skipped: true, reason: 'Database not connected' };
  }

  if (activeCleanupPromise) {
    if (trigger === 'manual') {
      throw new AppError('A database cleanup job is already in progress. Please wait for it to finish.', 409);
    }
    return { skipped: true, reason: 'Cleanup already running in this process' };
  }

  const runAt = now instanceof Date && !Number.isNaN(now.getTime()) ? now : new Date();
  const staleLockBefore = new Date(runAt.getTime() - CLEANUP_LOCK_TIMEOUT_MS);

  const runner = unscoped(async () => {
    await getSystemSettings();

    const locked = await SystemSetting.findOneAndUpdate(
      {
        key: 'system',
        $or: [
          { cleanupInProgress: { $ne: true } },
          { cleanupLockStartedAt: { $lte: staleLockBefore } },
          { cleanupLockStartedAt: null },
        ],
      },
      {
        $set: {
          cleanupInProgress: true,
          cleanupLockStartedAt: runAt,
          lastCleanupStatus: 'running',
        },
      },
      { new: true }
    );

    if (!locked) {
      if (trigger === 'manual') {
        throw new AppError('A database cleanup job is already running. Please try again shortly.', 409);
      }
      return { skipped: true, reason: 'Cleanup lock held by another worker' };
    }

    try {
      const summary = await executeCleanupCycle({ trigger, triggeredBy, req, now: runAt });
      return { skipped: false, ...summary };
    } catch (err) {
      console.error('[RetentionCleanup] Execution error:', err);
      await SystemSetting.updateOne(
        { key: 'system' },
        {
          $set: {
            lastCleanupAt: runAt,
            lastCleanupStatus: 'failed',
            lastCleanupError: err.message || 'Unknown cleanup error',
            lastCleanupTrigger: trigger,
            // Retry on the next hourly scheduler tick after a failure instead of waiting a full 24h
            nextScheduledCleanupAt: new Date(runAt.getTime() + CLEANUP_CHECK_INTERVAL_MS),
            cleanupInProgress: false,
            cleanupLockStartedAt: null,
          },
        }
      ).catch(() => {});

      await logSystemError({
        err,
        statusCode: 500,
        req,
        customDetails: {
          endpoint: req?.originalUrl || '/internal/retention-cleanup',
          method: req ? req.method : 'CRON',
          module: 'System Core',
          operation: `Retention Cleanup (${trigger})`,
          severity: 'high',
        },
      }).catch(() => {});

      if (trigger === 'manual') {
        throw err;
      }
      return { skipped: false, failed: true, error: err.message };
    }
  });

  activeCleanupPromise = runner;
  try {
    return await runner;
  } finally {
    if (activeCleanupPromise === runner) {
      activeCleanupPromise = null;
    }
  }
}

/**
 * Checks whether the scheduled cleanup window is due and runs cleanup automatically if needed.
 */
export async function checkAndRunScheduledCleanup(now = new Date()) {
  try {
    if (mongoose.connection?.readyState !== 1) return { skipped: true, reason: 'Database not connected' };
    const sys = await unscoped(() => getSystemSettings());
    const toleranceMs = 60 * 1000; // prevents 1-hour timer drift from minor Node interval jitter
    const due =
      !sys.lastCleanupAt ||
      !sys.nextScheduledCleanupAt ||
      now.getTime() + toleranceMs >= new Date(sys.nextScheduledCleanupAt).getTime();

    if (!due) {
      return { skipped: true, reason: 'Not due yet', nextScheduledCleanupAt: sys.nextScheduledCleanupAt };
    }
    return await runRetentionCleanup({ trigger: 'scheduled', now });
  } catch (err) {
    console.error('[RetentionScheduler] Scheduled check failed:', err.message);
    return { skipped: true, failed: true, error: err.message };
  }
}

/**
 * Authorized Super Admin-only inspection of soft-deleted records currently in the grace period.
 */
export async function listSoftDeletedRecords({ type = 'issues', limit = 50 } = {}) {
  const safeLimit = Math.min(100, Math.max(1, Number(limit) || 50));
  return unscoped(async () => {
    const sys = await getSystemSettings();
    const graceDays = resolveRetentionDays(sys, 'softDeleteGraceDays');

    const withPurgeEta = (doc) => {
      const deletedAtMs = doc.deletedAt ? new Date(doc.deletedAt).getTime() : null;
      return {
        ...doc,
        scheduledHardDeleteAt: deletedAtMs ? new Date(deletedAtMs + graceDays * DAY) : null,
      };
    };

    if (type === 'audit') {
      const rows = await AuditLog.find({ isDeleted: true })
        .setOptions({ includeDeleted: true })
        .populate('hospital', 'name code')
        .sort({ deletedAt: -1 })
        .limit(safeLimit)
        .lean();
      return { type: 'audit', graceDays, items: rows.map(withPurgeEta) };
    }

    const rows = await SystemError.find({ isDeleted: true })
      .setOptions({ includeDeleted: true })
      .populate('hospital', 'name code')
      .select('incidentId message severity status module endpoint resolvedAt deletedAt deletionReason')
      .sort({ deletedAt: -1 })
      .limit(safeLimit)
      .lean();
    return { type: 'issues', graceDays, items: rows.map(withPurgeEta) };
  });
}

/**
 * Starts the single centralized cleanup scheduler (idempotent; prevents duplicate jobs).
 */
export function startRetentionScheduler({ runImmediately = true, checkIntervalMs = CLEANUP_CHECK_INTERVAL_MS } = {}) {
  if (cleanupTimer) {
    return cleanupTimer;
  }

  if (runImmediately) {
    checkAndRunScheduledCleanup().catch((err) =>
      console.error('[RetentionScheduler] Initial run failed:', err.message)
    );
  }

  cleanupTimer = setInterval(() => {
    checkAndRunScheduledCleanup().catch((err) =>
      console.error('[RetentionScheduler] Periodic run failed:', err.message)
    );
  }, checkIntervalMs);

  if (typeof cleanupTimer.unref === 'function') {
    cleanupTimer.unref();
  }

  return cleanupTimer;
}

export function stopRetentionScheduler() {
  if (cleanupTimer) {
    clearInterval(cleanupTimer);
    cleanupTimer = null;
  }
}

export function isRetentionSchedulerActive() {
  return Boolean(cleanupTimer);
}
