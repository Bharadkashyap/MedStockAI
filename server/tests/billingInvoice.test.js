import test from 'node:test';
import assert from 'node:assert/strict';
import jwt from 'jsonwebtoken';
import { formatInvoiceLineDisplay } from '../../client/src/utils/billingPricing.js';

let MongoMemoryReplSet = null;
try {
  ({ MongoMemoryReplSet } = await import('mongodb-memory-server'));
} catch {
  // handled via skip flag
}

const DAY_MS = 24 * 60 * 60 * 1000;
const daysFromNow = (d) => new Date(Date.now() + d * DAY_MS);

test('Billing Invoice & Sales History Tests (INV01–INV07)', { skip: !MongoMemoryReplSet }, async (t) => {
  const { default: mongoose } = await import('mongoose');
  const { default: express } = await import('express');
  const { default: routes } = await import('../routes/index.js');
  const { errorHandler } = await import('../middleware/error.js');
  const { requestTrace } = await import('../middleware/requestTrace.js');
  const Hospital = (await import('../models/Hospital.js')).default;
  const User = (await import('../models/User.js')).default;
  const Category = (await import('../models/Category.js')).default;

  process.env.JWT_SECRET = 'test-billing-invoice-secret';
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

  const hosp = await Hospital.create({ name: 'Invoice Hosp', code: 'INV-01', status: 'approved', city: 'Rajkot', state: 'Gujarat' });
  const pharm = await User.create({ name: 'Invoice Pharm', email: 'inv.pharm@test.local', password: 'Password@123', role: 'pharmacist', hospital: hosp._id });
  const cat = await Category.create({ name: 'Invoice Cat', hospital: hosp._id });
  const token = jwt.sign({ id: pharm._id }, process.env.JWT_SECRET, { expiresIn: '1h' });

  const medRes = await apiCall('POST', '/medicines', {
    name: 'Paracetamol',
    strength: '500mg',
    category: cat._id,
    mrp: 100,
    allowLooseSale: true,
    baseUnit: 'Tablet',
    unitsPerStrip: 10,
    stripSellingPrice: 100,
    tabletSellingPrice: 10,
  }, token);
  const medId = medRes.body.data._id;

  await apiCall('POST', '/stock/in', {
    medicineId: medId,
    batchNumber: 'INV-B1',
    expiryDate: daysFromNow(240).toISOString(),
    quantity: 10,
    entryUnit: 'strip',
    purchasePrice: 70,
    mrp: 100,
  }, token);

  let tabSaleId = null;
  let stripSaleId = null;
  let mixedSaleId = null;

  await t.test('INV01: Five tablets display as 5 tablets (never 5 strips)', async () => {
    const res = await apiCall('POST', '/sales', {
      customerName: 'INV01 Buyer',
      items: [{ medicineId: medId, billingUnit: 'tablet', quantity: 5 }],
    }, token);
    assert.equal(res.status, 201);
    tabSaleId = res.body.data._id;

    const line = res.body.data.items[0];
    assert.equal(line.billingUnit, 'tablet');
    assert.equal(line.billedQuantity, 5);
    const fmt = formatInvoiceLineDisplay(line);
    assert.equal(fmt.displayQty, '5 Tablets');
    assert.equal(fmt.packLabel, 'Pack: 10/strip');
    assert.equal(fmt.rate, 10);
    assert.equal(fmt.lineTotal, 50);
  });

  await t.test('INV02: One strip displays as 1 strip (10 tabs)', async () => {
    const res = await apiCall('POST', '/sales', {
      customerName: 'INV02 Buyer',
      items: [{ medicineId: medId, billingUnit: 'strip', quantity: 1 }],
    }, token);
    assert.equal(res.status, 201);
    stripSaleId = res.body.data._id;

    const line = res.body.data.items[0];
    assert.equal(line.billingUnit, 'strip');
    assert.equal(line.billedQuantity, 1);
    assert.equal(line.quantity, 10);
    const fmt = formatInvoiceLineDisplay(line);
    assert.equal(fmt.displayQty, '1 Strip (10 tabs)');
    assert.equal(fmt.rate, 100);
    assert.equal(fmt.lineTotal, 100);
  });

  await t.test('INV03, INV04, INV05 & INV06: Mixed tablet and strip sales, per-unit price, line total & grand total match backend', async () => {
    const res = await apiCall('POST', '/sales', {
      customerName: 'INV03 Buyer',
      discount: 10,
      items: [
        { medicineId: medId, billingUnit: 'strip', quantity: 1 },
        { medicineId: medId, billingUnit: 'tablet', quantity: 5 },
      ],
    }, token);
    assert.equal(res.status, 201);
    mixedSaleId = res.body.data._id;

    const inv = (await apiCall('GET', `/sales/${mixedSaleId}`, undefined, token)).body.data;
    assert.equal(inv.items.length, 2);

    const sLine = inv.items.find((l) => l.billingUnit === 'strip');
    const tLine = inv.items.find((l) => l.billingUnit === 'tablet');
    assert.equal(formatInvoiceLineDisplay(sLine).displayQty, '1 Strip (10 tabs)');
    assert.equal(sLine.unitPrice, 100);
    assert.equal(sLine.lineTotal, 100);

    assert.equal(formatInvoiceLineDisplay(tLine).displayQty, '5 Tablets');
    assert.equal(tLine.unitPrice, 10);
    assert.equal(tLine.lineTotal, 50);

    assert.equal(inv.subtotal, 150);
    assert.equal(inv.discount, 10);
    assert.equal(inv.total, 140);
  });

  await t.test('INV07: Sales history stores correct billing unit and quantity', async () => {
    const listRes = await apiCall('GET', '/sales?limit=20', undefined, token);
    assert.equal(listRes.status, 200);

    const fiveTabRow = listRes.body.data.find((s) => String(s._id) === String(tabSaleId));
    assert.ok(fiveTabRow);
    assert.equal(fiveTabRow.items[0].billingUnit, 'tablet');
    assert.equal(fiveTabRow.items[0].billedQuantity, 5);
    assert.equal(fiveTabRow.items[0].unitPrice, 10);
    assert.equal(fiveTabRow.items[0].lineTotal, 50);

    const oneStripRow = listRes.body.data.find((s) => String(s._id) === String(stripSaleId));
    assert.ok(oneStripRow);
    assert.equal(oneStripRow.items[0].billingUnit, 'strip');
    assert.equal(oneStripRow.items[0].billedQuantity, 1);
    assert.equal(oneStripRow.items[0].quantity, 10);
    assert.equal(oneStripRow.items[0].unitPrice, 100);
    assert.equal(oneStripRow.items[0].lineTotal, 100);
  });
});
