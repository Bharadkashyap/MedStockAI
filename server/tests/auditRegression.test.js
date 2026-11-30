import test from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
dotenv.config({ path: path.resolve(__dirname, '../.env') });

import Sale from '../models/Sale.js';
import Batch from '../models/Batch.js';
import Medicine from '../models/Medicine.js';
import StockMovement from '../models/StockMovement.js';
import { expiryInfo } from '../utils/inventory.js';
import { dayKey, round2, DAY } from '../utils/helpers.js';
import { getDeterministicFallback } from '../services/geminiService.js';

test('Audit Regression: Timezone-aware expiry calculation (Asia/Kolkata)', async () => {
  const settings = { nearExpiryDays: 90, criticalExpiryDays: 30 };
  const baseNow = new Date('2026-11-03T11:44:06.000Z');

  // Expired 5 days ago
  const exp5d = expiryInfo('2026-10-29T00:00:00.000Z', settings, baseNow);
  assert.equal(exp5d.status, 'expired');
  assert.equal(exp5d.daysLeft, -5);

  // Expiring Today
  const expToday = expiryInfo('2026-11-03T18:29:59.000Z', settings, baseNow);
  assert.equal(expToday.status, 'critical');
  assert.equal(expToday.daysLeft, 0);

  // Expiring Tomorrow
  const expTom = expiryInfo('2026-11-04T00:00:00.000Z', settings, baseNow);
  assert.equal(expTom.status, 'critical');
  assert.equal(expTom.daysLeft, 1);

  // Expiring in 3 Days
  const exp3d = expiryInfo('2026-11-06T18:29:59.000Z', settings, baseNow);
  assert.equal(exp3d.status, 'critical');
  assert.equal(exp3d.daysLeft, 3);

  // Expiring in 7 Days
  const exp7d = expiryInfo('2026-11-10T18:29:59.000Z', settings, baseNow);
  assert.equal(exp7d.status, 'critical');
  assert.equal(exp7d.daysLeft, 7);

  // Expiring in 30 Days
  const exp30d = expiryInfo('2026-12-03T18:29:59.000Z', settings, baseNow);
  assert.equal(exp30d.status, 'critical');
  assert.equal(exp30d.daysLeft, 30);

  // Expiring in 60 Days (Near Expiry)
  const exp60d = expiryInfo('2027-01-02T18:29:59.000Z', settings, baseNow);
  assert.equal(exp60d.status, 'near');
  assert.ok(exp60d.daysLeft > 30 && exp60d.daysLeft <= 90);

  // Long validity (180 days)
  const exp180d = expiryInfo('2027-05-02T18:29:59.000Z', settings, baseNow);
  assert.equal(exp180d.status, 'ok');
  assert.ok(exp180d.daysLeft > 90);
});

test('Audit Regression: StockMovement schema accepts sale_return enum', async () => {
  const movement = new StockMovement({
    medicine: new mongoose.Types.ObjectId(),
    batch: new mongoose.Types.ObjectId(),
    batchNumber: 'TEST-BATCH-01',
    type: 'sale_return',
    direction: 'in',
    quantity: 5,
    balanceAfter: 25,
    hospital: new mongoose.Types.ObjectId(),
  });
  const err = movement.validateSync();
  assert.equal(err, undefined, 'StockMovement should validate without errors for sale_return');
});

test('Audit Regression: Sale schema has status enum and cancel fields', async () => {
  const sale = new Sale({
    invoiceNumber: 'INV-TEST-001',
    hospital: new mongoose.Types.ObjectId(),
    soldBy: new mongoose.Types.ObjectId(),
    items: [],
    status: 'completed',
  });
  assert.equal(sale.status, 'completed');
  sale.status = 'cancelled';
  sale.cancelledAt = new Date();
  sale.cancelReason = 'Patient returned medicine';
  const err = sale.validateSync();
  // only items required error if empty, status is valid
  if (err && err.errors) {
    assert.equal(err.errors.status, undefined, 'Status should be valid enum');
  }
});

test('Audit Regression: Deterministic Fallback returns valid advisory insight for all types', async () => {
  for (const type of ['forecast', 'expiry', 'shortage', 'reorder', 'overview']) {
    const res = getDeterministicFallback(type, {
      name: 'Amoxicillin 500mg',
      daysOfStock: 2,
      ratePerDay: 5,
      daysLeft: 1,
      expectedUnsold: 25,
      suggestedQty: 50,
      currentStock: 10,
    });
    assert.equal(res.isFallback, true);
    assert.ok(res.summary.length > 0);
    assert.ok(res.clinicalRationale.length > 0);
    assert.ok(res.recommendedAction.length > 0);
  }
});

test('Audit Regression: Live Bill Cancellation atomically restores batch quantity', async () => {
  await mongoose.connect(process.env.MONGO_URI);
  const testHospitalId = new mongoose.Types.ObjectId('6ae450acc645121cc4977220'); // Sterling Hospital
  const testStaffId = new mongoose.Types.ObjectId('6ae450acc645121cc4977228');

  // Find an existing audit medicine
  const med = await Medicine.findOne({ hospital: testHospitalId, isAuditDemo: true });
  if (!med) {
    await mongoose.disconnect();
    return;
  }

  // Create a temporary batch for this test
  const testBatch = await Batch.create({
    medicine: med._id,
    batchNumber: 'TEST-CANCEL-ROLLBACK',
    expiryDate: new Date('2027-12-31T00:00:00.000Z'),
    purchasePrice: 50,
    mrp: 100,
    quantity: 20,
    initialQuantity: 20,
    hospital: testHospitalId,
  });

  // Create a test sale deducting 5 units
  const initialQty = testBatch.quantity;
  const deductQty = 5;
  testBatch.quantity -= deductQty;
  await testBatch.save();

  const testSale = await Sale.create({
    invoiceNumber: 'INV-TEST-CANCEL-001',
    hospital: testHospitalId,
    customerName: 'Regression Test Patient',
    soldBy: testStaffId,
    paymentMethod: 'cash',
    items: [
      {
        medicine: med._id,
        batch: testBatch._id,
        medicineName: med.name,
        batchNumber: testBatch.batchNumber,
        expiryDate: testBatch.expiryDate,
        quantity: deductQty,
        mrp: 100,
        lineTotal: 500,
      },
    ],
    subtotal: 500,
    total: 500,
    status: 'completed',
  });

  // Now cancel the bill and restore stock
  const { restoreBatch, recordMovements } = await import('../utils/inventory.js');
  for (const item of testSale.items) {
    await restoreBatch(item.batch, item.quantity);
  }
  testSale.status = 'cancelled';
  testSale.cancelledAt = new Date();
  testSale.cancelledBy = testStaffId;
  testSale.cancelReason = 'Test cancellation';
  await testSale.save();

  // Verify stock was restored
  const restoredBatch = await Batch.findById(testBatch._id);
  assert.equal(restoredBatch.quantity, initialQty, 'Batch quantity must be exactly restored to initial level');
  assert.equal(testSale.status, 'cancelled');

  // Clean up test batch and test sale
  await Batch.deleteOne({ _id: testBatch._id });
  await Sale.deleteOne({ _id: testSale._id });
  await mongoose.disconnect();
});
