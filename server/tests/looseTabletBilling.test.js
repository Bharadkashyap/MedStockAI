import test from 'node:test';
import assert from 'node:assert/strict';
import jwt from 'jsonwebtoken';
import {
  isLooseSaleEnabled,
  getPackagingConfig,
  resolveBillingLineSpec,
  splitPaiseAcrossChunks,
} from '../utils/packaging.js';
import {
  getMedUnitPricing,
  allocatePoolLines,
  computeBillSummary,
  validateBillingQty,
} from '../../client/src/utils/billingPricing.js';

let MongoMemoryReplSet = null;
try {
  ({ MongoMemoryReplSet } = await import('mongodb-memory-server'));
} catch {
  // handled via skip flag
}

const DAY_MS = 24 * 60 * 60 * 1000;
const daysFromNow = (d) => new Date(Date.now() + d * DAY_MS);

// ------------------------------------------------------------------------------------------------
// 1. PACKAGING & CONVERSION UNIT TESTS
// ------------------------------------------------------------------------------------------------
test('Packaging & Loose Tablet Conversion Unit Tests', async (t) => {
  await t.test('getPackagingConfig handles opt-in loose sale and legacy defaults cleanly', () => {
    const legacy = getPackagingConfig({ name: 'Azithro', unit: 'strip', mrp: 118, allowLooseSale: false });
    assert.equal(legacy.allowLooseSale, false);
    assert.equal(legacy.unitsPerStrip, 1);
    assert.equal(legacy.stripPrice, 118);

    const loose = getPackagingConfig({
      name: 'Cetirizine',
      allowLooseSale: true,
      baseUnit: 'Capsule',
      unitsPerStrip: 10,
      stripsPerBox: 10,
      stripSellingPrice: 45,
      tabletSellingPrice: 5,
    });
    assert.equal(loose.allowLooseSale, true);
    assert.equal(loose.baseUnit, 'Capsule');
    assert.equal(loose.unitsPerStrip, 10);
    assert.equal(loose.stripsPerBox, 10);
    assert.equal(loose.stripPrice, 45);
    assert.equal(loose.tabletPrice, 5);
  });

  await t.test('isLooseSaleEnabled requires explicit opt-in and valid unitsPerStrip', () => {
    assert.equal(isLooseSaleEnabled({ allowLooseSale: false, unitsPerStrip: 10 }), false);
    assert.equal(isLooseSaleEnabled({ allowLooseSale: true, unitsPerStrip: 10 }), true);
  });

  await t.test('resolveBillingLineSpec converts strips <-> tablets accurately with exact paise math', () => {
    const med = {
      name: 'Dolo 650',
      allowLooseSale: true,
      baseUnit: 'Tablet',
      unitsPerStrip: 15,
      stripSellingPrice: 33.75,
      tabletSellingPrice: 3.33,
    };

    const looseSpec = resolveBillingLineSpec(med, { quantity: 3, billingUnit: 'tablet' });
    assert.equal(looseSpec.billingUnit, 'tablet');
    assert.equal(looseSpec.billedQuantity, 3);
    assert.equal(looseSpec.baseQuantity, 3);
    assert.equal(looseSpec.unitPrice, 3.33);
    assert.equal(looseSpec.totalPaise, 999);
    assert.equal(looseSpec.lineTotal, 9.99);

    const stripSpec = resolveBillingLineSpec(med, { quantity: 2, billingUnit: 'strip' });
    assert.equal(stripSpec.billingUnit, 'strip');
    assert.equal(stripSpec.billedQuantity, 2);
    assert.equal(stripSpec.baseQuantity, 30);
    assert.equal(stripSpec.unitPrice, 33.75);
    assert.equal(stripSpec.totalPaise, 6750);
    assert.equal(stripSpec.lineTotal, 67.5);
  });

  await t.test('resolveBillingLineSpec blocks loose sale on non-loose medicines & invalid quantities', () => {
    const standardMed = { name: 'Standard Syrup', unit: 'bottle', mrp: 95, allowLooseSale: false };
    assert.throws(
      () => resolveBillingLineSpec(standardMed, { quantity: 1, billingUnit: 'tablet' }),
      /not configured to allow loose/i
    );
    assert.throws(
      () => resolveBillingLineSpec(standardMed, { quantity: 0, billingUnit: 'unit' }),
      /whole-number quantity above 0/i
    );
    assert.throws(
      () => resolveBillingLineSpec(standardMed, { quantity: -2, billingUnit: 'unit' }),
      /whole-number quantity above 0/i
    );
    assert.throws(
      () => resolveBillingLineSpec(standardMed, { quantity: 1.5, billingUnit: 'unit' }),
      /whole-number quantity above 0/i
    );
  });

  await t.test('splitPaiseAcrossChunks conserves exact total paise across FEFO splits', () => {
    const chunks = splitPaiseAcrossChunks(1000, [7, 3]);
    assert.deepEqual(chunks, [700, 300]);
    assert.equal(chunks.reduce((a, b) => a + b, 0), 1000);

    const oddChunks = splitPaiseAcrossChunks(999, [2, 1]);
    assert.equal(oddChunks.reduce((a, b) => a + b, 0), 999);
  });

  await t.test('Frontend billingPricing: Paracetamol ₹100 strip / 10 tabs / ₹10 tablet unit switching & qty math', () => {
    const med = {
      _id: 'pcm-100',
      name: 'Paracetamol',
      mrp: 100,
      allowLooseSale: true,
      baseUnit: 'Tablet',
      unitsPerStrip: 10,
      stripSellingPrice: 100,
      tabletSellingPrice: 10,
    };
    const batches = [{ _id: 'b1', batchNumber: 'P01', quantity: 100, reservedQuantity: 0, availableQuantity: 100, mrp: 10 }];

    // Auto-fallback when tabletSellingPrice is empty string or missing
    assert.equal(getMedUnitPricing({ ...med, tabletSellingPrice: '' }).tabletPrice, 10);
    assert.equal(getMedUnitPricing({ ...med, tabletSellingPrice: undefined }).tabletPrice, 10);

    const calc = (lines, disc = 0) => {
      const priced = allocatePoolLines(lines);
      const summary = computeBillSummary(priced, disc);
      return { priced, ...summary };
    };

    // 1 strip = 100
    assert.equal(calc([{ lineKey: '1', med, qty: 1, batches, batchId: '', billingUnit: 'strip' }]).total, 100);
    // Switch Strip -> Tablet immediately updates to 10
    const switched = calc([{ lineKey: '1', med, qty: 1, batches, batchId: '', billingUnit: 'tablet' }]);
    assert.equal(switched.priced[0].unitPrice, 10);
    assert.equal(switched.total, 10);
    // Change qty: 5 tablets = 50, 10 tablets = 100
    assert.equal(calc([{ lineKey: '1', med, qty: 5, batches, batchId: '', billingUnit: 'tablet' }]).total, 50);
    assert.equal(calc([{ lineKey: '1', med, qty: 10, batches, batchId: '', billingUnit: 'tablet' }]).total, 100);
    // 2 strips = 200
    assert.equal(calc([{ lineKey: '2', med, qty: 2, batches, batchId: '', billingUnit: 'strip' }]).total, 200);
    // 1 strip + 5 tablets = 150
    const mixed = calc([
      { lineKey: 's', med, qty: 1, batches, batchId: '', billingUnit: 'strip' },
      { lineKey: 't', med, qty: 5, batches, batchId: '', billingUnit: 'tablet' },
    ]);
    assert.equal(mixed.priced[0].total, 100);
    assert.equal(mixed.priced[1].total, 50);
    assert.equal(mixed.subtotal, 150);
    assert.equal(mixed.total, 150);

    // Rough-condition frontend quantity checks (0, negative, decimal, empty, boolean)
    for (const badQty of [0, -2, 1.5, '', true, null]) {
      assert.equal(validateBillingQty(badQty).valid, false);
      const invalidLine = allocatePoolLines([{ lineKey: 'bad', med, qty: badQty, batches, batchId: '', billingUnit: 'tablet' }]);
      assert.equal(invalidLine[0].invalidQty, true);
      assert.equal(invalidLine[0].total, 0);
    }
  });
});

