import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';

process.env.JWT_SECRET ||= 'test-jwt-secret-post-consolidation-e2e';
process.env.CLIENT_URL ||= 'http://localhost:5173';
process.env.NODE_ENV = 'test';

import routes from '../routes/index.js';
import { errorHandler, notFound } from '../middleware/error.js';
import { FINAL_TEN_COLLECTIONS } from '../scripts/consolidateTestDb.mjs';
import Hospital from '../models/Hospital.js';
import User from '../models/User.js';
import AuditLog from '../models/AuditLog.js';
import Batch from '../models/Batch.js';
import BloodUnit from '../models/BloodUnit.js';
import ResourceRequest from '../models/ResourceRequest.js';
import { unscoped } from '../lib/tenant.js';

let replSet;
let server;
let baseUrl;

async function api(method, path, body, token) {
  const res = await fetch(`${baseUrl}/api${path}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch {}
  return { status: res.status, body: json, text };
}

test('Post-Consolidation E2E: All 4 roles, Email OTP, 10 collections, Transactions, FEFO, Exchange & Isolation', async (t) => {
  replSet = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  await mongoose.connect(replSet.getUri());

  const app = express();
  app.use(express.json());
  app.use('/api', routes);
  app.use(notFound);
  app.use(errorHandler);

  await new Promise((resolve) => {
    server = app.listen(0, '127.0.0.1', () => {
      baseUrl = `http://127.0.0.1:${server.address().port}`;
      resolve();
    });
  });

  t.after(async () => {
    await new Promise((resolve) => server.close(resolve));
    await mongoose.disconnect();
    await replSet.stop();
  });

  // Create Super Admin + two approved hospitals (Sterling & Sai) + all 4 roles
  const superAdmin = await User.create({
    name: 'Super Admin',
    email: 'super@medstock.test',
    password: 'Password@123',
    role: 'super_admin',
    isActive: true,
    isEmailVerified: true,
  });

  const sterling = await Hospital.create({
    name: 'Sterling Hospital',
    code: 'STH-E2E',
    registrationNumber: 'REG-STH-E2E',
    type: 'Private',
    addressLine1: '150 Feet Ring Rd',
    city: 'Rajkot',
    state: 'Gujarat',
    pincode: '360005',
    phone: '9876543210',
    email: 'sterling@medstock.test',
    hasBloodBank: true,
    status: 'approved',
  });

  const sai = await Hospital.create({
    name: 'Shree Sai Hospital',
    code: 'SAI-E2E',
    registrationNumber: 'REG-SAI-E2E',
    type: 'Trust / Charitable',
    addressLine1: 'Kalawad Rd',
    city: 'Rajkot',
    state: 'Gujarat',
    pincode: '360001',
    phone: '9876543211',
    email: 'sai@medstock.test',
    hasBloodBank: true,
    status: 'approved',
  });

  const stAdmin = await User.create({ name: 'St Admin', email: 'st.admin@medstock.test', password: 'Password@123', role: 'hospital_admin', hospital: sterling._id, isEmailVerified: true });
  const stPharm = await User.create({ name: 'St Pharm', email: 'st.pharm@medstock.test', password: 'Password@123', role: 'pharmacist', hospital: sterling._id, isEmailVerified: true });
  const stBlood = await User.create({ name: 'St Blood', email: 'st.blood@medstock.test', password: 'Password@123', role: 'blood_bank_staff', hospital: sterling._id, isEmailVerified: true });
  const saiAdmin = await User.create({ name: 'Sai Admin', email: 'sai.admin@medstock.test', password: 'Password@123', role: 'hospital_admin', hospital: sai._id, isEmailVerified: true });

  // Helper to complete Email OTP login via DB code inspection
  async function loginWithOtp(email) {
    const step1 = await api('POST', '/auth/login', { email, password: 'Password@123' });
    assert.equal(step1.status, 200);
    if (!step1.body.data.otpRequired) return step1.body.data.token;
    const tempToken = step1.body.data.tempToken;
    // Generate/set deterministic test OTP verification via User doc hash or verify loginOtp exists
    const userDoc = await User.findOne({ email }).select('+loginOtp.codeHash');
    assert.ok(userDoc?.loginOtp?.codeHash, 'OTP hash must be saved on user');
    // For E2E without knowing random SMTP OTP, set known code hash via crypto matching authController
    const crypto = await import('node:crypto');
    userDoc.loginOtp.codeHash = crypto.createHash('sha256').update('123456').digest('hex');
    await userDoc.save();
    const step2 = await api('POST', '/auth/verify-otp', { tempToken, otp: '123456' });
    assert.equal(step2.status, 200, `OTP verify failed for ${email}: ${step2.text}`);
    return step2.body.data.token;
  }

  let saToken;
  let stAdminToken;
  let stPharmToken;
  let stBloodToken;
  let saiAdminToken;

  await t.test('1. All 4 roles authenticate cleanly (Super Admin direct JWT, Hospital roles via Email OTP)', async () => {
    const saStep = await api('POST', '/auth/login', { email: superAdmin.email, password: 'Password@123' });
    assert.equal(saStep.status, 200);
    assert.equal(saStep.body.data.otpRequired, false);
    saToken = saStep.body.data.token;

    stAdminToken = await loginWithOtp(stAdmin.email);
    stPharmToken = await loginWithOtp(stPharm.email);
    stBloodToken = await loginWithOtp(stBlood.email);
    saiAdminToken = await loginWithOtp(saiAdmin.email);

    const overview = await api('GET', '/admin/overview', undefined, saToken);
    assert.equal(overview.status, 200);
    assert.equal(overview.body.data.cards.hospitals, 2);
  });

  let catId;
  let medId;
  let batch1Id;
  let batch2Id;
  let supplierId;
  let saleId;

  await t.test('2. Embedded Hospital settings & Medicine/Category/Batch discriminators + FEFO + Loose Billing', async () => {
    const setRes = await api('PUT', '/settings', { nearExpiryDays: 45, criticalExpiryDays: 10 }, stAdminToken);
    assert.equal(setRes.status, 200);
    const updatedHospital = await Hospital.findById(sterling._id).lean();
    assert.equal(updatedHospital.settings.nearExpiryDays, 45);

    const catRes = await api('POST', '/categories', { name: 'Analgesics' }, stPharmToken);
    assert.equal(catRes.status, 201);
    catId = catRes.body.data._id;

    const medRes = await api('POST', '/medicines', {
      name: 'Paracetamol 500mg',
      category: catId,
      dosageForm: 'Tablet',
      unit: 'tablet',
      mrp: 100,
      reorderLevel: 10,
      allowLooseSale: true,
      unitsPerStrip: 10,
      stripSellingPrice: 100,
      tabletSellingPrice: 10,
    }, stPharmToken);
    assert.equal(medRes.status, 201);
    medId = medRes.body.data._id;

    const b1Res = await api('POST', '/stock/in', {
      medicineId: medId,
      batchNumber: 'E2E-B1',
      expiryDate: new Date(Date.now() + 30 * 86400000).toISOString(),
      quantity: 10,
      purchasePrice: 60,
    }, stPharmToken);
    assert.equal(b1Res.status, 201);
    batch1Id = b1Res.body.data._id;

    const b2Res = await api('POST', '/stock/in', {
      medicineId: medId,
      batchNumber: 'E2E-B2',
      expiryDate: new Date(Date.now() + 180 * 86400000).toISOString(),
      quantity: 50,
      purchasePrice: 60,
    }, stPharmToken);
    assert.equal(b2Res.status, 201);
    batch2Id = b2Res.body.data._id;

    // Sell 15 loose tablets across FEFO batches (10 from E2E-B1, 5 from E2E-B2) -> total ₹150
    const saleRes = await api('POST', '/sales', {
      customerName: 'Walk-in Test',
      paymentMethod: 'cash',
      items: [{ medicineId: medId, billingUnit: 'tablet', quantity: 15 }],
    }, stPharmToken);
    assert.equal(saleRes.status, 201, saleRes.text);
    assert.equal(saleRes.body.data.total, 150);
    saleId = saleRes.body.data._id;

    const b1After = await unscoped(() => Batch.findById(batch1Id).lean());
    const b2After = await unscoped(() => Batch.findById(batch2Id).lean());
    assert.equal(b1After.quantity, 0);
    assert.equal(b2After.quantity, 45);

    // Cancel sale -> restores exact FEFO batch quantities atomically
    const cancelRes = await api('POST', `/sales/${saleId}/cancel`, { reason: 'E2E reversal test' }, stAdminToken);
    assert.equal(cancelRes.status, 200, cancelRes.text);
    const b1Restored = await unscoped(() => Batch.findById(batch1Id).lean());
    const b2Restored = await unscoped(() => Batch.findById(batch2Id).lean());
    assert.equal(b1Restored.quantity, 10);
    assert.equal(b2Restored.quantity, 50);
  });

  await t.test('3. Suppliers + PurchaseOrder + Disposal + Blood + ResourceExchange consolidated subdocuments', async () => {
    const supRes = await api('POST', '/suppliers', { name: 'Cipla Dist', phone: '9876500001' }, stPharmToken);
    assert.equal(supRes.status, 201);
    supplierId = supRes.body.data._id;

    const poRes = await api('POST', '/purchase-orders', {
      supplier: supplierId,
      status: 'ordered',
      items: [{ medicine: medId, quantity: 20, unitPrice: 50 }],
    }, stPharmToken);
    assert.equal(poRes.status, 201, poRes.text);
    const poRecv = await api('POST', `/purchase-orders/${poRes.body.data._id}/receive`, {
      items: [{ itemId: poRes.body.data.items[0]._id, batchNumber: 'E2E-PO1', expiryDate: new Date(Date.now() + 200 * 86400000).toISOString(), receivedQuantity: 20 }],
    }, stPharmToken);
    assert.equal(poRecv.status, 200, poRecv.text);

    const bloodRes = await api('POST', '/blood/units', {
      unitNumber: 'E2E-BAG-01',
      bloodGroup: 'O+',
      component: 'Packed Red Cells',
      volumeMl: 350,
      collectionDate: new Date(Date.now() - 86400000).toISOString(),
    }, stBloodToken);
    assert.equal(bloodRes.status, 201, bloodRes.text);
    const scrRes = await api('POST', `/blood/units/${bloodRes.body.data._id}/screening`, { status: 'passed' }, stBloodToken);
    assert.equal(scrRes.status, 200, scrRes.text);

    // Publish medicine listing on Sterling and request from Sai -> review -> approve -> ready -> dispatch -> receive -> complete
    const listRes = await api('POST', '/exchange/listings', {
      kind: 'medicine',
      resourceType: 'EMERGENCY_MEDICINE',
      medicineId: medId,
      offeredQuantity: 20,
      contactName: 'St Pharm',
      contactPhone: '9876543210',
    }, stPharmToken);
    assert.equal(listRes.status, 201, listRes.text);

    const reqRes = await api('POST', '/exchange/requests', {
      listingId: listRes.body.data._id,
      requestedQuantity: 5,
      urgency: 'urgent',
      reason: 'Emergency E2E need',
      contactName: 'Sai Admin',
      contactPhone: '9876543211',
    }, saiAdminToken);
    assert.equal(reqRes.status, 201, reqRes.text);
    const reqId = reqRes.body.data._id;

    for (const [step, body, tok] of [
      ['review', {}, stAdminToken],
      ['approve', { approvedQuantity: 5 }, stAdminToken],
      ['ready', {}, stPharmToken],
      ['dispatch', { handoverTo: 'Courier E2E' }, stPharmToken],
      ['receive', { conditionOk: true, labelsVerified: true }, saiAdminToken],
      ['complete', {}, stPharmToken],
    ]) {
      const r = await api('POST', `/exchange/requests/${reqId}/${step}`, body, tok);
      assert.equal(r.status, 200, `Step ${step} failed: ${r.text}`);
    }

    const reqDoc = await ResourceRequest.findById(reqId).lean();
    assert.equal(reqDoc.status, 'COMPLETED');
    assert.ok(Array.isArray(reqDoc.reservations) && reqDoc.reservations.length > 0, 'Embedded reservations saved');
    assert.equal(reqDoc.reservations[0].status, 'CONSUMED');
    assert.equal(reqDoc.transfer?.status, 'COMPLETED');
    assert.equal(reqDoc.transfer?.stockOutDone, true);
    assert.equal(reqDoc.transfer?.stockInDone, true);
  });

  await t.test('4. Multi-hospital isolation & 10-collection physical parity', async () => {
    // Sai cannot read Sterling medicine, sale, or blood unit
    assert.equal((await api('GET', `/medicines/${medId}`, undefined, saiAdminToken)).status, 404);
    assert.equal((await api('GET', `/sales/${saleId}`, undefined, saiAdminToken)).status, 404);
    const stBags = await unscoped(() => BloodUnit.find({ hospital: sterling._id }).lean());
    const saiList = await api('GET', '/blood/units', undefined, saiAdminToken);
    assert.equal(saiList.status, 200);
    assert.equal((saiList.body.data.items || saiList.body.data).some((u) => String(u._id) === String(stBags[0]._id)), false);

    // Super Admin cannot read private hospital users or operational audit logs
    assert.equal((await api('GET', '/admin/users', undefined, saToken)).body.data.length, 1);
    const saAudit = await api('GET', '/audit', undefined, saToken);
    assert.equal(saAudit.status, 200);
    assert.equal(saAudit.body.data.some((a) => ['sales.create', 'stock.in'].includes(a.action)), false);

    // Only the 10 consolidated collections exist in this fresh consolidated database!
    const colInfos = await mongoose.connection.db.listCollections().toArray();
    const names = colInfos.map((c) => c.name).sort();
    assert.deepEqual(names, [...FINAL_TEN_COLLECTIONS].sort(), `Unexpected collections: ${names.join(', ')}`);
  });
});
