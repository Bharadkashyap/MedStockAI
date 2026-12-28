import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import * as templates from '../services/emailTemplates.js';
import { generateInventoryPdf } from '../services/pdfReportService.js';
import { sendMail, sendOtpEmail, sendPasswordResetEmail, sendSecurityAlertEmail } from '../services/emailService.js';

let MongoMemoryReplSet = null;
try {
  ({ MongoMemoryReplSet } = await import('mongodb-memory-server'));
} catch {
  // handled in DB tests
}

// ------------------------------------------------------------------------------------------------ 1. TEMPLATE UNIT TESTS
test('Email Templates Unit Tests', async (t) => {
  await t.test('OTP email template generates valid subject, HTML, and text', () => {
    const tpl = templates.otpEmail({
      recipientName: 'Dr. Sarah Connor',
      otpCode: '849201',
      hospitalName: 'Metro General Hospital',
      expiryMinutes: 5,
    });

    assert.ok(tpl.subject.includes('849201'));
    assert.ok(tpl.html.includes('849201'));
    assert.ok(tpl.html.includes('Metro General Hospital'));
    assert.ok(tpl.html.includes('5 minutes'));
    assert.ok(tpl.text.includes('849201'));
    assert.ok(tpl.text.includes('Metro General Hospital'));
    // Security check: no advertising or marketing terms
    assert.ok(!tpl.html.toLowerCase().includes('unsubscribe'));
    assert.ok(!tpl.html.toLowerCase().includes('discount'));
  });

  await t.test('Password reset email template contains reset URL and expiry', () => {
    const tpl = templates.passwordResetEmail({
      recipientName: 'Alex Pharmacist',
      resetUrl: 'http://localhost:5173/reset-password?token=abc123xyz',
      hospitalName: 'Apollo City Hospital',
      expiryMinutes: 15,
    });

    assert.ok(tpl.subject.includes('Password Reset'));
    assert.ok(tpl.html.includes('http://localhost:5173/reset-password?token=abc123xyz'));
    assert.ok(tpl.html.includes('15 minutes'));
    assert.ok(tpl.text.includes('http://localhost:5173/reset-password?token=abc123xyz'));
  });

  await t.test('Security alert email template reflects event type and IP', () => {
    const tpl = templates.securityAlertEmail({
      recipientName: 'Admin Officer',
      hospitalName: 'City Center Clinic',
      alertType: 'password_changed',
      details: 'Password was updated from account security settings.',
      timestamp: new Date('2026-10-29T12:00:00Z'),
      ipAddress: '192.168.1.50',
    });

    assert.ok(tpl.subject.includes('Security Notice'));
    assert.ok(tpl.html.includes('Account Password Changed'));
    assert.ok(tpl.html.includes('192.168.1.50'));
    assert.ok(tpl.text.includes('192.168.1.50'));
  });

  await t.test('Medicine alert email formats batch table and severity tags', () => {
    const tpl = templates.medicineAlertEmail({
      hospitalName: 'St. Jude Hospital',
      alerts: [
        { medicineName: 'Amoxicillin 500mg', batchNumber: 'AMX-01', details: 'Expiring in 5 days', severity: 'critical', type: 'near_expiry' },
        { medicineName: 'Paracetamol 650mg', batchNumber: 'PCM-99', details: 'Only 10 strips remaining', severity: 'warning', type: 'low_stock' },
      ],
    });

    assert.ok(tpl.subject.includes('2 Medicine Notices'));
    assert.ok(tpl.html.includes('Amoxicillin 500mg'));
    assert.ok(tpl.html.includes('AMX-01'));
    assert.ok(tpl.html.includes('Paracetamol 650mg'));
    assert.ok(tpl.html.includes('CRITICAL'));
  });

  await t.test('Blood bank alert email displays urgent request block when present', () => {
    const tpl = templates.bloodAlertEmail({
      hospitalName: 'Trauma Blood Bank',
      alerts: [{ bloodGroup: 'O-', component: 'Packed Red Cells', message: 'Zero available units in stock', severity: 'critical' }],
      urgentRequest: {
        requestNumber: 'REQ-BLOOD-9001',
        requesterHospitalName: 'Emergency Regional Center',
        bloodGroup: 'AB-',
        component: 'Fresh Frozen Plasma',
        quantity: 4,
        reason: 'Multiple trauma surgery',
        contactName: 'Dr. House',
        contactPhone: '9876543210',
      },
    });

    assert.ok(tpl.subject.includes('URGENT Blood Inventory Alert'));
    assert.ok(tpl.html.includes('REQ-BLOOD-9001'));
    assert.ok(tpl.html.includes('Multiple trauma surgery'));
    assert.ok(tpl.html.includes('Packed Red Cells'));
  });

  await t.test('Exchange request email covers all lifecycle states', () => {
    for (const type of ['new_request', 'approved', 'partially_approved', 'rejected', 'ready_for_transfer', 'dispatched', 'received', 'completed', 'cancelled']) {
      const tpl = templates.exchangeEmail({
        type,
        requestNumber: 'EX-TEST-100',
        kind: 'medicine',
        resourceName: 'Insulin Glargine',
        quantity: 20,
        unit: 'vials',
        urgency: 'urgent',
        hospitalName: 'Hospital Alpha',
        otherHospitalName: 'Hospital Beta',
        actionUser: 'Dr. Smith',
        notes: 'Cold chain verified',
      });

      assert.ok(tpl.subject.includes('EX-TEST-100'));
      assert.ok(tpl.html.includes('Insulin Glargine'));
      assert.ok(tpl.html.includes('20') && tpl.html.includes('vials'));
      assert.ok(tpl.text.includes('20 vials'));
    }
  });

  await t.test('Procurement email creates official supplier purchase order table', () => {
    const tpl = templates.procurementEmail({
      type: 'supplier_po',
      poNumber: 'PO-2026-0042',
      supplierName: 'PharmaDistributors Ltd',
      hospitalName: 'Grace Memorial Hospital',
      items: [
        { name: 'Ceftriaxone 1g', quantity: 100, unitPrice: 45 },
        { name: 'Normal Saline 500ml', quantity: 200, unitPrice: 22 },
      ],
      totalAmount: 8900,
      expectedDate: new Date('2026-11-05'),
      notes: 'Deliver to central loading bay',
    });

    assert.ok(tpl.subject.includes('PURCHASE ORDER [PO-2026-0042]'));
    assert.ok(tpl.html.includes('Ceftriaxone 1g'));
    assert.ok(tpl.html.includes('Normal Saline 500ml'));
    assert.ok(tpl.html.includes('₹8900.00'));
  });

  await t.test('Stock discrepancy email lists variance details and audit totals', () => {
    const tpl = templates.stockDiscrepancyEmail({
      hospitalName: 'Metro Hospital',
      kind: 'medicine',
      countNumber: 'SC-AUDIT-12',
      countedByName: 'Nurse Jackie',
      varianceLines: [
        { medicineName: 'Morphine 10mg', batchNumber: 'MOR-01', systemQty: 50, countedQty: 48, variance: -2 },
      ],
      totals: { systemQty: 50, countedQty: 48, variance: -2 },
    });

    assert.ok(tpl.subject.includes('Physical Stock Discrepancy Detected'));
    assert.ok(tpl.html.includes('Morphine 10mg'));
    assert.ok(tpl.html.includes('MOR-01'));
    assert.ok(tpl.html.includes('-2'));
  });
});

