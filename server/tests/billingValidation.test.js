import test from 'node:test';
import assert from 'node:assert/strict';
import jwt from 'jsonwebtoken';
import { validateBillingQty } from '../../client/src/utils/billingPricing.js';

let MongoMemoryReplSet = null;
try {
  ({ MongoMemoryReplSet } = await import('mongodb-memory-server'));
} catch {
  // handled via skip flag
}

const DAY_MS = 24 * 60 * 60 * 1000;
const daysFromNow = (d) => new Date(Date.now() + d * DAY_MS);

test('Billing Validation Tests (BV01–BV10)', { skip: !MongoMemoryReplSet }, async (t) => {
  const { default: mongoose } = await import('mongoose');
  const { default: express } = await import('express');
  const { default: routes } = await import('../routes/index.js');
  const { errorHandler } = await import('../middleware/error.js');
  const { requestTrace } = await import('../middleware/requestTrace.js');
  const Hospital = (await import('../models/Hospital.js')).default;
  const User = (await import('../models/User.js')).default;
  const Category = (await import('../models/Category.js')).default;
  const Batch = (await import('../models/Batch.js')).default;

  process.env.JWT_SECRET = 'test-billing-validation-secret';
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

  const hosp = await Hospital.create({ name: 'Validation Hosp', code: 'BV-01', status: 'approved', city: 'Rajkot', state: 'Gujarat' });
  const pharm = await User.create({ name: 'BV Pharm', email: 'bv.pharm@test.local', password: 'Password@123', role: 'pharmacist', hospital: hosp._id });
  const cat = await Category.create({ name: 'Validation Cat', hospital: hosp._id });
  const token = jwt.sign({ id: pharm._id }, process.env.JWT_SECRET, { expiresIn: '1h' });

  const looseMedRes = await apiCall('POST', '/medicines', {
    name: 'BV Loose Med',
    category: cat._id,
    mrp: 100,
    allowLooseSale: true,
    baseUnit: 'Tablet',
    unitsPerStrip: 10,
    stripSellingPrice: 100,
    tabletSellingPrice: 10,
  }, token);
  const looseId = looseMedRes.body.data._id;

  const nonLooseRes = await apiCall('POST', '/medicines', {
    name: 'BV Non-Loose Med',
    category: cat._id,
    unit: 'strip',
    mrp: 120,
    allowLooseSale: false,
  }, token);
  const nonLooseId = nonLooseRes.body.data._id;

  const b1 = await apiCall('POST', '/stock/in', {
    medicineId: looseId, batchNumber: 'BV-B1', expiryDate: daysFromNow(180).toISOString(),
    quantity: 15, entryUnit: 'unit', purchasePrice: 6, mrp: 10,
  }, token);
  const looseBatchId = b1.body.data._id;

  await apiCall('POST', '/stock/in', {
    medicineId: nonLooseId, batchNumber: 'BV-NB1', expiryDate: daysFromNow(180).toISOString(),
    quantity: 10, purchasePrice: 80, mrp: 120,
  }, token);

  await t.test('BV01: Quantity 0 -> Reject (frontend & backend)', async () => {
    assert.equal(validateBillingQty(0).valid, false);
    const res = await apiCall('POST', '/sales', { items: [{ medicineId: looseId, billingUnit: 'tablet', quantity: 0 }] }, token);
    assert.equal(res.status, 400);
  });

  await t.test('BV02: Negative quantity -> Reject (frontend & backend)', async () => {
    assert.equal(validateBillingQty(-5).valid, false);
    const res = await apiCall('POST', '/sales', { items: [{ medicineId: looseId, billingUnit: 'tablet', quantity: -5 }] }, token);
    assert.equal(res.status, 400);
  });

  await t.test('BV03: Empty quantity -> Reject (frontend & backend)', async () => {
    assert.equal(validateBillingQty('').valid, false);
    const res = await apiCall('POST', '/sales', { items: [{ medicineId: looseId, billingUnit: 'tablet', quantity: '' }] }, token);
    assert.equal(res.status, 400);
  });

  await t.test('BV04: Decimal tablet quantity -> Reject (frontend & backend)', async () => {
    assert.equal(validateBillingQty(2.5).valid, false);
    const res = await apiCall('POST', '/sales', { items: [{ medicineId: looseId, billingUnit: 'tablet', quantity: 2.5 }] }, token);
    assert.equal(res.status, 400);
  });

  await t.test('BV05: Quantity exceeds stock -> Reject', async () => {
    const res = await apiCall('POST', '/sales', { items: [{ medicineId: looseId, billingUnit: 'tablet', quantity: 16 }] }, token);
    assert.equal(res.status, 400);
    assert.equal((await Batch.findById(looseBatchId).lean()).quantity, 15);
  });

  await t.test('BV06: Invalid billing unit -> Reject', async () => {
    const res = await apiCall('POST', '/sales', { items: [{ medicineId: looseId, billingUnit: 'carton', quantity: 1 }] }, token);
    assert.equal(res.status, 400);
  });

  await t.test('BV07: Tablet sale without loose permission -> Reject', async () => {
    const res = await apiCall('POST', '/sales', { items: [{ medicineId: nonLooseId, billingUnit: 'tablet', quantity: 1 }] }, token);
    assert.equal(res.status, 400);
  });

  await t.test('BV08 & BV09: Client sends modified unitPrice and modified total -> Backend ignores and recalculates', async () => {
    const res = await apiCall('POST', '/sales', {
      subtotal: 1,
      total: 1,
      items: [{
        medicineId: looseId,
        billingUnit: 'tablet',
        quantity: 5,
        unitPrice: 1,
        lineTotal: 5,
      }],
    }, token);
    assert.equal(res.status, 201);
    assert.equal(res.body.data.items[0].unitPrice, 10);
    assert.equal(res.body.data.items[0].lineTotal, 50);
    assert.equal(res.body.data.subtotal, 50);
    assert.equal(res.body.data.total, 50);
  });

  await t.test('BV10: Missing medicine ID -> Reject', async () => {
    const res = await apiCall('POST', '/sales', { items: [{ billingUnit: 'tablet', quantity: 2 }] }, token);
    assert.equal(res.status, 400);
  });
});
