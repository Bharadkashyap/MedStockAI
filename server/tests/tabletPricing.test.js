import test from 'node:test';
import assert from 'node:assert/strict';
import jwt from 'jsonwebtoken';
import { resolveBillingLineSpec, splitPaiseAcrossChunks } from '../utils/packaging.js';
import { allocatePoolLines, computeBillSummary, getMedUnitPricing } from '../../client/src/utils/billingPricing.js';

let MongoMemoryReplSet = null;
try {
  ({ MongoMemoryReplSet } = await import('mongodb-memory-server'));
} catch {
  // handled via skip flag
}

const DAY_MS = 24 * 60 * 60 * 1000;
const daysFromNow = (d) => new Date(Date.now() + d * DAY_MS);

test('Shared Frontend & Backend Tablet Pricing Tests (PR01–PR10)', { skip: !MongoMemoryReplSet }, async (t) => {
  const { default: mongoose } = await import('mongoose');
  const { default: express } = await import('express');
  const { default: routes } = await import('../routes/index.js');
  const { errorHandler } = await import('../middleware/error.js');
  const { requestTrace } = await import('../middleware/requestTrace.js');
  const Hospital = (await import('../models/Hospital.js')).default;
  const User = (await import('../models/User.js')).default;
  const Category = (await import('../models/Category.js')).default;

  process.env.JWT_SECRET = 'test-tablet-pricing-secret';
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

  const hosp = await Hospital.create({ name: 'Pricing Hospital', code: 'PR-01', status: 'approved', city: 'Rajkot', state: 'Gujarat' });
  const pharm = await User.create({ name: 'Pricing Pharm', email: 'pr.pharm@test.local', password: 'Password@123', role: 'pharmacist', hospital: hosp._id });
  const cat = await Category.create({ name: 'Pricing Category', hospital: hosp._id });
  const token = jwt.sign({ id: pharm._id }, process.env.JWT_SECRET, { expiresIn: '1h' });

  const pcmRes = await apiCall('POST', '/medicines', {
    name: 'Paracetamol Pricing',
    category: cat._id,
    mrp: 100,
    allowLooseSale: true,
    baseUnit: 'Tablet',
    unitsPerStrip: 10,
    stripSellingPrice: 100,
    tabletSellingPrice: 10,
  }, token);
  assert.equal(pcmRes.status, 201);
  const pcm = pcmRes.body.data;

  const amoxRes = await apiCall('POST', '/medicines', {
    name: 'Amox Decimal Pricing',
    category: cat._id,
    mrp: 33.3,
    allowLooseSale: true,
    baseUnit: 'Capsule',
    unitsPerStrip: 10,
    stripSellingPrice: 33.3,
    tabletSellingPrice: 3.33,
  }, token);
  assert.equal(amoxRes.status, 201);
  const amox = amoxRes.body.data;

  await apiCall('POST', '/stock/in', {
    medicineId: pcm._id, batchNumber: 'PR-PCM-1', expiryDate: daysFromNow(200).toISOString(),
    quantity: 20, entryUnit: 'strip', purchasePrice: 70, mrp: 100,
  }, token);
  await apiCall('POST', '/stock/in', {
    medicineId: amox._id, batchNumber: 'PR-AMX-1', expiryDate: daysFromNow(200).toISOString(),
    quantity: 10, entryUnit: 'strip', purchasePrice: 20, mrp: 33.3,
  }, token);

  const mockBatches = [{ _id: 'b1', batchNumber: 'PR-PCM-1', quantity: 200, reservedQuantity: 0, availableQuantity: 200, mrp: 10 }];

  const checkBoth = async (label, items, expectedTotal) => {
    const uiLines = allocatePoolLines(items.map((it, idx) => ({
      lineKey: String(idx),
      med: it.med,
      qty: it.quantity,
      batches: mockBatches,
      batchId: '',
      billingUnit: it.billingUnit,
    })));
    const uiSummary = computeBillSummary(uiLines, 0);
    assert.equal(uiSummary.total, expectedTotal, `Frontend ${label}`);

    const apiRes = await apiCall('POST', '/sales', {
      customerName: label,
      items: items.map((it) => ({ medicineId: it.med._id, billingUnit: it.billingUnit, quantity: it.quantity })),
    }, token);
    assert.equal(apiRes.status, 201, `API ${label}: ${JSON.stringify(apiRes.body)}`);
    assert.equal(apiRes.body.data.total, expectedTotal, `Backend ${label}`);
  };

  await t.test('PR01: 1 tablet at ₹10 -> ₹10', () => checkBoth('PR01', [{ med: pcm, billingUnit: 'tablet', quantity: 1 }], 10));
  await t.test('PR02: 5 tablets at ₹10 -> ₹50', () => checkBoth('PR02', [{ med: pcm, billingUnit: 'tablet', quantity: 5 }], 50));
  await t.test('PR03: 10 tablets at ₹10 -> ₹100', () => checkBoth('PR03', [{ med: pcm, billingUnit: 'tablet', quantity: 10 }], 100));
  await t.test('PR04: 1 strip at ₹100 -> ₹100', () => checkBoth('PR04', [{ med: pcm, billingUnit: 'strip', quantity: 1 }], 100));
  await t.test('PR05: 2 strips at ₹100 -> ₹200', () => checkBoth('PR05', [{ med: pcm, billingUnit: 'strip', quantity: 2 }], 200));
  await t.test('PR06: 1 strip + 5 tablets -> ₹150', () => checkBoth('PR06', [
    { med: pcm, billingUnit: 'strip', quantity: 1 },
    { med: pcm, billingUnit: 'tablet', quantity: 5 },
  ], 150));

  await t.test('PR07: Switch Tablet to Strip -> Recalculate immediately', () => {
    assert.equal(getMedUnitPricing(pcm).tabletPrice, 10);
    assert.equal(getMedUnitPricing(pcm).stripPrice, 100);
    const asTablet = allocatePoolLines([{ lineKey: 'k1', med: pcm, qty: 2, batches: mockBatches, batchId: '', billingUnit: 'tablet' }]);
    assert.equal(computeBillSummary(asTablet, 0).total, 20);
    const switchedToStrip = allocatePoolLines([{ lineKey: 'k2', med: pcm, qty: 2, batches: mockBatches, batchId: '', billingUnit: 'strip' }]);
    assert.equal(switchedToStrip[0].unitPrice, 100);
    assert.equal(computeBillSummary(switchedToStrip, 0).total, 200);
  });

  await t.test('PR08: Change quantity -> Recalculate immediately', () => {
    for (const [qty, exp] of [[1, 10], [4, 40], [7, 70], [12, 120]]) {
      const lines = allocatePoolLines([{ lineKey: 'q', med: pcm, qty, batches: mockBatches, batchId: '', billingUnit: 'tablet' }]);
      assert.equal(computeBillSummary(lines, 0).total, exp);
    }
  });

  await t.test('PR09: Multiple medicines -> Correct grand total', () => checkBoth('PR09', [
    { med: pcm, billingUnit: 'strip', quantity: 1 }, // 100
    { med: pcm, billingUnit: 'tablet', quantity: 3 }, // 30
    { med: amox, billingUnit: 'tablet', quantity: 2 }, // 6.66
  ], 136.66));

  await t.test('PR10: Decimal monetary price -> Correct rounding (₹3.33 × 3 = ₹9.99, paise chunk split)', async () => {
    const spec = resolveBillingLineSpec(amox, { billingUnit: 'tablet', quantity: 3 });
    assert.equal(spec.totalPaise, 999);
    assert.equal(spec.lineTotal, 9.99);
    const split = splitPaiseAcrossChunks(999, [2, 1]);
    assert.equal(split.reduce((s, n) => s + n, 0), 999);

    await checkBoth('PR10', [{ med: amox, billingUnit: 'tablet', quantity: 3 }], 9.99);
  });
});
