import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import * as templates from '../services/emailTemplates.js';
import { sanitizePayload, detectSeverity, detectModule, computeErrorFingerprint } from '../services/systemErrorService.js';

let MongoMemoryReplSet = null;
try {
  ({ MongoMemoryReplSet } = await import('mongodb-memory-server'));
} catch {
  // handled in DB tests
}

// ------------------------------------------------------------------------------------------------ 1. UNIT TESTS: UTILITIES & SANITIZATION
test('System Error Service Unit Tests', async (t) => {
  await t.test('Sanitizer redacts passwords, tokens, OTPs, and secrets', () => {
    const raw = {
      email: 'admin@hospital.com',
      password: 'SuperSecretPassword123',
      currentPassword: 'OldPassword456',
      newPassword: 'NewPassword789',
      otp: '654321',
      token: 'jwt.token.string',
      nested: {
        code: '123456',
        patientName: 'John Doe',
        secret: 'very-secret-value',
      },
    };

    const clean = sanitizePayload(raw);
    assert.equal(clean.email, 'admin@hospital.com');
    assert.equal(clean.password, '[REDACTED]');
    assert.equal(clean.currentPassword, '[REDACTED]');
    assert.equal(clean.newPassword, '[REDACTED]');
    assert.equal(clean.otp, '[REDACTED]');
    assert.equal(clean.token, '[REDACTED]');
    assert.equal(clean.nested.code, '[REDACTED]');
    assert.equal(clean.nested.secret, '[REDACTED]');
    assert.equal(clean.nested.patientName, 'John Doe');
  });

  await t.test('Severity detector classifies 500, 503, database errors, and 4xx properly', () => {
    assert.equal(detectSeverity(500, new Error('Something failed')), 'high');
    assert.equal(detectSeverity(503, new Error('Service Unavailable')), 'critical');
    assert.equal(detectSeverity(500, { name: 'MongoServerError', message: 'Connection lost' }), 'critical');
    assert.equal(detectSeverity(400, new Error('Validation failed')), 'medium');
    assert.equal(detectSeverity(401, new Error('Unauthorized')), 'medium');
    assert.equal(detectSeverity(404, new Error('Not found')), 'low');
  });

  await t.test('Module detector correctly identifies modules from endpoint paths', () => {
    assert.equal(detectModule('/api/auth/login'), 'Authentication');
    assert.equal(detectModule('/api/medicines/60d0fe4f5311236168a109ca'), 'Inventory');
    assert.equal(detectModule('/api/billing'), 'Billing & Sales');
    assert.equal(detectModule('/api/blood/units'), 'Blood Bank');
    assert.equal(detectModule('/api/exchange/listings'), 'Emergency Resource Exchange');
    assert.equal(detectModule('/api/system-errors/client'), 'Frontend UI');
    assert.equal(detectModule('/api/unknown-endpoint'), 'System Core');
  });

  await t.test('Fingerprint generates identical hash for equivalent errors', () => {
    const fp1 = computeErrorFingerprint({
      method: 'POST',
      endpoint: '/api/medicines/60d0fe4f5311236168a109ca',
      errorType: 'ValidationError',
      message: 'Name is required',
      stackTrace: 'Error\n    at func (/app/server.js:42:15)',
    });

    const fp2 = computeErrorFingerprint({
      method: 'POST',
      endpoint: '/api/medicines/60d0fe4f5311236168a109cb', // different ID
      errorType: 'ValidationError',
      message: 'Name is required',
      stackTrace: 'Error\n    at func (/app/server.js:42:15)',
    });

    assert.equal(fp1, fp2, 'Fingerprint should normalize ObjectId parameter paths');
  });

  await t.test('Password Change OTP email template formats cleanly', () => {
    const tpl = templates.passwordChangeOtpEmail({
      recipientName: 'Dr. Jane Watson',
      otpCode: '729143',
      hospitalName: 'St. Jude Hospital',
      expiryMinutes: 5,
    });

    assert.ok(tpl.subject.includes('729143'));
    assert.ok(tpl.html.includes('729143'));
    assert.ok(tpl.html.includes('St. Jude Hospital'));
    assert.ok(tpl.html.includes('5 minutes'));
    assert.ok(tpl.text.includes('729143'));
  });
});

