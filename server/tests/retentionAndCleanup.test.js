import test from 'node:test';
import assert from 'node:assert/strict';
import jwt from 'jsonwebtoken';
import { validateRetentionInput, classifyAuditCategory, RETENTION_DEFAULTS } from '../config/retention.js';

let MongoMemoryReplSet = null;
try {
  ({ MongoMemoryReplSet } = await import('mongodb-memory-server'));
} catch {
  // Handled below
}

const DAY_MS = 24 * 60 * 60 * 1000;
const daysAgo = (days, from = new Date()) => new Date(from.getTime() - days * DAY_MS);

// ------------------------------------------------------------------------------------------------ 1. UNIT TESTS
test('Retention Config & Validation Unit Tests', async (t) => {
  await t.test('Defaults match specification (60 / 60 / 30 / 30)', () => {
    assert.equal(RETENTION_DEFAULTS.userActivityLogRetentionDays, 60);
    assert.equal(RETENTION_DEFAULTS.systemAuditLogRetentionDays, 60);
    assert.equal(RETENTION_DEFAULTS.resolvedIssueRetentionDays, 30);
    assert.equal(RETENTION_DEFAULTS.softDeleteGraceDays, 30);
  });

  await t.test('Validator accepts valid positive integers and rejects invalid inputs', () => {
    const valid = validateRetentionInput({
      userActivityLogRetentionDays: '45',
      systemAuditLogRetentionDays: 90,
      resolvedIssueRetentionDays: 14,
      softDeleteGraceDays: 7,
    });
    assert.deepEqual(valid, {
      userActivityLogRetentionDays: 45,
      systemAuditLogRetentionDays: 90,
      resolvedIssueRetentionDays: 14,
      softDeleteGraceDays: 7,
    });

    for (const bad of [
      { userActivityLogRetentionDays: 0 },
      { userActivityLogRetentionDays: -10 },
      { userActivityLogRetentionDays: 12.5 },
      { userActivityLogRetentionDays: 'abc' },
      { userActivityLogRetentionDays: '' },
      { userActivityLogRetentionDays: null },
      { userActivityLogRetentionDays: true },
      { userActivityLogRetentionDays: 9999 },
      { softDeleteGraceDays: 500 },
    ]) {
      assert.throws(() => validateRetentionInput(bad), /must be a whole number/);
    }
  });

  await t.test('Audit category classifier separates user_activity vs system_audit cleanly', () => {
    assert.equal(classifyAuditCategory({ action: 'medicine.create', hospital: 'h1', role: 'pharmacist' }), 'user_activity');
    assert.equal(classifyAuditCategory({ action: 'sale.create', hospital: 'h1', role: 'pharmacist' }), 'user_activity');
    assert.equal(classifyAuditCategory({ action: 'system.settings', role: 'super_admin' }), 'system_audit');
    assert.equal(classifyAuditCategory({ action: 'hospital.approved', hospital: 'h1', role: 'super_admin' }), 'system_audit');
    assert.equal(classifyAuditCategory({ action: 'auth.password_change', hospital: 'h1', role: 'pharmacist' }), 'system_audit');
    assert.equal(classifyAuditCategory({ action: 'auth.failed_login' }), 'system_audit');
  });
});

