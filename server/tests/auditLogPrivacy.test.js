import test from 'node:test';
import assert from 'node:assert/strict';
import jwt from 'jsonwebtoken';

let MongoMemoryReplSet = null;
try {
  ({ MongoMemoryReplSet } = await import('mongodb-memory-server'));
} catch {
  // handled via skip flag
}

test('Role-Based Audit Log Privacy & Isolation Tests', { skip: !MongoMemoryReplSet }, async (t) => {
  const { default: mongoose } = await import('mongoose');
  const { default: express } = await import('express');
  const { default: routes } = await import('../routes/index.js');
  const { errorHandler } = await import('../middleware/error.js');
  const { requestTrace } = await import('../middleware/requestTrace.js');
  const Hospital = (await import('../models/Hospital.js')).default;
  const User = (await import('../models/User.js')).default;
  const AuditLog = (await import('../models/AuditLog.js')).default;

  process.env.JWT_SECRET = 'test-audit-privacy-secret-123';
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

  const superAdmin = await User.create({ name: 'Platform Owner', email: 'super.audit@platform.local', password: 'Password@123', role: 'super_admin' });
  const sterling = await Hospital.create({ name: 'Sterling Hospital', code: 'STH-AUD', status: 'approved', city: 'Rajkot', state: 'Gujarat' });
  const sai = await Hospital.create({ name: 'Shree Sai Hospital', code: 'SAI-AUD', status: 'approved', city: 'Rajkot', state: 'Gujarat' });

  const sterlingAdmin = await User.create({ name: 'Dr. Kashyap Sterling', email: 'st.admin@test.local', password: 'Password@123', role: 'hospital_admin', hospital: sterling._id });
  const sterlingPharm = await User.create({ name: 'Dhaval Sterling Pharm', email: 'st.pharm@test.local', password: 'Password@123', role: 'pharmacist', hospital: sterling._id });
  const sterlingBlood = await User.create({ name: 'Ravi Sterling Blood', email: 'st.blood@test.local', password: 'Password@123', role: 'blood_bank_staff', hospital: sterling._id });
  const saiAdmin = await User.create({ name: 'Anil Sai Admin', email: 'sai.admin@test.local', password: 'Password@123', role: 'hospital_admin', hospital: sai._id });
  const saiPharm = await User.create({ name: 'Priya Sai Pharm', email: 'sai.pharm@test.local', password: 'Password@123', role: 'pharmacist', hospital: sai._id });

  // Seed diverse audit logs (platform events + hospital employee activities + hospital admin events)
  const platReg = await AuditLog.create({
    hospital: sterling._id, action: 'hospital.register', logCategory: 'system_audit',
    summary: 'Hospital registration submitted: Sterling Hospital (STH-AUD)',
  });
  const platApprove = await AuditLog.create({
    user: superAdmin._id, userName: superAdmin.name, role: 'super_admin', hospital: sterling._id,
    action: 'hospital.approved', summary: 'Hospital Sterling Hospital approved',
  });
  const platSettings = await AuditLog.create({
    user: superAdmin._id, userName: superAdmin.name, role: 'super_admin',
    action: 'system.settings', summary: 'Platform retention & alert settings updated',
  });
  const platFailedSec = await AuditLog.create({
    action: 'auth.failed_login', logCategory: 'system_audit',
    summary: 'Failed platform login attempt (unknown account)',
  });

  // Sterling Hospital employee activities & internal user management (MUST NEVER be visible to Super Admin)
  const stPharmLogin = await AuditLog.create({
    user: sterlingPharm._id, userName: sterlingPharm.name, role: 'pharmacist', hospital: sterling._id,
    action: 'auth.login', summary: 'Dhaval Sterling Pharm logged in',
  });
  const stPharmSale = await AuditLog.create({
    user: sterlingPharm._id, userName: sterlingPharm.name, role: 'pharmacist', hospital: sterling._id,
    action: 'sale.create', summary: 'Bill INV-9001 saved (Paracetamol)',
  });
  const stPharmMed = await AuditLog.create({
    user: sterlingPharm._id, userName: sterlingPharm.name, role: 'pharmacist', hospital: sterling._id,
    action: 'medicine.create', summary: 'Added medicine Paracetamol 500mg',
  });
  const stPharmStock = await AuditLog.create({
    user: sterlingPharm._id, userName: sterlingPharm.name, role: 'pharmacist', hospital: sterling._id,
    action: 'stock.in', summary: 'Stock in: 100 x Paracetamol',
  });
  const stAdminUserMgmt = await AuditLog.create({
    user: sterlingAdmin._id, userName: sterlingAdmin.name, role: 'hospital_admin', hospital: sterling._id,
    action: 'user.create', summary: 'Created pharmacist account for Dhaval Sterling Pharm',
  });
  const stBloodLog = await AuditLog.create({
    user: sterlingBlood._id, userName: sterlingBlood.name, role: 'blood_bank_staff', hospital: sterling._id,
    action: 'blood.create', summary: 'Blood unit STH-001 added',
  });

  // Shree Sai Hospital logs (MUST NEVER leak to Sterling Hospital Admin or Super Admin)
  const saiPharmSale = await AuditLog.create({
    user: saiPharm._id, userName: saiPharm.name, role: 'pharmacist', hospital: sai._id,
    action: 'sale.create', summary: 'Sai bill INV-SAI-1 saved',
  });

  // Legacy uncategorized operational log without logCategory
  await AuditLog.collection.insertOne({
    user: sterlingPharm._id, userName: sterlingPharm.name, role: sterlingPharm.role,
    hospital: sterling._id, action: 'stock.out', summary: 'LEGACY_STERLING_STOCK_OUT', createdAt: new Date(),
  });

  const sign = (u) => jwt.sign({ id: u._id }, process.env.JWT_SECRET, { expiresIn: '1h' });
  const superToken = sign(superAdmin);
  const sterlingAdminToken = sign(sterlingAdmin);
  const sterlingPharmToken = sign(sterlingPharm);
  const saiAdminToken = sign(saiAdmin);

  await t.test('1. Super Admin sees ONLY platform-level logs and NEVER hospital employee identities/logins/billing/stock', async () => {
    const res = await apiCall('GET', '/audit?limit=100', undefined, superToken);
    assert.equal(res.status, 200);
    const ids = res.body.data.map((d) => String(d._id));

    assert.ok(ids.includes(String(platReg._id)));
    assert.ok(ids.includes(String(platApprove._id)));
    assert.ok(ids.includes(String(platSettings._id)));
    assert.ok(ids.includes(String(platFailedSec._id)));

    // Strictly excluded hospital employee logs
    for (const hiddenId of [stPharmLogin._id, stPharmSale._id, stPharmMed._id, stPharmStock._id, stAdminUserMgmt._id, stBloodLog._id, saiPharmSale._id]) {
      assert.equal(ids.includes(String(hiddenId)), false, `Hospital log ${hiddenId} leaked to Super Admin`);
    }

    const serialized = JSON.stringify(res.body.data);
    for (const secret of ['Dhaval Sterling Pharm', 'Ravi Sterling Blood', 'Dr. Kashyap Sterling', 'Priya Sai Pharm', 'INV-9001', 'LEGACY_STERLING_STOCK_OUT']) {
      assert.equal(serialized.includes(secret), false, `Employee/hospital detail "${secret}" leaked to Super Admin`);
    }
  });

  await t.test('2. Super Admin direct API requests, filters, search & manipulated record IDs cannot bypass privacy', async () => {
    // Blocked filters
    assert.equal((await apiCall('GET', '/audit?category=user_activity', undefined, superToken)).status, 403);
    assert.equal((await apiCall('GET', `/audit?user=${sterlingPharm._id}`, undefined, superToken)).status, 403);

    // Search for employee name or operational summary returns 0 records even if scoped to Sterling
    const searchRes = await apiCall('GET', `/audit?hospital=${sterling._id}&search=Dhaval`, undefined, superToken);
    assert.equal(searchRes.status, 200);
    assert.equal(searchRes.body.data.length, 0);

    // Direct GET by ID on hospital employee logs or hospital user-mgmt logs -> 403
    assert.equal((await apiCall('GET', `/audit/${stPharmLogin._id}`, undefined, superToken)).status, 403);
    assert.equal((await apiCall('GET', `/audit/${stPharmSale._id}`, undefined, superToken)).status, 403);
    assert.equal((await apiCall('GET', `/audit/${stAdminUserMgmt._id}`, undefined, superToken)).status, 403);
    assert.equal((await apiCall('GET', `/audit/${saiPharmSale._id}`, undefined, superToken)).status, 403);

    // Direct GET by ID on platform log -> 200
    assert.equal((await apiCall('GET', `/audit/${platApprove._id}`, undefined, superToken)).status, 200);
  });

  await t.test('3. Super Admin receives aggregate hospital activity counts without employee identities', async () => {
    const sumRes = await apiCall('GET', '/audit/summary?days=30', undefined, superToken);
    assert.equal(sumRes.status, 200);
    const stStats = sumRes.body.data.hospitals.find((h) => String(h._id) === String(sterling._id));
    assert.ok(stStats);
    assert.ok(stStats.totalEvents >= 8);
    assert.ok(stStats.operationalEvents >= 5);
    assert.equal(JSON.stringify(sumRes.body.data).includes('Dhaval Sterling Pharm'), false);
    assert.equal(JSON.stringify(sumRes.body.data).includes('Priya Sai Pharm'), false);
  });

  await t.test('4. Sterling Hospital Admin sees ALL Sterling logs (employees, logins, billing, stock) & zero Sai logs', async () => {
    const res = await apiCall('GET', '/audit?limit=100', undefined, sterlingAdminToken);
    assert.equal(res.status, 200);
    const ids = res.body.data.map((d) => String(d._id));

    assert.ok(ids.includes(String(stPharmLogin._id)));
    assert.ok(ids.includes(String(stPharmSale._id)));
    assert.ok(ids.includes(String(stPharmMed._id)));
    assert.ok(ids.includes(String(stPharmStock._id)));
    assert.ok(ids.includes(String(stAdminUserMgmt._id)));
    assert.ok(ids.includes(String(stBloodLog._id)));
    assert.equal(ids.includes(String(saiPharmSale._id)), false);
    assert.equal(ids.includes(String(platSettings._id)), false);

    // Own employee details intact
    const saleLog = res.body.data.find((d) => String(d._id) === String(stPharmSale._id));
    assert.equal(saleLog.userName, 'Dhaval Sterling Pharm');
    assert.equal(saleLog.role, 'pharmacist');

    // Manipulated cross-hospital queries / IDs rejected
    assert.equal((await apiCall('GET', `/audit?hospital=${sai._id}`, undefined, sterlingAdminToken)).status, 403);
    assert.equal((await apiCall('GET', `/audit/${saiPharmSale._id}`, undefined, sterlingAdminToken)).status, 404);
    assert.equal((await apiCall('GET', `/audit/${platSettings._id}`, undefined, sterlingAdminToken)).status, 404);

    // Sai Hospital Admin sees ONLY Sai logs
    const saiRes = await apiCall('GET', '/audit', undefined, saiAdminToken);
    assert.equal(saiRes.status, 200);
    assert.ok(saiRes.body.data.some((d) => String(d._id) === String(saiPharmSale._id)));
    assert.equal(saiRes.body.data.some((d) => String(d._id) === String(stPharmSale._id)), false);
  });

  await t.test('5. Sterling Hospital staff (Pharmacist) sees ONLY own logs and cannot view other staff or summary', async () => {
    const res = await apiCall('GET', '/audit', undefined, sterlingPharmToken);
    assert.equal(res.status, 200);
    assert.ok(res.body.data.length >= 4);
    assert.ok(res.body.data.every((d) => String(d.user) === String(sterlingPharm._id)));
    assert.equal(res.body.data.some((d) => String(d._id) === String(stBloodLog._id)), false);

    assert.equal((await apiCall('GET', `/audit?user=${sterlingBlood._id}`, undefined, sterlingPharmToken)).status, 403);
    assert.equal((await apiCall('GET', `/audit/${stBloodLog._id}`, undefined, sterlingPharmToken)).status, 404);
    assert.equal((await apiCall('GET', '/audit/summary', undefined, sterlingPharmToken)).status, 403);
  });
});
