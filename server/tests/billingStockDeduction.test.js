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

test('Billing Stock Deduction Tests (ST01–ST10)', { skip: !MongoMemoryReplSet }, async (t) => {
  const { default: mongoose } = await import('mongoose');
  const { default: express } = await import('express');
  const { default: routes } = await import('../routes/index.js');
  const { errorHandler } = await import('../middleware/error.js');
  const { requestTrace } = await import('../middleware/requestTrace.js');
  const Hospital = (await import('../models/Hospital.js')).default;
  const User = (await import('../models/User.js')).default;
  const Category = (await import('../models/Category.js')).default;
  const Batch = (await import('../models/Batch.js')).default;
  const Sale = (await import('../models/Sale.js')).default;

  process.env.JWT_SECRET = 'test-stock-deduction-secret';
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

  const hosp = await Hospital.create({ name: 'Stock Test Hosp', code: 'ST-01', status: 'approved', city: 'Rajkot', state: 'Gujarat' });
  const pharm = await User.create({ name: 'Stock Pharm', email: 'st.pharm@test.local', password: 'Password@123', role: 'pharmacist', hospital: hosp._id });
  const cat = await Category.create({ name: 'Stock Cat', hospital: hosp._id });
  const token = jwt.sign({ id: pharm._id }, process.env.JWT_SECRET, { expiresIn: '1h' });

  const medRes = await apiCall('POST', '/medicines', {
    name: 'ST Paracetamol',
    category: cat._id,
    mrp: 100,
    allowLooseSale: true,
    baseUnit: 'Tablet',
    unitsPerStrip: 10,
    stripSellingPrice: 100,
    tabletSellingPrice: 10,
  }, token);
  const medId = medRes.body.data._id;

  const inRes = await apiCall('POST', '/stock/in', {
    medicineId: medId, batchNumber: 'ST-B1', expiryDate: daysFromNow(250).toISOString(),
    quantity: 10, entryUnit: 'strip', purchasePrice: 70, mrp: 100,
  }, token);
  const batchId = inRes.body.data._id;
  assert.equal((await Batch.findById(batchId).lean()).quantity, 100);

  await t.test('ST01: Sell 5 tablets -> 95 remaining in DB', async () => {
    const r = await apiCall('POST', '/sales', { items: [{ medicineId: medId, billingUnit: 'tablet', quantity: 5 }] }, token);
    assert.equal(r.status, 201);
    assert.equal((await Batch.findById(batchId).lean()).quantity, 95);
  });

  await t.test('ST02: Sell 1 strip -> 85 remaining in DB', async () => {
    const r = await apiCall('POST', '/sales', { items: [{ medicineId: medId, billingUnit: 'strip', quantity: 1 }] }, token);
    assert.equal(r.status, 201);
    assert.equal((await Batch.findById(batchId).lean()).quantity, 85);
  });

  await t.test('ST03: Sell 2 strips -> 65 remaining in DB', async () => {
    const r = await apiCall('POST', '/sales', { items: [{ medicineId: medId, billingUnit: 'strip', quantity: 2 }] }, token);
    assert.equal(r.status, 201);
    assert.equal((await Batch.findById(batchId).lean()).quantity, 65);
  });

  await t.test('ST04: Sell 5 tablets -> 60 remaining in DB', async () => {
    const r = await apiCall('POST', '/sales', { items: [{ medicineId: medId, billingUnit: 'tablet', quantity: 5 }] }, token);
    assert.equal(r.status, 201);
    assert.equal((await Batch.findById(batchId).lean()).quantity, 60);
  });

  await t.test('ST05: Sell more than available stock -> Reject, stock stays 60', async () => {
    const r = await apiCall('POST', '/sales', { items: [{ medicineId: medId, billingUnit: 'tablet', quantity: 61 }] }, token);
    assert.equal(r.status, 400);
    assert.equal((await Batch.findById(batchId).lean()).quantity, 60);
  });

  await t.test('ST06 & ST07: Two batches FEFO deduction & insufficient combined stock rejection', async () => {
    const m2Res = await apiCall('POST', '/medicines', {
      name: 'ST FEFO Multi', category: cat._id, mrp: 100,
      allowLooseSale: true, baseUnit: 'Tablet', unitsPerStrip: 10, stripSellingPrice: 100, tabletSellingPrice: 10,
    }, token);
    const m2Id = m2Res.body.data._id;

    const bA = (await apiCall('POST', '/stock/in', {
      medicineId: m2Id, batchNumber: 'FEFO-A', expiryDate: daysFromNow(30).toISOString(),
      quantity: 20, entryUnit: 'unit', purchasePrice: 6, mrp: 10,
    }, token)).body.data._id;
    const bB = (await apiCall('POST', '/stock/in', {
      medicineId: m2Id, batchNumber: 'FEFO-B', expiryDate: daysFromNow(180).toISOString(),
      quantity: 50, entryUnit: 'unit', purchasePrice: 6, mrp: 10,
    }, token)).body.data._id;

    // ST06: Buy 25 tablets -> 20 from FEFO-A (0 left) + 5 from FEFO-B (45 left)
    const sale = await apiCall('POST', '/sales', { items: [{ medicineId: m2Id, billingUnit: 'tablet', quantity: 25 }] }, token);
    assert.equal(sale.status, 201);
    assert.equal((await Batch.findById(bA).lean()).quantity, 0);
    assert.equal((await Batch.findById(bB).lean()).quantity, 45);

    // ST07: Combined remaining is 45; request 46 -> reject and leave 45 untouched
    const over = await apiCall('POST', '/sales', { items: [{ medicineId: m2Id, billingUnit: 'tablet', quantity: 46 }] }, token);
    assert.equal(over.status, 400);
    assert.equal((await Batch.findById(bB).lean()).quantity, 45);
  });

  await t.test('ST08: Failed sale (post-deduction DB error) -> Rollback leaves zero deduction', async () => {
    const beforeQty = (await Batch.findById(batchId).lean()).quantity;
    const origCreate = Sale.create.bind(Sale);
    Sale.create = async () => {
      throw new Error('Simulated Sale write failure');
    };
    try {
      const failRes = await apiCall('POST', '/sales', { items: [{ medicineId: medId, billingUnit: 'tablet', quantity: 4 }] }, token);
      assert.equal(failRes.status, 500);
      assert.equal((await Batch.findById(batchId).lean()).quantity, beforeQty);
    } finally {
      Sale.create = origCreate;
    }
  });

  await t.test('ST09: Duplicate sale request (idempotencyKey) -> No duplicate deduction', async () => {
    const beforeQty = (await Batch.findById(batchId).lean()).quantity;
    const key = 'st09-idem-key';
    const first = await apiCall('POST', '/sales', {
      idempotencyKey: key,
      items: [{ medicineId: medId, billingUnit: 'tablet', quantity: 3 }],
    }, token);
    assert.equal(first.status, 201);

    const dup = await apiCall('POST', '/sales', {
      idempotencyKey: key,
      items: [{ medicineId: medId, billingUnit: 'tablet', quantity: 3 }],
    }, token);
    assert.equal(dup.status, 200);
    assert.equal(dup.body.data._id, first.body.data._id);
    assert.equal((await Batch.findById(batchId).lean()).quantity, beforeQty - 3);
  });

  await t.test('ST10: Concurrent billing -> No overselling', async () => {
    await Batch.updateOne({ _id: batchId }, { $set: { quantity: 6 } });
    const [r1, r2] = await Promise.all([
      apiCall('POST', '/sales', { items: [{ medicineId: medId, batchId, billingUnit: 'tablet', quantity: 5 }] }, token),
      apiCall('POST', '/sales', { items: [{ medicineId: medId, batchId, billingUnit: 'tablet', quantity: 5 }] }, token),
    ]);
    const sorted = [r1.status, r2.status].sort();
    assert.equal(sorted[0], 201);
    assert.ok([400, 409].includes(sorted[1]));
    assert.equal((await Batch.findById(batchId).lean()).quantity, 1);
  });
});
