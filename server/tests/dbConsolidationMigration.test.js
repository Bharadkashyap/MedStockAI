import test from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import {
  FINAL_TEN_COLLECTIONS,
  analyzeTestDb,
  migrateTestDb,
  verifyConsolidatedDb,
  dropLegacyCollections,
} from '../scripts/consolidateTestDb.mjs';

let MongoMemoryReplSet = null;
try {
  ({ MongoMemoryReplSet } = await import('mongodb-memory-server'));
} catch {
  // handled via skip flag
}

test('37 -> 10 Collection Consolidation Migration & Verification Simulation', { skip: !MongoMemoryReplSet }, async (t) => {
  const repl = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  const conn = await mongoose.connect(repl.getUri(), { dbName: 'test' });
  const db = conn.connection.db;

  t.after(async () => {
    await mongoose.disconnect();
    await repl.stop();
  });

  // Populate legacy 37-collection layout cleanly using raw MongoDB driver
  const hospAId = new mongoose.Types.ObjectId();
  const hospBId = new mongoose.Types.ObjectId();
  const missingHospId = new mongoose.Types.ObjectId();
  const catId = new mongoose.Types.ObjectId();
  const supId = new mongoose.Types.ObjectId();
  const medId = new mongoose.Types.ObjectId();
  const batchId = new mongoose.Types.ObjectId();
  const poId = new mongoose.Types.ObjectId();
  const saleId = new mongoose.Types.ObjectId();
  const bloodId = new mongoose.Types.ObjectId();
  const listingId = new mongoose.Types.ObjectId();
  const reqId = new mongoose.Types.ObjectId();
  const trId = new mongoose.Types.ObjectId();
  const userId = new mongoose.Types.ObjectId();

  await db.collection('hospitals').insertMany([
    { _id: hospAId, name: 'Sterling Hospital', code: 'STH-RJK', status: 'approved', departments: [{ name: 'Pharmacy' }] },
    { _id: hospBId, name: 'Shree Sai Hospital', code: 'SAI-RJK', status: 'approved', departments: [] },
  ]);
  await db.collection('settings').insertMany([
    { _id: new mongoose.Types.ObjectId(), hospital: hospAId, pharmacyName: 'Sterling Pharmacy', nearExpiryDays: 90, criticalExpiryDays: 30 },
    { _id: new mongoose.Types.ObjectId(), hospital: hospBId, pharmacyName: 'Sai Pharmacy', nearExpiryDays: 60, criticalExpiryDays: 15 },
    { _id: new mongoose.Types.ObjectId(), hospital: missingHospId, pharmacyName: 'Orphan Pharmacy', nearExpiryDays: 90 },
  ]);
  await db.collection('users').insertOne({ _id: userId, name: 'Pharmacist A', email: 'pharm@test.com', password: 'hash', role: 'pharmacist', hospital: hospAId });
  await db.collection('categories').insertOne({ _id: catId, hospital: hospAId, name: 'Antibiotics' });

  // Simulate OLD non-partial unique indexes on `medicines`, `suppliers`, and `notifications`
  await db.collection('medicines').createIndex({ hospital: 1, name: 1, strength: 1, manufacturer: 1 }, { unique: true });
  await db.collection('medicines').insertOne({ _id: medId, hospital: hospAId, name: 'Paracetamol', category: catId, mrp: 100 });
  await db.collection('batches').insertMany([
    { _id: batchId, hospital: hospAId, medicine: medId, batchNumber: 'PCM-1', expiryDate: new Date(Date.now() + 86400000 * 60), purchasePrice: 60, mrp: 100, quantity: 50, initialQuantity: 50, status: 'active' },
    { _id: new mongoose.Types.ObjectId(), hospital: hospAId, medicine: medId, batchNumber: 'PCM-2', expiryDate: new Date(Date.now() + 86400000 * 120), purchasePrice: 62, mrp: 100, quantity: 30, initialQuantity: 30, status: 'active' },
  ]);

  await db.collection('suppliers').createIndex({ hospital: 1, name: 1 }, { unique: true });
  await db.collection('suppliers').insertOne({ _id: supId, hospital: hospAId, name: 'Apex Pharma', phone: '9876543210' });
  await db.collection('purchaseorders').insertMany([
    { _id: poId, hospital: hospAId, poNumber: 'PO-000001', supplier: supId, items: [{ medicine: medId, quantity: 10, unitPrice: 60 }], status: 'received' },
    { _id: new mongoose.Types.ObjectId(), hospital: hospAId, poNumber: 'PO-000002', supplier: supId, items: [{ medicine: medId, quantity: 20, unitPrice: 60 }], status: 'ordered' },
  ]);

  await db.collection('stockmovements').insertOne({ _id: new mongoose.Types.ObjectId(), hospital: hospAId, medicine: medId, batch: batchId, batchNumber: 'PCM-1', type: 'manual_in', direction: 'in', quantity: 50, balanceAfter: 50 });
  await db.collection('stockcounts').insertOne({ _id: new mongoose.Types.ObjectId(), hospital: hospAId, kind: 'medicine', status: 'submitted', lines: [] });
  await db.collection('disposals').insertOne({ _id: new mongoose.Types.ObjectId(), hospital: hospAId, kind: 'medicine', reason: 'damaged', batch: batchId, medicine: medId, quantity: 2 });
  await db.collection('sales').insertOne({ _id: saleId, hospital: hospAId, invoiceNumber: 'INV-000001', soldBy: userId, items: [{ medicine: medId, batch: batchId, quantity: 5, mrp: 100, lineTotal: 500 }], total: 500 });
  await db.collection('bloodunits').insertOne({ _id: bloodId, hospital: hospAId, unitNumber: 'BLD-101', bloodGroup: 'O+', component: 'Whole Blood', collectionDate: new Date(), expiryDate: new Date(Date.now() + 86400000 * 30), status: 'available' });

  await db.collection('resourcelistings').insertOne({ _id: listingId, hospital: hospAId, kind: 'medicine', resourceType: 'SURPLUS', resourceKey: `med:${medId}`, isOpen: true, offeredQuantity: 10 });
  await db.collection('resourcerequests').insertOne({ _id: reqId, requestNumber: 'XRQ-000001', kind: 'medicine', resourceType: 'SURPLUS', listing: listingId, ownerHospital: hospAId, requesterHospital: hospBId, status: 'IN_TRANSIT', requestedQuantity: 5, approvedQuantity: 5, transfer: trId });
  await db.collection('resourcereservations').insertOne({ _id: new mongoose.Types.ObjectId(), hospital: hospAId, request: reqId, listing: listingId, kind: 'medicine', status: 'ACTIVE', quantity: 5, medicine: medId, batch: batchId, batchNumber: 'PCM-1' });
  await db.collection('resourcetransfers').insertOne({ _id: trId, request: reqId, requestNumber: 'XRQ-000001', kind: 'medicine', ownerHospital: hospAId, requesterHospital: hospBId, status: 'RECEIVED', stockOutDone: false, stockInDone: false });
  await db.collection('transferrequests').insertOne({ _id: new mongoose.Types.ObjectId(), requestNumber: 'REQ-000001', type: 'medicine', fromHospital: hospBId, toHospital: hospAId, status: 'pending' });

  await db.collection('notifications').createIndex({ hospital: 1, dedupeKey: 1 }, { unique: true, partialFilterExpression: { dedupeKey: { $type: 'string' } } });
  await db.collection('notifications').insertOne({ _id: new mongoose.Types.ObjectId(), hospital: hospAId, type: 'low_stock', title: 'Low Stock', isDeleted: false });
  await db.collection('emaillogs').insertOne({ _id: new mongoose.Types.ObjectId(), hospital: hospAId, recipient: 'pharm@test.com', subject: 'OTP', template: 'otp', status: 'simulated', isDeleted: false });

  await db.collection('auditlogs').insertOne({ _id: new mongoose.Types.ObjectId(), hospital: hospAId, action: 'medicine.create', logCategory: 'user_activity', isDeleted: false });
  await db.collection('tasks').insertOne({ _id: new mongoose.Types.ObjectId(), hospital: hospAId, title: 'Count shelf', assignedTo: userId, isDeleted: false });
  await db.collection('aipredictionlogs').insertOne({ _id: new mongoose.Types.ObjectId(), hospital: hospAId, requestedBy: userId, insightType: 'overview', structuredInsight: { ok: true }, isDeleted: false });
  await db.collection('systemerrors').insertOne({ _id: new mongoose.Types.ObjectId(), incidentId: 'ERR-1', fingerprint: 'fp1', message: 'Test', isDeleted: false });
  await db.collection('counters').insertOne({ _id: new mongoose.Types.ObjectId(), hospital: hospAId, key: 'INV', seq: 1 });
  await db.collection('systemsettings').insertOne({ _id: new mongoose.Types.ObjectId(), key: 'system', defaultNearExpiryDays: 90 });

  // Plus all 11 legacy unreferenced collections (making 37 total)
  for (const leg of ['inventorytransfers', 'revokedtokens', 'airecommendations']) {
    await db.createCollection(leg);
  }
  for (const leg of ['interhospitalrequests', 'bloodrequests', 'medicinereturns', 'bloodissues', 'stockdisposals', 'departments', 'bloodreservations', 'approvals']) {
    await db.collection(leg).insertOne({ _id: new mongoose.Types.ObjectId(), hospital: missingHospId });
  }

  const pre = await analyzeTestDb(db);
  assert.equal(pre.collectionCount, 37);
  assert.equal(pre.orphanSettings.length, 1);

  // Run migration twice to confirm idempotency
  const rep1 = await migrateTestDb(db);
  assert.equal(rep1.embedded.hospitalSettings, 2);
  assert.equal(rep1.orphansReported.settings.length, 1);
  assert.equal(rep1.orphansReported.legacy.length, 8);
  const rep2 = await migrateTestDb(db);
  assert.equal(rep2.migrated.batchesToMedicines.inserted, 0);
  assert.equal(rep2.migrated.archivedOrphanSettings.inserted, 0);
  assert.equal(rep2.migrated.archivedOrphanLegacy.inserted, 0);

  const ver = await verifyConsolidatedDb(db);
  assert.equal(ver.allOk, true, `Verification failed: ${JSON.stringify(ver.checks.filter((c) => !c.ok))}`);
  assert.equal(await db.collection('systemrecords').countDocuments({ recordType: 'legacy_orphan_archive' }), 9);

  // Drop old collections only after verification succeeds
  const dropped = await dropLegacyCollections(db);
  assert.equal(dropped.remaining.length, 10);
  assert.deepEqual(dropped.remaining, [...FINAL_TEN_COLLECTIONS].sort());

  // Now load all 10-collection consolidated Mongoose models & services and verify queries/relations
  const Hospital = (await import('../models/Hospital.js')).default;
  const User = (await import('../models/User.js')).default;
  const Medicine = (await import('../models/Medicine.js')).default;
  const Category = (await import('../models/Category.js')).default;
  const Batch = (await import('../models/Batch.js')).default;
  const StockMovement = (await import('../models/StockMovement.js')).default;
  const StockCount = (await import('../models/StockCount.js')).default;
  const Disposal = (await import('../models/Disposal.js')).default;
  const Sale = (await import('../models/Sale.js')).default;
  const BloodUnit = (await import('../models/BloodUnit.js')).default;
  const Supplier = (await import('../models/Supplier.js')).default;
  const PurchaseOrder = (await import('../models/PurchaseOrder.js')).default;
  const ResourceListing = (await import('../models/ResourceListing.js')).default;
  const ResourceRequest = (await import('../models/ResourceRequest.js')).default;
  const TransferRequest = (await import('../models/TransferRequest.js')).default;
  const Notification = (await import('../models/Notification.js')).default;
  const EmailLog = (await import('../models/EmailLog.js')).default;
  const AuditLog = (await import('../models/AuditLog.js')).default;
  const Task = (await import('../models/Task.js')).default;
  const AIPredictionLog = (await import('../models/AIPredictionLog.js')).default;
  const SystemError = (await import('../models/SystemError.js')).default;
  const Counter = (await import('../models/Counter.js')).default;
  const SystemSetting = (await import('../models/SystemSetting.js')).default;
  const { runWithHospital, unscoped } = await import('../lib/tenant.js');
  const { getSettings } = await import('../utils/inventory.js');

  // Verify Mongoose models read migrated documents & keep tenant isolation cleanly
  const medsHospitalA = await runWithHospital(hospAId, async () => await Medicine.find().populate('category', 'name').lean());
  assert.equal(medsHospitalA.length, 1);
  assert.equal(medsHospitalA[0].category.name, 'Antibiotics');
  assert.equal(await runWithHospital(hospBId, async () => await Medicine.countDocuments()), 0);

  const batchesA = await runWithHospital(hospAId, async () => await Batch.find().lean());
  assert.equal(batchesA.length, 2);

  const reqDoc = await ResourceRequest.findById(reqId).lean();
  assert.equal(reqDoc.reservations.length, 1);
  assert.equal(reqDoc.transfer._id.toString(), trId.toString());
  assert.equal(reqDoc.transfer.status, 'RECEIVED');

  const hSettings = await runWithHospital(hospAId, async () => await getSettings());
  assert.equal(hSettings.pharmacyName, 'Sterling Pharmacy');

  assert.equal(await unscoped(() => Category.countDocuments()), 1);
  assert.equal(await unscoped(() => StockMovement.countDocuments()), 1);
  assert.equal(await unscoped(() => StockCount.countDocuments()), 1);
  assert.equal(await unscoped(() => Disposal.countDocuments()), 1);
  assert.equal(await unscoped(() => Sale.countDocuments()), 1);
  assert.equal(await unscoped(() => BloodUnit.countDocuments()), 1);
  assert.equal(await unscoped(() => Supplier.countDocuments()), 1);
  assert.equal(await unscoped(() => PurchaseOrder.countDocuments()), 2);
  assert.equal(await unscoped(() => ResourceListing.countDocuments()), 1);
  assert.equal(await unscoped(() => TransferRequest.countDocuments()), 1);
  assert.equal(await unscoped(() => Notification.countDocuments()), 1);
  assert.equal(await unscoped(() => EmailLog.countDocuments()), 1);
  assert.equal(await unscoped(() => AuditLog.countDocuments()), 1);
  assert.equal(await unscoped(() => Task.countDocuments()), 1);
  assert.equal(await unscoped(() => AIPredictionLog.countDocuments()), 1);
  assert.equal(await unscoped(() => SystemError.countDocuments()), 1);
  assert.equal(await unscoped(() => Counter.countDocuments()), 1);
  assert.equal(await unscoped(() => SystemSetting.countDocuments()), 1);
  assert.equal(await Hospital.countDocuments(), 2);
  assert.equal(await User.countDocuments(), 1);
});