// ------------------------------------------------------------------------------------------------
// 2. END-TO-END LOOSE TABLET BILLING INTEGRATION TESTS
// ------------------------------------------------------------------------------------------------
test('Loose Tablet Billing Integration Tests', { skip: !MongoMemoryReplSet }, async (t) => {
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
  const StockMovement = (await import('../models/StockMovement.js')).default;

  process.env.JWT_SECRET = 'test-loose-tablet-billing-secret';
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
    name: 'MedStock General Hospital',
    code: 'MSH-101',
    status: 'approved',
    city: 'Rajkot',
    state: 'Gujarat',
  });

  const pharm = await User.create({
    name: 'Pharmacist One',
    email: 'pharmacist.loose@test.local',
    password: 'Password@123',
    role: 'pharmacist',
    hospital: hosp._id,
  });

  const bloodStaff = await User.create({
    name: 'Blood Staff',
    email: 'blood.loose@test.local',
    password: 'Password@123',
    role: 'blood_bank_staff',
    hospital: hosp._id,
  });

  const hospB = await Hospital.create({
    name: 'Other Hospital',
    code: 'OTH-202',
    status: 'approved',
    city: 'Surat',
    state: 'Gujarat',
  });

  const pharmB = await User.create({
    name: 'Pharmacist B',
    email: 'pharma.b.loose@test.local',
    password: 'Password@123',
    role: 'pharmacist',
    hospital: hospB._id,
  });

  const cat = await Category.create({ name: 'Tablets & Strips', hospital: hosp._id });
  const supplier = await Supplier.create({ name: 'Cipla Distributors', phone: '9876543210', hospital: hosp._id });
  const token = jwt.sign({ id: pharm._id }, process.env.JWT_SECRET, { expiresIn: '1h' });
  const bloodToken = jwt.sign({ id: bloodStaff._id }, process.env.JWT_SECRET, { expiresIn: '1h' });
  const tokenB = jwt.sign({ id: pharmB._id }, process.env.JWT_SECRET, { expiresIn: '1h' });

  let looseMedId = null;
  let stdStripMedId = null;
  let looseBatch1Id = null;
  let looseBatch1Barcode = null;
  let stdBatchId = null;

  await t.test('1. Configure loose-enabled medicine & legacy strip-only medicine with validation', async () => {
    // Reject invalid negative tabletSellingPrice
    const badRes = await apiCall('POST', '/medicines', {
      name: 'BadLoose',
      category: cat._id,
      mrp: 40,
      allowLooseSale: true,
      baseUnit: 'Tablet',
      unitsPerStrip: 10,
      stripSellingPrice: 40,
      tabletSellingPrice: -1,
    }, token);
    assert.equal(badRes.status, 400);

    // Valid loose-enabled medicine (10 tablets/strip, ₹40/strip, ₹4.50/tablet)
    const looseRes = await apiCall('POST', '/medicines', {
      name: 'Paracetamol 500 Loose',
      genericName: 'Acetaminophen',
      category: cat._id,
      manufacturer: 'Cipla',
      strength: '500 mg',
      mrp: 40,
      reorderLevel: 20,
      barcode: '8909990001112',
      allowLooseSale: true,
      baseUnit: 'Tablet',
      unitsPerStrip: 10,
      stripsPerBox: 10,
      stripSellingPrice: 40,
      tabletSellingPrice: 4.5,
    }, token);
    assert.equal(looseRes.status, 201);
    assert.equal(looseRes.body.data.allowLooseSale, true);
    assert.equal(looseRes.body.data.unitsPerStrip, 10);
    assert.equal(looseRes.body.data.stripSellingPrice, 40);
    assert.equal(looseRes.body.data.tabletSellingPrice, 4.5);
    assert.equal(looseRes.body.data.mrp, 40);
    looseMedId = looseRes.body.data._id;

    // Legacy complete-strip medicine (allowLooseSale: false)
    const stdRes = await apiCall('POST', '/medicines', {
      name: 'Azithromycin 500 Pack',
      genericName: 'Azithromycin',
      category: cat._id,
      manufacturer: 'Alkem',
      strength: '500 mg',
      unit: 'strip',
      mrp: 120,
      reorderLevel: 5,
      barcode: '8909990002229',
      allowLooseSale: false,
    }, token);
    assert.equal(stdRes.status, 201);
    assert.equal(stdRes.body.data.allowLooseSale, false);
    assert.equal(stdRes.body.data.unit, 'strip');
    stdStripMedId = stdRes.body.data._id;
  });

  await t.test('2. Stock-in with strip conversion stores consistent base tablet inventory', async () => {
    // Receive 10 strips (10 tabs/strip) @ ₹30/strip -> stores 100 tablets @ ₹3/tablet cost
    const inRes = await apiCall('POST', '/stock/in', {
      medicineId: looseMedId,
      batchNumber: 'PCM-LS-01',
      expiryDate: daysFromNow(180).toISOString(),
      quantity: 10,
      entryUnit: 'strip',
      purchasePrice: 30,
      mrp: 40,
    }, token);
    assert.equal(inRes.status, 201);
    assert.equal(inRes.body.data.quantity, 100);
    assert.equal(inRes.body.data.purchasePrice, 3);
    assert.equal(inRes.body.data.mrp, 4);
    looseBatch1Id = inRes.body.data._id;
    looseBatch1Barcode = inRes.body.data.internalBarcode;
    assert.ok(looseBatch1Barcode);

    // Stock-in 20 complete strips for legacy medicine
    const stdIn = await apiCall('POST', '/stock/in', {
      medicineId: stdStripMedId,
      batchNumber: 'AZM-ST-01',
      expiryDate: daysFromNow(200).toISOString(),
      quantity: 20,
      purchasePrice: 80,
      mrp: 120,
    }, token);
    assert.equal(stdIn.status, 201);
    assert.equal(stdIn.body.data.quantity, 20);
    stdBatchId = stdIn.body.data._id;
  });

  await t.test('3. Sell 5 loose tablets from a 10-tablet strip (100 -> 95) with exact pricing', async () => {
    const saleRes = await apiCall('POST', '/sales', {
      customerName: 'Walk-in Patient 1',
      paymentMethod: 'cash',
      items: [{ medicineId: looseMedId, billingUnit: 'tablet', quantity: 5 }],
    }, token);
    assert.equal(saleRes.status, 201);
    const sale = saleRes.body.data;
    assert.equal(sale.items.length, 1);
    assert.equal(sale.items[0].billingUnit, 'tablet');
    assert.equal(sale.items[0].billedQuantity, 5);
    assert.equal(sale.items[0].quantity, 5); // base tablets deducted
    assert.equal(sale.items[0].unitPrice, 4.5);
    assert.equal(sale.items[0].lineTotal, 22.5);
    assert.equal(sale.subtotal, 22.5);
    assert.equal(sale.gstAmount, 2.41); // tax-inclusive GST (12/112) extracted
    assert.equal(sale.total, 22.5);

    const b1 = await Batch.findById(looseBatch1Id).lean();
    assert.equal(b1.quantity, 95);
  });

  await t.test('4. Sell 1 complete strip (95 -> 85) and multiple strips (2 strips: 85 -> 65)', async () => {
    const oneStripRes = await apiCall('POST', '/sales', {
      customerName: 'Walk-in Patient 2',
      paymentMethod: 'upi',
      items: [{ medicineId: looseMedId, billingUnit: 'strip', quantity: 1 }],
    }, token);
    assert.equal(oneStripRes.status, 201);
    const s1 = oneStripRes.body.data;
    assert.equal(s1.items[0].billingUnit, 'strip');
    assert.equal(s1.items[0].billedQuantity, 1);
    assert.equal(s1.items[0].quantity, 10);
    assert.equal(s1.items[0].unitPrice, 40);
    assert.equal(s1.items[0].lineTotal, 40);
    assert.equal(s1.subtotal, 40);
    assert.equal((await Batch.findById(looseBatch1Id).lean()).quantity, 85);

    const multiStripRes = await apiCall('POST', '/sales', {
      customerName: 'Walk-in Patient 3',
      paymentMethod: 'card',
      items: [{ medicineId: looseMedId, billingUnit: 'strip', quantity: 2 }],
    }, token);
    assert.equal(multiStripRes.status, 201);
    const s2 = multiStripRes.body.data;
    assert.equal(s2.items[0].billedQuantity, 2);
    assert.equal(s2.items[0].quantity, 20);
    assert.equal(s2.items[0].lineTotal, 80);
    assert.equal(s2.subtotal, 80);
    assert.equal((await Batch.findById(looseBatch1Id).lean()).quantity, 65);
  });

  await t.test('5. Sell mixed 1 strip + 5 loose tablets (65 -> 50) & verify exact combined bill', async () => {
    const mixedRes = await apiCall('POST', '/sales', {
      customerName: 'Mixed Buyer',
      paymentMethod: 'cash',
      items: [
        { medicineId: looseMedId, billingUnit: 'strip', quantity: 1 },
        { medicineId: looseMedId, billingUnit: 'tablet', quantity: 5 },
      ],
    }, token);
    assert.equal(mixedRes.status, 201);
    const sale = mixedRes.body.data;
    assert.equal(sale.items.length, 2);

    const stripLine = sale.items.find((l) => l.billingUnit === 'strip');
    const tabLine = sale.items.find((l) => l.billingUnit === 'tablet');
    assert.equal(stripLine.billedQuantity, 1);
    assert.equal(stripLine.quantity, 10);
    assert.equal(stripLine.lineTotal, 40);

    assert.equal(tabLine.billedQuantity, 5);
    assert.equal(tabLine.quantity, 5);
    assert.equal(tabLine.lineTotal, 22.5);

    assert.equal(sale.subtotal, 62.5);
    assert.equal(sale.gstAmount, 6.7); // tax-inclusive GST (12/112) extracted
    assert.equal(sale.total, 62.5);

    assert.equal((await Batch.findById(looseBatch1Id).lean()).quantity, 50);
  });

  await t.test('6. Reject insufficient inventory, expired/quarantined/reserved stock, and invalid quantities', async () => {
    // Pool overflow: 4 strips (40) + 15 tablets (15) = 55 requested vs 50 available
    const overflowMixed = await apiCall('POST', '/sales', {
      items: [
        { medicineId: looseMedId, billingUnit: 'strip', quantity: 4 },
        { medicineId: looseMedId, billingUnit: 'tablet', quantity: 15 },
      ],
    }, token);
    assert.equal(overflowMixed.status, 400);
    assert.match(overflowMixed.body.error || overflowMixed.body.message || '', /only 50 tablet/i);

    // Reserve 43 tablets out of 50 -> only 7 available
    await Batch.updateOne({ _id: looseBatch1Id }, { $set: { reservedQuantity: 43 } });

    const stripExceedsAvail = await apiCall('POST', '/sales', {
      items: [{ medicineId: looseMedId, billingUnit: 'strip', quantity: 1 }], // needs 10 > 7 available
    }, token);
    assert.equal(stripExceedsAvail.status, 400);

    // Reset reservation back to 0
    await Batch.updateOne({ _id: looseBatch1Id }, { $set: { reservedQuantity: 0 } });

    // Zero, negative, and invalid unit rejections
    const zeroQty = await apiCall('POST', '/sales', {
      items: [{ medicineId: looseMedId, billingUnit: 'tablet', quantity: 0 }],
    }, token);
    assert.equal(zeroQty.status, 400);

    const negQty = await apiCall('POST', '/sales', {
      items: [{ medicineId: looseMedId, billingUnit: 'strip', quantity: -1 }],
    }, token);
    assert.equal(negQty.status, 400);

    const badUnit = await apiCall('POST', '/sales', {
      items: [{ medicineId: looseMedId, billingUnit: 'box', quantity: 1 }],
    }, token);
    assert.equal(badUnit.status, 400);

    // Stock remains untouched at 50
    assert.equal((await Batch.findById(looseBatch1Id).lean()).quantity, 50);
  });

  await t.test('7. Multiple FEFO batches (deduct earliest first, split across batches, and restore on cancel)', async () => {
    // Reduce Batch 1 (180d expiry) from 50 -> 7 tablets; add Batch 2 (300d expiry) with 25 tablets;
    // also add an expired batch (should NEVER be touched)
    await Batch.updateOne({ _id: looseBatch1Id }, { $set: { quantity: 7 } });

    const b2Res = await apiCall('POST', '/stock/in', {
      medicineId: looseMedId,
      batchNumber: 'PCM-LS-02',
      expiryDate: daysFromNow(300).toISOString(),
      quantity: 25,
      entryUnit: 'unit',
      purchasePrice: 3,
      mrp: 4,
    }, token);
    assert.equal(b2Res.status, 201);
    const looseBatch2Id = b2Res.body.data._id;

    const expiredBatch = await Batch.create({
      hospital: hosp._id,
      medicine: looseMedId,
      batchNumber: 'PCM-EXP-00',
      expiryDate: daysFromNow(-5),
      initialQuantity: 100,
      quantity: 100,
      purchasePrice: 3,
      mrp: 4,
      status: 'active',
    });

    // Sell 1 complete strip (10 tablets) -> takes 7 from Batch 1 (depletes it) and 3 from Batch 2
    const splitSaleRes = await apiCall('POST', '/sales', {
      customerName: 'FEFO Split Buyer',
      paymentMethod: 'upi',
      items: [{ medicineId: looseMedId, billingUnit: 'strip', quantity: 1 }],
    }, token);
    assert.equal(splitSaleRes.status, 201);
    const splitSale = splitSaleRes.body.data;
    assert.equal(splitSale.items.length, 2);
    assert.equal(splitSale.subtotal, 40);

    const chunkB1 = splitSale.items.find((i) => String(i.batch) === String(looseBatch1Id));
    const chunkB2 = splitSale.items.find((i) => String(i.batch) === String(looseBatch2Id));
    assert.equal(chunkB1.quantity, 7);
    assert.equal(chunkB2.quantity, 3);
    assert.equal(Math.round((chunkB1.lineTotal + chunkB2.lineTotal) * 100), 4000);

    const dbB1 = await Batch.findById(looseBatch1Id).lean();
    const dbB2 = await Batch.findById(looseBatch2Id).lean();
    const dbExp = await Batch.findById(expiredBatch._id).lean();
    assert.equal(dbB1.quantity, 0);
    assert.equal(dbB2.quantity, 22);
    assert.equal(dbExp.quantity, 100); // untouched expired stock

    const movements = await StockMovement.find({ 'reference.id': splitSale._id, type: 'sale_out' }).lean();
    assert.equal(movements.length, 2);
    assert.equal(movements.reduce((s, m) => s + m.quantity, 0), 10);

    // Cancel bill and verify full base tablet restoration to exact batches
    const cancelRes = await apiCall('POST', `/sales/${splitSale._id}/cancel`, {}, token);
    assert.equal(cancelRes.status, 200);

    const restoredB1 = await Batch.findById(looseBatch1Id).lean();
    const restoredB2 = await Batch.findById(looseBatch2Id).lean();
    assert.equal(restoredB1.quantity, 7);
    assert.equal(restoredB1.status, 'active');
    assert.equal(restoredB2.quantity, 25);
  });

  await t.test('8. Barcode scanning returns packaging metadata & supports loose tablet billing', async () => {
    // Scan manufacturer barcode
    const mfrScan = await apiCall('GET', '/scan/8909990001112', undefined, token);
    assert.equal(mfrScan.status, 200);
    assert.equal(mfrScan.body.data.medicine.allowLooseSale, true);
    assert.equal(mfrScan.body.data.medicine.unitsPerStrip, 10);
    assert.equal(mfrScan.body.data.medicine.tabletSellingPrice, 4.5);
    assert.ok(mfrScan.body.data.sellableBatches.length >= 1);

    // Scan internal batch barcode of Batch 1 (earliest expiry, 7 tablets left)
    const batchScan = await apiCall('GET', `/scan/${looseBatch1Barcode}`, undefined, token);
    assert.equal(batchScan.status, 200);
    assert.equal(batchScan.body.data.matchedBy, 'internal_batch_barcode');
    assert.equal(batchScan.body.data.matchedBatch._id, String(looseBatch1Id));

    // Bill 4 tablets targeting the scanned batch
    const billRes = await apiCall('POST', '/sales', {
      customerName: 'Barcode Loose Buyer',
      paymentMethod: 'cash',
      items: [{
        medicineId: batchScan.body.data.medicine._id,
        batchId: batchScan.body.data.matchedBatch._id,
        billingUnit: 'tablet',
        quantity: 4,
      }],
    }, token);
    assert.equal(billRes.status, 201, JSON.stringify(billRes.body));
    assert.equal(billRes.body.data.items[0].quantity, 4);
    assert.equal(billRes.body.data.items[0].lineTotal, 18);
    assert.equal((await Batch.findById(looseBatch1Id).lean()).quantity, 3);
  });

  await t.test('9. Opt-in safety: non-loose medicine rejects tablet billing & preserves strip billing', async () => {
    // Scanning/attempting loose tablet on standard strip medicine must fail with 400
    const rejectLoose = await apiCall('POST', '/sales', {
      items: [{ medicineId: stdStripMedId, billingUnit: 'tablet', quantity: 2 }],
    }, token);
    assert.equal(rejectLoose.status, 400);
    assert.match(rejectLoose.body.error || rejectLoose.body.message || '', /not configured to allow loose/i);

    // Complete-strip billing works normally (2 strips @ ₹120 = ₹240; 20 -> 18)
    const stripSale = await apiCall('POST', '/sales', {
      customerName: 'Standard Strip Buyer',
      paymentMethod: 'card',
      items: [{ medicineId: stdStripMedId, billingUnit: 'strip', quantity: 2 }],
    }, token);
    assert.equal(stripSale.status, 201);
    assert.equal(stripSale.body.data.items[0].billingUnit, 'strip');
    assert.equal(stripSale.body.data.items[0].billedQuantity, 2);
    assert.equal(stripSale.body.data.items[0].quantity, 2);
    assert.equal(stripSale.body.data.items[0].lineTotal, 240);
    assert.equal(stripSale.body.data.subtotal, 240);

    const stdBatch = await Batch.findById(stdBatchId).lean();
    assert.equal(stdBatch.quantity, 18);
  });

  await t.test('10. Reject quarantined & expired stock in isolation, enforce reserved boundary & verify sale_return movement', async () => {
    const isoMedRes = await apiCall('POST', '/medicines', {
      name: 'Cetirizine Quarantined Test',
      category: cat._id,
      mrp: 50,
      allowLooseSale: true,
      baseUnit: 'Tablet',
      unitsPerStrip: 10,
      stripSellingPrice: 50,
      tabletSellingPrice: 5,
    }, token);
    assert.equal(isoMedRes.status, 201);
    const isoMedId = isoMedRes.body.data._id;

    // Seed 1 quarantined batch and 1 expired batch — neither is sellable
    const quarBatch = await Batch.create({
      hospital: hosp._id,
      medicine: isoMedId,
      batchNumber: 'CET-QUAR-01',
      expiryDate: daysFromNow(180),
      initialQuantity: 30,
      quantity: 30,
      purchasePrice: 2,
      mrp: 5,
      status: 'quarantined',
      isQuarantined: true,
    });
    const expOnlyBatch = await Batch.create({
      hospital: hosp._id,
      medicine: isoMedId,
      batchNumber: 'CET-EXP-01',
      expiryDate: daysFromNow(-2),
      initialQuantity: 20,
      quantity: 20,
      purchasePrice: 2,
      mrp: 5,
      status: 'active',
    });

    const quarSale = await apiCall('POST', '/sales', {
      items: [{ medicineId: isoMedId, batchId: quarBatch._id, billingUnit: 'tablet', quantity: 2 }],
    }, token);
    assert.equal(quarSale.status, 400);

    const anyIsoSale = await apiCall('POST', '/sales', {
      items: [{ medicineId: isoMedId, billingUnit: 'tablet', quantity: 1 }],
    }, token);
    assert.equal(anyIsoSale.status, 400);

    assert.equal((await Batch.findById(quarBatch._id).lean()).quantity, 30);
    assert.equal((await Batch.findById(expOnlyBatch._id).lean()).quantity, 20);

    // Seed active batch of 10 with 4 reserved -> exact boundary test (6 allowed, 7th fails)
    const resBatch = await Batch.create({
      hospital: hosp._id,
      medicine: isoMedId,
      batchNumber: 'CET-RES-01',
      expiryDate: daysFromNow(120),
      initialQuantity: 10,
      quantity: 10,
      reservedQuantity: 4,
      purchasePrice: 2,
      mrp: 5,
      status: 'active',
    });

    const buy6 = await apiCall('POST', '/sales', {
      customerName: 'Reserved Boundary Buyer',
      paymentMethod: 'cash',
      items: [{ medicineId: isoMedId, billingUnit: 'tablet', quantity: 6 }],
    }, token);
    assert.equal(buy6.status, 201);
    assert.equal((await Batch.findById(resBatch._id).lean()).quantity, 4);

    // Trying to buy 1 more must be rejected because all remaining 4 are reserved
    const buy1More = await apiCall('POST', '/sales', {
      items: [{ medicineId: isoMedId, billingUnit: 'tablet', quantity: 1 }],
    }, token);
    assert.equal(buy1More.status, 400);

    // Cancel and verify sale_return movement + restored stock
    const cancelRes = await apiCall('POST', `/sales/${buy6.body.data._id}/cancel`, { reason: 'Test restore' }, token);
    assert.equal(cancelRes.status, 200);
    assert.equal((await Batch.findById(resBatch._id).lean()).quantity, 10);
    const returnMove = await StockMovement.findOne({ 'reference.id': buy6.body.data._id, type: 'sale_return' }).lean();
    assert.ok(returnMove);
    assert.equal(returnMove.quantity, 6);
    assert.equal(returnMove.direction, 'in');
  });

  await t.test('11. FEFO 20 + 50 batches -> buy 25 tablets -> Batch A = 0, Batch B = 45 with discount', async () => {
    const fefoMedRes = await apiCall('POST', '/medicines', {
      name: 'Pantoprazole 40 FEFO',
      category: cat._id,
      mrp: 100,
      allowLooseSale: true,
      baseUnit: 'Tablet',
      unitsPerStrip: 10,
      stripSellingPrice: 100,
      tabletSellingPrice: 10,
    }, token);
    assert.equal(fefoMedRes.status, 201);
    const fefoMedId = fefoMedRes.body.data._id;

    const batchA = await apiCall('POST', '/stock/in', {
      medicineId: fefoMedId,
      batchNumber: 'PAN-A1',
      expiryDate: daysFromNow(30).toISOString(),
      quantity: 20,
      entryUnit: 'unit',
      purchasePrice: 6,
      mrp: 10,
    }, token);
    const batchB = await apiCall('POST', '/stock/in', {
      medicineId: fefoMedId,
      batchNumber: 'PAN-B2',
      expiryDate: daysFromNow(180).toISOString(),
      quantity: 50,
      entryUnit: 'unit',
      purchasePrice: 6,
      mrp: 10,
    }, token);
    assert.equal(batchA.status, 201);
    assert.equal(batchB.status, 201);

    const saleRes = await apiCall('POST', '/sales', {
      customerName: 'FEFO Spec Buyer',
      discount: 10,
      paymentMethod: 'upi',
      items: [{ medicineId: fefoMedId, billingUnit: 'tablet', quantity: 25 }],
    }, token);
    assert.equal(saleRes.status, 201);
    const s = saleRes.body.data;
    assert.equal(s.subtotal, 250);
    assert.equal(s.discount, 10);
    assert.equal(s.total, 240);

    const lineA = s.items.find((l) => String(l.batch) === String(batchA.body.data._id));
    const lineB = s.items.find((l) => String(l.batch) === String(batchB.body.data._id));
    assert.equal(lineA.quantity, 20);
    assert.equal(lineB.quantity, 5);
    assert.equal((await Batch.findById(batchA.body.data._id).lean()).quantity, 0);
    assert.equal((await Batch.findById(batchB.body.data._id).lean()).quantity, 45);
  });

  await t.test('12. Purchase Order receive workflow converts strips to base tablets cleanly', async () => {
    const poRes = await apiCall('POST', '/purchase-orders', {
      supplier: supplier._id,
      status: 'ordered',
      items: [{ medicine: looseMedId, quantity: 5, unitPrice: 30 }],
    }, token);
    assert.equal(poRes.status, 201);
    const po = poRes.body.data;
    const itemId = po.items[0]._id;

    // Receive 5 strips (5 * 10 = 50 tablets @ ₹3/tab cost)
    const recvRes = await apiCall('POST', `/purchase-orders/${po._id}/receive`, {
      items: [{
        itemId,
        receivedQuantity: 5,
        entryUnit: 'strip',
        batchNumber: 'PCM-PO-99',
        expiryDate: daysFromNow(250).toISOString(),
        mrp: 40,
      }],
    }, token);
    assert.equal(recvRes.status, 200);
    assert.equal(recvRes.body.data.status, 'received');

    const poBatch = await Batch.findOne({ medicine: looseMedId, batchNumber: 'PCM-PO-99' }).lean();
    assert.ok(poBatch);
    assert.equal(poBatch.quantity, 50);
    assert.equal(poBatch.purchasePrice, 3);
    assert.equal(poBatch.mrp, 4);

    const poMove = await StockMovement.findOne({ 'reference.id': po._id, type: 'purchase_in' }).lean();
    assert.ok(poMove);
    assert.equal(poMove.quantity, 50);

    // Sell 7 tablets directly from the PO batch
    const sellFromPo = await apiCall('POST', '/sales', {
      customerName: 'PO Stock Buyer',
      paymentMethod: 'cash',
      items: [{ medicineId: looseMedId, batchId: poBatch._id, billingUnit: 'tablet', quantity: 7 }],
    }, token);
    assert.equal(sellFromPo.status, 201);
    assert.equal((await Batch.findById(poBatch._id).lean()).quantity, 43);
  });

  await t.test('13. Security: Pharmacist RBAC, duplicate idempotency guard, and hospital isolation', async () => {
    // Non-pharmacist rejected with 403
    const rbacFail = await apiCall('POST', '/sales', {
      items: [{ medicineId: looseMedId, billingUnit: 'tablet', quantity: 1 }],
    }, bloodToken);
    assert.equal(rbacFail.status, 403);

    // Cross-hospital pharmacist cannot sell another hospital's medicine
    const crossHosp = await apiCall('POST', '/sales', {
      items: [{ medicineId: looseMedId, billingUnit: 'tablet', quantity: 1 }],
    }, tokenB);
    assert.equal(crossHosp.status, 404);

    // Duplicate idempotencyKey submits bill & deducts stock once
    const beforeQty = (await Batch.findOne({ medicine: looseMedId, batchNumber: 'PCM-PO-99' }).lean()).quantity;
    const idemKey = 'idem-loose-test-001';
    const first = await apiCall('POST', '/sales', {
      customerName: 'Idem Patient',
      idempotencyKey: idemKey,
      items: [{ medicineId: looseMedId, batchNumber: 'PCM-PO-99', batchId: (await Batch.findOne({ medicine: looseMedId, batchNumber: 'PCM-PO-99' }).lean())._id, billingUnit: 'tablet', quantity: 3 }],
    }, token);
    assert.equal(first.status, 201);

    const duplicate = await apiCall('POST', '/sales', {
      customerName: 'Idem Patient',
      idempotencyKey: idemKey,
      items: [{ medicineId: looseMedId, batchId: (await Batch.findOne({ medicine: looseMedId, batchNumber: 'PCM-PO-99' }).lean())._id, billingUnit: 'tablet', quantity: 3 }],
    }, token);
    assert.equal(duplicate.status, 200);
    assert.equal(duplicate.body.data._id, first.body.data._id);

    const afterQty = (await Batch.findOne({ medicine: looseMedId, batchNumber: 'PCM-PO-99' }).lean()).quantity;
    assert.equal(afterQty, beforeQty - 3);
  });

  await t.test('14. Paracetamol ₹100 strip / 10 tablets / ₹10 tablet exact bills, untrusted total override, barcode & invoice verification', async () => {
    // First create as legacy non-loose medicine (unitsPerStrip defaults to 1 in DB),
    // then enable allowLooseSale via PUT without passing tabletSellingPrice -> must compute ₹10, NOT ₹100!
    const initMedRes = await apiCall('POST', '/medicines', {
      name: 'Paracetamol Exact Test',
      category: cat._id,
      mrp: 100,
      barcode: '8901001001009',
      allowLooseSale: false,
    }, token);
    assert.equal(initMedRes.status, 201);
    const pcmId = initMedRes.body.data._id;

    const enableLooseRes = await apiCall('PUT', `/medicines/${pcmId}`, {
      name: 'Paracetamol Exact Test',
      category: cat._id,
      mrp: 100,
      allowLooseSale: true,
      baseUnit: 'Tablet',
      unitsPerStrip: 10,
      stripSellingPrice: 100,
    }, token);
    assert.equal(enableLooseRes.status, 200);
    assert.equal(enableLooseRes.body.data.stripSellingPrice, 100);
    assert.equal(enableLooseRes.body.data.tabletSellingPrice, 10);

    // Stock in 10 strips (= 100 tablets)
    const stIn = await apiCall('POST', '/stock/in', {
      medicineId: pcmId,
      batchNumber: 'PCM-EXACT-100',
      expiryDate: daysFromNow(365).toISOString(),
      quantity: 10,
      entryUnit: 'strip',
      purchasePrice: 70,
      mrp: 100,
    }, token);
    assert.equal(stIn.status, 201);
    const pcmBatchId = stIn.body.data._id;
    assert.equal(stIn.body.data.quantity, 100);

    const expectSale = async (label, items, expectedSubtotal, expectedBaseDeducted) => {
      const before = (await Batch.findById(pcmBatchId).lean()).quantity;
      const res = await apiCall('POST', '/sales', {
        customerName: label,
        paymentMethod: 'cash',
        // Tampered untrusted totals must be ignored by backend
        subtotal: 9999,
        total: 9999,
        items: items.map((it) => ({ ...it, unitPrice: 9999, lineTotal: 9999 })),
      }, token);
      assert.equal(res.status, 201, `${label}: ${JSON.stringify(res.body)}`);
      assert.equal(res.body.data.subtotal, expectedSubtotal, `${label} subtotal`);
      assert.equal(res.body.data.total, expectedSubtotal, `${label} total`);
      const after = (await Batch.findById(pcmBatchId).lean()).quantity;
      assert.equal(before - after, expectedBaseDeducted, `${label} stock deduction`);
      return res.body.data;
    };

    // Required exact table scenarios:
    await expectSale('1 strip', [{ medicineId: pcmId, billingUnit: 'strip', quantity: 1 }], 100, 10);
    await expectSale('1 tablet', [{ medicineId: pcmId, billingUnit: 'tablet', quantity: 1 }], 10, 1);
    const fiveTabSale = await expectSale('5 tablets', [{ medicineId: pcmId, billingUnit: 'tablet', quantity: 5 }], 50, 5);
    await expectSale('10 tablets', [{ medicineId: pcmId, billingUnit: 'tablet', quantity: 10 }], 100, 10);
    await expectSale('2 strips', [{ medicineId: pcmId, billingUnit: 'strip', quantity: 2 }], 200, 20);
    const mixedSale = await expectSale('1 strip + 5 tablets', [
      { medicineId: pcmId, billingUnit: 'strip', quantity: 1 },
      { medicineId: pcmId, billingUnit: 'tablet', quantity: 5 },
    ], 150, 15);

    // Barcode scan -> tablet bill + strip bill
    const scanRes = await apiCall('GET', '/scan/8901001001009', undefined, token);
    assert.equal(scanRes.status, 200);
    assert.equal(scanRes.body.data.medicine.tabletSellingPrice, 10);
    assert.equal(scanRes.body.data.medicine.stripSellingPrice, 100);
    await expectSale('Barcode 5 tablets', [{ medicineId: scanRes.body.data.medicine._id, billingUnit: 'tablet', quantity: 5 }], 50, 5);

    // Remaining stock: 100 - (10+1+5+10+20+15+5) = 34 tablets
    assert.equal((await Batch.findById(pcmBatchId).lean()).quantity, 34);

    // Verify invoice & sales history show actual tablet unitPrice = 10, billedQuantity = 5, lineTotal = 50
    const invRes = await apiCall('GET', `/sales/${fiveTabSale._id}`, undefined, token);
    assert.equal(invRes.status, 200);
    const invItem = invRes.body.data.items[0];
    assert.equal(invItem.billingUnit, 'tablet');
    assert.equal(invItem.billedQuantity, 5);
    assert.equal(invItem.quantity, 5);
    assert.equal(invItem.unitsPerStrip, 10);
    assert.equal(invItem.unitPrice, 10);
    assert.equal(invItem.lineTotal, 50);

    const histRes = await apiCall('GET', '/sales?limit=50', undefined, token);
    assert.equal(histRes.status, 200);
    const histMixed = histRes.body.data.find((s) => String(s._id) === String(mixedSale._id));
    assert.ok(histMixed);
    assert.equal(histMixed.total, 150);
    assert.equal(histMixed.items.find((l) => l.billingUnit === 'strip').unitPrice, 100);
    assert.equal(histMixed.items.find((l) => l.billingUnit === 'tablet').unitPrice, 10);
  });

  await t.test('15. Scenarios A/C (10, 15, 20 tabs/strip & ₹100 -> ₹150 price update) + rough invalid inputs', async () => {
    // Scenario A: 10 tabs/strip, ₹100 -> tablet ₹10, then update strip price to ₹150 -> tablet ₹15
    const scA = await apiCall('POST', '/medicines', {
      name: 'ScenarioA Med',
      category: cat._id,
      mrp: 100,
      allowLooseSale: true,
      baseUnit: 'Tablet',
      unitsPerStrip: 10,
      stripSellingPrice: 100,
    }, token);
    assert.equal(scA.status, 201);
    assert.equal(scA.body.data.tabletSellingPrice, 10);

    const scAUpd = await apiCall('PUT', `/medicines/${scA.body.data._id}`, {
      name: 'ScenarioA Med',
      category: cat._id,
      mrp: 150,
      allowLooseSale: true,
      baseUnit: 'Tablet',
      unitsPerStrip: 10,
      stripSellingPrice: 150,
    }, token);
    assert.equal(scAUpd.status, 200);
    assert.equal(scAUpd.body.data.tabletSellingPrice, 15);

    // Scenario C: 15 tabs/strip (₹100 -> ₹6.67) and 20 tabs/strip (₹100 -> ₹5)
    const sc15 = await apiCall('POST', '/medicines', {
      name: 'Scenario15 Med',
      category: cat._id,
      mrp: 100,
      allowLooseSale: true,
      baseUnit: 'Tablet',
      unitsPerStrip: 15,
      stripSellingPrice: 100,
    }, token);
    assert.equal(sc15.status, 201);
    assert.equal(sc15.body.data.tabletSellingPrice, 6.67);

    const sc20 = await apiCall('POST', '/medicines', {
      name: 'Scenario20 Med',
      category: cat._id,
      mrp: 100,
      allowLooseSale: true,
      baseUnit: 'Tablet',
      unitsPerStrip: 20,
      stripSellingPrice: 100,
    }, token);
    assert.equal(sc20.status, 201);
    assert.equal(sc20.body.data.tabletSellingPrice, 5);

    // Rough invalid billing inputs must all fail with 400
    await apiCall('POST', '/stock/in', {
      medicineId: scA.body.data._id,
      batchNumber: 'SCA-01',
      expiryDate: daysFromNow(180).toISOString(),
      quantity: 30,
      purchasePrice: 8,
      mrp: 15,
    }, token);

    for (const badQty of [0, -1, 1.5, '', true, null]) {
      const r = await apiCall('POST', '/sales', {
        items: [{ medicineId: scA.body.data._id, billingUnit: 'tablet', quantity: badQty }],
      }, token);
      assert.equal(r.status, 400, `Expected 400 for quantity=${String(badQty)}`);
    }

    const negDisc = await apiCall('POST', '/sales', {
      discount: -5,
      items: [{ medicineId: scA.body.data._id, billingUnit: 'tablet', quantity: 1 }],
    }, token);
    assert.equal(negDisc.status, 400);
  });

  await t.test('16. Stock sequence 100 -> 95 -> 85 -> 65 -> 60 in MongoDB & concurrent billing race safety', async () => {
    const seqMed = await apiCall('POST', '/medicines', {
      name: 'Paracetamol Seq 100',
      category: cat._id,
      mrp: 100,
      allowLooseSale: true,
      baseUnit: 'Tablet',
      unitsPerStrip: 10,
      stripSellingPrice: 100,
      tabletSellingPrice: 10,
    }, token);
    assert.equal(seqMed.status, 201);
    const seqMedId = seqMed.body.data._id;

    const seqIn = await apiCall('POST', '/stock/in', {
      medicineId: seqMedId,
      batchNumber: 'SEQ-100',
      expiryDate: daysFromNow(200).toISOString(),
      quantity: 10,
      entryUnit: 'strip',
      purchasePrice: 70,
      mrp: 100,
    }, token);
    assert.equal(seqIn.status, 201);
    const seqBatchId = seqIn.body.data._id;
    assert.equal((await Batch.findById(seqBatchId).lean()).quantity, 100);

    // 1. Sell 5 tablets -> 95
    assert.equal((await apiCall('POST', '/sales', { items: [{ medicineId: seqMedId, billingUnit: 'tablet', quantity: 5 }] }, token)).status, 201);
    assert.equal((await Batch.findById(seqBatchId).lean()).quantity, 95);

    // 2. Sell 1 strip -> 85
    assert.equal((await apiCall('POST', '/sales', { items: [{ medicineId: seqMedId, billingUnit: 'strip', quantity: 1 }] }, token)).status, 201);
    assert.equal((await Batch.findById(seqBatchId).lean()).quantity, 85);

    // 3. Sell 2 strips -> 65
    assert.equal((await apiCall('POST', '/sales', { items: [{ medicineId: seqMedId, billingUnit: 'strip', quantity: 2 }] }, token)).status, 201);
    assert.equal((await Batch.findById(seqBatchId).lean()).quantity, 65);

    // 4. Sell 5 tablets -> 60
    assert.equal((await apiCall('POST', '/sales', { items: [{ medicineId: seqMedId, billingUnit: 'tablet', quantity: 5 }] }, token)).status, 201);
    assert.equal((await Batch.findById(seqBatchId).lean()).quantity, 60);

    // Concurrent race condition test: set batch to 6 tablets and race two 5-tablet sales simultaneously
    await Batch.updateOne({ _id: seqBatchId }, { $set: { quantity: 6 } });
    const [r1, r2] = await Promise.all([
      apiCall('POST', '/sales', { items: [{ medicineId: seqMedId, batchId: seqBatchId, billingUnit: 'tablet', quantity: 5 }] }, token),
      apiCall('POST', '/sales', { items: [{ medicineId: seqMedId, batchId: seqBatchId, billingUnit: 'tablet', quantity: 5 }] }, token),
    ]);
    const statuses = [r1.status, r2.status].sort();
    assert.equal(statuses[0], 201, `Expected one 201, got ${JSON.stringify(statuses)}`);
    assert.ok([400, 409].includes(statuses[1]), `Expected one 400/409, got ${statuses[1]}`);
    assert.equal((await Batch.findById(seqBatchId).lean()).quantity, 1);
  });
});
