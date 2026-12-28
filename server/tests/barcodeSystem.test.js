import test from 'node:test';
import assert from 'node:assert/strict';
import jwt from 'jsonwebtoken';
import { encodeCode128B } from '../../client/src/utils/barcode.js';

let MongoMemoryReplSet = null;
try {
  ({ MongoMemoryReplSet } = await import('mongodb-memory-server'));
} catch {
  // handled below
}

const DAY_MS = 24 * 60 * 60 * 1000;
const daysFromNow = (d) => new Date(Date.now() + d * DAY_MS);

// ------------------------------------------------------------------------------------------------ 1. UNIT TESTS (CODE 128B ENCODER)
test('Code 128B Barcode Encoder Unit Tests', async (t) => {
  await t.test('Encodes alphanumeric internal batch & EAN barcodes into valid Code 128B patterns', () => {
    const res1 = encodeCode128B('MSB-APH0-PCM100-A1B2C3');
    assert.ok(res1);
    assert.equal(res1.text, 'MSB-APH0-PCM100-A1B2C3');
    assert.ok(res1.bars.length > 20);
    assert.ok(res1.totalWidth > 100);

    const res2 = encodeCode128B('8901234567890');
    assert.ok(res2);
    assert.equal(res2.text, '8901234567890');
  });

  await t.test('Returns null for empty barcode values', () => {
    assert.equal(encodeCode128B(''), null);
    assert.equal(encodeCode128B('   '), null);
    assert.equal(encodeCode128B(null), null);
  });
});

