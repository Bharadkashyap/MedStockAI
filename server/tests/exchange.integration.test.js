// Integration tests for the Emergency Resource Exchange. They need a real MongoDB, provided by `mongodb-memory-server`
// (devDependency; `npm install` then `npm test`). If that package is not installed the whole file is SKIPPED, never faked.
// Every scenario runs twice: with real multi-document transactions (replica set) and in the standalone fallback mode.
import test from 'node:test';
import assert from 'node:assert/strict';

let MongoMemoryReplSet = null;
try { ({ MongoMemoryReplSet } = await import('mongodb-memory-server')); } catch { /* skipped below */ }
const skip = MongoMemoryReplSet ? false : 'mongodb-memory-server is not installed (run npm install in /server)';

process.env.JWT_SECRET = 'test-secret';

for (const mode of ['transactions', 'fallback']) {
  test(`Emergency Resource Exchange [${mode}]`, { skip }, async (t) => {
    process.env.EXCHANGE_USE_TRANSACTIONS = mode === 'fallback' ? 'false' : 'true';
    const { default: mongoose } = await import('mongoose');
    const { default: express } = await import('express');
    const { default: jwt } = await import('jsonwebtoken');
    const { default: routes } = await import('../routes/index.js');
    const { errorHandler } = await import('../middleware/error.js');
    const { resetTransactionSupportCache } = await import('../utils/atomic.js');
    const M = {
      Hospital: (await import('../models/Hospital.js')).default, User: (await import('../models/User.js')).default,
      Category: (await import('../models/Category.js')).default, Medicine: (await import('../models/Medicine.js')).default,
      Batch: (await import('../models/Batch.js')).default, BloodUnit: (await import('../models/BloodUnit.js')).default,
      StockMovement: (await import('../models/StockMovement.js')).default, Listing: (await import('../models/ResourceListing.js')).default,
      Request: (await import('../models/ResourceRequest.js')).default, Reservation: (await import('../models/ResourceReservation.js')).default,
    };
    const { unscoped } = await import('../lib/tenant.js');
    const U = (fn) => unscoped(fn);

    const repl = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
    await mongoose.connect(repl.getUri());
    resetTransactionSupportCache();
    const app = express(); app.use(express.json()); app.use('/api', routes); app.use(errorHandler);
    const server = app.listen(0); const base = `http://127.0.0.1:${server.address().port}/api`;
    t.after(async () => { server.close(); await mongoose.disconnect(); await repl.stop(); });

    const call = async (user, method, path, body) => {
      const r = await fetch(base + path, { method, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${jwt.sign({ id: user._id }, process.env.JWT_SECRET)}` }, body: body ? JSON.stringify(body) : undefined });
      return { status: r.status, body: await r.json() };
    };
    const day = 86400000; const later = (d) => new Date(Date.now() + d * day);

    // ---- fixtures: hospital B (owner, has stock), hospital A (requester), a third hospital C, Super Admin
    const hosp = (name, code) => M.Hospital.create({ name, code, status: 'approved', hasBloodBank: true, city: name });
    const [HB, HA_, HC] = await Promise.all([hosp('Bravo', 'BRV'), hosp('Alpha', 'ALP'), hosp('Charlie', 'CHA')]);
    const mkUser = (role, hospital, n) => M.User.create({ name: `${role}-${n}`, email: `${role}-${n}-${mode}@t.io`, password: 'secret12', role, hospital: hospital?._id });
    const bAdmin = await mkUser('hospital_admin', HB, 'b'), bPharm = await mkUser('pharmacist', HB, 'b'), bBlood = await mkUser('blood_bank_staff', HB, 'b');
    const aAdmin = await mkUser('hospital_admin', HA_, 'a'), aPharm = await mkUser('pharmacist', HA_, 'a'), aBlood = await mkUser('blood_bank_staff', HA_, 'a');
    const cAdmin = await mkUser('hospital_admin', HC, 'c'), sAdmin = await mkUser('super_admin', null, 's');

    const cat = await M.Category.create({ hospital: HB._id, name: 'Oncology' });
    const med = await M.Medicine.create({ hospital: HB._id, name: 'Rare Drug', category: cat._id, mrp: 999, strength: '10mg', dosageForm: 'Injection', unit: 'vial' });
    const mkBatch = (n, qty, days, extra = {}) => M.Batch.create({ hospital: HB._id, medicine: med._id, batchNumber: n, expiryDate: later(days), purchasePrice: 400, mrp: 999, quantity: qty, initialQuantity: qty, ...extra });
    const good = await mkBatch('GOOD1', 10, 200); await mkBatch('EXPIRED', 50, -5); await mkBatch('SHORT', 50, 3);
    const mkUnit = (n, extra = {}) => M.BloodUnit.create({ hospital: HB._id, unitNumber: n, bloodGroup: 'O-', component: 'Packed Red Cells', collectionDate: later(-5), expiryDate: later(20), screening: { status: 'passed' }, status: 'available', ...extra });
    await Promise.all([mkUnit('BU1'), mkUnit('BU2'), mkUnit('BU3-PENDING', { screening: { status: 'pending' } }), mkUnit('BU4-QUAR', { status: 'quarantined' }), mkUnit('BU5-EXP', { expiryDate: later(-1) })]);
    const stock = async () => (await U(() => M.Batch.findById(good._id).lean()));

    let listing, blood;
    await t.test('publishing: only eligible stock, own hospital, right role', async () => {
      assert.equal((await call(sAdmin, 'POST', '/exchange/listings', {})).status, 403); // Super Admin cannot publish
      assert.equal((await call(bBlood, 'POST', '/exchange/listings', { kind: 'medicine', resourceType: 'RARE_MEDICINE', medicineId: med._id, offeredQuantity: 1 })).status, 403); // wrong role
      // expired and short-dated batches are not counted: only 10 are eligible
      const tooMany = await call(bPharm, 'POST', '/exchange/listings', { kind: 'medicine', resourceType: 'RARE_MEDICINE', medicineId: med._id, offeredQuantity: 11 });
      assert.equal(tooMany.status, 409);
      const r = await call(bPharm, 'POST', '/exchange/listings', { kind: 'medicine', resourceType: 'RARE_MEDICINE', medicineId: med._id, offeredQuantity: 10, urgency: 'urgent', notes: 'Cold chain' });
      assert.equal(r.status, 201); listing = r.body.data;
      assert.equal((await call(bPharm, 'POST', '/exchange/listings', { kind: 'medicine', resourceType: 'RARE_MEDICINE', medicineId: med._id, offeredQuantity: 1 })).status, 409); // duplicate listing
      // another hospital cannot publish B's medicine
      assert.equal((await call(aPharm, 'POST', '/exchange/listings', { kind: 'medicine', resourceType: 'RARE_MEDICINE', medicineId: med._id, offeredQuantity: 1 })).status, 404);
    });

    await t.test('blood: only screened + released + in-date units can be offered', async () => {
      assert.equal((await call(bBlood, 'POST', '/exchange/listings', { kind: 'blood', bloodGroup: 'O-', component: 'Packed Red Cells', offeredQuantity: 3 })).status, 409); // only BU1, BU2 eligible
      const r = await call(bBlood, 'POST', '/exchange/listings', { kind: 'blood', bloodGroup: 'O-', component: 'Packed Red Cells', offeredQuantity: 2, urgency: 'emergency' });
      assert.equal(r.status, 201); blood = r.body.data;
      assert.equal((await call(bPharm, 'POST', '/exchange/listings', { kind: 'blood', bloodGroup: 'O-', component: 'Packed Red Cells', offeredQuantity: 1 })).status, 403);
    });

    await t.test('privacy + isolation: browse shows a whitelist, never own listings, never the full inventory', async () => {
      const r = await call(aAdmin, 'GET', '/exchange/listings');
      assert.equal(r.status, 200); assert.equal(r.body.data.total, 2);
      const json = JSON.stringify(r.body.data);
      for (const secret of ['purchasePrice', 'mrp', 'GOOD1', 'EXPIRED', 'SHORT', 'BU1', 'BU2', 'BU3', 'supplier', 'resourceKey']) assert.ok(!json.includes(secret), `leaked ${secret}`);
      assert.equal((await call(bAdmin, 'GET', '/exchange/listings')).body.data.total, 0); // own listings are not in "browse"
      assert.equal((await call(aPharm, 'GET', '/exchange/listings')).body.data.items.every((l) => l.kind === 'medicine'), true);
      assert.equal((await call(sAdmin, 'GET', '/exchange/listings')).status, 403);
    });

    let req1;
    await t.test('request: validation, duplicate protection, quantity cap', async () => {
      const body = (n, extra = {}) => ({ listingId: listing._id, requestedQuantity: n, reason: 'Critical oncology patient', contactName: 'Dr A', contactPhone: '9999999999', ...extra });
      assert.equal((await call(bAdmin, 'POST', '/exchange/requests', body(1))).status, 400); // own hospital
      assert.equal((await call(aPharm, 'POST', '/exchange/requests', body(11))).status, 409); // more than available
      assert.equal((await call(aPharm, 'POST', '/exchange/requests', body(4, { reason: '' }))).status, 400);
      const r = await call(aPharm, 'POST', '/exchange/requests', body(4, { idempotencyKey: 'k1' }));
      assert.equal(r.status, 201); req1 = r.body.data; assert.equal(req1.status, 'PENDING');
      assert.equal((await call(aPharm, 'POST', '/exchange/requests', body(4, { idempotencyKey: 'k1' }))).body.duplicate, true); // double submit
      assert.equal((await call(aAdmin, 'POST', '/exchange/requests', body(2))).status, 409); // one open request per listing
      assert.equal((await call(aBlood, 'POST', '/exchange/requests', { listingId: blood._id, requestedQuantity: 1, reason: 'Trauma case', contactName: 'BB', contactPhone: '9999999999' })).status, 400); // no compatibility acknowledgement
    });

    await t.test('hospital isolation on requests', async () => {
      assert.equal((await call(cAdmin, 'GET', `/exchange/requests/${req1._id}`)).status, 404);
      assert.equal((await call(cAdmin, 'POST', `/exchange/requests/${req1._id}/approve`, {})).status, 404);
      assert.equal((await call(aAdmin, 'POST', `/exchange/requests/${req1._id}/approve`, {})).status, 403); // requester cannot approve
      assert.equal((await call(bPharm, 'POST', `/exchange/requests/${req1._id}/approve`, {})).status, 403); // staff cannot give final approval
      assert.equal((await call(bBlood, 'GET', `/exchange/requests/${req1._id}`)).status, 403); // blood staff cannot see medicine requests
      assert.equal((await call(bAdmin, 'GET', '/exchange/requests?box=incoming')).body.data.total, 2 - 1); // only the medicine one so far
      assert.equal((await call(cAdmin, 'GET', '/exchange/requests?box=incoming')).body.data.total, 0);
    });

    await t.test('approval reserves but never deducts; reject/cancel never touch stock', async () => {
      assert.equal((await call(bPharm, 'POST', `/exchange/requests/${req1._id}/review`, {})).body.data.status, 'UNDER_REVIEW');
      const ap = await call(bAdmin, 'POST', `/exchange/requests/${req1._id}/approve`, { approvedQuantity: 3 });
      assert.equal(ap.status, 200); assert.equal(ap.body.data.status, 'PARTIALLY_APPROVED'); assert.equal(ap.body.data.approvedQuantity, 3);
      let s = await stock(); assert.equal(s.quantity, 10); assert.equal(s.reservedQuantity, 3); // reserved, NOT deducted
      assert.equal((await call(bAdmin, 'POST', `/exchange/requests/${req1._id}/approve`, {})).status, 409); // cannot approve twice
      assert.equal((await call(bAdmin, 'POST', `/exchange/requests/${req1._id}/reject`, { reason: 'late' })).status, 409);
      // the pharmacy cannot sell reserved stock: only 7 are free
      const { deductBatch } = await import('../utils/inventory.js');
      assert.equal(await U(() => deductBatch(good._id, 8)), null);
      assert.ok(await U(() => deductBatch(good._id, 7)));
      // give it back for the following scenarios
      await U(() => M.Batch.updateOne({ _id: good._id }, { $inc: { quantity: 7 } }));
      // requester cancels -> reservation released, quantity untouched
      assert.equal((await call(aPharm, 'POST', `/exchange/requests/${req1._id}/cancel`, { reason: 'No longer needed' })).body.data.status, 'CANCELLED');
      s = await stock(); assert.equal(s.quantity, 10); assert.equal(s.reservedQuantity, 0);
      assert.equal((await call(aPharm, 'POST', `/exchange/requests/${req1._id}/cancel`, { reason: 'again' })).status, 409);
    });

    await t.test('concurrency: two hospitals race for the same stock, total approved never exceeds what exists', async () => {
      const mk = async (user, n) => (await call(user, 'POST', '/exchange/requests', { listingId: listing._id, requestedQuantity: n, reason: 'Urgent need', contactName: 'Dr X', contactPhone: '9999999999' })).body.data;
      const rA = await mk(aAdmin, 6); const rC = await mk(cAdmin, 6);
      assert.ok(rA && rC);
      const [x, y] = await Promise.all([call(bAdmin, 'POST', `/exchange/requests/${rA._id}/approve`, {}), call(bAdmin, 'POST', `/exchange/requests/${rC._id}/approve`, {})]);
      assert.deepEqual([x.status, y.status].sort(), [200, 409]); // exactly one wins
      const s = await stock(); assert.equal(s.reservedQuantity, 6); assert.ok(s.reservedQuantity <= s.quantity);
      const lst = await U(() => M.Listing.findById(listing._id).lean()); assert.equal(lst.committedQuantity, 6);
      // a partial approval of the loser fits the remaining 4
      const loser = x.status === 409 ? rA : rC;
      assert.equal((await call(bAdmin, 'POST', `/exchange/requests/${loser._id}/approve`, { approvedQuantity: 4 })).status, 200);
      assert.equal((await stock()).reservedQuantity, 10);
      // clean up: cancel both
      for (const r of [rA, rC]) await call(bAdmin, 'POST', `/exchange/requests/${r._id}/cancel`, { reason: 'test cleanup' });
      assert.equal((await stock()).reservedQuantity, 0);
    });

    await t.test('full medicine transfer: stock moves exactly once, at completion', async () => {
      const r = (await call(aPharm, 'POST', '/exchange/requests', { listingId: listing._id, requestedQuantity: 5, reason: 'Critical shortage', contactName: 'Dr A', contactPhone: '9999999999' })).body.data;
      assert.equal((await call(bAdmin, 'POST', `/exchange/requests/${r._id}/approve`, {})).status, 200);
      assert.equal((await call(bPharm, 'POST', `/exchange/requests/${r._id}/dispatch`, { handoverTo: 'Courier' })).status, 409); // must be ready first
      assert.equal((await call(bPharm, 'POST', `/exchange/requests/${r._id}/ready`, {})).body.data.status, 'READY_FOR_TRANSFER');
      assert.equal((await call(aPharm, 'POST', `/exchange/requests/${r._id}/receive`, { conditionOk: true })).status, 409); // not dispatched
      assert.equal((await call(bPharm, 'POST', `/exchange/requests/${r._id}/dispatch`, { handoverTo: 'Courier' })).body.data.status, 'IN_TRANSIT');
      assert.equal((await stock()).quantity, 10); // dispatch does not deduct
      assert.equal((await call(bPharm, 'POST', `/exchange/requests/${r._id}/complete`, {})).status, 409); // receipt not confirmed
      assert.equal((await call(aPharm, 'POST', `/exchange/requests/${r._id}/receive`, {})).status, 400); // must confirm checks
      assert.equal((await call(aPharm, 'POST', `/exchange/requests/${r._id}/receive`, { conditionOk: true })).status, 200);
      assert.equal((await call(bPharm, 'POST', `/exchange/requests/${r._id}/cancel`, { reason: 'x' })).status, 403);
      assert.equal((await call(bAdmin, 'POST', `/exchange/requests/${r._id}/cancel`, { reason: 'x' })).status, 409); // receipt confirmed
      // duplicate completion: parallel double click
      const [c1, c2] = await Promise.all([call(bPharm, 'POST', `/exchange/requests/${r._id}/complete`, {}), call(bPharm, 'POST', `/exchange/requests/${r._id}/complete`, {})]);
      assert.deepEqual([c1.status, c2.status].sort(), [200, 409]);
      assert.equal((await call(bPharm, 'POST', `/exchange/requests/${r._id}/complete`, {})).status, 409);
      const s = await stock(); assert.equal(s.quantity, 5); assert.equal(s.reservedQuantity, 0); // deducted ONCE
      const outs = await U(() => M.StockMovement.countDocuments({ hospital: HB._id, type: 'transfer_out', quantity: 5 })); assert.equal(outs, 1);
      const got = await U(() => M.Batch.aggregate([{ $match: { hospital: HA_._id, batchNumber: 'GOOD1' } }, { $group: { _id: null, q: { $sum: '$quantity' }, price: { $max: '$purchasePrice' } } }]));
      assert.equal(got[0].q, 5); assert.equal(got[0].price, 0); // requester got 5, and the owner's purchase price was not shared
      const lst = await U(() => M.Listing.findById(listing._id).lean()); assert.equal(lst.transferredQuantity, 5); assert.equal(lst.committedQuantity, 0);
      assert.equal((await call(aPharm, 'GET', `/exchange/requests/${r._id}`)).body.data.status, 'COMPLETED');
    });

    await t.test('blood: bag numbers must be verified; stock arrives quarantined; bags never issued twice', async () => {
      const mk = async () => (await call(aBlood, 'POST', '/exchange/requests', { listingId: blood._id, requestedQuantity: 2, reason: 'Massive transfusion protocol', contactName: 'BB A', contactPhone: '9999999999', compatibilityAcknowledged: true })).body.data;
      const r = await mk(); assert.equal(r.status, 'PENDING');
      assert.equal((await call(bAdmin, 'POST', `/exchange/requests/${r._id}/approve`, {})).status, 200);
      const units = await U(() => M.BloodUnit.find({ hospital: HB._id, status: 'reserved' }).lean()); assert.equal(units.length, 2);
      assert.ok(!units.some((u) => u.unitNumber.includes('PENDING') || u.unitNumber.includes('QUAR') || u.unitNumber.includes('EXP'))); // ineligible bags never reserved
      assert.equal((await call(bAdmin, 'POST', `/exchange/requests/${r._id}/ready`, {})).status, 403); // Hospital Admin cannot issue blood
      assert.equal((await call(bBlood, 'POST', `/exchange/requests/${r._id}/ready`, { screeningVerified: true, labelsVerified: true, confirmUnitNumbers: 'BU1' })).status, 400); // wrong / missing bag
      assert.equal((await call(bBlood, 'POST', `/exchange/requests/${r._id}/ready`, { confirmUnitNumbers: 'BU1, BU2' })).status, 400); // checks not attested
      assert.equal((await call(bBlood, 'POST', `/exchange/requests/${r._id}/ready`, { screeningVerified: true, labelsVerified: true, confirmUnitNumbers: 'bu1, bu2' })).status, 200);
      assert.equal((await call(bBlood, 'POST', `/exchange/requests/${r._id}/dispatch`, { handoverTo: 'Cold-chain courier' })).status, 400); // cold chain unconfirmed
      assert.equal((await call(bBlood, 'POST', `/exchange/requests/${r._id}/dispatch`, { handoverTo: 'Cold-chain courier', coldChainConfirmed: true })).status, 200);
      assert.equal((await call(aBlood, 'POST', `/exchange/requests/${r._id}/receive`, { conditionOk: true, labelsVerified: true, coldChainOk: true, confirmUnitNumbers: 'BU1' })).status, 400);
      assert.equal((await call(aBlood, 'POST', `/exchange/requests/${r._id}/receive`, { conditionOk: true, labelsVerified: true, coldChainOk: true, confirmUnitNumbers: 'BU1, BU2' })).status, 200);
      assert.equal((await call(bBlood, 'POST', `/exchange/requests/${r._id}/complete`, {})).status, 200);
      assert.equal((await call(bBlood, 'POST', `/exchange/requests/${r._id}/complete`, {})).status, 409);
      const owner = await U(() => M.BloodUnit.find({ hospital: HB._id, unitNumber: { $in: ['BU1', 'BU2'] } }).lean()); assert.ok(owner.every((u) => u.status === 'dispatched'));
      const recv = await U(() => M.BloodUnit.find({ hospital: HA_._id }).lean());
      assert.equal(recv.length, 2); assert.ok(recv.every((u) => u.status === 'quarantined' && u.screening.status === 'pending')); // must be re-verified before any issue
      const l = await call(aAdmin, 'GET', '/exchange/listings'); assert.ok(!JSON.stringify(l.body.data).includes('O-')); // listing exhausted, no longer offered
    });

    await t.test('Super Admin monitors but cannot operate', async () => {
      const sum = await call(sAdmin, 'GET', '/exchange/admin/summary'); assert.equal(sum.status, 200);
      assert.ok(sum.body.data.requests.total >= 3); assert.ok(sum.body.data.listings.total >= 2);
      const list = await call(sAdmin, 'GET', '/exchange/admin/requests'); assert.equal(list.status, 200);
      assert.ok(!JSON.stringify(list.body.data).includes('9999999999')); // no contact details
      for (const p of ['approve', 'reject', 'ready', 'dispatch', 'receive', 'complete', 'cancel', 'review']) assert.equal((await call(sAdmin, 'POST', `/exchange/requests/${req1._id}/${p}`, {})).status, 403);
      assert.equal((await call(aAdmin, 'GET', '/exchange/admin/summary')).status, 403); // hospitals cannot see the platform view
      const audit = await call(sAdmin, 'GET', '/exchange/admin/audit'); assert.ok(audit.body.data.some((a) => a.action === 'exchange.stock.out'));
    });
  });
}
