import test from 'node:test';
import assert from 'node:assert/strict';
import jwt from 'jsonwebtoken';

let MongoMemoryReplSet = null;
try {
  ({ MongoMemoryReplSet } = await import('mongodb-memory-server'));
} catch {
  // handled via skip flag
}

test('Super Admin & Hospital User Privacy Isolation Tests', { skip: !MongoMemoryReplSet }, async (t) => {
  const { default: mongoose } = await import('mongoose');
  const { default: express } = await import('express');
  const { default: routes } = await import('../routes/index.js');
  const { errorHandler } = await import('../middleware/error.js');
  const { requestTrace } = await import('../middleware/requestTrace.js');
  const Hospital = (await import('../models/Hospital.js')).default;
  const User = (await import('../models/User.js')).default;
  const TransferRequest = (await import('../models/TransferRequest.js')).default;
  const AuditLog = (await import('../models/AuditLog.js')).default;

  process.env.JWT_SECRET = 'test-user-privacy-isolation-secret';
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
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const text = await res.text();
    let json = {};
    try { json = JSON.parse(text); } catch { json = { raw: text }; }
    return { status: res.status, body: json };
  };

  // Seed Super Admin + Sterling Hospital + Shree Sai Hospital
  const superAdmin = await User.create({
    name: 'Platform Super Admin',
    email: 'superadmin@platform.local',
    password: 'Password@123',
    role: 'super_admin',
    phone: '9000000001',
  });

  const sterling = await Hospital.create({
    name: 'Sterling Hospital',
    code: 'STH-RJK',
    status: 'approved',
    city: 'Rajkot',
    state: 'Gujarat',
  });
  const sai = await Hospital.create({
    name: 'Shree Sai Hospital',
    code: 'SAI-RJK',
    status: 'approved',
    city: 'Rajkot',
    state: 'Gujarat',
  });

  const sterlingAdmin = await User.create({
    name: 'Dr. Kashyap Sterling',
    email: 'sterling.admin@test.local',
    password: 'Password@123',
    phone: '9825011111',
    role: 'hospital_admin',
    hospital: sterling._id,
  });
  const sterlingPharm = await User.create({
    name: 'Dhaval Sterling Pharm',
    email: 'sterling.pharm@test.local',
    password: 'Password@123',
    phone: '9825022222',
    role: 'pharmacist',
    department: 'Central Pharmacy',
    hospital: sterling._id,
  });
  const sterlingBlood = await User.create({
    name: 'Ravi Sterling Blood',
    email: 'sterling.blood@test.local',
    password: 'Password@123',
    phone: '9825033333',
    role: 'blood_bank_staff',
    department: 'Blood Bank',
    hospital: sterling._id,
  });

  const saiAdmin = await User.create({
    name: 'Anil Sai Admin',
    email: 'sai.admin@test.local',
    password: 'Password@123',
    phone: '9825044444',
    role: 'hospital_admin',
    hospital: sai._id,
  });
  const saiPharm = await User.create({
    name: 'Priya Sai Pharm',
    email: 'sai.pharm@test.local',
    password: 'Password@123',
    phone: '9825055555',
    role: 'pharmacist',
    hospital: sai._id,
  });

  // Seed transfer request & audit logs
  await TransferRequest.create({
    requestNumber: 'REQ-PRIV-001',
    type: 'medicine',
    fromHospital: sai._id,
    toHospital: sterling._id,
    medicine: { name: 'Paracetamol', quantity: 20 },
    urgency: 'routine',
    createdBy: saiPharm._id,
  });

  await AuditLog.create([
    { hospital: sterling._id, user: sterlingPharm._id, userName: sterlingPharm.name, role: 'pharmacist', action: 'sale.create', summary: 'Sterling pharm billed INV-1' },
    { hospital: sterling._id, user: sterlingBlood._id, userName: sterlingBlood.name, role: 'blood_bank_staff', action: 'blood.create', summary: 'Sterling blood added unit' },
  ]);

  const sign = (u) => jwt.sign({ id: u._id }, process.env.JWT_SECRET, { expiresIn: '1h' });
  const superToken = sign(superAdmin);
  const sterlingAdminToken = sign(sterlingAdmin);
  const sterlingPharmToken = sign(sterlingPharm);
  const sterlingBloodToken = sign(sterlingBlood);
  const saiAdminToken = sign(saiAdmin);

  await t.test('1. Super Admin user list & summary NEVER expose individual hospital employees', async () => {
    const usersRes = await apiCall('GET', '/admin/users', undefined, superToken);
    assert.equal(usersRes.status, 200);
    assert.equal(usersRes.body.data.length, 1);
    assert.equal(usersRes.body.data[0].role, 'super_admin');
    assert.equal(usersRes.body.data[0].email, 'superadmin@platform.local');

    // JSON serialized payload must not contain any hospital employee name/email/phone
    const payloadStr = JSON.stringify(usersRes.body.data);
    for (const secret of [sterlingAdmin.email, sterlingPharm.email, sterlingBlood.email, saiPharm.email, '9825022222', 'Dhaval Sterling Pharm']) {
      assert.equal(payloadStr.includes(secret), false, `Leaked ${secret} in /admin/users`);
    }

    // Filtered queries targeting hospital or employee roles must be rejected (403)
    assert.equal((await apiCall('GET', `/admin/users?hospital=${sterling._id}`, undefined, superToken)).status, 403);
    assert.equal((await apiCall('GET', '/admin/users?role=pharmacist', undefined, superToken)).status, 403);
    assert.equal((await apiCall('GET', '/admin/users?role=blood_bank_staff', undefined, superToken)).status, 403);
    assert.equal((await apiCall('GET', '/admin/users?role=hospital_admin', undefined, superToken)).status, 403);

    // Summary endpoint exposes only aggregate counts
    const sumRes = await apiCall('GET', '/admin/users/summary', undefined, superToken);
    assert.equal(sumRes.status, 200);
    assert.equal(sumRes.body.data.totals.totalHospitals, 2);
    assert.equal(sumRes.body.data.totals.totalUsers, 6);
    const sterlingSum = sumRes.body.data.hospitals.find((h) => String(h._id) === String(sterling._id));
    assert.ok(sterlingSum);
    assert.equal(sterlingSum.totalUsers, 3);
    assert.equal(sterlingSum.activeUsers, 3);
    assert.equal(JSON.stringify(sumRes.body.data).includes('sterling.pharm@test.local'), false);
  });

  await t.test('2. Super Admin hospital detail, list, overview & requests expose aggregate/hospital info only', async () => {
    const hospListRes = await apiCall('GET', '/admin/hospitals', undefined, superToken);
    assert.equal(hospListRes.status, 200);
    const stRow = hospListRes.body.data.find((h) => String(h._id) === String(sterling._id));
    assert.equal(stRow.userCount, 3);
    assert.equal(stRow.users, undefined);

    const hospDetailRes = await apiCall('GET', `/admin/hospitals/${sterling._id}`, undefined, superToken);
    assert.equal(hospDetailRes.status, 200);
    assert.equal(hospDetailRes.body.data.userCount, 3);
    assert.equal(hospDetailRes.body.data.activeUserCount, 3);
    assert.equal(hospDetailRes.body.data.users, undefined);

    const overRes = await apiCall('GET', '/admin/overview', undefined, superToken);
    assert.equal(overRes.status, 200);
    assert.equal(overRes.body.data.cards.users, 6);
    assert.equal(overRes.body.data.userSummary.totalUsers, 6);
    assert.equal(overRes.body.data.usersByRole, undefined);

    const reqRes = await apiCall('GET', '/admin/requests', undefined, superToken);
    assert.equal(reqRes.status, 200);
    assert.equal(reqRes.body.data.rows[0].createdBy, undefined);
    assert.equal(JSON.stringify(reqRes.body.data).includes('Priya Sai Pharm'), false);
  });

  await t.test('3. Direct API requests & manipulated IDs by Super Admin cannot read, create, edit, or delete hospital employees', async () => {
    assert.equal((await apiCall('GET', `/admin/users/${sterlingPharm._id}`, undefined, superToken)).status, 403);
    assert.equal((await apiCall('GET', `/admin/users/${sterlingAdmin._id}`, undefined, superToken)).status, 403);
    assert.equal((await apiCall('PUT', `/admin/users/${sterlingPharm._id}`, { isActive: false }, superToken)).status, 403);
    assert.equal((await apiCall('PUT', `/admin/users/${sterlingAdmin._id}`, { password: 'Hacked@123' }, superToken)).status, 403);
    assert.equal((await apiCall('DELETE', `/admin/users/${sterlingPharm._id}`, undefined, superToken)).status, 403);

    // Super Admin cannot create hospital roles via /admin/users
    const createPharm = await apiCall('POST', '/admin/users', {
      name: 'Blocked Pharm',
      email: 'blocked@test.local',
      password: 'Password@123',
      role: 'pharmacist',
      hospital: sterling._id,
    }, superToken);
    assert.equal(createPharm.status, 403);

    // Super Admin cannot hit Hospital Admin /users routes
    assert.equal((await apiCall('GET', '/users', undefined, superToken)).status, 403);
    assert.equal((await apiCall('GET', `/users/${sterlingPharm._id}`, undefined, superToken)).status, 403);
    assert.equal((await apiCall('PUT', `/users/${sterlingPharm._id}`, { isActive: false }, superToken)).status, 403);
    assert.equal((await apiCall('DELETE', `/users/${sterlingPharm._id}`, undefined, superToken)).status, 403);
  });

  await t.test('4. Super Admin retains hospital lifecycle & peer Super Admin platform account management', async () => {
    // Peer super admin lifecycle
    const saCreate = await apiCall('POST', '/admin/users', {
      name: 'Second Platform Admin',
      email: 'super2@platform.local',
      password: 'Password@123',
      role: 'super_admin',
    }, superToken);
    assert.equal(saCreate.status, 201);
    const sa2Id = saCreate.body.data._id;

    assert.equal((await apiCall('GET', `/admin/users/${sa2Id}`, undefined, superToken)).status, 200);
    assert.equal((await apiCall('PUT', `/admin/users/${sa2Id}`, { isActive: false }, superToken)).status, 200);
    assert.equal((await apiCall('DELETE', `/admin/users/${sa2Id}`, undefined, superToken)).status, 200);

    // Create hospital & suspend/approve workflow intact
    const hCreate = await apiCall('POST', '/admin/hospitals', {
      hospital: { name: 'New City Clinic', city: 'Vadodara', state: 'Gujarat' },
      admin: { name: 'New Clinic Admin', email: 'clinic.admin@test.local', password: 'Password@123' },
    }, superToken);
    assert.equal(hCreate.status, 201);
    const newHospId = hCreate.body.data._id;

    const suspend = await apiCall('PATCH', `/admin/hospitals/${newHospId}/status`, {
      status: 'suspended',
      reason: 'Audit verification',
    }, superToken);
    assert.equal(suspend.status, 200);
  });

  await t.test('5. Sterling Hospital Admin views & manages ONLY Sterling employees; Sai remains isolated', async () => {
    const listRes = await apiCall('GET', '/users', undefined, sterlingAdminToken);
    assert.equal(listRes.status, 200);
    const emails = listRes.body.data.map((u) => u.email);
    assert.ok(emails.includes('sterling.admin@test.local'));
    assert.ok(emails.includes('sterling.pharm@test.local'));
    assert.ok(emails.includes('sterling.blood@test.local'));
    assert.equal(emails.includes('sai.pharm@test.local'), false);
    assert.equal(emails.includes('sai.admin@test.local'), false);
    assert.equal(emails.includes('superadmin@platform.local'), false);

    // Own hospital user detail succeeds; cross-hospital ID fails with 404
    assert.equal((await apiCall('GET', `/users/${sterlingPharm._id}`, undefined, sterlingAdminToken)).status, 200);
    assert.equal((await apiCall('GET', `/users/${saiPharm._id}`, undefined, sterlingAdminToken)).status, 404);
    assert.equal((await apiCall('GET', `/users/${superAdmin._id}`, undefined, sterlingAdminToken)).status, 404);

    // Create, edit, disable, and delete Sterling staff works
    const newStaff = await apiCall('POST', '/users', {
      name: 'Sterling Junior Pharm',
      email: 'sterling.jr@test.local',
      password: 'Password@123',
      role: 'pharmacist',
      department: 'OPD Pharmacy',
    }, sterlingAdminToken);
    assert.equal(newStaff.status, 201);
    const jrId = newStaff.body.data._id;

    assert.equal((await apiCall('PUT', `/users/${jrId}`, { isActive: false }, sterlingAdminToken)).status, 200);
    assert.equal((await apiCall('DELETE', `/users/${jrId}`, undefined, sterlingAdminToken)).status, 200);

    // Cross-hospital edit/delete blocked (404)
    assert.equal((await apiCall('PUT', `/users/${saiPharm._id}`, { isActive: false }, sterlingAdminToken)).status, 404);
    assert.equal((await apiCall('DELETE', `/users/${saiPharm._id}`, undefined, sterlingAdminToken)).status, 404);

    // Sai Admin sees ONLY Sai users
    const saiList = await apiCall('GET', '/users', undefined, saiAdminToken);
    assert.equal(saiList.status, 200);
    assert.equal(saiList.body.data.some((u) => u.email.includes('sterling')), false);
  });

  await t.test('6. Sterling Hospital staff (Pharmacist & Blood Bank) cannot access user management or other staff details', async () => {
    for (const stToken of [sterlingPharmToken, sterlingBloodToken]) {
      assert.equal((await apiCall('GET', '/users', undefined, stToken)).status, 403);
      assert.equal((await apiCall('GET', '/users/staff', undefined, stToken)).status, 403);
      assert.equal((await apiCall('GET', `/users/${sterlingAdmin._id}`, undefined, stToken)).status, 403);
      assert.equal((await apiCall('POST', '/users', { name: 'X', email: 'x@t.co', password: 'Password@123', role: 'pharmacist' }, stToken)).status, 403);
      assert.equal((await apiCall('GET', '/admin/users', undefined, stToken)).status, 403);
      assert.equal((await apiCall('GET', '/admin/users/summary', undefined, stToken)).status, 403);
    }

    // Audit log for Pharmacist returns only their own activity
    const pharmAudit = await apiCall('GET', '/audit', undefined, sterlingPharmToken);
    assert.equal(pharmAudit.status, 200);
    assert.ok(pharmAudit.body.data.every((a) => String(a.user) === String(sterlingPharm._id)));
  });
});
