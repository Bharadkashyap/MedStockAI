import test from 'node:test';
import assert from 'node:assert/strict';
import jwt from 'jsonwebtoken';
import { ROLES } from '../config/roles.js';

let MongoMemoryReplSet = null;
try {
  ({ MongoMemoryReplSet } = await import('mongodb-memory-server'));
} catch (err) {
  console.warn('mongodb-memory-server not available:', err.message);
}

test('Available Quantity & Stock Removal Test Suite (12 Core Scenarios)', { skip: !MongoMemoryReplSet }, async (t) => {
  const { default: mongoose } = await import('mongoose');
  const { default: express } = await import('express');
  const { default: routes } = await import('../routes/index.js');
  const { errorHandler } = await import('../middleware/error.js');
  const { requestTrace } = await import('../middleware/requestTrace.js');
  const Hospital = (await import('../models/Hospital.js')).default;
  const User = (await import('../models/User.js')).default;
  const Medicine = (await import('../models/Medicine.js')).default;
  const Category = (await import('../models/Category.js')).default;
  const Batch = (await import('../models/Batch.js')).default;
  const StockMovement = (await import('../models/StockMovement.js')).default;
  const { deductBatch } = await import('../utils/inventory.js');

  process.env.JWT_SECRET = 'available-quantity-test-secret-key-12345';
  process.env.NODE_ENV = 'test';

  const repl = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  await mongoose.connect(repl.getUri());

  const app = express();
  app.use(express.json());
  app.use(requestTrace);
  app.get('/api/health', (req, res) => res.json({ success: true, message: 'MedStock AI API is running' }));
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
    try {
      json = JSON.parse(text);
    } catch {
      json = { raw: text };
    }
    return { status: res.status, ok: res.ok, body: json };
  };

  // Setup Hospital, Pharmacist User, and Category
  const hospital = await Hospital.create({
    name: 'Apollo Lifeline Hospital',
    type: 'Private',
    addressLine1: '404 Ring Road',
    city: 'Rajkot',
    state: 'Gujarat',
    country: 'India',
    pincode: '360005',
    status: 'approved',
  });

  const pharmacist = await User.create({
    name: 'Dr. Hardik Vora',
    email: 'hardik.vora@apollolifeline.test',
    password: 'Password@123',
    role: ROLES.PHARMACIST,
    hospital: hospital._id,
    isEmailVerified: true,
  });

  const token = jwt.sign({ id: pharmacist._id }, process.env.JWT_SECRET);

  const category = await Category.create({
    hospital: hospital._id,
    name: 'Antibiotics',
  });

  const medicine = await Medicine.create({
    hospital: hospital._id,
    name: 'Amoxicillin 500mg',
    category: category._id,
    dosageForm: 'Capsule',
    unit: 'strip',
    mrp: 120,
    reorderLevel: 20,
  });

  // Future expiry date (1 year ahead)
  const futureExpiry = new Date(Date.now() + 365 * 86400000);

  // ---------------------------------------------------------------------------
  // TEST SCENARIO 1: Batch contains 100 units; available quantity displays 100
  // ---------------------------------------------------------------------------
  await t.test('Scenario 1: Batch contains 100 units; available quantity displays 100', async () => {
    const batch1 = await Batch.create({
      hospital: hospital._id,
      medicine: medicine._id,
      batchNumber: 'AMX-BATCH-001',
      quantity: 100,
      initialQuantity: 100,
      reservedQuantity: 0,
      purchasePrice: 60,
      mrp: 120,
      expiryDate: futureExpiry,
      status: 'active',
    });

    const res = await apiCall('GET', `/stock/batches?medicine=${medicine._id}`, undefined, token);
    assert.equal(res.status, 200);
    const b = res.body.data.find((item) => item.batchNumber === 'AMX-BATCH-001');
    assert.ok(b, 'Batch 001 must be returned');
    assert.equal(b.quantity, 100, 'Total quantity must be 100');
    assert.equal(b.reservedQuantity, 0, 'Reserved quantity must be 0');
    assert.equal(b.availableQuantity, 100, 'Available quantity must display 100');
    assert.equal(b.stockStatus, 'ok', 'Stock status must be ok');
  });

  // ---------------------------------------------------------------------------
  // TEST SCENARIO 2: User removes 25 units; remaining quantity becomes 75
  // ---------------------------------------------------------------------------
  await t.test('Scenario 2: User removes 25 units; remaining quantity becomes 75', async () => {
    const batch1 = await Batch.findOne({ batchNumber: 'AMX-BATCH-001' });
    const removeRes = await apiCall(
      'POST',
      '/stock/out',
      {
        batchId: batch1._id,
        quantity: 25,
        reason: 'damage',
        note: 'Damaged in transit packaging',
      },
      token
    );

    assert.equal(removeRes.status, 200, `Stock out failed: ${JSON.stringify(removeRes.body)}`);
    assert.equal(removeRes.body.data.quantity, 75, 'New database total quantity must be 75');
    assert.equal(removeRes.body.data.availableQuantity, 75, 'New available quantity must be 75');

    // Re-verify by querying list endpoint
    const listRes = await apiCall('GET', `/stock/batches?medicine=${medicine._id}`, undefined, token);
    const b = listRes.body.data.find((item) => item.batchNumber === 'AMX-BATCH-001');
    assert.equal(b.quantity, 75);
    assert.equal(b.availableQuantity, 75);
  });

  // ---------------------------------------------------------------------------
  // TEST SCENARIO 3: User attempts to remove 101 units; request is rejected
  // ---------------------------------------------------------------------------
  await t.test('Scenario 3: User attempts to remove 101 units (current is 75); request is rejected', async () => {
    const batch1 = await Batch.findOne({ batchNumber: 'AMX-BATCH-001' });
    const removeRes = await apiCall(
      'POST',
      '/stock/out',
      {
        batchId: batch1._id,
        quantity: 101,
        reason: 'damage',
      },
      token
    );

    assert.equal(removeRes.status, 400, 'Should reject with HTTP 400');
    assert.match(removeRes.body.message, /Cannot remove 101 unit\(s\)|Only 75 unit\(s\) available/i);

    // Verify quantity was not touched
    const fresh = await Batch.findById(batch1._id);
    assert.equal(fresh.quantity, 75);
  });

  // ---------------------------------------------------------------------------
  // TEST SCENARIO 4: User attempts to remove zero units; request is rejected
  // ---------------------------------------------------------------------------
  await t.test('Scenario 4: User attempts to remove zero units; request is rejected', async () => {
    const batch1 = await Batch.findOne({ batchNumber: 'AMX-BATCH-001' });
    const removeRes = await apiCall(
      'POST',
      '/stock/out',
      {
        batchId: batch1._id,
        quantity: 0,
        reason: 'adjustment',
      },
      token
    );

    assert.equal(removeRes.status, 400);
    assert.match(removeRes.body.message, /greater than 0/i);
  });

  // ---------------------------------------------------------------------------
  // TEST SCENARIO 5: User attempts to enter a negative quantity; request is rejected
  // ---------------------------------------------------------------------------
  await t.test('Scenario 5: User attempts to enter a negative quantity (-15); request is rejected', async () => {
    const batch1 = await Batch.findOne({ batchNumber: 'AMX-BATCH-001' });
    const removeRes = await apiCall(
      'POST',
      '/stock/out',
      {
        batchId: batch1._id,
        quantity: -15,
        reason: 'adjustment',
      },
      token
    );

    assert.equal(removeRes.status, 400);
    assert.match(removeRes.body.message, /greater than 0/i);
  });

  // ---------------------------------------------------------------------------
  // TEST SCENARIO 6: Batch has 100 units and 20 reserved; available quantity displays 80
  // ---------------------------------------------------------------------------
  await t.test('Scenario 6: Batch has 100 units and 20 reserved; available quantity displays 80', async () => {
    const batch2 = await Batch.create({
      hospital: hospital._id,
      medicine: medicine._id,
      batchNumber: 'AMX-BATCH-002',
      quantity: 100,
      initialQuantity: 100,
      reservedQuantity: 20, // 20 units reserved for emergency resource transfer
      purchasePrice: 60,
      mrp: 120,
      expiryDate: futureExpiry,
      status: 'active',
    });

    const res = await apiCall('GET', `/stock/batches?medicine=${medicine._id}`, undefined, token);
    const b = res.body.data.find((item) => item.batchNumber === 'AMX-BATCH-002');
    assert.ok(b);
    assert.equal(b.quantity, 100, 'Total quantity must be 100');
    assert.equal(b.reservedQuantity, 20, 'Reserved quantity must be 20');
    assert.equal(b.availableQuantity, 80, 'Available quantity must display 80 (100 - 20)');
  });

  // ---------------------------------------------------------------------------
  // TEST SCENARIO 7: User attempts to remove 81 units (available is 80); request is rejected
  // ---------------------------------------------------------------------------
  await t.test('Scenario 7: User attempts to remove 81 units; request is rejected', async () => {
    const batch2 = await Batch.findOne({ batchNumber: 'AMX-BATCH-002' });
    const removeRes = await apiCall(
      'POST',
      '/stock/out',
      {
        batchId: batch2._id,
        quantity: 81,
        reason: 'damage',
      },
      token
    );

    assert.equal(removeRes.status, 400);
    assert.match(removeRes.body.message, /Only 80 unit\(s\) available|reserved/i);

    // Verify quantity was not touched
    const fresh = await Batch.findById(batch2._id);
    assert.equal(fresh.quantity, 100);
    assert.equal(fresh.reservedQuantity, 20);
  });

  // ---------------------------------------------------------------------------
  // TEST SCENARIO 8: Batch has zero available quantity; removal is disabled / rejected
  // ---------------------------------------------------------------------------
  await t.test('Scenario 8: Batch has zero available quantity; removal is rejected', async () => {
    // Case A: Quantity is 0
    const zeroBatch = await Batch.create({
      hospital: hospital._id,
      medicine: medicine._id,
      batchNumber: 'AMX-BATCH-ZERO',
      quantity: 0,
      initialQuantity: 50,
      reservedQuantity: 0,
      purchasePrice: 60,
      mrp: 120,
      expiryDate: futureExpiry,
      status: 'active',
    });

    const removeRes1 = await apiCall(
      'POST',
      '/stock/out',
      {
        batchId: zeroBatch._id,
        quantity: 1,
        reason: 'expired',
      },
      token
    );
    assert.equal(removeRes1.status, 400);
    assert.match(removeRes1.body.message, /No available units/i);

    // Case B: Quantity is 25, but all 25 are reserved
    const allReservedBatch = await Batch.create({
      hospital: hospital._id,
      medicine: medicine._id,
      batchNumber: 'AMX-BATCH-ALL-RES',
      quantity: 25,
      initialQuantity: 25,
      reservedQuantity: 25,
      purchasePrice: 60,
      mrp: 120,
      expiryDate: futureExpiry,
      status: 'active',
    });

    const removeRes2 = await apiCall(
      'POST',
      '/stock/out',
      {
        batchId: allReservedBatch._id,
        quantity: 1,
        reason: 'damage',
      },
      token
    );
    assert.equal(removeRes2.status, 400);
    assert.match(removeRes2.body.message, /No available units|reserved/i);
  });

  // ---------------------------------------------------------------------------
  // TEST SCENARIO 9: Medicine has multiple batches; each batch shows its own quantity
  // ---------------------------------------------------------------------------
  await t.test('Scenario 9: Medicine has multiple batches; each batch shows its own separate quantity', async () => {
    const res = await apiCall('GET', `/stock/batches?medicine=${medicine._id}&includeEmpty=true`, undefined, token);
    assert.equal(res.status, 200);

    const b1 = res.body.data.find((item) => item.batchNumber === 'AMX-BATCH-001');
    const b2 = res.body.data.find((item) => item.batchNumber === 'AMX-BATCH-002');
    const bZero = res.body.data.find((item) => item.batchNumber === 'AMX-BATCH-ZERO');
    const bRes = res.body.data.find((item) => item.batchNumber === 'AMX-BATCH-ALL-RES');

    assert.ok(b1 && b2 && bZero && bRes, 'All 4 batches must exist as separate entities');
    assert.equal(b1.quantity, 75);
    assert.equal(b1.availableQuantity, 75);

    assert.equal(b2.quantity, 100);
    assert.equal(b2.reservedQuantity, 20);
    assert.equal(b2.availableQuantity, 80);

    assert.equal(bZero.quantity, 0);
    assert.equal(bZero.availableQuantity, 0);

    assert.equal(bRes.quantity, 25);
    assert.equal(bRes.reservedQuantity, 25);
    assert.equal(bRes.availableQuantity, 0);
  });

  // ---------------------------------------------------------------------------
  // TEST SCENARIO 10: Two users attempt to remove stock simultaneously; stock never becomes negative
  // ---------------------------------------------------------------------------
  await t.test('Scenario 10: Two users attempt concurrent removal; stock never becomes negative', async () => {
    // Create a batch with exactly 10 units
    const concurrentBatch = await Batch.create({
      hospital: hospital._id,
      medicine: medicine._id,
      batchNumber: 'CONCURRENT-BATCH-01',
      quantity: 10,
      initialQuantity: 10,
      reservedQuantity: 0,
      purchasePrice: 50,
      mrp: 100,
      expiryDate: futureExpiry,
      status: 'active',
    });

    // Two cashiers/users attempt to remove 8 units at the EXACT same millisecond
    // Total requested = 16 units, but only 10 exist. Exactly ONE must succeed and ONE must fail.
    const [res1, res2] = await Promise.all([
      apiCall('POST', '/stock/out', { batchId: concurrentBatch._id, quantity: 8, reason: 'damage' }, token),
      apiCall('POST', '/stock/out', { batchId: concurrentBatch._id, quantity: 8, reason: 'damage' }, token),
    ]);

    const statuses = [res1.status, res2.status];
    assert.ok(statuses.includes(200), 'At least one request should succeed (200)');
    assert.ok(statuses.some((st) => st === 400 || st === 409), 'The competing request must fail with 400 or 409');

    // Inspect the database: stock must be exactly 2 (10 - 8), NEVER negative!
    const updatedBatch = await Batch.findById(concurrentBatch._id);
    assert.equal(updatedBatch.quantity, 2, 'Final stock must be exactly 2');
    assert.ok(updatedBatch.quantity >= 0, 'Stock must never be negative');
  });

  // ---------------------------------------------------------------------------
  // TEST SCENARIO 11: Stock movement records the correct deducted quantity
  // ---------------------------------------------------------------------------
  await t.test('Scenario 11: Stock movement records the correct deducted quantity and direction', async () => {
    const movements = await StockMovement.find({
      medicine: medicine._id,
      direction: 'out',
    }).sort({ createdAt: -1 }).lean();

    assert.ok(movements.length > 0, 'Movements must have been recorded');
    const latest = movements[0];
    assert.equal(latest.direction, 'out');
    assert.ok(latest.quantity > 0, 'Deducted quantity must be positive in movement record');
    assert.ok(latest.balanceAfter >= 0, 'Balance after movement must be non-negative');
    assert.equal(String(latest.performedBy), String(pharmacist._id));
  });

  // ---------------------------------------------------------------------------
  // TEST SCENARIO 12: Refreshing the page / querying API displays latest database quantity
  // ---------------------------------------------------------------------------
  await t.test('Scenario 12: Querying the batch API displays latest database quantity', async () => {
    const batch = await Batch.findOne({ batchNumber: 'CONCURRENT-BATCH-01' });

    // Deduct 2 remaining units
    await apiCall('POST', '/stock/out', { batchId: batch._id, quantity: 2, reason: 'adjustment' }, token);

    // Fresh GET request to simulate page reload
    const freshList = await apiCall('GET', `/stock/batches?medicine=${medicine._id}&includeEmpty=true`, undefined, token);
    const item = freshList.body.data.find((b) => b.batchNumber === 'CONCURRENT-BATCH-01');

    assert.ok(item);
    assert.equal(item.quantity, 0, 'Reloaded batch must show 0 total quantity');
    assert.equal(item.availableQuantity, 0, 'Reloaded batch must show 0 available quantity');
    assert.equal(item.stockStatus, 'empty', 'Stock status must be empty / sold out');
  });
});