test('Backup file restores cleanly into a separate database with 100% collection and document parity', { skip: !MongoMemoryReplSet }, async (t) => {
  const fs = await import('node:fs');
  const { fileURLToPath } = await import('node:url');
  const { MongoMemoryServer } = await import('mongodb-memory-server');

  const backupPath = fileURLToPath(new URL('../backups/backup_test_2026-12-21T07-27-59-342Z.json', import.meta.url));
  assert.ok(fs.existsSync(backupPath), 'Fresh pre-migration JSON backup exists');
  const dump = JSON.parse(fs.readFileSync(backupPath, 'utf8'));

  const mem = await MongoMemoryServer.create();
  const clientConn = await mongoose.createConnection(mem.getUri(), { dbName: 'backup_restore_verify' }).asPromise();
  const restoreDb = clientConn.db;

  t.after(async () => {
    await clientConn.close();
    await mem.stop();
  });

  let expectedTotalDocs = 0;
  const colNames = Object.keys(dump);
  for (const colName of colNames) {
    const docs = dump[colName] || [];
    expectedTotalDocs += docs.length;
    if (docs.length > 0) {
      await restoreDb.collection(colName).insertMany(docs, { ordered: false });
    } else {
      await restoreDb.createCollection(colName);
    }
  }

  const restoredCols = await restoreDb.listCollections().toArray();
  assert.equal(restoredCols.length, colNames.length);
  assert.equal(restoredCols.length, 37);

  let restoredTotalDocs = 0;
  for (const colName of colNames) {
    const count = await restoreDb.collection(colName).countDocuments();
    assert.equal(count, dump[colName].length, `Restored count mismatch on ${colName}`);
    restoredTotalDocs += count;
  }
  assert.equal(restoredTotalDocs, expectedTotalDocs);
});

