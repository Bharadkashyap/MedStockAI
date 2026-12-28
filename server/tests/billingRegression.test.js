import test from 'node:test';
import assert from 'node:assert/strict';
import jwt from 'jsonwebtoken';

let MongoMemoryReplSet = null;
try {
  ({ MongoMemoryReplSet } = await import('mongodb-memory-server'));
} catch {
  // handled via skip flag
}

const DAY_MS = 24 * 60 * 60 * 1000;
const daysFromNow = (d) => new Date(Date.now() + d * DAY_MS);

test('Billing & Inventory Regression Suite', { skip: !MongoMemoryReplSet }, async (t) => {
  const { default: mongoose } = await import('mongoose');
  const { default: express } = await import('express');
  const { default: routes } = await import('../routes/index.js');
  const { errorHandler } = await import('../middleware/error.js');
  const { requestTrace } = await import('../middleware/requestTrace.js');
  const Hospital = (await import('../models/Hospital.js')).default;
  const User = (await import('../models/User.js')).default;
  const Category = (await import('../models/Category.js')).default;
  const Supplier = (await import('../models/Supplier.js')).default;
  const Batch = (await import('../models/Batch.js')).default;

  process.env.JWT_SECRET = 'test-billing-regression-secret';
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

  const hospA = await Hospital.create({ name: 'Reg Hosp A', code: 'REGA', status: 'approved', city: 'Rajkot', state: 'Gujarat' });
  const hospB = await Hospital.create({ name: 'Reg Hosp B', code: 'REGB', status: 'approved', city: 'Surat', state: 'Gujarat' });
  const adminA = await User.create({ name: 'Admin A', email: 'reg.admin@test.local', password: 'Password@123', role: 'hospital_admin', hospital: hospA._id });
  const pharmA = await User.create({ name: 'Pharm A', email: 'reg.pharma@test.local', password: 'Password@123', role: 'pharmacist', hospital: hospA._id });
  const pharmB = await User.create({ name: 'Pharm B', email: 'reg.pharmb@test.local', password: 'Password@123', role: 'pharmacist', hospital: hospB._id });
  const bloodA = await User.create({ name: 'Blood A', email: 'reg.blood@test.local', password: 'Password@123', role: 'blood_bank_staff', hospital: hospA._id });

  const catA = await Category.create({ name: 'Reg Cat', hospital: hospA._id });
  const supA = await Supplier.create({ name: 'Reg Supplier', phone: '9876500001', hospital: hospA._id });

  const sign = (u) => jwt.sign({ id: u._id }, process.env.JWT_SECRET, { expiresIn: '1h' });
  const adminToken = sign(adminA);
  const pharmToken = sign(pharmA);
  const pharmBToken = sign(pharmB);
  const bloodToken = sign(bloodA);

  let stdMedId = null;
  let stdBatchId = null;

  await t.test('1. Normal strip & non-bottle medicine creation, stock-in, and complete-pack billing', async () => {
    const mRes = await apiCall('POST', '/medicines', {
      name: 'Azithromycin Non-Loose',
      category: catA._id,
      unit: 'strip',
      mrp: 118,
      barcode: '8905556667771',
      allowLooseSale: false,
    }, pharmToken);
    assert.equal(mRes.status, 201);
    stdMedId = mRes.body.data._id;

    const stRes = await apiCall('POST', '/stock/in', {
      medicineId: stdMedId,
      batchNumber: 'REG-AZ-01',
      expiryDate: daysFromNow(150).toISOString(),
      quantity: 12,
      purchasePrice: 80,
      mrp: 118,
    }, pharmToken);
    assert.equal(stRes.status, 201);
    stdBatchId = stRes.body.data._id;

    // Barcode lookup returns medicine & non-loose config
    const scanRes = await apiCall('GET', '/scan/8905556667771', undefined, pharmToken);
    assert.equal(scanRes.status, 200, JSON.stringify(scanRes.body));
    assert.equal(scanRes.body.data.medicine.allowLooseSale, false);

    // Billing complete strip (omitted billingUnit uses legacy 'unit')
    const saleRes = await apiCall('POST', '/sales', {
      items: [{ medicineId: stdMedId, quantity: 3 }],
    }, pharmToken);
    assert.equal(saleRes.status, 201);
    assert.equal(saleRes.body.data.total, 354);
    assert.equal((await Batch.findById(stdBatchId).lean()).quantity, 9);

    // Cancel bill restores exact stock
    const cancelRes = await apiCall('POST', `/sales/${saleRes.body.data._id}/cancel`, { reason: 'Regression test' }, pharmToken);
    assert.equal(cancelRes.status, 200);
    assert.equal((await Batch.findById(stdBatchId).lean()).quantity, 12);
  });

  await t.test('2. Purchase order & Hospital Admin stock-out / expiry report remain intact', async () => {
    const poRes = await apiCall('POST', '/purchase-orders', {
      supplier: supA._id,
      status: 'ordered',
      items: [{ medicine: stdMedId, quantity: 5, unitPrice: 80 }],
    }, pharmToken);
    assert.equal(poRes.status, 201);

    const recvRes = await apiCall('POST', `/purchase-orders/${poRes.body.data._id}/receive`, {
      items: [{
        itemId: poRes.body.data.items[0]._id,
        receivedQuantity: 5,
        batchNumber: 'REG-AZ-PO',
        expiryDate: daysFromNow(220).toISOString(),
        mrp: 118,
      }],
    }, pharmToken);
    assert.equal(recvRes.status, 200);

    // Hospital Admin can run stock-out and view expiry report & sales
    const outRes = await apiCall('POST', '/stock/out', {
      batchId: stdBatchId,
      quantity: 2,
      reason: 'damage',
    }, adminToken);
    assert.equal(outRes.status, 200, JSON.stringify(outRes.body));
    assert.equal((await Batch.findById(stdBatchId).lean()).quantity, 10);

    const expRes = await apiCall('GET', '/stock/expiry', undefined, adminToken);
    assert.equal(expRes.status, 200);
    const salesAdmin = await apiCall('GET', '/sales', undefined, adminToken);
    assert.equal(salesAdmin.status, 200);
  });

  await t.test('3. Pharmacist RBAC, Hospital Admin billing restriction & cross-hospital isolation', async () => {
    assert.equal((await apiCall('POST', '/sales', { items: [{ medicineId: stdMedId, quantity: 1 }] }, bloodToken)).status, 403);
    assert.equal((await apiCall('POST', '/sales', { items: [{ medicineId: stdMedId, quantity: 1 }] }, adminToken)).status, 403);
    assert.equal((await apiCall('POST', '/sales', { items: [{ medicineId: stdMedId, quantity: 1 }] }, pharmBToken)).status, 404);
  });
});
