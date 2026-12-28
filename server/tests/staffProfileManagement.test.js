import test from 'node:test';
import assert from 'node:assert/strict';
import jwt from 'jsonwebtoken';

let MongoMemoryReplSet = null;
try {
  ({ MongoMemoryReplSet } = await import('mongodb-memory-server'));
} catch {
  // handled via skip flag
}

test('Staff Profile Management: fields, departments, uniqueness, permissions, isolation & audit', { skip: !MongoMemoryReplSet }, async (t) => {
  const { default: mongoose } = await import('mongoose');
  const { default: express } = await import('express');
  const { default: routes } = await import('../routes/index.js');
  const { errorHandler } = await import('../middleware/error.js');
  const { requestTrace } = await import('../middleware/requestTrace.js');
  const Hospital = (await import('../models/Hospital.js')).default;
  const User = (await import('../models/User.js')).default;
  const AuditLog = (await import('../models/AuditLog.js')).default;

  process.env.JWT_SECRET = 'test-staff-profile-mgmt-secret';
  process.env.NODE_ENV = 'test';

  const repl = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  await mongoose.connect(repl.getUri());
  await User.syncIndexes();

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

  const api = async (method, path, body, token) => {
    const headers = { 'Content-Type': 'application/json' };
    if (token) headers.Authorization = `Bearer ${token}`;
    const res = await fetch(base + path, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const json = await res.json().catch(() => ({}));
    return { status: res.status, body: json };
  };

  const sign = (u) => jwt.sign({ id: u._id }, process.env.JWT_SECRET);

  // Seed Super Admin + Hospital A (with departments) + Hospital B
  const sa = await User.create({
    name: 'Platform Super',
    email: 'sa@staffmgmt.test',
    password: 'Password@123',
    role: 'super_admin',
  });
  const hospA = await Hospital.create({
    name: 'Alpha Care Hospital',
    code: 'ALP-101',
    status: 'approved',
    departments: [{ name: 'Central Pharmacy' }, { name: 'Blood Bank' }],
  });
  const hospB = await Hospital.create({
    name: 'Beta Life Hospital',
    code: 'BET-202',
    status: 'approved',
    departments: [{ name: 'Central Pharmacy' }],
  });
  const adminA = await User.create({
    name: 'Alpha Admin',
    email: 'admin@alpha.test',
    password: 'Password@123',
    role: 'hospital_admin',
    hospital: hospA._id,
    phone: '9876500001',
  });
  const adminB = await User.create({
    name: 'Beta Admin',
    email: 'admin@beta.test',
    password: 'Password@123',
    role: 'hospital_admin',
    hospital: hospB._id,
    phone: '9876500002',
  });

  const saToken = sign(sa);
  const adminAToken = sign(adminA);
  const adminBToken = sign(adminB);

  // 1. Auto-generate Employee ID + select existing department (canonical casing)
  const create1 = await api('POST', '/users', {
    name: 'Riya Patel',
    email: 'riya@alpha.test',
    password: 'Password@123',
    phone: '9825100011',
    role: 'pharmacist',
    department: 'central pharmacy',
    designation: 'Senior Pharmacist',
    joiningDate: '2026-01-15',
    employmentStatus: 'Active',
  }, adminAToken);
  assert.equal(create1.status, 201);
  assert.equal(create1.body.data.employeeId, 'ALP-101-EMP-001');
  assert.equal(create1.body.data.department, 'Central Pharmacy');
  assert.equal(create1.body.data.designation, 'Senior Pharmacist');
  assert.equal(create1.body.data.employmentStatus, 'Active');
  const riyaId = create1.body.data._id;
  const riyaToken = sign(create1.body.data);

  // 2. Selecting "Other" adds a new department once; duplicate case-insensitive reuses it
  const create2 = await api('POST', '/users', {
    name: 'Karan Shah',
    email: 'karan@alpha.test',
    password: 'Password@123',
    phone: '9825100022',
    role: 'blood_bank_staff',
    department: 'Other',
    customDepartment: 'Emergency Transfusion',
    designation: 'Blood Lab Technician',
  }, adminAToken);
  assert.equal(create2.status, 201);
  assert.equal(create2.body.data.employeeId, 'ALP-101-EMP-002');
  assert.equal(create2.body.data.department, 'Emergency Transfusion');

  let refreshedA = await Hospital.findById(hospA._id).lean();
  assert.equal(refreshedA.departments.length, 3);

  // Creating another staff member with "Other" + lowercase duplicate must NOT duplicate hospital.departments
  const create3 = await api('POST', '/users', {
    name: 'Meera Nair',
    email: 'meera@alpha.test',
    password: 'Password@123',
    phone: '9825100033',
    role: 'pharmacist',
    department: 'Other',
    customDepartment: 'emergency transfusion',
    designation: 'Junior Pharmacist',
  }, adminAToken);
  assert.equal(create3.status, 201);
  assert.equal(create3.body.data.employeeId, 'ALP-101-EMP-003');
  assert.equal(create3.body.data.department, 'Emergency Transfusion');

  refreshedA = await Hospital.findById(hospA._id).lean();
  assert.equal(refreshedA.departments.length, 3, 'Must not duplicate existing department');

  // 3. Unknown department without "Other" is rejected
  const badDept = await api('POST', '/users', {
    name: 'Bad Dept',
    email: 'baddept@alpha.test',
    password: 'Password@123',
    phone: '9825100044',
    role: 'pharmacist',
    department: 'Secret Lab',
    designation: 'Pharmacist',
  }, adminAToken);
  assert.equal(badDept.status, 400);

  // 4. "Other" without customDepartment is rejected
  const missingCustom = await api('POST', '/users', {
    name: 'No Custom',
    email: 'nocustom@alpha.test',
    password: 'Password@123',
    phone: '9825100055',
    role: 'pharmacist',
    department: 'Other',
    designation: 'Pharmacist',
  }, adminAToken);
  assert.equal(missingCustom.status, 400);

  // 5. Duplicate Employee ID within SAME hospital rejected (409); SAME Employee ID allowed in Hospital B (201)
  const dupSame = await api('POST', '/users', {
    name: 'Dup Emp',
    email: 'dup@alpha.test',
    password: 'Password@123',
    phone: '9825100066',
    role: 'pharmacist',
    employeeId: 'ALP-101-EMP-001',
    department: 'Central Pharmacy',
    designation: 'Pharmacist',
  }, adminAToken);
  assert.equal(dupSame.status, 409);

  const sameOtherHosp = await api('POST', '/users', {
    name: 'Beta Pharm',
    email: 'pharm@beta.test',
    password: 'Password@123',
    phone: '9825200011',
    role: 'pharmacist',
    employeeId: 'ALP-101-EMP-001',
    department: 'Central Pharmacy',
    designation: 'Lead Pharmacist',
  }, adminBToken);
  assert.equal(sameOtherHosp.status, 201);

  // 6. Staff self-service profile: can view Account + Professional + Personal fields and update optional personal info
  const meBefore = await api('GET', '/auth/me', undefined, riyaToken);
  assert.equal(meBefore.status, 200);
  assert.equal(meBefore.body.data.employeeId, 'ALP-101-EMP-001');
  assert.equal(meBefore.body.data.username, 'riya@alpha.test');
  assert.ok(meBefore.body.data.createdAt);

  const selfUpdate = await api('PUT', '/auth/profile', {
    name: 'Riya K. Patel',
    phone: '9825100099',
    gender: 'Female',
    dateOfBirth: '1996-05-14',
    address: '42 Green Park Avenue, Ahmedabad',
  }, riyaToken);
  assert.equal(selfUpdate.status, 200);
  assert.equal(selfUpdate.body.data.name, 'Riya K. Patel');
  assert.equal(selfUpdate.body.data.gender, 'Female');
  assert.equal(selfUpdate.body.data.address, '42 Green Park Avenue, Ahmedabad');
  assert.equal(selfUpdate.body.data.dateOfBirth.slice(0, 10), '1996-05-14');

  // 7. Validation on personal profile fields
  assert.equal((await api('PUT', '/auth/profile', { name: 'Riya', gender: 'Invalid' }, riyaToken)).status, 400);
  assert.equal((await api('PUT', '/auth/profile', { name: 'Riya', phone: '12345' }, riyaToken)).status, 400);
  assert.equal((await api('PUT', '/auth/profile', { name: 'Riya', dateOfBirth: '2099-01-01' }, riyaToken)).status, 400);
  assert.equal((await api('PUT', '/auth/profile', { name: 'Riya', address: 'A'.repeat(301) }, riyaToken)).status, 400);

  // 8. Staff CANNOT modify role, employeeId, department, designation, joiningDate, employmentStatus, or email
  for (const forbiddenPayload of [
    { name: 'Riya K. Patel', role: 'hospital_admin' },
    { name: 'Riya K. Patel', employeeId: 'FAKE-999' },
    { name: 'Riya K. Patel', department: 'Blood Bank' },
    { name: 'Riya K. Patel', designation: 'CEO' },
    { name: 'Riya K. Patel', joiningDate: '2020-01-01' },
    { name: 'Riya K. Patel', employmentStatus: 'Inactive' },
    { name: 'Riya K. Patel', isActive: false },
    { name: 'Riya K. Patel', email: 'hijack@alpha.test' },
  ]) {
    const res = await api('PUT', '/auth/profile', forbiddenPayload, riyaToken);
    assert.equal(res.status, 403, `Expected 403 for ${JSON.stringify(forbiddenPayload)}`);
  }

  // 9. Hospital Admin updates staff professional info & employment status
  const adminUpdate = await api('PUT', `/users/${riyaId}`, {
    employeeId: 'ALP-PHARM-01',
    department: 'Blood Bank',
    designation: 'Chief Pharmacist',
    employmentStatus: 'On Leave',
  }, adminAToken);
  assert.equal(adminUpdate.status, 200);
  assert.equal(adminUpdate.body.data.employeeId, 'ALP-PHARM-01');
  assert.equal(adminUpdate.body.data.department, 'Blood Bank');
  assert.equal(adminUpdate.body.data.designation, 'Chief Pharmacist');
  assert.equal(adminUpdate.body.data.employmentStatus, 'On Leave');

  // Cannot clear existing employeeId or pass invalid employmentStatus
  assert.equal((await api('PUT', `/users/${riyaId}`, { employeeId: '' }, adminAToken)).status, 400);
  assert.equal((await api('PUT', `/users/${riyaId}`, { employmentStatus: 'Terminated' }, adminAToken)).status, 400);

  // Filter & search by employeeId / employmentStatus
  const searchRes = await api('GET', '/users?search=ALP-PHARM-01&employmentStatus=On%20Leave', undefined, adminAToken);
  assert.equal(searchRes.status, 200);
  assert.equal(searchRes.body.data.length, 1);
  assert.equal(searchRes.body.data[0]._id, riyaId);

  // 10. Multi-tenant & RBAC isolation + Super Admin privacy
  assert.equal((await api('GET', `/users/${riyaId}`, undefined, adminBToken)).status, 404);
  assert.equal((await api('PUT', `/users/${riyaId}`, { designation: 'Hacked' }, adminBToken)).status, 404);
  assert.equal((await api('DELETE', `/users/${riyaId}`, undefined, adminBToken)).status, 404);
  assert.equal((await api('GET', '/users', undefined, riyaToken)).status, 403);
  assert.equal((await api('GET', `/admin/users/${riyaId}`, undefined, saToken)).status, 403);
  assert.equal((await api('GET', `/admin/users?hospital=${hospA._id}`, undefined, saToken)).status, 403);
  assert.equal((await api('PUT', `/admin/users/${riyaId}`, { designation: 'Nope' }, saToken)).status, 403);
  assert.equal((await api('DELETE', `/admin/users/${riyaId}`, undefined, saToken)).status, 403);

  // 11. Audit log verification (fire-and-forget writes -> slight settle)
  await new Promise((r) => setTimeout(r, 150));
  const logs = await AuditLog.find({ hospital: hospA._id }).lean();
  const actions = new Set(logs.map((l) => l.action));
  assert.ok(actions.has('user.create'), 'Missing user.create audit');
  assert.ok(actions.has('user.profile_update'), 'Missing user.profile_update audit');
  assert.ok(actions.has('user.professional_update'), 'Missing user.professional_update audit');
  assert.ok(actions.has('hospital.department_add'), 'Missing hospital.department_add audit');
  for (const log of logs) {
    assert.equal(log.logCategory, 'user_activity');
  }
});
