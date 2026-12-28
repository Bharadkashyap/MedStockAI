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

test('Medicine Packaging Configuration Tests (MP01–MP10)', { skip: !MongoMemoryReplSet }, async (t) => {
  const { default: mongoose } = await import('mongoose');
  const { default: express } = await import('express');
  const { default: routes } = await import('../routes/index.js');
  const { errorHandler } = await import('../middleware/error.js');
  const { requestTrace } = await import('../middleware/requestTrace.js');
  const Hospital = (await import('../models/Hospital.js')).default;
  const User = (await import('../models/User.js')).default;
  const Category = (await import('../models/Category.js')).default;

  process.env.JWT_SECRET = 'test-med-packaging-secret';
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

  const hosp = await Hospital.create({
    name: 'Packaging Test Hospital',
    code: 'PKG-01',
    status: 'approved',
    city: 'Rajkot',
    state: 'Gujarat',
  });
  const pharm = await User.create({
    name: 'Packaging Pharmacist',
    email: 'pkg.pharm@test.local',
    password: 'Password@123',
    role: 'pharmacist',
    hospital: hosp._id,
  });
  const cat = await Category.create({ name: 'Packaging Tablets', hospital: hosp._id });
  const token = jwt.sign({ id: pharm._id }, process.env.JWT_SECRET, { expiresIn: '1h' });

  let mp01Id = null;

  await t.test('MP01: Strip price ₹100, 10 tablets -> Tablet price ₹10', async () => {
    const res = await apiCall('POST', '/medicines', {
      name: 'MP01 Paracetamol',
      category: cat._id,
      mrp: 100,
      allowLooseSale: true,
      baseUnit: 'Tablet',
      unitsPerStrip: 10,
      stripSellingPrice: 100,
    }, token);
    assert.equal(res.status, 201);
    assert.equal(res.body.data.stripSellingPrice, 100);
    assert.equal(res.body.data.unitsPerStrip, 10);
    assert.equal(res.body.data.tabletSellingPrice, 10);
    mp01Id = res.body.data._id;
  });

  await t.test('MP02: Strip price ₹150, 10 tablets -> Tablet price ₹15', async () => {
    const res = await apiCall('POST', '/medicines', {
      name: 'MP02 Ibuprofen',
      category: cat._id,
      mrp: 150,
      allowLooseSale: true,
      baseUnit: 'Tablet',
      unitsPerStrip: 10,
      stripSellingPrice: 150,
    }, token);
    assert.equal(res.status, 201);
    assert.equal(res.body.data.tabletSellingPrice, 15);
  });

  await t.test('MP03: Strip price ₹100, 20 tablets -> Tablet price ₹5', async () => {
    const res = await apiCall('POST', '/medicines', {
      name: 'MP03 Cetirizine',
      category: cat._id,
      mrp: 100,
      allowLooseSale: true,
      baseUnit: 'Tablet',
      unitsPerStrip: 20,
      stripSellingPrice: 100,
    }, token);
    assert.equal(res.status, 201);
    assert.equal(res.body.data.tabletSellingPrice, 5);
  });

  await t.test('MP04: Change strip price -> Tablet price recalculates', async () => {
    const upd = await apiCall('PUT', `/medicines/${mp01Id}`, {
      name: 'MP01 Paracetamol',
      category: cat._id,
      mrp: 150,
      allowLooseSale: true,
      baseUnit: 'Tablet',
      unitsPerStrip: 10,
      stripSellingPrice: 150,
    }, token);
    assert.equal(upd.status, 200);
    assert.equal(upd.body.data.stripSellingPrice, 150);
    assert.equal(upd.body.data.tabletSellingPrice, 15);
  });

  await t.test('MP05 & MP06: Enable loose selling on existing medicine & verify persistence across reload', async () => {
    const legacyRes = await apiCall('POST', '/medicines', {
      name: 'MP05 Legacy Amox',
      category: cat._id,
      dosageForm: 'Capsule',
      unit: 'strip',
      mrp: 100,
      allowLooseSale: false,
    }, token);
    assert.equal(legacyRes.status, 201);
    const id = legacyRes.body.data._id;

    const enableRes = await apiCall('PUT', `/medicines/${id}`, {
      name: 'MP05 Legacy Amox',
      category: cat._id,
      mrp: 100,
      allowLooseSale: true,
      baseUnit: 'Capsule',
      unitsPerStrip: 10,
      stripsPerBox: 12,
      stripSellingPrice: 100,
    }, token);
    assert.equal(enableRes.status, 200);
    assert.equal(enableRes.body.data.tabletSellingPrice, 10);

    // MP06: Reload via GET /medicines/:id and confirm persisted packaging
    const reload = await apiCall('GET', `/medicines/${id}`, undefined, token);
    assert.equal(reload.status, 200);
    assert.equal(reload.body.data.allowLooseSale, true);
    assert.equal(reload.body.data.baseUnit, 'Capsule');
    assert.equal(reload.body.data.unitsPerStrip, 10);
    assert.equal(reload.body.data.stripsPerBox, 12);
    assert.equal(reload.body.data.stripSellingPrice, 100);
    assert.equal(reload.body.data.tabletSellingPrice, 10);
  });

  await t.test('MP07: Units per strip = 0 -> Validation error', async () => {
    const res = await apiCall('POST', '/medicines', {
      name: 'MP07 Zero Units',
      category: cat._id,
      mrp: 100,
      allowLooseSale: true,
      unitsPerStrip: 0,
    }, token);
    assert.equal(res.status, 400);
  });

  await t.test('MP08: Negative strip price -> Validation error', async () => {
    const res = await apiCall('POST', '/medicines', {
      name: 'MP08 Neg Price',
      category: cat._id,
      mrp: 100,
      allowLooseSale: true,
      unitsPerStrip: 10,
      stripSellingPrice: -10,
    }, token);
    assert.equal(res.status, 400);
  });

  await t.test('MP09: Missing packaging values -> Safe validation & derived defaults', async () => {
    const res = await apiCall('POST', '/medicines', {
      name: 'MP09 Defaulted',
      category: cat._id,
      mrp: 80,
      allowLooseSale: true,
      // omit baseUnit, unitsPerStrip, stripSellingPrice, tabletSellingPrice
    }, token);
    assert.equal(res.status, 201);
    assert.equal(res.body.data.baseUnit, 'Tablet');
    assert.equal(res.body.data.unitsPerStrip, 10);
    assert.equal(res.body.data.stripSellingPrice, 80);
    assert.equal(res.body.data.tabletSellingPrice, 8);
  });

  await t.test('MP10: Loose selling disabled -> Existing billing behavior preserved', async () => {
    const std = await apiCall('POST', '/medicines', {
      name: 'MP10 Standard Strip',
      category: cat._id,
      unit: 'strip',
      mrp: 120,
      allowLooseSale: false,
    }, token);
    assert.equal(std.status, 201);
    const medId = std.body.data._id;

    await apiCall('POST', '/stock/in', {
      medicineId: medId,
      batchNumber: 'MP10-B1',
      expiryDate: daysFromNow(180).toISOString(),
      quantity: 10,
      purchasePrice: 80,
      mrp: 120,
    }, token);

    const looseReject = await apiCall('POST', '/sales', {
      items: [{ medicineId: medId, billingUnit: 'tablet', quantity: 2 }],
    }, token);
    assert.equal(looseReject.status, 400);

    const stripOk = await apiCall('POST', '/sales', {
      items: [{ medicineId: medId, billingUnit: 'strip', quantity: 2 }],
    }, token);
    assert.equal(stripOk.status, 201);
    assert.equal(stripOk.body.data.total, 240);
  });
});
