import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { generateSync } from 'otplib';
import {
  encryptTotpSecret,
  decryptTotpSecret,
  generateTotpSetup,
  verifyTotpCode,
  generateBackupCodes,
  verifyAndConsumeBackupCode,
} from '../utils/totp.js';

let MongoMemoryServer = null;
try {
  ({ MongoMemoryServer } = await import('mongodb-memory-server'));
} catch {
  // handled via skip flag
}

// ------------------------------------------------------------------------------------------------ 1. UNIT TESTS
test('TOTP Crypto & Code Helper Unit Tests', async (t) => {
  process.env.JWT_SECRET = process.env.JWT_SECRET || 'medstock-totp-unit-secret-key';

  await t.test('AES-256-GCM encrypts and decrypts TOTP secret and rejects tampering', () => {
    const plain = 'JBSWY3DPEHPK3PXP';
    const enc = encryptTotpSecret(plain);
    assert.ok(enc.startsWith('v1:'));
    assert.ok(!enc.includes(plain));
    assert.equal(decryptTotpSecret(enc), plain);

    const tampered = `${enc.slice(0, -2)}ff`;
    assert.throws(() => decryptTotpSecret(tampered));
  });

  await t.test('generateTotpSetup creates valid QR PNG data URL and verifies RFC 6238 codes', async () => {
    const setup = await generateTotpSetup({ email: 'pharm@medstock.test' });
    assert.ok(setup.secret.length >= 16);
    assert.ok(setup.otpauthUrl.startsWith('otpauth://totp/'));
    assert.ok(setup.qrCodeDataUrl.startsWith('data:image/png;base64,'));

    const nowSec = Math.floor(Date.now() / 1000);
    const validNow = generateSync({ secret: setup.secret, epoch: nowSec });
    const expiredPast = generateSync({ secret: setup.secret, epoch: nowSec - 120 });

    const okRes = verifyTotpCode(setup.secret, validNow, { epoch: nowSec });
    assert.equal(okRes.valid, true);
    assert.equal(typeof okRes.timeStep, 'number');

    const badRes = verifyTotpCode(setup.secret, '000000', { epoch: nowSec });
    const expRes = verifyTotpCode(setup.secret, expiredPast, { epoch: nowSec });
    assert.equal(expRes.valid, false);
    assert.equal(badRes.valid, false);
  });

  await t.test('Backup recovery codes are salted/hashed, normalized, and single-use', () => {
    const fakeId = '65f000000000000000000001';
    const { plainCodes, hashedDocs } = generateBackupCodes(fakeId, 8);
    assert.equal(plainCodes.length, 8);
    assert.equal(hashedDocs.length, 8);
    for (let i = 0; i < 8; i++) {
      assert.match(plainCodes[i], /^[A-Z2-9]{5}-[A-Z2-9]{5}$/);
      assert.notEqual(hashedDocs[i].codeHash, plainCodes[i]);
      assert.equal(hashedDocs[i].used, false);
    }

    const mockUser = { _id: fakeId, twoFactor: { backupCodes: hashedDocs } };
    const firstTry = verifyAndConsumeBackupCode(mockUser, plainCodes[0].toLowerCase().replace('-', ' '));
    assert.equal(firstTry.matched, true);
    assert.equal(firstTry.remaining, 7);

    // Reusing the same code fails
    const replayTry = verifyAndConsumeBackupCode(mockUser, plainCodes[0]);
    assert.equal(replayTry.matched, false);
  });
});