// ------------------------------------------------------------------------------------------------ 2. INTEGRATION TESTS
test('Barcode Inventory & Billing Integration Tests', { skip: !MongoMemoryReplSet }, async (t) => {
  const { default: mongoose } = await import('mongoose');
  const { default: express } = await import('express');
  const { default: routes } = await import('../routes/index.js');
  const { errorHandler } = await import('../middleware/error.js');
  const { requestTrace } = await import('../middleware/requestTrace.js');
  const Hospital = (await import('../models/Hospital.js')).default;
  const User = (await import('../models/User.js')).default;
  const Category = (await import('../models/Category.js')).default;
  const Medicine = (await import('../models/Medicine.js')).default;
  const Batch = (await import('../models/Batch.js')).default;
  const StockMovement = (await import('../models/StockMovement.js')).default;
  const AuditLog = (await import('../models/AuditLog.js')).default;

  process.env.JWT_SECRET = 'test-barcode-system-secret-key';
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
    try { json = JSON.parse(text); } catch { json = { raw: text }; }
    return { status: res.status, body: json };
  };

  // Seed two hospitals to test multi-hospital tenant isolation
  const hospA = await Hospital.create({
    name: 'Apex Medical Center',
    code: 'APX-01',
    status: 'approved',
    city: 'Rajkot',
    state: 'Gujarat',
  });
  const hospB = await Hospital.create({
    name: 'Beacon Care Hospital',
    code: 'BCN-02',
    status: 'approved',
    city: 'Surat',
    state: 'Gujarat',
  });

  const pharmA = await User.create({
    name: 'Pharmacist A',
    email: 'pharma.a@test.local',
    password: 'Password@123',
    role: 'pharmacist',
    hospital: hospA._id,
  });
  const pharmB = await User.create({
    name: 'Pharmacist B',
    email: 'pharma.b@test.local',
    password: 'Password@123',
    role: 'pharmacist',
    hospital: hospB._id,
  });
  const bloodA = await User.create({
    name: 'Blood Bank A',
    email: 'blood.a@test.local',
    password: 'Password@123',
    role: 'blood_bank_staff',
    hospital: hospA._id,
  });

  const catA = await Category.create({ name: 'Analgesics', hospital: hospA._id });
  const catB = await Category.create({ name: 'Analgesics', hospital: hospB._id });

  const sign = (id) => jwt.sign({ id }, process.env.JWT_SECRET, { expiresIn: '1h' });
  const tokenA = sign(pharmA._id);
  const tokenB = sign(pharmB._id);
  const bloodTokenA = sign(bloodA._id);

  let medParacetamolId = null;
  let medAmoxicillinId = null;
  let batch1Id = null;
  let batch2Id = null;
  let batch1Barcode = null;
  let batch2Barcode = null;

  await t.test('1, 2 & 3. Barcode registration, existing recognition, and duplicate barcode prevention', async () => {
    // Unknown barcode lookup before registration
    const checkUnknown = await apiCall('GET', '/medicines/barcode/8901234560001', null, tokenA);
    assert.equal(checkUnknown.status, 200);
    assert.equal(checkUnknown.body.data.found, false);

    // Register medicine with manufacturer barcode
    const createRes = await apiCall('POST', '/medicines', {
      name: 'Paracetamol',
      genericName: 'Acetaminophen',
      category: catA._id,
      manufacturer: 'Cipla',
      strength: '500 mg',
      mrp: 30,
      reorderLevel: 10,
      barcode: '8901234560001',
    }, tokenA);
    assert.equal(createRes.status, 201);
    medParacetamolId = createRes.body.data._id;

    // Existing barcode lookup automatically identifies it
    const checkFound = await apiCall('GET', '/medicines/barcode/8901234560001', null, tokenA);
    assert.equal(checkFound.status, 200);
    assert.equal(checkFound.body.data.found, true);
    assert.equal(checkFound.body.data.medicine._id, medParacetamolId);

    // Duplicate barcode in same hospital is rejected (409)
    const dupRes = await apiCall('POST', '/medicines', {
      name: 'Dolo',
      category: catA._id,
      mrp: 35,
      barcode: '8901234560001',
    }, tokenA);
    assert.equal(dupRes.status, 409);

    // Second product for multi-product scanning test
    const med2Res = await apiCall('POST', '/medicines', {
      name: 'Amoxicillin',
      category: catA._id,
      manufacturer: 'Sun Pharma',
      strength: '250 mg',
      mrp: 80,
      reorderLevel: 5,
      barcode: '8901234560002',
    }, tokenA);
    assert.equal(med2Res.status, 201);
    medAmoxicillinId = med2Res.body.data._id;

    // Unauthorized role cannot register medicines
    assert.equal((await apiCall('POST', '/medicines', {
      name: 'Unauthorized',
      category: catA._id,
      mrp: 10,
      barcode: '890999',
    }, bloodTokenA)).status, 403);
  });

  await t.test('4 & 5. Internal batch barcode generation keeps batch & manufacturer barcodes separate + legacy generation', async () => {
    // Stock in Batch 1 (earlier expiry -> FEFO first)
    const in1 = await apiCall('POST', '/stock/in', {
      medicineId: medParacetamolId,
      batchNumber: 'PCM-EARLY',
      expiryDate: daysFromNow(45).toISOString(),
      quantity: 10,
      purchasePrice: 18,
      mrp: 30,
    }, tokenA);
    assert.equal(in1.status, 201);
    batch1Id = in1.body.data._id;
    batch1Barcode = in1.body.data.internalBarcode;
    assert.ok(batch1Barcode && batch1Barcode.startsWith('MSB-'));
    assert.notEqual(batch1Barcode, '8901234560001');

    // Stock in Batch 2 (later expiry -> FEFO second)
    const in2 = await apiCall('POST', '/stock/in', {
      medicineId: medParacetamolId,
      batchNumber: 'PCM-LATER',
      expiryDate: daysFromNow(180).toISOString(),
      quantity: 20,
      purchasePrice: 18,
      mrp: 30,
    }, tokenA);
    assert.equal(in2.status, 201);
    batch2Id = in2.body.data._id;
    batch2Barcode = in2.body.data.internalBarcode;
    assert.ok(batch2Barcode && batch2Barcode.startsWith('MSB-'));
    assert.notEqual(batch1Barcode, batch2Barcode);

    // Stock in Amoxicillin
    const inAmx = await apiCall('POST', '/stock/in', {
      medicineId: medAmoxicillinId,
      batchNumber: 'AMX-01',
      expiryDate: daysFromNow(120).toISOString(),
      quantity: 15,
      purchasePrice: 50,
      mrp: 80,
    }, tokenA);
    assert.equal(inAmx.status, 201);

    // Legacy batch without internalBarcode gets one generated via POST /stock/batches/:id/barcode
    const legacyBatch = await Batch.create({
      hospital: hospA._id,
      medicine: medAmoxicillinId,
      batchNumber: 'AMX-LEGACY',
      expiryDate: daysFromNow(200),
      purchasePrice: 50,
      mrp: 80,
      quantity: 5,
      initialQuantity: 5,
    });
    assert.equal(legacyBatch.internalBarcode, undefined);

    const genRes = await apiCall('POST', `/stock/batches/${legacyBatch._id}/barcode`, null, tokenA);
    assert.equal(genRes.status, 201);
    assert.ok(genRes.body.data.internalBarcode.startsWith('MSB-'));
  });

  await t.test('6, 7 & 8. Unknown barcode, batch/product scan distinction, multi-product & multi-batch FEFO billing', async () => {
    // Unknown barcode returns 404 cleanly
    const unknownScan = await apiCall('GET', '/scan/UNKNOWN-BARCODE-999', null, tokenA);
    assert.equal(unknownScan.status, 404);

    // Scanning manufacturer barcode returns medicine + FEFO sellableBatches
    const prodScan = await apiCall('GET', '/scan/8901234560001', null, tokenA);
    assert.equal(prodScan.status, 200);
    assert.equal(prodScan.body.data.matchedBy, 'manufacturer_barcode');
    assert.equal(prodScan.body.data.sellableBatches.length, 2);
    assert.equal(prodScan.body.data.sellableBatches[0].batchNumber, 'PCM-EARLY');
    assert.equal(prodScan.body.data.sellableBatches[0].sellFirst, true);

    // Scanning internal batch barcode returns exact batch + hospital metadata
    const batchScan = await apiCall('GET', `/scan/${batch2Barcode}`, null, tokenA);
    assert.equal(batchScan.status, 200);
    assert.equal(batchScan.body.data.matchedBy, 'internal_batch_barcode');
    assert.equal(batchScan.body.data.matchedBatch._id, batch2Id);
    assert.equal(batchScan.body.data.matchedBatch.hospital.code, 'APX-01');

    // Multi-product + multi-batch FEFO billing (Paracetamol qty 14 spans 10 from PCM-EARLY + 4 from PCM-LATER)
    const idem = 'bill-barcode-test-001';
    const saleRes = await apiCall('POST', '/sales', {
      items: [
        { medicineId: medParacetamolId, quantity: 14 },
        { medicineId: medAmoxicillinId, quantity: 2 },
      ],
      discount: 10,
      paymentMethod: 'upi',
      idempotencyKey: idem,
    }, tokenA);
    assert.equal(saleRes.status, 201);

    const lines = saleRes.body.data.items;
    assert.equal(lines.length, 3);
    assert.equal(lines[0].batchNumber, 'PCM-EARLY');
    assert.equal(lines[0].quantity, 10);
    assert.equal(lines[1].batchNumber, 'PCM-LATER');
    assert.equal(lines[1].quantity, 4);
    assert.equal(lines[2].batchNumber, 'AMX-01');
    assert.equal(lines[2].quantity, 2);

    // Verify DB quantities & movements
    assert.equal((await Batch.findById(batch1Id)).quantity, 0);
    assert.equal((await Batch.findById(batch2Id)).quantity, 16);
    const mvCount = await StockMovement.countDocuments({ 'reference.id': saleRes.body.data._id, type: 'sale_out' });
    assert.equal(mvCount, 3);

    // 12. Duplicate billing prevention with same idempotencyKey
    const dupSale = await apiCall('POST', '/sales', {
      items: [
        { medicineId: medParacetamolId, quantity: 14 },
        { medicineId: medAmoxicillinId, quantity: 2 },
      ],
      discount: 10,
      paymentMethod: 'upi',
      idempotencyKey: idem,
    }, tokenA);
    assert.equal(dupSale.status, 200);
    assert.equal(dupSale.body.duplicate, true);
    assert.equal((await Batch.findById(batch2Id)).quantity, 16, 'Duplicate submission must not double-deduct stock');
  });

  await t.test('9 & 10. Expired, quarantined, reserved, and insufficient stock rejection', async () => {
    const expBatch = await Batch.create({
      hospital: hospA._id,
      medicine: medParacetamolId,
      batchNumber: 'PCM-EXPIRED',
      internalBarcode: 'MSB-APX0-EXP-111111',
      expiryDate: daysFromNow(-5),
      purchasePrice: 18,
      mrp: 30,
      quantity: 25,
      initialQuantity: 25,
    });
    const quarBatch = await Batch.create({
      hospital: hospA._id,
      medicine: medParacetamolId,
      batchNumber: 'PCM-QUAR',
      internalBarcode: 'MSB-APX0-QUAR-222222',
      expiryDate: daysFromNow(90),
      purchasePrice: 18,
      mrp: 30,
      quantity: 25,
      initialQuantity: 25,
      status: 'quarantined',
      isQuarantined: true,
    });

    // Reserve 10 units out of remaining 16 in PCM-LATER -> only 6 sellable!
    await Batch.updateOne({ _id: batch2Id }, { $set: { reservedQuantity: 10 } });

    const expScan = await apiCall('GET', `/scan/${expBatch.internalBarcode}`, null, tokenA);
    assert.equal(expScan.status, 200);
    assert.equal(expScan.body.data.matchedBatch.isSellable, false);
    assert.equal(expScan.body.data.matchedBatch.sellableReason, 'Expired');

    const quarScan = await apiCall('GET', `/scan/${quarBatch.internalBarcode}`, null, tokenA);
    assert.equal(quarScan.status, 200);
    assert.equal(quarScan.body.data.matchedBatch.isSellable, false);
    assert.equal(quarScan.body.data.matchedBatch.sellableReason, 'Quarantined');

    // Attempt to bill 7 units of Paracetamol (16 total - 10 reserved = 6 available; expired/quarantined excluded) -> 400
    const overSell = await apiCall('POST', '/sales', {
      items: [{ medicineId: medParacetamolId, quantity: 7 }],
    }, tokenA);
    assert.equal(overSell.status, 400);

    // Attempt to bill specifically from expired or quarantined batch -> 400
    const sellExp = await apiCall('POST', '/sales', {
      items: [{ medicineId: medParacetamolId, batchId: expBatch._id, quantity: 1 }],
    }, tokenA);
    assert.equal(sellExp.status, 400);

    const sellQuar = await apiCall('POST', '/sales', {
      items: [{ medicineId: medParacetamolId, batchId: quarBatch._id, quantity: 1 }],
    }, tokenA);
    assert.equal(sellQuar.status, 400);
  });

  await t.test('11 & 13. Multi-hospital barcode isolation + barcode audit & deletion guard', async () => {
    // Hospital B can register the exact same manufacturer barcode without cross-hospital conflict
    const createB = await apiCall('POST', '/medicines', {
      name: 'Paracetamol Hospital B',
      category: catB._id,
      mrp: 28,
      barcode: '8901234560001',
    }, tokenB);
    assert.equal(createB.status, 201);

    // Hospital B scanning 8901234560001 sees ONLY Hospital B's medicine, NEVER Hospital A's
    const scanB = await apiCall('GET', '/scan/8901234560001', null, tokenB);
    assert.equal(scanB.status, 200);
    assert.equal(scanB.body.data.medicine._id, createB.body.data._id);

    // Hospital B scanning Hospital A's internal batch barcode gets 404 (isolated)
    const crossBatchScan = await apiCall('GET', `/scan/${batch2Barcode}`, null, tokenB);
    assert.equal(crossBatchScan.status, 404);

    // Deleting barcode of Hospital A's Paracetamol (which has sales/batches) must be blocked (400)
    const clearBlocked = await apiCall('PUT', `/medicines/${medParacetamolId}`, {
      name: 'Paracetamol',
      category: catA._id,
      mrp: 30,
      barcode: '',
    }, tokenA);
    assert.equal(clearBlocked.status, 400);

    // Updating barcode on a medicine with no conflict creates audit record
    const updMed = await apiCall('PUT', `/medicines/${createB.body.data._id}`, {
      name: 'Paracetamol Hospital B',
      category: catB._id,
      mrp: 28,
      barcode: '8901234569999',
    }, tokenB);
    assert.equal(updMed.status, 200);
    await new Promise((r) => setTimeout(r, 80));
    const barcodeAudit = await AuditLog.findOne({ action: 'medicine.barcode_update', entityId: createB.body.data._id });
    assert.ok(barcodeAudit, 'Barcode update must be audited');
  });
});