// ------------------------------------------------------------------------------------------------ 2. PDF REPORT GENERATION TESTS
test('PDF Report Generation Tests', async (t) => {
  await t.test('generateInventoryPdf generates a valid non-empty PDF buffer', async () => {
    const buffer = await generateInventoryPdf({
      hospitalName: 'Apollo Speciality Hospital',
      hospitalCode: 'APH-01',
      period: '2026-10-29',
      summary: {
        totalValue: 1250000,
        sellableUnits: 45000,
        totalMedicines: 120,
        lowStockCount: 4,
        expiredCount: 1,
      },
      categories: [
        { category: 'Antibiotics', medicines: 25, units: 12000, value: 350000 },
        { category: 'Analgesics', medicines: 15, units: 8000, value: 120000 },
      ],
      attentionItems: [
        { name: 'Azithromycin 500mg', category: 'Antibiotics', sellable: 5, reorderLevel: 20 },
      ],
      bloodSummary: [
        { group: 'O+', available: 12, quarantined: 2, reserved: 1 },
        { group: 'O-', available: 2, quarantined: 0, reserved: 0 },
      ],
    });

    assert.ok(Buffer.isBuffer(buffer));
    assert.ok(buffer.length > 1000);
    // Standard PDF header signature check
    assert.equal(buffer.subarray(0, 4).toString(), '%PDF');
  });
});