test('Reconciliation rejects unexplained missing IDs, passes verified retention deletions, and blocks unexpected Stage 2 collections', { skip: !MongoMemoryReplSet }, async (t) => {
  const { STAGE2_DROP_ALLOWLIST } = await import('../scripts/consolidateTestDb.mjs');
  const { MongoMemoryServer } = await import('mongodb-memory-server');
  const mem = await MongoMemoryServer.create();
  const conn = await mongoose.createConnection(mem.getUri(), { dbName: 'reconcile_test' }).asPromise();
  const db = conn.db;

  t.after(async () => {
    await conn.close();
    await mem.stop();
  });

  const hospId = new mongoose.Types.ObjectId();
  const catId = new mongoose.Types.ObjectId();
  const medId = new mongoose.Types.ObjectId();
  const batchId = new mongoose.Types.ObjectId();
  const keptEmailId = new mongoose.Types.ObjectId();
  const purgedEmailId = new mongoose.Types.ObjectId();
  const newEmailId = new mongoose.Types.ObjectId();
  const oldAuditId = new mongoose.Types.ObjectId();
  const newAuditId = new mongoose.Types.ObjectId();

  const oldCreated = new Date('2026-11-20T10:00:00.000Z');
  const oldDeleted = new Date('2026-12-05T10:00:00.000Z');
  const cleanupExecAt = new Date('2026-12-20T10:00:00.000Z');

  await db.collection('hospitals').insertOne({ _id: hospId, name: 'Test Hosp', code: 'TST-1', status: 'approved' });
  await db.collection('settings').insertOne({ _id: new mongoose.Types.ObjectId(), hospital: hospId, nearExpiryDays: 90, criticalExpiryDays: 30 });
  await db.collection('users').insertOne({ _id: new mongoose.Types.ObjectId(), name: 'Admin', email: 'a@t.com', password: 'h', role: 'hospital_admin', hospital: hospId });
  await db.collection('categories').insertOne({ _id: catId, hospital: hospId, name: 'General' });
  await db.collection('medicines').insertOne({ _id: medId, hospital: hospId, name: 'MedA', category: catId, mrp: 10 });
  await db.collection('batches').insertOne({ _id: batchId, hospital: hospId, medicine: medId, batchNumber: 'B1', expiryDate: new Date('2027-01-01'), quantity: 5, initialQuantity: 5, purchasePrice: 5, mrp: 10 });
  await db.collection('suppliers').insertOne({ _id: new mongoose.Types.ObjectId(), hospital: hospId, name: 'Sup1' });
  await db.collection('stockmovements').insertOne({ _id: new mongoose.Types.ObjectId(), hospital: hospId, medicine: medId, batch: batchId, batchNumber: 'B1', quantity: 5, balanceAfter: 5, type: 'manual_in', direction: 'in' });
  for (const emptyCol of ['purchaseorders', 'stockcounts', 'disposals', 'sales', 'bloodunits', 'resourcelistings', 'resourcerequests', 'resourcereservations', 'resourcetransfers', 'transferrequests', 'notifications', 'tasks', 'aipredictionlogs', 'systemerrors', 'counters', 'inventorytransfers', 'revokedtokens', 'interhospitalrequests', 'bloodrequests', 'medicinereturns', 'bloodissues', 'stockdisposals', 'departments', 'bloodreservations', 'airecommendations', 'approvals']) {
    await db.createCollection(emptyCol);
  }
  await db.collection('systemsettings').insertOne({ _id: new mongoose.Types.ObjectId(), key: 'system' });
  await db.collection('emaillogs').insertMany([
    { _id: keptEmailId, hospital: hospId, recipient: 'x@t.com', status: 'sent', isDeleted: false, createdAt: oldCreated },
    { _id: purgedEmailId, hospital: hospId, recipient: 'y@t.com', status: 'sent', isDeleted: true, deletedAt: oldDeleted, createdAt: oldCreated },
  ]);
  await db.collection('auditlogs').insertOne({ _id: oldAuditId, hospital: hospId, action: 'auth.login', isDeleted: false, createdAt: oldCreated });

  await migrateTestDb(db);

  // 1. Delete `purgedEmailId` WITHOUT retention audit evidence -> MUST FAIL
  await db.collection('notifications').deleteOne({ _id: purgedEmailId });
  const verUnexplained = await verifyConsolidatedDb(db);
  assert.equal(verUnexplained.allOk, false);
  assert.equal(verUnexplained.reconciliation.email_log.unexpectedMissingCount, 1);
  assert.deepEqual(verUnexplained.reconciliation.email_log.unexpectedMissingIds, [String(purgedEmailId)]);
  await assert.rejects(() => dropLegacyCollections(db), /verification failed/i);

  // 2. Record valid retention cleanup audit + post-migration records -> MUST PASS
  await db.collection('systemrecords').insertMany([
    {
      _id: newAuditId,
      recordType: 'audit',
      action: 'system.cleanup_executed',
      isProtected: true,
      createdAt: cleanupExecAt,
      details: { executedAt: cleanupExecAt.toISOString(), retentionApplied: { softDeleteGraceDays: 10 }, hardDeleted: { emailLogs: 1, auditLogs: 0, resolvedIssues: 0, aiLogs: 0 } },
    },
  ]);
  await db.collection('notifications').insertOne({
    _id: newEmailId,
    recordType: 'email_log',
    hospital: hospId,
    recipient: 'z@t.com',
    status: 'sent',
    createdAt: new Date('2026-12-21T08:00:00.000Z'),
  });

  const verReconciled = await verifyConsolidatedDb(db);
  assert.equal(verReconciled.allOk, true, JSON.stringify(verReconciled.reconciliation));
  assert.equal(verReconciled.reconciliation.email_log.originalSourceCount, 2);
  assert.equal(verReconciled.reconciliation.email_log.originalSourceIdsPresentCount, 1);
  assert.equal(verReconciled.reconciliation.email_log.intentionallyRemovedByRetentionCount, 1);
  assert.equal(verReconciled.reconciliation.email_log.newlyGeneratedTargetCount, 1);
  assert.equal(verReconciled.reconciliation.email_log.unexpectedMissingCount, 0);
  assert.equal(verReconciled.reconciliation.email_log.finalLiveCount, 2);
  assert.equal(verReconciled.reconciliation.audit.newlyGeneratedTargetCount, 1);

  // 3. Unexpected live collection blocks Stage 2 even when verification passes
  await db.collection('unexpected_rogue_col').insertOne({ x: 1 });
  await assert.rejects(() => dropLegacyCollections(db), /unexpected live collection/i);
  await db.collection('unexpected_rogue_col').drop();

  // 4. Explicit 31-collection allowlist drops safely & leaves exact 10 targets
  assert.equal(STAGE2_DROP_ALLOWLIST.length, 31);
  const dropRes = await dropLegacyCollections(db);
  assert.equal(dropRes.droppedCount, 31);
  assert.equal(dropRes.remainingCount, 10);
  assert.equal(dropRes.exactTenRemaining, true);
});
