import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';

let MongoMemoryReplSet = null;
try {
  ({ MongoMemoryReplSet } = await import('mongodb-memory-server'));
} catch {
  // handled
}

test('Sterling Hospital Demo & Form Validation Tests', { skip: !MongoMemoryReplSet }, async (t) => {
  const { default: mongoose } = await import('mongoose');
  const { default: express } = await import('express');
  const { default: routes } = await import('../routes/index.js');
  const { errorHandler } = await import('../middleware/error.js');
  const { requestTrace } = await import('../middleware/requestTrace.js');
  const User = (await import('../models/User.js')).default;
  const Hospital = (await import('../models/Hospital.js')).default;
  const Medicine = (await import('../models/Medicine.js')).default;
  const Category = (await import('../models/Category.js')).default;
  const Batch = (await import('../models/Batch.js')).default;
  const BloodUnit = (await import('../models/BloodUnit.js')).default;
  const Notification = (await import('../models/Notification.js')).default;
  const { default: jwt } = await import('jsonwebtoken');
  const { ROLES } = await import('../config/roles.js');

  process.env.JWT_SECRET = 'test-secret-key-sterling-12345';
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
      // ignore
    }
    return { status: res.status, ok: res.ok, body: json };
  };

  // Seed Sterling Hospital directly into the test database
  const sterlingHospital = await Hospital.create({
    name: 'Sterling Hospital',
    code: 'STH-RJK',
    city: 'Rajkot',
    state: 'Gujarat',
    address: '150 Feet Ring Road, Rajkot',
    phone: '0281-2555555',
    type: 'Private',
    status: 'approved',
    hasBloodBank: true,
  });

  const adminUser = await User.create({
    name: 'Dr. Kashyap Bharad',
    email: 'bharadkashyap5@gmail.com',
    password: 'Admin@123',
    role: ROLES.HOSPITAL_ADMIN,
    hospital: sterlingHospital._id,
  });

  const pharmacistUser = await User.create({
    name: 'Dhaval Patel',
    email: 'dp6045463@gmail.com',
    password: 'Admin@123',
    role: ROLES.PHARMACIST,
    hospital: sterlingHospital._id,
  });

  const cat = await Category.create({
    name: 'General',
    description: 'General medicines',
    hospital: sterlingHospital._id,
  });

  const med = await Medicine.create({
    name: 'Paracetamol',
    category: cat._id,
    dosageForm: 'Tablet',
    unit: 'strip',
    mrp: 30,
    hospital: sterlingHospital._id,
  });

  await Batch.create({
    medicine: med._id,
    batchNumber: 'STH-PCM-01',
    expiryDate: new Date(Date.now() + 180 * 86400000),
    manufactureDate: new Date(Date.now() - 30 * 86400000),
    quantity: 100,
    initialQuantity: 100,
    purchasePrice: 20,
    mrp: 30,
    hospital: sterlingHospital._id,
  });

  await BloodUnit.create({
    unitNumber: 'STH-0001',
    bloodGroup: 'O+',
    component: 'Whole Blood',
    volumeMl: 350,
    collectionDate: new Date(),
    expiryDate: new Date(Date.now() + 35 * 86400000),
    status: 'available',
    hospital: sterlingHospital._id,
  });

  await t.test('Sterling Hospital is properly configured with correct metadata', async () => {
    assert.ok(sterlingHospital, 'Sterling Hospital must exist');
    assert.equal(sterlingHospital.status, 'approved');
    assert.equal(sterlingHospital.code, 'STH-RJK');
    assert.equal(sterlingHospital.city, 'Rajkot');
    assert.equal(sterlingHospital.state, 'Gujarat');
    assert.equal(sterlingHospital.hasBloodBank, true);
  });

  await t.test('Sterling Hospital Admin can initiate login and verify OTP with Admin@123', async () => {
    const res = await apiCall('POST', '/auth/login', {
      email: 'bharadkashyap5@gmail.com',
      password: 'Admin@123',
    });

    assert.equal(res.status, 200);
    assert.equal(res.body.success, true);
    assert.equal(res.body.data.otpRequired, true);
    assert.ok(res.body.data.tempToken, 'Must issue tempToken for 2FA');

    // Hash known test code
    const testCode = '123456';
    const testHash = crypto.createHash('sha256').update(testCode).digest('hex');
    await User.updateOne(
      { email: 'bharadkashyap5@gmail.com' },
      { 'loginOtp.codeHash': testHash, 'loginOtp.expiresAt': new Date(Date.now() + 5 * 60 * 1000) }
    );

    const verifyRes = await apiCall('POST', '/auth/verify-otp', {
      tempToken: res.body.data.tempToken,
      otp: testCode,
      email: 'bharadkashyap5@gmail.com',
    });

    assert.equal(verifyRes.status, 200);
    assert.equal(verifyRes.body.success, true);
    assert.ok(verifyRes.body.data.token, 'Must return JWT token');
    assert.equal(verifyRes.body.data.user.email, 'bharadkashyap5@gmail.com');
    assert.equal(verifyRes.body.data.user.role, ROLES.HOSPITAL_ADMIN);
  });

  await t.test('Sterling Pharmacist can initiate login and verify OTP with Admin@123', async () => {
    const res = await apiCall('POST', '/auth/login', {
      email: 'dp6045463@gmail.com',
      password: 'Admin@123',
    });

    assert.equal(res.status, 200);
    assert.equal(res.body.success, true);
    assert.equal(res.body.data.otpRequired, true);
    assert.ok(res.body.data.tempToken, 'Must issue tempToken for 2FA');

    const testCode = '654321';
    const testHash = crypto.createHash('sha256').update(testCode).digest('hex');
    await User.updateOne(
      { email: 'dp6045463@gmail.com' },
      { 'loginOtp.codeHash': testHash, 'loginOtp.expiresAt': new Date(Date.now() + 5 * 60 * 1000) }
    );

    const verifyRes = await apiCall('POST', '/auth/verify-otp', {
      tempToken: res.body.data.tempToken,
      otp: testCode,
      email: 'dp6045463@gmail.com',
    });

    assert.equal(verifyRes.status, 200);
    assert.equal(verifyRes.body.success, true);
    assert.ok(verifyRes.body.data.token);
    assert.equal(verifyRes.body.data.user.email, 'dp6045463@gmail.com');
    assert.equal(verifyRes.body.data.user.role, ROLES.PHARMACIST);
  });

  await t.test('Hospital data isolation: Sterling Hospital inventory belongs to its tenant ID', async () => {
    const medCount = await Medicine.countDocuments({ hospital: sterlingHospital._id });
    const batchCount = await Batch.countDocuments({ hospital: sterlingHospital._id });
    const bloodCount = await BloodUnit.countDocuments({ hospital: sterlingHospital._id });

    assert.equal(medCount, 1);
    assert.equal(batchCount, 1);
    assert.equal(bloodCount, 1);
  });

  await t.test('Backend validation: Hospital registration rejects invalid input', async () => {
    // Missing required fields
    const res1 = await apiCall('POST', '/auth/register-hospital', { hospital: {}, admin: {} });
    assert.equal(res1.status, 400);

    // Invalid email format
    const res2 = await apiCall('POST', '/auth/register-hospital', {
      hospital: { name: 'Test Care' },
      admin: { name: 'John Doe', email: 'not-an-email', password: 'SecretPassword123' },
    });
    assert.equal(res2.status, 400);

    // Short password (<6 chars)
    const res3 = await apiCall('POST', '/auth/register-hospital', {
      hospital: { name: 'Test Care' },
      admin: { name: 'John Doe', email: 'valid@example.com', password: '123' },
    });
    assert.equal(res3.status, 400);
  });

  await t.test('Notification details and High-Priority Alert API endpoints', async () => {
    const pharmaToken = jwt.sign({ id: pharmacistUser._id }, process.env.JWT_SECRET);

    // 1. Create a critical alert and an ordinary info notification
    const critAlert = await Notification.create({
      hospital: sterlingHospital._id,
      type: 'out_of_stock',
      severity: 'critical',
      title: 'Paracetamol Out of Stock',
      message: 'Critical shortage: Paracetamol 500mg tablet count is zero.',
      medicine: med._id,
      audience: [ROLES.PHARMACIST, ROLES.HOSPITAL_ADMIN],
      isRead: false,
    });

    const infoAlert = await Notification.create({
      hospital: sterlingHospital._id,
      type: 'system',
      severity: 'info',
      title: 'Routine System Backup',
      message: 'Scheduled backup finished successfully.',
      audience: [ROLES.PHARMACIST],
      isRead: false,
    });

    // 2. Query high-priority alerts
    const hpRes = await apiCall('GET', '/notifications/high-priority', null, pharmaToken);
    assert.equal(hpRes.status, 200);
    assert.equal(hpRes.body.success, true);
    assert.ok(Array.isArray(hpRes.body.data));

    // Must include the critical alert, but NOT the ordinary info alert
    const hasCrit = hpRes.body.data.some((a) => a._id.toString() === critAlert._id.toString());
    const hasInfo = hpRes.body.data.some((a) => a._id.toString() === infoAlert._id.toString());
    assert.equal(hasCrit, true, 'High priority alerts must include critical alert');
    assert.equal(hasInfo, false, 'High priority alerts must not include ordinary info alert');

    // Medicine and hospital must be populated
    const foundCrit = hpRes.body.data.find((a) => a._id.toString() === critAlert._id.toString());
    assert.ok(foundCrit.medicine, 'Medicine should be populated');
    assert.equal(foundCrit.medicine.name, 'Paracetamol');
    assert.ok(foundCrit.hospital, 'Hospital should be populated');
    assert.equal(foundCrit.hospital.name, 'Sterling Hospital');

    // 3. Query notification details endpoint: GET /notifications/:id
    const detailRes = await apiCall('GET', `/notifications/${critAlert._id}`, null, pharmaToken);
    assert.equal(detailRes.status, 200);
    assert.equal(detailRes.body.success, true);
    assert.equal(detailRes.body.data._id.toString(), critAlert._id.toString());
    assert.equal(detailRes.body.data.title, 'Paracetamol Out of Stock');
    assert.equal(detailRes.body.data.medicine.name, 'Paracetamol');

    // Non-existent ID returns 404
    const nonExistentId = new (await import('mongoose')).default.Types.ObjectId();
    const notFoundRes = await apiCall('GET', `/notifications/${nonExistentId}`, null, pharmaToken);
    assert.equal(notFoundRes.status, 404);

    // 4. Mark as read and verify it disappears from high-priority queue
    const markRes = await apiCall('PATCH', `/notifications/${critAlert._id}/read`, null, pharmaToken);
    assert.equal(markRes.status, 200);

    const hpResAfter = await apiCall('GET', '/notifications/high-priority', null, pharmaToken);
    assert.equal(hpResAfter.status, 200);
    const hasCritAfter = hpResAfter.body.data.some((a) => a._id.toString() === critAlert._id.toString());
    assert.equal(hasCritAfter, false, 'Read alert must no longer appear in high-priority list');
  });
});