// ------------------------------------------------------------------------------------------------ 2. INTEGRATION TESTS (14 SCENARIOS)
test('Log Retention, Soft Delete & Automatic Cleanup Integration Tests', { skip: !MongoMemoryReplSet }, async (t) => {
  const { default: mongoose } = await import('mongoose');
  const { default: express } = await import('express');
  const { default: routes } = await import('../routes/index.js');
  const { errorHandler } = await import('../middleware/error.js');
  const { requestTrace } = await import('../middleware/requestTrace.js');
  const Hospital = (await import('../models/Hospital.js')).default;
  const User = (await import('../models/User.js')).default;
  const Category = (await import('../models/Category.js')).default;
  const Medicine = (await import('../models/Medicine.js')).default;
  const Batch = (await import('../models/Batch.js')).default;
  const AuditLog = (await import('../models/AuditLog.js')).default;
  const SystemError = (await import('../models/SystemError.js')).default;
  const SystemSetting = (await import('../models/SystemSetting.js')).default;
  const Task = (await import('../models/Task.js')).default;
  const Notification = (await import('../models/Notification.js')).default;
  const {
    runRetentionCleanup,
    checkAndRunScheduledCleanup,
    startRetentionScheduler,
    stopRetentionScheduler,
    isRetentionSchedulerActive,
  } = await import('../services/retentionService.js');

  process.env.JWT_SECRET = 'test-retention-cleanup-secret-key';
  process.env.NODE_ENV = 'test';

  const repl = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  await mongoose.connect(repl.getUri());

  const app = express();
  app.use(express.json());
  app.use(requestTrace);
  app.use('/api', routes);
  app.use(errorHandler);

  const server = app.listen(0);
  const base = `http://127.0.0.1:${server.address().port}/api`;

  t.after(async () => {
    stopRetentionScheduler();
    server.close();
    await mongoose.disconnect();
    await repl.stop();
  });

  const apiCall = async (method, path, body, token) => {
    const headers = { 'Content-Type': 'application/json' };
    if (token) headers.Authorization = `Bearer ${token}`;
    const res = await fetch(base + path, {
      method,
      headers,
      body: body ? JSON.stringify(body) : undefined,
    });
    const text = await res.text();
    let json = {};
    try { json = JSON.parse(text); } catch { json = { raw: text }; }
    return { status: res.status, body: json };
  };

  // Seed Hospitals, Users & Operational Records
  const hospital = await Hospital.create({
    name: 'Retention General Hospital',
    code: 'RGH-01',
    status: 'approved',
    city: 'Rajkot',
    state: 'Gujarat',
  });

  const superAdmin = await User.create({
    name: 'Super Admin Retention',
    email: 'super.retention@test.local',
    password: 'Password@123',
    role: 'super_admin',
  });

  const hospitalAdmin = await User.create({
    name: 'Hospital Admin',
    email: 'admin.retention@test.local',
    password: 'Password@123',
    role: 'hospital_admin',
    hospital: hospital._id,
  });

  const pharmacist = await User.create({
    name: 'Pharmacist User',
    email: 'pharm.retention@test.local',
    password: 'Password@123',
    role: 'pharmacist',
    hospital: hospital._id,
  });

  const category = await Category.create({ name: 'Antibiotics', hospital: hospital._id });
  const medicine = await Medicine.create({
    name: 'Amoxicillin 500',
    category: category._id,
    mrp: 120,
    hospital: hospital._id,
    createdAt: daysAgo(400),
  });
  const batch = await Batch.create({
    medicine: medicine._id,
    batchNumber: 'AMX-OLD-1',
    expiryDate: new Date(Date.now() + 180 * DAY_MS),
    purchasePrice: 80,
    mrp: 120,
    quantity: 50,
    initialQuantity: 50,
    hospital: hospital._id,
  });

  const sign = (id) => jwt.sign({ id }, process.env.JWT_SECRET, { expiresIn: '1h' });
  const superToken = sign(superAdmin._id);
  const hospAdminToken = sign(hospitalAdmin._id);
  const pharmToken = sign(pharmacist._id);

  // Test 1 & 2: Logs within retention remain available; older logs become soft-deleted
  await t.test('1 & 2. Logs within retention remain available; older logs become soft-deleted', async () => {
    const freshLog = await AuditLog.create({
      user: pharmacist._id,
      userName: pharmacist.name,
      role: pharmacist.role,
      hospital: hospital._id,
      action: 'medicine.create',
      summary: 'Fresh activity log (10 days old)',
      createdAt: daysAgo(10),
    });

    const expiredUserLog = await AuditLog.create({
      user: pharmacist._id,
      userName: pharmacist.name,
      role: pharmacist.role,
      hospital: hospital._id,
      action: 'stock.in',
      summary: 'Expired user activity log (70 days old)',
      createdAt: daysAgo(70),
    });

    const expiredSystemLog = await AuditLog.create({
      user: superAdmin._id,
      userName: superAdmin.name,
      role: superAdmin.role,
      action: 'hospital.update',
      summary: 'Expired system audit log (70 days old)',
      createdAt: daysAgo(70),
    });

    const protectedAuditLog = await AuditLog.create({
      user: superAdmin._id,
      userName: superAdmin.name,
      role: superAdmin.role,
      action: 'system.compliance_lock',
      summary: 'Legally protected compliance log (120 days old)',
      isProtected: true,
      protectionReason: 'Regulatory compliance hold',
      createdAt: daysAgo(120),
    });

    const res = await runRetentionCleanup({ trigger: 'scheduled' });
    assert.equal(res.skipped, false);
    assert.ok(res.softDeleted.userActivityLogs >= 1);
    assert.ok(res.softDeleted.systemAuditLogs >= 1);

    const freshAfter = await AuditLog.findById(freshLog._id);
    assert.ok(freshAfter, 'Fresh log must stay active');
    assert.equal(freshAfter.isDeleted, false);

    // Default queries exclude soft-deleted logs
    assert.equal(await AuditLog.findById(expiredUserLog._id), null);
    assert.equal(await AuditLog.findById(expiredSystemLog._id), null);

    // Explicitly querying deleted confirms they are soft-deleted, not hard-deleted yet
    const softUser = await AuditLog.findById(expiredUserLog._id).setOptions({ includeDeleted: true });
    assert.ok(softUser);
    assert.equal(softUser.isDeleted, true);
    assert.ok(softUser.deletedAt instanceof Date);

    const softSys = await AuditLog.findById(expiredSystemLog._id).setOptions({ includeDeleted: true });
    assert.ok(softSys);
    assert.equal(softSys.isDeleted, true);

    // Protected audit log must never be deleted
    const protAfter = await AuditLog.findById(protectedAuditLog._id);
    assert.ok(protAfter, 'Protected audit log must remain intact');
    assert.equal(protAfter.isDeleted, false);
  });

  // Test 3 & 4: Grace period preservation & permanent deletion after grace expiry
  await t.test('3 & 4. Soft-deleted logs stay during grace period and are hard-deleted once grace period expires', async () => {
    const withinGrace = await AuditLog.create({
      user: pharmacist._id,
      userName: pharmacist.name,
      role: pharmacist.role,
      hospital: hospital._id,
      action: 'sale.create',
      summary: 'Soft-deleted 15 days ago (still in 30-day grace)',
      createdAt: daysAgo(80),
      isDeleted: true,
      deletedAt: daysAgo(15),
      deletionReason: 'Retention expired',
    });

    const pastGrace = await AuditLog.create({
      user: pharmacist._id,
      userName: pharmacist.name,
      role: pharmacist.role,
      hospital: hospital._id,
      action: 'sale.create',
      summary: 'Soft-deleted 35 days ago (past 30-day grace)',
      createdAt: daysAgo(100),
      isDeleted: true,
      deletedAt: daysAgo(35),
      deletionReason: 'Retention expired',
    });

    // Trigger manual cleanup (must NOT bypass grace period!)
    const manualRes = await apiCall('POST', '/admin/retention/cleanup', null, superToken);
    assert.equal(manualRes.status, 200);

    const graceDoc = await AuditLog.findById(withinGrace._id).setOptions({ includeDeleted: true });
    assert.ok(graceDoc, 'Record inside grace period must remain in MongoDB even after manual cleanup');

    const purgedDoc = await AuditLog.findById(pastGrace._id).setOptions({ includeDeleted: true });
    assert.equal(purgedDoc, null, 'Record past grace period must be permanently deleted');
  });

  // Test 5, 6, 7: Unresolved, Resolved (from resolvedAt), & Reopened Issues
  await t.test('5, 6 & 7. Unresolved issues stay; resolved follow resolvedAt; reopened issues are preserved', async () => {
    const oldUnresolved = await SystemError.create({
      incidentId: 'ERR-TEST-UNRES',
      fingerprint: 'fp-unres',
      message: 'Old unresolved issue',
      status: 'unresolved',
      createdAt: daysAgo(120),
      firstSeenAt: daysAgo(120),
      lastSeenAt: daysAgo(120),
    });

    const investigating = await SystemError.create({
      incidentId: 'ERR-TEST-INV',
      fingerprint: 'fp-inv',
      message: 'Old investigating issue',
      status: 'investigating',
      createdAt: daysAgo(120),
    });

    // Created 90 days ago, resolved ONLY 5 days ago -> must stay active because retention starts from resolvedAt!
    const recentlyResolvedOldCreated = await SystemError.create({
      incidentId: 'ERR-TEST-RECENT-RES',
      fingerprint: 'fp-recent-res',
      message: 'Created 90d ago, resolved 5d ago',
      status: 'resolved',
      resolvedAt: daysAgo(5),
      createdAt: daysAgo(90),
    });

    // Resolved 40 days ago -> should become soft-deleted (default 30d)
    const oldResolved = await SystemError.create({
      incidentId: 'ERR-TEST-OLD-RES',
      fingerprint: 'fp-old-res',
      message: 'Resolved 40 days ago',
      status: 'resolved',
      resolvedAt: daysAgo(40),
      createdAt: daysAgo(45),
    });

    // Resolved and soft-deleted 40 days ago -> should be hard-deleted unless reopened
    const softDeletedToReopen = await SystemError.create({
      incidentId: 'ERR-TEST-REOPEN-SD',
      fingerprint: 'fp-reopen-sd',
      message: 'Soft-deleted issue that gets reopened',
      status: 'resolved',
      severity: 'medium',
      resolvedAt: daysAgo(50),
      isDeleted: true,
      deletedAt: daysAgo(20),
      deletionReason: 'Resolved issue retention expired',
    });

    await runRetentionCleanup({ trigger: 'scheduled' });

    // Unresolved & investigating remain untouched
    assert.ok(await SystemError.findById(oldUnresolved._id));
    assert.ok(await SystemError.findById(investigating._id));

    // Recently resolved (old createdAt, fresh resolvedAt) remains untouched
    const recResAfter = await SystemError.findById(recentlyResolvedOldCreated._id);
    assert.ok(recResAfter);
    assert.equal(recResAfter.isDeleted, false);

    // Old resolved is now soft-deleted (hidden from normal query, present with includeDeleted)
    assert.equal(await SystemError.findById(oldResolved._id), null);
    const oldResSd = await SystemError.findById(oldResolved._id).setOptions({ includeDeleted: true });
    assert.ok(oldResSd);
    assert.equal(oldResSd.isDeleted, true);

    // Reopen the soft-deleted issue via API -> cancels pending deletion and restores active status
    const reopenRes = await apiCall('PATCH', `/system-errors/${softDeletedToReopen._id}/status`, {
      status: 'unresolved',
      note: 'Reopened after regression reported',
    }, superToken);
    assert.equal(reopenRes.status, 200);
    assert.equal(reopenRes.body.data.status, 'unresolved');
    assert.equal(reopenRes.body.data.isDeleted, false);
    assert.equal(reopenRes.body.data.deletedAt, null);

    // Re-run cleanup -> reopened issue stays preserved!
    await runRetentionCleanup({ trigger: 'scheduled' });
    const reopenedCheck = await SystemError.findById(softDeletedToReopen._id);
    assert.ok(reopenedCheck, 'Reopened issue must remain active after cleanup');
    assert.equal(reopenedCheck.status, 'unresolved');
  });

  // Test 8, 9, 10: Super Admin updates retention settings, audited & enforced; unauthorized rejected
  await t.test('8, 9 & 10. Super Admin updates settings (audited), next cleanup respects them, unauthorized rejected', async () => {
    // Ordinary users & unauthenticated cannot access or modify retention settings or trigger cleanup
    assert.equal((await apiCall('GET', '/admin/retention')).status, 401);
    assert.equal((await apiCall('GET', '/admin/retention', null, hospAdminToken)).status, 403);
    assert.equal((await apiCall('PUT', '/admin/retention', { userActivityLogRetentionDays: 15 }, hospAdminToken)).status, 403);
    assert.equal((await apiCall('PUT', '/admin/retention', { userActivityLogRetentionDays: 15 }, pharmToken)).status, 403);
    assert.equal((await apiCall('POST', '/admin/retention/cleanup', null, pharmToken)).status, 403);

    // Invalid payload validation on backend
    const invalidRes = await apiCall('PUT', '/admin/retention', { userActivityLogRetentionDays: -5 }, superToken);
    assert.equal(invalidRes.status, 400);

    // Update retention periods cleanly
    const updateRes = await apiCall('PUT', '/admin/retention', {
      userActivityLogRetentionDays: 15,
      systemAuditLogRetentionDays: 45,
      resolvedIssueRetentionDays: 10,
      softDeleteGraceDays: 5,
    }, superToken);
    assert.equal(updateRes.status, 200);
    assert.equal(updateRes.body.data.config.userActivityLogRetentionDays, 15);
    assert.equal(updateRes.body.data.config.softDeleteGraceDays, 5);

    // Verify retention update was recorded as a protected System Audit Log
    const auditEntry = await AuditLog.findOne({ action: 'system.retention_settings_update' }).sort({ createdAt: -1 });
    assert.ok(auditEntry);
    assert.equal(auditEntry.isProtected, true);

    // Create a 20-day-old user activity log (exceeds new 15d) & 20-day-old system audit log (within new 45d)
    const user20 = await AuditLog.create({
      user: pharmacist._id,
      userName: pharmacist.name,
      role: pharmacist.role,
      hospital: hospital._id,
      action: 'stock.out',
      summary: '20d old activity log',
      createdAt: daysAgo(20),
    });
    const sys20 = await AuditLog.create({
      user: superAdmin._id,
      userName: superAdmin.name,
      role: superAdmin.role,
      action: 'hospital.update',
      summary: '20d old system log',
      createdAt: daysAgo(20),
    });
    // And a record soft-deleted 7 days ago -> exceeds new 5-day grace period!
    const sd7 = await AuditLog.create({
      user: pharmacist._id,
      userName: pharmacist.name,
      role: pharmacist.role,
      hospital: hospital._id,
      action: 'scan.medicine',
      summary: 'Soft-deleted 7d ago',
      createdAt: daysAgo(30),
      isDeleted: true,
      deletedAt: daysAgo(7),
    });

    await runRetentionCleanup({ trigger: 'scheduled' });

    assert.equal(await AuditLog.findById(user20._id), null, '20d user activity log should now be soft-deleted under 15d policy');
    assert.ok(await AuditLog.findById(sys20._id), '20d system audit log must remain active under 45d policy');
    assert.equal(await AuditLog.findById(sd7._id).setOptions({ includeDeleted: true }), null, '7d soft-deleted log should be purged under 5d grace period');
  });

  // Test 11: Soft-deleted records excluded from dashboards, reports, issues, tasks, notifications & search
  await t.test('11. Deleted records are excluded from dashboards, reports, audit logs, issues, tasks, and notifications', async () => {
    const softDeletedAudit = await AuditLog.create({
      user: pharmacist._id,
      userName: pharmacist.name,
      role: pharmacist.role,
      hospital: hospital._id,
      action: 'medicine.create',
      summary: 'HIDDEN_SEARCH_AUDIT_TOKEN',
      isDeleted: true,
      deletedAt: daysAgo(1),
    });

    const softDeletedError = await SystemError.create({
      incidentId: 'ERR-HIDDEN-999',
      fingerprint: 'fp-hidden-999',
      message: 'HIDDEN_SEARCH_ERROR_TOKEN',
      status: 'resolved',
      resolvedAt: daysAgo(20),
      isDeleted: true,
      deletedAt: daysAgo(1),
    });

    // Audit API & Search
    const auditSearchRes = await apiCall('GET', '/audit?search=HIDDEN_SEARCH_AUDIT_TOKEN', null, superToken);
    assert.equal(auditSearchRes.status, 200);
    assert.equal(auditSearchRes.body.data.length, 0);

    // System Errors list, stats, & direct GET
    const errListRes = await apiCall('GET', '/system-errors?search=HIDDEN_SEARCH_ERROR_TOKEN', null, superToken);
    assert.equal(errListRes.status, 200);
    assert.equal(errListRes.body.data.incidents.length, 0);

    const allErrStatsRes = await apiCall('GET', '/system-errors?limit=100', null, superToken);
    assert.equal(allErrStatsRes.status, 200);
    assert.ok(!allErrStatsRes.body.data.incidents.some((i) => i.incidentId === 'ERR-HIDDEN-999'));
    assert.equal(allErrStatsRes.body.data.stats.total, allErrStatsRes.body.data.pagination.total);

    const errDirectRes = await apiCall('GET', `/system-errors/${softDeletedError._id}`, null, superToken);
    assert.equal(errDirectRes.status, 404);

    // Super Admin Dashboard Overview excludes soft-deleted audit logs in collection count & org 30d actions
    const overviewRes = await apiCall('GET', '/admin/overview', null, superToken);
    assert.equal(overviewRes.status, 200);
    const activeAuditCount = await AuditLog.countDocuments({});
    assert.equal(overviewRes.body.data.health.collections.auditLogs, activeAuditCount);
    assert.ok(softDeletedAudit.isDeleted);

    // Task soft-delete via API excludes from tasks & hospital dashboard openTasks
    const taskCreate = await apiCall('POST', '/tasks', { title: 'Temp Task To Soft Delete', assignedTo: pharmacist._id }, hospAdminToken);
    assert.equal(taskCreate.status, 201);
    const taskId = taskCreate.body.data._id;

    const taskDel = await apiCall('DELETE', `/tasks/${taskId}`, null, hospAdminToken);
    assert.equal(taskDel.status, 200);

    const tasksList = await apiCall('GET', '/tasks', null, hospAdminToken);
    assert.ok(!tasksList.body.data.some((x) => String(x._id) === String(taskId)));

    const taskInDb = await Task.findById(taskId).setOptions({ includeDeleted: true });
    assert.ok(taskInDb);
    assert.equal(taskInDb.isDeleted, true);

    // Read Notifications soft-delete via API excludes cleared read notif from notifications list
    const readNotif = await Notification.create({ hospital: hospital._id, user: pharmacist._id, type: 'system', title: 'Read Notif To Soft Delete', isRead: true });
    const clearRes = await apiCall('DELETE', '/notifications/read', null, pharmToken);
    assert.equal(clearRes.status, 200);
    assert.equal(clearRes.body.data.deleted, 1);

    const notifList = await apiCall('GET', '/notifications', null, pharmToken);
    assert.ok(!notifList.body.data.items.some((n) => String(n._id) === String(readNotif._id)));
    assert.equal(await Notification.countDocuments({ hospital: hospital._id, isDeleted: true }).setOptions({ includeDeleted: true }), 1);
  });

  // Test 12: Automatic scheduled cleanup & duplicate scheduler/concurrency protection
  await t.test('12. Automatic cleanup runs without manual intervention and prevents duplicate jobs', async () => {
    // Force nextScheduledCleanupAt into the past so scheduler runs automatically on startup
    await SystemSetting.updateOne(
      { key: 'system' },
      { $set: { nextScheduledCleanupAt: daysAgo(2) } }
    );

    const autoLog = await AuditLog.create({
      user: pharmacist._id,
      userName: pharmacist.name,
      role: pharmacist.role,
      hospital: hospital._id,
      action: 'stock.in',
      summary: 'Expired log for automatic scheduler test',
      createdAt: daysAgo(30),
    });

    const t1 = startRetentionScheduler({ runImmediately: false, checkIntervalMs: 600000 });
    const t2 = startRetentionScheduler({ runImmediately: false, checkIntervalMs: 600000 });
    assert.equal(t1, t2, 'Scheduler must not create duplicate timers');
    assert.equal(isRetentionSchedulerActive(), true);

    const autoResult = await checkAndRunScheduledCleanup();
    assert.equal(autoResult.skipped, false);
    assert.equal(autoResult.trigger, 'scheduled');

    const cleanedDoc = await AuditLog.findById(autoLog._id).setOptions({ includeDeleted: true });
    assert.equal(cleanedDoc.isDeleted, true);

    // Calling checkAndRunScheduledCleanup again immediately is skipped since nextScheduledCleanupAt is +24h
    const secondCheck = await checkAndRunScheduledCleanup();
    assert.equal(secondCheck.skipped, true);

    // Concurrent manual executions must be blocked by lock
    const [r1, r2] = await Promise.allSettled([
      runRetentionCleanup({ trigger: 'manual' }),
      runRetentionCleanup({ trigger: 'manual' }),
    ]);
    assert.equal(r1.status, 'fulfilled');
    assert.equal(r2.status, 'rejected');
    assert.equal(r2.reason.statusCode, 409);

    stopRetentionScheduler();
    assert.equal(isRetentionSchedulerActive(), false);
  });

  // Test 13: Missing or invalid timestamps handled safely
  await t.test('13. Records with missing or invalid timestamps are never deleted prematurely', async () => {
    const missingDeletedAt = new mongoose.Types.ObjectId();
    await AuditLog.collection.insertOne({
      _id: missingDeletedAt,
      recordType: 'audit',
      action: 'medicine.create',
      summary: 'Corrupt soft-deleted record missing deletedAt',
      hospital: hospital._id,
      isDeleted: true,
      deletedAt: null,
      createdAt: daysAgo(200),
    });

    const missingResolvedAt = await SystemError.create({
      incidentId: 'ERR-NO-RES-AT',
      fingerprint: 'fp-no-res-at',
      message: 'Resolved status without resolvedAt timestamp',
      status: 'resolved',
      resolvedAt: null,
      createdAt: daysAgo(200),
    });

    await runRetentionCleanup({ trigger: 'scheduled' });

    const stillHasSd = await AuditLog.findById(missingDeletedAt).setOptions({ includeDeleted: true });
    assert.ok(stillHasSd, 'Record with null deletedAt must NOT be hard deleted');

    const stillHasIssue = await SystemError.findById(missingResolvedAt._id);
    assert.ok(stillHasIssue, 'Resolved issue with null resolvedAt must NOT be soft deleted');
    assert.equal(stillHasIssue.isDeleted, false);
  });

  // Test 14: Existing operational data & functionality remain completely untouched
  await t.test('14. Cleanup never affects medicine inventory, batches, hospitals, users, or sales', async () => {
    await runRetentionCleanup({ trigger: 'scheduled' });

    assert.ok(await Medicine.findById(medicine._id));
    assert.ok(await Batch.findById(batch._id));
    assert.ok(await Hospital.findById(hospital._id));
    assert.ok(await User.findById(pharmacist._id));

    const medList = await apiCall('GET', '/medicines', null, pharmToken);
    assert.equal(medList.status, 200);
    assert.equal(medList.body.data.length, 1);
  });

  // Test 15: Production-readiness audit checks (legacy docs, category filters, deleted inspection, DB lock, no-op bloat, TTL)
  await t.test('15. Production-readiness: legacy docs, category filters, deleted inspection, DB lock recovery, no TTL', async () => {
    // a. Raw legacy AuditLog without isDeleted or logCategory remains visible & filterable by category
    const legacyUserActId = new mongoose.Types.ObjectId();
    const legacySysAudId = new mongoose.Types.ObjectId();
    await AuditLog.collection.insertMany([
      {
        _id: legacyUserActId,
        recordType: 'audit',
        user: pharmacist._id,
        userName: pharmacist.name,
        role: pharmacist.role,
        hospital: hospital._id,
        action: 'sale.create',
        summary: 'LEGACY_USER_ACTIVITY_NO_FIELDS',
        createdAt: daysAgo(2),
      },
      {
        _id: legacySysAudId,
        recordType: 'audit',
        user: superAdmin._id,
        userName: superAdmin.name,
        role: superAdmin.role,
        hospital: null,
        action: 'hospital.approved',
        summary: 'LEGACY_SYSTEM_AUDIT_NO_FIELDS',
        createdAt: daysAgo(2),
      },
    ]);

    const catUserRes = await apiCall('GET', '/audit?category=user_activity&search=LEGACY_USER_ACTIVITY_NO_FIELDS', null, hospAdminToken);
    assert.equal(catUserRes.status, 200);
    assert.equal(catUserRes.body.data.length, 1);

    // Super Admin cannot read hospital user_activity logs via category filter
    const superBlockedUserCat = await apiCall('GET', '/audit?category=user_activity&search=LEGACY_USER_ACTIVITY_NO_FIELDS', null, superToken);
    assert.equal(superBlockedUserCat.status, 403);

    const catSysRes = await apiCall('GET', '/audit?category=system_audit&search=LEGACY_SYSTEM_AUDIT_NO_FIELDS', null, superToken);
    assert.equal(catSysRes.status, 200);
    assert.equal(catSysRes.body.data.length, 1);

    // b. insertMany sets logCategory automatically
    const [bulkInserted] = await AuditLog.insertMany([
      { user: pharmacist._id, userName: pharmacist.name, role: pharmacist.role, hospital: hospital._id, action: 'medicine.update', summary: 'BULK_CAT_CHECK' },
    ]);
    assert.equal(bulkInserted.logCategory, 'user_activity');

    // c. Explicit aggregate({ $match: { isDeleted: true } }) works cleanly
    const explicitAgg = await AuditLog.aggregate([{ $match: { isDeleted: true } }, { $count: 'n' }]);
    assert.ok((explicitAgg[0]?.n || 0) >= 1);

    // d. Super Admin-only deleted records inspection endpoint (and 403 for ordinary roles)
    assert.equal((await apiCall('GET', '/admin/retention/deleted?type=issues', null, hospAdminToken)).status, 403);
    assert.equal((await apiCall('GET', '/admin/retention/deleted?type=issues', null, pharmToken)).status, 403);
    const delInspectIssues = await apiCall('GET', '/admin/retention/deleted?type=issues', null, superToken);
    assert.equal(delInspectIssues.status, 200);
    assert.ok(Array.isArray(delInspectIssues.body.data.items));
    assert.ok(delInspectIssues.body.data.items.some((i) => i.incidentId === 'ERR-TEST-OLD-RES'));

    const delInspectAudit = await apiCall('GET', '/admin/retention/deleted?type=audit', null, superToken);
    assert.equal(delInspectAudit.status, 200);
    assert.ok(delInspectAudit.body.data.items.length >= 1);

    // e. Multi-instance DB lock contention & stale-lock crash recovery
    await SystemSetting.updateOne(
      { key: 'system' },
      { $set: { cleanupInProgress: true, cleanupLockStartedAt: new Date() } }
    );
    const blockedByOtherWorker = await runRetentionCleanup({ trigger: 'scheduled' });
    assert.equal(blockedByOtherWorker.skipped, true);
    assert.match(blockedByOtherWorker.reason, /another worker/i);

    // Simulate stale lock (> 30 min old after process crash) -> recovers cleanly
    await SystemSetting.updateOne(
      { key: 'system' },
      { $set: { cleanupInProgress: true, cleanupLockStartedAt: new Date(Date.now() - 35 * 60 * 1000) } }
    );
    const recoveredRun = await runRetentionCleanup({ trigger: 'scheduled' });
    assert.equal(recoveredRun.skipped, false);

    // f. No-op scheduled cleanup (0 soft, 0 hard) must NOT create new AuditLog bloat
    const beforeNoopLogs = await AuditLog.countDocuments({ action: 'system.cleanup_executed' });
    const noopRun = await runRetentionCleanup({ trigger: 'scheduled' });
    assert.equal(noopRun.totalSoftDeletedRun, 0);
    assert.equal(noopRun.totalHardDeletedRun, 0);
    const afterNoopLogs = await AuditLog.countDocuments({ action: 'system.cleanup_executed' });
    assert.equal(afterNoopLogs, beforeNoopLogs, 'No-op scheduled cleanup must not insert bloat audit records');

    // g. Scheduler 60s drift lookahead tolerance triggers when within 60s of nextScheduledCleanupAt
    await SystemSetting.updateOne(
      { key: 'system' },
      { $set: { nextScheduledCleanupAt: new Date(Date.now() + 20 * 1000) } }
    );
    const driftRes = await checkAndRunScheduledCleanup(new Date());
    assert.equal(driftRes.skipped, false);

    // h. Verify zero TTL (expireAfterSeconds) indexes exist on managed collections
    for (const Model of [AuditLog, SystemError, Task, Notification]) {
      const idxs = await Model.collection.indexes();
      assert.ok(!idxs.some((ix) => ix.expireAfterSeconds !== undefined), `${Model.modelName} must not have TTL indexes`);
    }
  });
});