// ------------------------------------------------------------------------------------------------ 3. DATABASE & AUTH OTP FLOW TESTS
test('Authentication & OTP Backend Enforcement Tests', { skip: !MongoMemoryReplSet }, async (t) => {
  const { default: mongoose } = await import('mongoose');
  const { default: express } = await import('express');
  const { default: routes } = await import('../routes/index.js');
  const { errorHandler } = await import('../middleware/error.js');
  const User = (await import('../models/User.js')).default;
  const Hospital = (await import('../models/Hospital.js')).default;
  const EmailLog = (await import('../models/EmailLog.js')).default;

  process.env.JWT_SECRET = 'test-secret-key-12345';
  process.env.NODE_ENV = 'test';

  const repl = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  await mongoose.connect(repl.getUri());

  const app = express();
  app.use(express.json());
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
    return { status: res.status, body: await res.json() };
  };

  // Create test hospital and users for all 4 roles
  const hospital = await Hospital.create({
    name: 'Apollo Hospital',
    code: 'APH-TEST',
    status: 'approved',
    hasBloodBank: true,
  });

  const testUsers = {
    super_admin: await User.create({ name: 'Super Admin', email: 'sa@test.com', password: 'Password@123', role: 'super_admin' }),
    hospital_admin: await User.create({ name: 'Hosp Admin', email: 'ha@test.com', password: 'Password@123', role: 'hospital_admin', hospital: hospital._id }),
    pharmacist: await User.create({ name: 'Pharmacist User', email: 'ph@test.com', password: 'Password@123', role: 'pharmacist', hospital: hospital._id }),
    blood_bank: await User.create({ name: 'Blood Officer', email: 'bb@test.com', password: 'Password@123', role: 'blood_bank_staff', hospital: hospital._id }),
  };

  await t.test('Super Admin logs in directly without OTP requirement', async () => {
    const res = await apiCall('POST', '/auth/login', {
      email: testUsers.super_admin.email,
      password: 'Password@123',
    });

    assert.equal(res.status, 200);
    assert.equal(res.body.data.otpRequired, false);
    assert.ok(res.body.data.token, 'Super Admin should receive session token directly');
    assert.equal(res.body.data.tempToken, undefined);
    assert.equal(res.body.data.user.role, 'super_admin');
  });

  await t.test('Hospital roles (hospital_admin, pharmacist, blood_bank_staff) require mandatory OTP', async () => {
    const hospitalRoles = {
      hospital_admin: testUsers.hospital_admin,
      pharmacist: testUsers.pharmacist,
      blood_bank: testUsers.blood_bank,
    };

    for (const [roleName, user] of Object.entries(hospitalRoles)) {
      const res = await apiCall('POST', '/auth/login', {
        email: user.email,
        password: 'Password@123',
      });

      assert.equal(res.status, 200, `Login failed for role ${roleName}`);
      assert.equal(res.body.data.otpRequired, true);
      assert.ok(res.body.data.tempToken, `tempToken missing for ${roleName}`);
      assert.ok(res.body.data.email.includes('***'), 'Email was not masked');
      // Critical security check: raw OTP is NEVER returned in response
      assert.equal(res.body.data.otp, undefined);
      assert.equal(res.body.data.rawOtp, undefined);

      // Verify email delivery was logged in EmailLog
      const log = await EmailLog.findOne({ recipient: user.email, template: 'otp' });
      assert.ok(log, `No EmailLog found for ${user.email}`);
    }
  });

  await t.test('Temporary token (otp_pending) is rejected on protected endpoints', async () => {
    const loginRes = await apiCall('POST', '/auth/login', {
      email: 'ph@test.com',
      password: 'Password@123',
    });

    const tempToken = loginRes.body.data.tempToken;
    const protectedRes = await apiCall('GET', '/auth/me', null, tempToken);

    assert.equal(protectedRes.status, 401);
    assert.ok(protectedRes.body.message.includes('OTP verification'));
  });

  await t.test('OTP verification fails with incorrect code and decrements attempts', async () => {
    const loginRes = await apiCall('POST', '/auth/login', {
      email: 'ph@test.com',
      password: 'Password@123',
    });

    const tempToken = loginRes.body.data.tempToken;
    const verifyRes = await apiCall('POST', '/auth/verify-otp', {
      tempToken,
      otp: '000000',
    });

    assert.equal(verifyRes.status, 400);
    assert.ok(verifyRes.body.message.includes('Incorrect verification code'));

    const userInDb = await User.findOne({ email: 'ph@test.com' }).select('+loginOtp.attempts');
    assert.equal(userInDb.loginOtp.attempts, 1);
  });

  await t.test('OTP verification succeeds with valid code and returns full session JWT', async () => {
    // Stage 1: login
    const loginRes = await apiCall('POST', '/auth/login', {
      email: 'ha@test.com',
      password: 'Password@123',
    });
    const tempToken = loginRes.body.data.tempToken;

    // Simulate known OTP by hashing a specific test code
    const testCode = '654321';
    const testHash = crypto.createHash('sha256').update(testCode).digest('hex');
    await User.updateOne(
      { email: 'ha@test.com' },
      { 'loginOtp.codeHash': testHash, 'loginOtp.expiresAt': new Date(Date.now() + 5 * 60 * 1000) }
    );

    // Stage 2: verify
    const verifyRes = await apiCall('POST', '/auth/verify-otp', {
      tempToken,
      otp: testCode,
    });

    assert.equal(verifyRes.status, 200);
    assert.ok(verifyRes.body.data.token, 'Session JWT was not returned');
    assert.equal(verifyRes.body.data.user.email, 'ha@test.com');

    // Verify OTP was single-use and cleared from DB
    const userAfter = await User.findOne({ email: 'ha@test.com' }).select('+loginOtp.codeHash');
    assert.equal(userAfter.loginOtp?.codeHash, undefined);

    // Verify authenticated session token works on protected endpoints
    const meRes = await apiCall('GET', '/auth/me', null, verifyRes.body.data.token);
    assert.equal(meRes.status, 200);
    assert.equal(meRes.body.data.name, 'Hosp Admin');
  });

  await t.test('Resend OTP enforces 60-second cooldown', async () => {
    const loginRes = await apiCall('POST', '/auth/login', {
      email: 'ph@test.com',
      password: 'Password@123',
    });
    const tempToken = loginRes.body.data.tempToken;

    // Immediate resend should be throttled
    const resendRes = await apiCall('POST', '/auth/resend-otp', { tempToken });
    assert.equal(resendRes.status, 429);
    assert.ok(resendRes.body.message.includes('Please wait'));
  });

  await t.test('Password reset flow: token generation, hashing, and password update', async () => {
    // 1. Forgot password request
    const forgotRes = await apiCall('POST', '/auth/forgot-password', {
      email: 'ph@test.com',
    });
    assert.equal(forgotRes.status, 200);

    const userWithToken = await User.findOne({ email: 'ph@test.com' })
      .select('+resetPasswordToken +resetPasswordExpires');
    assert.ok(userWithToken.resetPasswordToken);
    assert.ok(userWithToken.resetPasswordExpires > new Date());

    // Create a known reset token to test the reset endpoint
    const rawResetToken = crypto.randomBytes(32).toString('hex');
    const tokenHash = crypto.createHash('sha256').update(rawResetToken).digest('hex');
    userWithToken.resetPasswordToken = tokenHash;
    userWithToken.resetPasswordExpires = new Date(Date.now() + 15 * 60 * 1000);
    await userWithToken.save();

    // 2. Reset password submit
    const resetRes = await apiCall('POST', '/auth/reset-password', {
      token: rawResetToken,
      newPassword: 'BrandNewPassword@999',
    });
    assert.equal(resetRes.status, 200);

    // 3. Verify user can now log in with new password
    const loginNewRes = await apiCall('POST', '/auth/login', {
      email: 'ph@test.com',
      password: 'BrandNewPassword@999',
    });
    assert.equal(loginNewRes.status, 200);
    assert.equal(loginNewRes.body.data.otpRequired, true);

    // 4. Reset token was invalidated
    const clearedUser = await User.findOne({ email: 'ph@test.com' })
      .select('+resetPasswordToken');
    assert.equal(clearedUser.resetPasswordToken, undefined);
  });
});