// ------------------------------------------------------------------------------------------------ 2. INTEGRATION TESTS (IN-MEMORY MONGO)
test('System Health & Security Integration Tests', { skip: !MongoMemoryReplSet }, async (t) => {
  const { default: mongoose } = await import('mongoose');
  const { default: express } = await import('express');
  const { default: routes } = await import('../routes/index.js');
  const { errorHandler } = await import('../middleware/error.js');
  const { requestTrace } = await import('../middleware/requestTrace.js');
  const { protect } = await import('../middleware/auth.js');
  const User = (await import('../models/User.js')).default;
  const Hospital = (await import('../models/Hospital.js')).default;
  const SystemError = (await import('../models/SystemError.js')).default;

  process.env.JWT_SECRET = 'test-secret-key-system-errors-12345';
  process.env.NODE_ENV = 'test';

  const repl = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  await mongoose.connect(repl.getUri());

  const app = express();
  app.use(express.json());
  app.use(requestTrace);

  // Add a deliberate error endpoint for testing protected by auth
  app.get('/api/test-trigger-500', protect, (req, res, next) => {
    const err = new Error('Deliberate test database crash');
    err.name = 'MongoServerError';
    err.statusCode = 500;
    next(err);
  });

  app.use('/api', routes);
  app.use(errorHandler);

  const server = app.listen(0);
  const base = `http://127.0.0.1:${server.address().port}/api`;

  t.after(async () => {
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
    try {
      json = JSON.parse(text);
    } catch {
      json = { raw: text };
    }
    return { status: res.status, body: json };
  };

  // Seed test hospitals and users
  const hospitalA = await Hospital.create({
    name: 'Apollo City Hospital',
    code: 'APH-01',
    status: 'approved',
    hasBloodBank: true,
    city: 'Rajkot',
    state: 'Gujarat',
    phone: '9876543210',
    type: 'Private',
  });

  const hospitalB = await Hospital.create({
    name: 'City Care Hospital',
    code: 'CCH-02',
    status: 'approved',
    hasBloodBank: false,
    city: 'Ahmedabad',
    state: 'Gujarat',
  });

  const superAdminUser = await User.create({
    name: 'Super Administrator',
    email: 'superadmin@system.test',
    password: 'Password@123',
    role: 'super_admin',
  });

  const hospAdminUser = await User.create({
    name: 'Dr. Hospital Admin',
    email: 'admin@hospitalA.test',
    password: 'Password@123',
    role: 'hospital_admin',
    hospital: hospitalA._id,
  });

  const sign = (id) => jwt.sign({ id }, process.env.JWT_SECRET, { expiresIn: '1h' });
  const superToken = sign(superAdminUser._id);
  const hospToken = sign(hospAdminUser._id);

  // ----------------------------------------------------------------------------------------------
  // Test Suite A: System Health & Error Logs
  // ----------------------------------------------------------------------------------------------
  await t.test('Backend error triggers automatic SystemError logging with request trace', async () => {
    const triggerRes = await apiCall('GET', '/test-trigger-500', null, hospToken);
    assert.equal(triggerRes.status, 500);

    // Wait a brief moment for async logSystemError to finish
    await new Promise((r) => setTimeout(r, 100));

    const err = await SystemError.findOne({ errorType: 'MongoServerError' });
    assert.ok(err, 'SystemError record was not created');
    assert.equal(err.statusCode, 500);
    assert.equal(err.severity, 'critical');
    assert.equal(err.status, 'unresolved');
    assert.ok(err.incidentId.startsWith('ERR-'));
    assert.equal(err.hospital.toString(), hospitalA._id.toString());
    assert.equal(err.userRole, 'hospital_admin');
  });

  await t.test('Repeated occurrence of identical error increments occurrenceCount without creating duplicates', async () => {
    const beforeCount = await SystemError.countDocuments({ errorType: 'MongoServerError' });
    assert.equal(beforeCount, 1);

    // Call same error endpoint again
    await apiCall('GET', '/test-trigger-500', null, hospToken);
    await new Promise((r) => setTimeout(r, 100));

    const afterCount = await SystemError.countDocuments({ errorType: 'MongoServerError' });
    assert.equal(afterCount, 1, 'Error should have been grouped, not duplicated');

    const updated = await SystemError.findOne({ errorType: 'MongoServerError' });
    assert.equal(updated.occurrenceCount, 2, 'occurrenceCount should be incremented to 2');
  });

  await t.test('Client Error Reporting endpoint logs frontend render errors', async () => {
    const clientErrRes = await apiCall('POST', '/system-errors/client', {
      message: 'Cannot read property of undefined (reading "name")',
      stack: 'TypeError: Cannot read property\n    at Component (bundle.js:10:20)',
      componentStack: 'in Dashboard\n    in ErrorBoundary',
      url: 'http://localhost:5173/dashboard',
    });

    assert.equal(clientErrRes.status, 201);
    assert.ok(clientErrRes.body.data.incidentId);

    const recorded = await SystemError.findOne({ incidentId: clientErrRes.body.data.incidentId });
    assert.ok(recorded);
    assert.equal(recorded.module, 'Frontend UI');
    assert.equal(recorded.method, 'CLIENT');
    assert.equal(recorded.severity, 'high');
  });

  await t.test('Super Admin can list system errors and view stats; ordinary users are forbidden', async () => {
    // 1. Hospital Admin attempt -> 403 Forbidden
    const forbiddenRes = await apiCall('GET', '/system-errors', null, hospToken);
    assert.equal(forbiddenRes.status, 403, 'Hospital Admin should be forbidden from system errors');

    // 2. Super Admin attempt -> 200 OK
    const okRes = await apiCall('GET', '/system-errors', null, superToken);
    assert.equal(okRes.status, 200);
    assert.ok(okRes.body.data.incidents.length >= 2);
    assert.ok(okRes.body.data.stats.total >= 2);
    assert.ok(okRes.body.data.stats.critical >= 1);
  });

  await t.test('Super Admin can update incident status with protected audit history', async () => {
    const incident = await SystemError.findOne({ errorType: 'MongoServerError' });
    assert.ok(incident);

    // 1. Critical incident cannot be resolved without a meaningful resolution note
    const emptyNoteRes = await apiCall('PATCH', `/system-errors/${incident._id}/status`, {
      status: 'resolved',
      note: '   ',
    }, superToken);
    assert.equal(emptyNoteRes.status, 400);
    assert.ok(emptyNoteRes.body.message.includes('meaningful resolution note'));

    // 2. Valid resolution update
    const resolveRes = await apiCall('PATCH', `/system-errors/${incident._id}/status`, {
      status: 'resolved',
      note: 'Patched connection pool timeout and restarted database proxy replica set.',
    }, superToken);

    assert.equal(resolveRes.status, 200);
    assert.equal(resolveRes.body.data.status, 'resolved');

    // 3. Verify audit history endpoint
    const historyRes = await apiCall('GET', `/system-errors/${incident._id}/history`, null, superToken);
    assert.equal(historyRes.status, 200);
    assert.ok(historyRes.body.data.history.length >= 2);
    assert.equal(historyRes.body.data.history[0].newStatus, 'resolved');
    assert.ok(historyRes.body.data.history[0].note.includes('Patched connection pool'));
  });

  await t.test('Bulk error status updates & soft-delete enforce Super Admin RBAC, mixed statuses, business rules, and protected records', async () => {
    const errA = await SystemError.create({
      incidentId: 'ERR-BULK-001',
      fingerprint: 'fp-bulk-1',
      message: 'Unresolved medium error for bulk ops',
      severity: 'medium',
      status: 'unresolved',
    });
    const errB = await SystemError.create({
      incidentId: 'ERR-BULK-002',
      fingerprint: 'fp-bulk-2',
      message: 'Critical error requiring valid note when resolved',
      severity: 'critical',
      status: 'unresolved',
    });
    const errC = await SystemError.create({
      incidentId: 'ERR-BULK-003',
      fingerprint: 'fp-bulk-3',
      message: 'Protected compliance incident that cannot be deleted',
      severity: 'high',
      status: 'resolved',
      resolvedAt: new Date(Date.now() - 3600 * 1000),
      isProtected: true,
      protectionReason: 'Compliance retention hold',
    });
    const errD = await SystemError.create({
      incidentId: 'ERR-BULK-004',
      fingerprint: 'fp-bulk-4',
      message: 'Already deleted incident',
      severity: 'low',
      status: 'resolved',
      isDeleted: true,
      deletedAt: new Date(),
    });

    // 1. Unauthorized & validation checks
    assert.equal((await apiCall('PATCH', '/system-errors/bulk-status', { ids: [errA._id], status: 'investigating' })).status, 401);
    assert.equal((await apiCall('PATCH', '/system-errors/bulk-status', { ids: [errA._id], status: 'investigating' }, hospToken)).status, 403);
    assert.equal((await apiCall('POST', '/system-errors/bulk-delete', { ids: [errA._id] }, hospToken)).status, 403);
    assert.equal((await apiCall('DELETE', `/system-errors/${errA._id}`, null, hospToken)).status, 403);
    assert.equal((await apiCall('PATCH', '/system-errors/bulk-status', { ids: [], status: 'resolved' }, superToken)).status, 400);
    assert.equal((await apiCall('PATCH', '/system-errors/bulk-status', { ids: [errA._id], status: 'bogus' }, superToken)).status, 400);

    // 2. Bulk Resolve without meaningful note: resolves medium errA, skips critical errB (business rule enforced!) & invalid/deleted IDs
    const partialResolve = await apiCall('PATCH', '/system-errors/bulk-status', {
      ids: [String(errA._id), String(errB._id), 'invalid-id-999', String(errD._id)],
      status: 'resolved',
      note: 'ok',
    }, superToken);
    assert.equal(partialResolve.status, 200);
    assert.equal(partialResolve.body.data.updatedCount, 1);
    assert.equal(partialResolve.body.data.skippedCount, 3);
    assert.equal((await SystemError.findById(errA._id)).status, 'resolved');
    assert.equal((await SystemError.findById(errB._id)).status, 'unresolved');

    // 3. Bulk Resolve mixed statuses (errA already resolved -> skipped, errB resolved with valid >=5 char note)
    const resolveCritical = await apiCall('PATCH', '/system-errors/bulk-status', {
      ids: [String(errA._id), String(errB._id)],
      status: 'resolved',
      note: 'Patched root cause in bulk triage',
    }, superToken);
    assert.equal(resolveCritical.status, 200);
    assert.equal(resolveCritical.body.data.updatedCount, 1);
    assert.equal(resolveCritical.body.data.skippedCount, 1);
    assert.equal((await SystemError.findById(errB._id)).status, 'resolved');

    // 4. Bulk Investigating reopens resolved errA (clears resolvedAt)
    const invRes = await apiCall('PATCH', '/system-errors/bulk-status', {
      ids: [String(errA._id)],
      status: 'investigating',
    }, superToken);
    assert.equal(invRes.status, 200);
    assert.equal(invRes.body.data.updatedCount, 1);
    const errAAfterInv = await SystemError.findById(errA._id);
    assert.equal(errAAfterInv.status, 'investigating');
    assert.equal(errAAfterInv.resolvedAt, undefined);

    // 5. Bulk Ignore works for selected active records
    const ignRes = await apiCall('PATCH', '/system-errors/bulk-status', {
      ids: [String(errB._id)],
      status: 'ignored',
      note: 'Transient noise ignored',
    }, superToken);
    assert.equal(ignRes.status, 200);
    assert.equal(ignRes.body.data.updatedCount, 1);
    assert.equal((await SystemError.findById(errB._id)).status, 'ignored');

    // 6. Single soft delete rejects protected record (403)
    const singleProtDel = await apiCall('DELETE', `/system-errors/${errC._id}`, null, superToken);
    assert.equal(singleProtDel.status, 403);

    // 7. Bulk Soft Delete deletes errA & errB (soft-delete only!), skips protected errC & already-deleted errD
    const bulkDel = await apiCall('POST', '/system-errors/bulk-delete', {
      ids: [String(errA._id), String(errB._id), String(errC._id), String(errD._id), 'bad-id'],
      reason: 'Cleaned up triaged errors',
    }, superToken);
    assert.equal(bulkDel.status, 200);
    assert.equal(bulkDel.body.data.deletedCount, 2);
    assert.equal(bulkDel.body.data.skippedCount, 3);

    // Verify errA & errB remain in MongoDB as soft-deleted and are hidden from normal GET
    assert.equal(await SystemError.findById(errA._id), null);
    const errASoft = await SystemError.findById(errA._id).setOptions({ includeDeleted: true });
    assert.ok(errASoft);
    assert.equal(errASoft.isDeleted, true);
    assert.equal(errASoft.deletionReason, 'Cleaned up triaged errors');

    // Verify protected errC remains completely active and untouched
    const errCActive = await SystemError.findById(errC._id);
    assert.ok(errCActive);
    assert.equal(errCActive.isDeleted, false);
  });

  // ----------------------------------------------------------------------------------------------
  // Test Suite B: OTP-Verified Password Change
  // ----------------------------------------------------------------------------------------------
  let changeTicket = null;

  await t.test('Requesting password change OTP dispatches verification code and enforces cooldown', async () => {
    // 1. Request OTP
    const reqRes = await apiCall('POST', '/auth/password-change/request-otp', null, hospToken);
    assert.equal(reqRes.status, 200);
    assert.equal(reqRes.body.data.expiresIn, 300);
    assert.ok(reqRes.body.data.maskedEmail.includes('***'));

    // Check user record: OTP codeHash is populated
    const userInDb = await User.findById(hospAdminUser._id).select('+passwordChangeOtp.codeHash +passwordChangeOtp.lastSentAt');
    assert.ok(userInDb.passwordChangeOtp.codeHash);

    // 2. Immediate second request should be blocked by 60s cooldown
    const cooldownRes = await apiCall('POST', '/auth/password-change/request-otp', null, hospToken);
    assert.equal(cooldownRes.status, 429);
    assert.ok(cooldownRes.body.message.includes('Please wait'));
  });

  await t.test('Verifying password change OTP fails with incorrect code and decrements attempts', async () => {
    const wrongRes = await apiCall('POST', '/auth/password-change/verify-otp', {
      otp: '000000',
    }, hospToken);

    assert.equal(wrongRes.status, 400);
    assert.ok(wrongRes.body.message.includes('Incorrect verification code'));

    const userInDb = await User.findById(hospAdminUser._id).select('+passwordChangeOtp.attempts');
    assert.equal(userInDb.passwordChangeOtp.attempts, 1);
  });

  await t.test('Verifying password change OTP with correct code issues single-use changeTicket', async () => {
    // Generate fresh known OTP for test
    const rawOtp = '654321';
    const codeHash = crypto.createHash('sha256').update(rawOtp).digest('hex');

    await User.updateOne(
      { _id: hospAdminUser._id },
      {
        'passwordChangeOtp.codeHash': codeHash,
        'passwordChangeOtp.expiresAt': new Date(Date.now() + 5 * 60 * 1000),
        'passwordChangeOtp.attempts': 0,
      }
    );

    const verifyRes = await apiCall('POST', '/auth/password-change/verify-otp', {
      otp: rawOtp,
    }, hospToken);

    assert.equal(verifyRes.status, 200);
    assert.equal(verifyRes.body.data.verified, true);
    assert.ok(verifyRes.body.data.changeTicket);
    changeTicket = verifyRes.body.data.changeTicket;

    // Verify OTP was cleared and ticket hash stored
    const userInDb = await User.findById(hospAdminUser._id).select('+passwordChangeOtp.codeHash +passwordChangeToken.tokenHash');
    assert.equal(userInDb.passwordChangeOtp?.codeHash, undefined);
    assert.ok(userInDb.passwordChangeToken?.tokenHash);
  });

  await t.test('Changing password without valid changeTicket fails', async () => {
    const failRes = await apiCall('PUT', '/auth/password-change', {
      changeTicket: 'fake-invalid-token-12345',
      newPassword: 'BrandNewPassword@2026',
    }, hospToken);

    assert.equal(failRes.status, 400);
  });

  await t.test('Changing password with valid changeTicket updates password and invalidates ticket', async () => {
    const changeRes = await apiCall('PUT', '/auth/password-change', {
      changeTicket,
      newPassword: 'BrandNewPassword@2026',
    }, hospToken);

    assert.equal(changeRes.status, 200);
    assert.ok(changeRes.body.message.includes('Password updated successfully'));

    // 1. Login with old password must fail
    const oldLogin = await apiCall('POST', '/auth/login', {
      email: hospAdminUser.email,
      password: 'Password@123',
    });
    assert.equal(oldLogin.status, 401);

    // 2. Login with new password must succeed (reaches OTP stage)
    const newLogin = await apiCall('POST', '/auth/login', {
      email: hospAdminUser.email,
      password: 'BrandNewPassword@2026',
    });
    assert.equal(newLogin.status, 200);
    assert.equal(newLogin.body.data.otpRequired, true);

    // 3. Replay attack with same changeTicket must fail
    const replayRes = await apiCall('PUT', '/auth/password-change', {
      changeTicket,
      newPassword: 'AnotherPassword@2026',
    }, hospToken);
    assert.equal(replayRes.status, 400);
  });

  // ----------------------------------------------------------------------------------------------
  // Test Suite C: Hospital Identity & Tenant Scoping
  // ----------------------------------------------------------------------------------------------
  await t.test('Auth profile and dashboard return complete hospital identity', async () => {
    const meRes = await apiCall('GET', '/auth/me', null, hospToken);
    assert.equal(meRes.status, 200);
    const hosp = meRes.body.data.hospital;
    assert.ok(hosp);
    assert.equal(hosp.name, 'Apollo City Hospital');
    assert.equal(hosp.code, 'APH-01');
    assert.equal(hosp.status, 'approved');
    assert.equal(hosp.city, 'Rajkot');
    assert.equal(hosp.hasBloodBank, true);

    const dashRes = await apiCall('GET', '/dashboard', null, hospToken);
    assert.equal(dashRes.status, 200);
    assert.equal(dashRes.body.data.hospital?.name, 'Apollo City Hospital');
  });
});