// ------------------------------------------------------------------------------------------------ 2. INTEGRATION TESTS
test('Optional Google Authenticator (TOTP) 2FA Integration Suite', { skip: !MongoMemoryServer }, async (t) => {
  const { default: mongoose } = await import('mongoose');
  const { default: express } = await import('express');
  const { default: routes } = await import('../routes/index.js');
  const { errorHandler } = await import('../middleware/error.js');
  const { requestTrace } = await import('../middleware/requestTrace.js');
  const Hospital = (await import('../models/Hospital.js')).default;
  const User = (await import('../models/User.js')).default;
  const AuditLog = (await import('../models/AuditLog.js')).default;
  const EmailLog = (await import('../models/EmailLog.js')).default;

  process.env.JWT_SECRET = 'medstock-totp-integration-secret-key';
  process.env.NODE_ENV = 'test';

  const mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri());

  const app = express();
  app.use(express.json());
  app.use(requestTrace);
  app.use('/api', routes);
  app.use(errorHandler);

  const server = app.listen(0);
  const base = `http://127.0.0.1:${server.address().port}/api`;

  t.after(async () => {
    server.close();
    await mongoose.disconnect();
    await mongod.stop();
  });

  const api = async (method, path, body, token) => {
    const headers = { 'Content-Type': 'application/json' };
    if (token) headers.Authorization = `Bearer ${token}`;
    const res = await fetch(base + path, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const json = await res.json().catch(() => ({}));
    return { status: res.status, data: json };
  };

  // Seed Super Admin, Hospital A (Admin + Pharmacist), Hospital B (Admin)
  const hospA = await Hospital.create({ name: 'Sterling Care', code: 'STG-1001', status: 'approved', city: 'Rajkot', state: 'Gujarat' });
  const hospB = await Hospital.create({ name: 'Apex Health', code: 'APX-2002', status: 'approved', city: 'Surat', state: 'Gujarat' });

  const superAdmin = await User.create({
    name: 'Platform Super',
    email: 'super@medstock.test',
    password: 'Password@123',
    role: 'super_admin',
  });
  const adminA = await User.create({
    name: 'Sterling Admin',
    email: 'admin.a@medstock.test',
    password: 'Password@123',
    role: 'hospital_admin',
    hospital: hospA._id,
  });
  const pharmA = await User.create({
    name: 'Sterling Pharmacist',
    email: 'pharm.a@medstock.test',
    password: 'Password@123',
    role: 'pharmacist',
    hospital: hospA._id,
  });
  const adminB = await User.create({
    name: 'Apex Admin',
    email: 'admin.b@medstock.test',
    password: 'Password@123',
    role: 'hospital_admin',
    hospital: hospB._id,
  });

  let pharmToken = '';
  let adminAToken = '';
  let adminBToken = '';
  let superToken = '';
  let pharmSecret = '';
  let backupCodes = [];

  await t.test('1. Existing Email OTP & Super Admin login work unchanged when 2FA is disabled', async () => {
    const completeEmailOtpLogin = async (userDoc, password) => {
      const loginRes = await api('POST', '/auth/login', { email: userDoc.email, password });
      assert.equal(loginRes.status, 200);
      assert.equal(loginRes.data.data.otpRequired, true);
      assert.equal(loginRes.data.data.twoFactorRequired, undefined);

      // Confirm pending Email OTP tempToken cannot access protected routes
      const protectedWithOtpTemp = await api('GET', '/auth/me', undefined, loginRes.data.data.tempToken);
      assert.equal(protectedWithOtpTemp.status, 401);

      // Confirm simulated OTP email was logged under template: 'otp'
      const logCount = await EmailLog.countDocuments({ recipient: userDoc.email, template: 'otp' });
      assert.ok(logCount >= 1);

      // Set known test OTP hash in DB (EmailLog intentionally does not store raw OTPs)
      await User.updateOne(
        { _id: userDoc._id },
        { 'loginOtp.codeHash': crypto.createHash('sha256').update('4242').digest('hex') }
      );
      const verifyRes = await api('POST', '/auth/verify-otp', { tempToken: loginRes.data.data.tempToken, otp: '4242' });
      assert.equal(verifyRes.status, 200);
      return verifyRes.data.data;
    };

    // Super Admin direct login (2FA disabled)
    const saLogin = await api('POST', '/auth/login', { email: superAdmin.email, password: 'Password@123' });
    assert.equal(saLogin.status, 200);
    assert.equal(saLogin.data.data.otpRequired, false);
    assert.ok(saLogin.data.data.token);
    superToken = saLogin.data.data.token;

    // Hospital Admin A, Hospital Admin B, Pharmacist A -> Email OTP default flow
    adminAToken = (await completeEmailOtpLogin(adminA, 'Password@123')).token;
    adminBToken = (await completeEmailOtpLogin(adminB, 'Password@123')).token;
    const phSession = await completeEmailOtpLogin(pharmA, 'Password@123');
    assert.equal(phSession.user.twoFactor.enabled, false);
    pharmToken = phSession.token;
  });

  await t.test('2. QR setup stays inactive until valid 6-digit code confirms activation; secrets encrypted in DB', async () => {
    const statusBefore = await api('GET', '/auth/2fa/status', undefined, pharmToken);
    assert.equal(statusBefore.status, 200);
    assert.equal(statusBefore.data.data.enabled, false);

    const setupRes = await api('POST', '/auth/2fa/setup', {}, pharmToken);
    assert.equal(setupRes.status, 200);
    assert.ok(setupRes.data.data.qrCodeDataUrl.startsWith('data:image/png;base64,'));
    assert.ok(setupRes.data.data.manualEntryKey);
    pharmSecret = setupRes.data.data.manualEntryKey;

    // DB stores encrypted pending secret, not plaintext, and enabled remains false
    const dbUserBefore = await User.findById(pharmA._id).select('+twoFactor.pendingSecretEnc +twoFactor.secretEnc');
    assert.equal(dbUserBefore.twoFactor.enabled, false);
    assert.ok(dbUserBefore.twoFactor.pendingSecretEnc.startsWith('v1:'));
    assert.ok(!dbUserBefore.twoFactor.pendingSecretEnc.includes(pharmSecret));

    // Wrong 6-digit code must NOT activate 2FA
    const badEnable = await api('POST', '/auth/2fa/enable', { code: '000000' }, pharmToken);
    assert.equal(badEnable.status, 400);
    const dbStillOff = await User.findById(pharmA._id);
    assert.equal(dbStillOff.twoFactor.enabled, false);

    // Confirm with valid 6-digit code from previous adjacent step (now - 30s, accepted by 30s tolerance)
    // so current & next steps remain available for replay/next-step assertions without waiting
    const nowSec = Math.floor(Date.now() / 1000);
    const activateCode = generateSync({ secret: pharmSecret, epoch: nowSec - 30 });
    const okEnable = await api('POST', '/auth/2fa/enable', { code: activateCode }, pharmToken);
    assert.equal(okEnable.status, 200);
    assert.equal(okEnable.data.data.enabled, true);
    assert.equal(okEnable.data.data.backupCodes.length, 8);
    backupCodes = okEnable.data.data.backupCodes;

    // Secrets & backup code hashes NEVER appear in user/profile/me/audit API responses
    const meRes = await api('GET', '/auth/me', undefined, pharmToken);
    assert.equal(meRes.status, 200);
    assert.equal(meRes.data.data.twoFactor.enabled, true);
    const rawStr = JSON.stringify(meRes.data);
    assert.ok(!rawStr.includes(pharmSecret));
    assert.ok(!rawStr.includes('secretEnc'));
    assert.ok(!rawStr.includes('backupCodes'));

    const haStaffView = await api('GET', `/users/${pharmA._id}`, undefined, adminAToken);
    assert.equal(haStaffView.status, 200);
    assert.ok(!JSON.stringify(haStaffView.data).includes('secretEnc'));
    assert.ok(!JSON.stringify(haStaffView.data).includes('backupCodes'));

    const dbUserAfter = await User.findById(pharmA._id).select('+twoFactor.secretEnc +twoFactor.backupCodes');
    assert.equal(dbUserAfter.twoFactor.enabled, true);
    assert.ok(dbUserAfter.twoFactor.secretEnc.startsWith('v1:'));
    assert.equal(dbUserAfter.twoFactor.backupCodes.length, 8);
    assert.ok(dbUserAfter.twoFactor.backupCodes.every((b) => b.codeHash !== backupCodes[0]));
  });

  await t.test('3. 2FA-enabled login requires TOTP, sends NO email OTP, blocks email OTP bypass & rejects invalid/expired/reused codes', async () => {
    const emailOtpCountBefore = await EmailLog.countDocuments({ recipient: pharmA.email, template: 'otp' });

    const loginRes = await api('POST', '/auth/login', { email: pharmA.email, password: 'Password@123' });
    assert.equal(loginRes.status, 200);
    assert.equal(loginRes.data.data.otpRequired, false);
    assert.equal(loginRes.data.data.twoFactorRequired, true);
    assert.equal(loginRes.data.data.twoFactorMethod, 'totp');
    assert.equal(loginRes.data.data.token, undefined);
    const tempToken = loginRes.data.data.tempToken;
    assert.ok(tempToken);

    // Zero email OTPs were dispatched
    const emailOtpCountAfter = await EmailLog.countDocuments({ recipient: pharmA.email, template: 'otp' });
    assert.equal(emailOtpCountAfter, emailOtpCountBefore);

    // Protected route rejects temporary totp_pending challenge token
    const bypassProtected = await api('GET', '/auth/me', undefined, tempToken);
    assert.equal(bypassProtected.status, 401);

    // Email OTP endpoints MUST NOT bypass or send codes when 2FA is enabled
    const bypassResend = await api('POST', '/auth/resend-otp', { tempToken, email: pharmA.email });
    assert.equal(bypassResend.status, 403);
    const bypassVerifyOtp = await api('POST', '/auth/verify-otp', { tempToken, otp: '1234', email: pharmA.email });
    assert.equal(bypassVerifyOtp.status, 403);
    const bypassVerifyEmailOnly = await api('POST', '/auth/verify-otp', { otp: '1234', email: pharmA.email });
    assert.equal(bypassVerifyEmailOnly.status, 403);

    // Reused code (same timeStep as activation: now - 30s) is rejected!
    const nowSec = Math.floor(Date.now() / 1000);
    const reusedActivateCode = generateSync({ secret: pharmSecret, epoch: nowSec - 30 });
    const replayRes = await api('POST', '/auth/verify-totp', { tempToken, code: reusedActivateCode });
    assert.equal(replayRes.status, 400);
    assert.match(replayRes.data.message, /already been used/i);

    // Expired code (now - 120s) is rejected!
    const expiredCode = generateSync({ secret: pharmSecret, epoch: nowSec - 120 });
    const expRes = await api('POST', '/auth/verify-totp', { tempToken, code: expiredCode });
    assert.equal(expRes.status, 400);

    // Valid code from current timeStep succeeds and issues full JWT
    const validCode = generateSync({ secret: pharmSecret, epoch: nowSec });
    const verifyRes = await api('POST', '/auth/verify-totp', { tempToken, code: validCode });
    assert.equal(verifyRes.status, 200);
    assert.ok(verifyRes.data.data.token);
    pharmToken = verifyRes.data.data.token;

    // Replaying the consumed tempToken again must fail
    const nextCode = generateSync({ secret: pharmSecret, epoch: nowSec + 30 });
    const staleChallenge = await api('POST', '/auth/verify-totp', { tempToken, code: nextCode });
    assert.equal(staleChallenge.status, 401);

    // Verify new JWT accesses /auth/me cleanly
    const meWithNewToken = await api('GET', '/auth/me', undefined, pharmToken);
    assert.equal(meWithNewToken.status, 200);
  });

  await t.test('4. Rate/attempt limits lock temporary challenge after 5 failed TOTP attempts', async () => {
    const loginRes = await api('POST', '/auth/login', { email: pharmA.email, password: 'Password@123' });
    const tempToken = loginRes.data.data.tempToken;

    for (let i = 1; i <= 4; i++) {
      const bad = await api('POST', '/auth/verify-totp', { tempToken, code: '000000' });
      assert.equal(bad.status, 400);
      assert.match(bad.data.message, new RegExp(`${5 - i} attempt`));
    }
    const fifth = await api('POST', '/auth/verify-totp', { tempToken, code: '000000' });
    assert.equal(fifth.status, 429);

    // Even a valid code now fails because challenge was wiped
    const nowSec = Math.floor(Date.now() / 1000);
    const validNext = generateSync({ secret: pharmSecret, epoch: nowSec + 30 });
    const afterLock = await api('POST', '/auth/verify-totp', { tempToken, code: validNext });
    assert.equal(afterLock.status, 401);
  });

  await t.test('5. Backup recovery codes work once for lost-device sign-in, invalidate after use, and can be regenerated', async () => {
    const login1 = await api('POST', '/auth/login', { email: pharmA.email, password: 'Password@123' });
    const recRes = await api('POST', '/auth/verify-totp', {
      tempToken: login1.data.data.tempToken,
      recoveryCode: backupCodes[0],
    });
    assert.equal(recRes.status, 200);
    assert.equal(recRes.data.data.usedRecoveryCode, true);
    assert.equal(recRes.data.data.remainingBackupCodes, 7);
    assert.ok(recRes.data.data.token);
    pharmToken = recRes.data.data.token;

    // Attempting to reuse backupCodes[0] fails
    const login2 = await api('POST', '/auth/login', { email: pharmA.email, password: 'Password@123' });
    const recReplay = await api('POST', '/auth/verify-totp', {
      tempToken: login2.data.data.tempToken,
      recoveryCode: backupCodes[0],
    });
    assert.equal(recReplay.status, 400);

    // Regenerate backup codes using password + next valid TOTP (now + 30s -> timeStep N + 1)
    const nowSec = Math.floor(Date.now() / 1000);
    const regenCode = generateSync({ secret: pharmSecret, epoch: nowSec + 30 });
    const regenRes = await api(
      'POST',
      '/auth/2fa/backup-codes',
      { password: 'Password@123', code: regenCode },
      pharmToken
    );
    assert.equal(regenRes.status, 200);
    assert.equal(regenRes.data.data.backupCodes.length, 8);
    const newBatch = regenRes.data.data.backupCodes;

    // Old unused code (backupCodes[1]) is now invalid; new code (newBatch[0]) works for lost-device disable!
    const oldInvalid = await api(
      'POST',
      '/auth/verify-totp',
      { tempToken: login2.data.data.tempToken, recoveryCode: backupCodes[1] }
    );
    assert.equal(oldInvalid.status, 400);

    backupCodes = newBatch;
  });

  await t.test('6. Disable restores Email OTP; Hospital Admin lost-device reset enforces tenant isolation & AuditLogs stay private', async () => {
    // Forgot-password reset must NOT disable 2FA
    await api('POST', '/auth/forgot-password', { email: pharmA.email });
    const still2fa = await User.findById(pharmA._id);
    assert.equal(still2fa.twoFactor.enabled, true);

    // Disable with wrong password fails
    const badDisablePw = await api(
      'POST',
      '/auth/2fa/disable',
      { password: 'WrongPassword', recoveryCode: backupCodes[0] },
      pharmToken
    );
    assert.equal(badDisablePw.status, 401);

    // Disable via password + unused backup recovery code succeeds and restores Email OTP login
    const okDisable = await api(
      'POST',
      '/auth/2fa/disable',
      { password: 'Password@123', recoveryCode: backupCodes[0] },
      pharmToken
    );
    assert.equal(okDisable.status, 200);
    assert.equal(okDisable.data.data.enabled, false);

    // Email OTP login is restored!
    const loginBackToOtp = await api('POST', '/auth/login', { email: pharmA.email, password: 'Password@123' });
    assert.equal(loginBackToOtp.status, 200);
    assert.equal(loginBackToOtp.data.data.otpRequired, true);
    assert.equal(loginBackToOtp.data.data.twoFactorRequired, undefined);

    // Re-enable 2FA on Pharmacist A and test Hospital Admin lost-device reset + tenant isolation
    const setup2 = await api('POST', '/auth/2fa/setup', {}, pharmToken);
    const code2 = generateSync({ secret: setup2.data.data.manualEntryKey });
    const enable2 = await api('POST', '/auth/2fa/enable', { code: code2 }, pharmToken);
    assert.equal(enable2.status, 200);

    // Hospital B admin CANNOT reset Hospital A pharmacist 2FA
    const crossTenantReset = await api(
      'POST',
      `/users/${pharmA._id}/reset-2fa`,
      { adminPassword: 'Password@123' },
      adminBToken
    );
    assert.equal(crossTenantReset.status, 404);

    // Hospital A admin WITH wrong password rejected
    const wrongAdminPw = await api(
      'POST',
      `/users/${pharmA._id}/reset-2fa`,
      { adminPassword: 'WrongAdminPassword' },
      adminAToken
    );
    assert.equal(wrongAdminPw.status, 401);

    // Hospital A admin WITH valid password resets 2FA cleanly
    const validAdminReset = await api(
      'POST',
      `/users/${pharmA._id}/reset-2fa`,
      { adminPassword: 'Password@123' },
      adminAToken
    );
    assert.equal(validAdminReset.status, 200);
    assert.equal(validAdminReset.data.data.twoFactor.enabled, false);

    // Super Admin optional 2FA check & audit log privacy verification
    const saSetup = await api('POST', '/auth/2fa/setup', {}, superToken);
    const saCode = generateSync({ secret: saSetup.data.data.manualEntryKey });
    const saEnable = await api('POST', '/auth/2fa/enable', { code: saCode }, superToken);
    assert.equal(saEnable.status, 200);

    const saLogin2 = await api('POST', '/auth/login', { email: superAdmin.email, password: 'Password@123' });
    assert.equal(saLogin2.status, 200);
    assert.equal(saLogin2.data.data.twoFactorRequired, true);
    assert.equal(saLogin2.data.data.twoFactorMethod, 'totp');
    assert.equal(saLogin2.data.data.token, undefined);

    // Wait-free backup recovery code completes Super Admin login
    const saVerifyRec = await api('POST', '/auth/verify-totp', {
      tempToken: saLogin2.data.data.tempToken,
      recoveryCode: saEnable.data.data.backupCodes[0],
    });
    assert.equal(saVerifyRec.status, 200);
    assert.ok(saVerifyRec.data.data.token);

    // AuditLog check: Hospital A Admin sees Sterling 2FA logs; Super Admin NEVER sees Sterling employee 2FA logs
    await new Promise((r) => setTimeout(r, 80));
    const haAudits = await api('GET', '/audit?action=auth.2fa', undefined, adminAToken);
    assert.equal(haAudits.status, 200);
    assert.ok(haAudits.data.data.length >= 3);

    const saAudits = await api('GET', '/audit?action=auth.2fa', undefined, saVerifyRec.data.data.token);
    assert.equal(saAudits.status, 200);
    assert.ok(saAudits.data.data.every((row) => !row.hospital && row.role === 'super_admin'));

    // Also confirm register-hospital remains intact
    const regRes = await api('POST', '/auth/register-hospital', {
      hospital: { name: 'New City Clinic', city: 'Rajkot', state: 'Gujarat' },
      admin: { name: 'New Admin', email: 'newadmin@clinic.test', password: 'Password@123' },
    });
    assert.equal(regRes.status, 201);
  });
});
