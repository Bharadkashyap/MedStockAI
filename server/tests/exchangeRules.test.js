// Pure-logic tests for the Emergency Resource Exchange (no database needed): npm run test:unit
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  REQUEST_STATUS, TRANSITIONS, canTransition, assertTransition, checkAction, allowedActions, allocateFefo, sameUnitSet, approvalOutcome,
  deriveListingStatus, availableQuantity, offerRemaining, canUseKind, canOperateKind, toPublicListing, minShelfDays,
} from '../utils/exchangeRules.js';

const HA = 'hospital_admin', PH = 'pharmacist', BB = 'blood_bank_staff';

test('all nine required statuses exist', () => {
  assert.deepEqual(Object.keys(REQUEST_STATUS).sort(), ['APPROVED', 'CANCELLED', 'COMPLETED', 'IN_TRANSIT', 'PARTIALLY_APPROVED', 'PENDING', 'READY_FOR_TRANSFER', 'REJECTED', 'UNDER_REVIEW']);
});

test('terminal statuses have no way out', () => {
  for (const s of ['REJECTED', 'COMPLETED', 'CANCELLED']) assert.deepEqual(TRANSITIONS[s], []);
  assert.equal(canTransition('REJECTED', 'READY_FOR_TRANSFER'), false); // rejected can never proceed to transfer
  assert.equal(canTransition('COMPLETED', 'COMPLETED'), false); // cannot complete twice
  assert.throws(() => assertTransition('COMPLETED', 'COMPLETED'), (e) => e.statusCode === 409);
});

test('valid forward path', () => {
  const path = ['PENDING', 'UNDER_REVIEW', 'APPROVED', 'READY_FOR_TRANSFER', 'IN_TRANSIT', 'COMPLETED'];
  for (let i = 0; i < path.length - 1; i++) assert.ok(canTransition(path[i], path[i + 1]), `${path[i]} -> ${path[i + 1]}`);
  assert.equal(canTransition('PENDING', 'IN_TRANSIT'), false);
  assert.equal(canTransition('APPROVED', 'IN_TRANSIT'), false); // must be marked ready first
});

test('role access: approval is Hospital Admin only', () => {
  const ctx = (role, extra = {}) => ({ side: 'owner', role, kind: 'medicine', status: 'PENDING', ...extra });
  assert.ok(checkAction('approve', ctx(HA)).ok);
  assert.equal(checkAction('approve', ctx(PH)).code, 403);
  assert.equal(checkAction('reject', ctx(PH)).code, 403);
  assert.ok(checkAction('review', ctx(PH)).ok);
});

test('only the owning side can approve; only the requesting side can receive', () => {
  assert.equal(checkAction('approve', { side: 'requester', role: HA, kind: 'medicine', status: 'PENDING' }).code, 403);
  assert.equal(checkAction('receive', { side: 'owner', role: PH, kind: 'medicine', status: 'IN_TRANSIT', transferStatus: 'IN_TRANSIT' }).code, 403);
  assert.ok(checkAction('receive', { side: 'requester', role: PH, kind: 'medicine', status: 'IN_TRANSIT', transferStatus: 'IN_TRANSIT' }).ok);
});

test('a decided request cannot be approved or rejected again', () => {
  for (const status of ['APPROVED', 'REJECTED', 'COMPLETED', 'CANCELLED']) {
    assert.equal(checkAction('approve', { side: 'owner', role: HA, kind: 'medicine', status }).code, 409);
    assert.equal(checkAction('reject', { side: 'owner', role: HA, kind: 'medicine', status }).code, 409);
  }
});

test('completion needs confirmed receipt and cannot repeat', () => {
  const base = { side: 'owner', role: PH, kind: 'medicine', status: 'IN_TRANSIT' };
  assert.equal(checkAction('complete', { ...base, transferStatus: 'IN_TRANSIT' }).code, 409); // not received yet
  assert.ok(checkAction('complete', { ...base, transferStatus: 'RECEIVED' }).ok);
  assert.equal(checkAction('complete', { ...base, status: 'COMPLETED', transferStatus: 'COMPLETED' }).code, 409);
});

test('blood is issued only by the blood bank (a Hospital Admin cannot bypass it)', () => {
  assert.equal(canOperateKind(HA, 'blood'), false);
  assert.equal(canOperateKind(BB, 'blood'), true);
  assert.equal(canOperateKind(PH, 'blood'), false);
  assert.equal(checkAction('ready', { side: 'owner', role: HA, kind: 'blood', status: 'APPROVED' }).code, 403);
  assert.ok(checkAction('ready', { side: 'owner', role: BB, kind: 'blood', status: 'APPROVED' }).ok);
});

test('role / resource kind: pharmacist = medicine, blood bank = blood, admin = both', () => {
  assert.ok(canUseKind(PH, 'medicine')); assert.ok(!canUseKind(PH, 'blood'));
  assert.ok(canUseKind(BB, 'blood')); assert.ok(!canUseKind(BB, 'medicine'));
  assert.ok(canUseKind(HA, 'medicine') && canUseKind(HA, 'blood'));
  assert.ok(!canUseKind('super_admin', 'medicine'));
});

test('cancellation windows', () => {
  const rq = (status, transferStatus) => ({ side: 'requester', role: HA, kind: 'medicine', status, transferStatus });
  const ow = (status, transferStatus) => ({ side: 'owner', role: HA, kind: 'medicine', status, transferStatus });
  assert.ok(checkAction('cancel', rq('PENDING')).ok);
  assert.ok(checkAction('cancel', rq('READY_FOR_TRANSFER', 'READY')).ok);
  assert.equal(checkAction('cancel', rq('IN_TRANSIT', 'IN_TRANSIT')).code, 409); // goods are moving
  assert.equal(checkAction('cancel', rq('COMPLETED', 'COMPLETED')).code, 409);
  assert.ok(checkAction('cancel', ow('IN_TRANSIT', 'IN_TRANSIT')).ok);
  assert.equal(checkAction('cancel', ow('IN_TRANSIT', 'RECEIVED')).code, 409); // receipt confirmed
  assert.equal(checkAction('cancel', ow('PENDING')).code, 409); // owner rejects instead
  // only the creator or the admin of the requesting hospital
  assert.equal(checkAction('cancel', { side: 'requester', role: PH, kind: 'medicine', status: 'PENDING', isCreator: false }).code, 403);
  assert.ok(checkAction('cancel', { side: 'requester', role: PH, kind: 'medicine', status: 'PENDING', isCreator: true }).ok);
});

test('allowedActions lists only what is permitted', () => {
  assert.deepEqual(allowedActions({ side: 'owner', role: HA, kind: 'medicine', status: 'PENDING' }), ['review', 'approve', 'reject']);
  assert.deepEqual(allowedActions({ side: 'owner', role: PH, kind: 'medicine', status: 'APPROVED' }), ['ready']);
});

test('FEFO allocation takes earliest expiry first and reports shortfall', () => {
  const b = [
    { _id: 'late', free: 50, expiryDate: '2027-12-01' },
    { _id: 'early', free: 10, expiryDate: '2027-01-01' },
    { _id: 'empty', free: 0, expiryDate: '2026-12-01' },
  ];
  const r = allocateFefo(b, 25);
  assert.deepEqual(r.lines.map((l) => [l.batch._id, l.take]), [['early', 10], ['late', 15]]);
  assert.equal(r.shortfall, 0);
  assert.equal(allocateFefo(b, 100).shortfall, 40); // never over-allocates
});

test('blood bag number verification must match exactly', () => {
  assert.ok(sameUnitSet('bu-1, BU-2', ['BU-1', 'BU-2']));
  assert.ok(sameUnitSet(['bu-2', 'BU-1'], ['BU-1', 'BU-2']));
  assert.ok(!sameUnitSet('BU-1', ['BU-1', 'BU-2'])); // missing a bag
  assert.ok(!sameUnitSet('BU-1, BU-2, BU-3', ['BU-1', 'BU-2'])); // extra bag
  assert.ok(!sameUnitSet('', ['BU-1']));
  assert.ok(!sameUnitSet(undefined, ['BU-1']));
});

test('approved quantity: whole number 1..requested; partial detected', () => {
  assert.deepEqual(approvalOutcome(10, undefined), { qty: 10, status: 'APPROVED' });
  assert.deepEqual(approvalOutcome(10, 4), { qty: 4, status: 'PARTIALLY_APPROVED' });
  for (const bad of [0, -1, 11, 2.5, 'abc']) assert.throws(() => approvalOutcome(10, bad), (e) => e.statusCode === 400);
});

test('listing availability never goes negative and statuses follow stock', () => {
  const l = { offeredQuantity: 10, committedQuantity: 4, transferredQuantity: 2 };
  assert.equal(offerRemaining(l), 4);
  assert.equal(availableQuantity(l, 100), 4); // limited by what is still on offer
  assert.equal(availableQuantity(l, 3), 3); // limited by real stock
  assert.equal(availableQuantity({ offeredQuantity: 1, committedQuantity: 5, transferredQuantity: 0 }, 9), 0);
  assert.equal(deriveListingStatus('ACTIVE', { remaining: 0, free: 5 }), 'EXHAUSTED');
  assert.equal(deriveListingStatus('ACTIVE', { remaining: 3, free: 0 }), 'UNAVAILABLE');
  assert.equal(deriveListingStatus('UNAVAILABLE', { remaining: 3, free: 2 }), 'ACTIVE');
  assert.equal(deriveListingStatus('PAUSED', { remaining: 3, free: 2 }), 'PAUSED'); // manual states are sticky
  assert.equal(deriveListingStatus('WITHDRAWN', { remaining: 3, free: 2 }), 'WITHDRAWN');
});

test('near-expiry sharing allows shorter shelf life than other types', () => {
  assert.ok(minShelfDays('NEAR_EXPIRY_SHARING') < minShelfDays('RARE_MEDICINE'));
});

test('public listing exposes a whitelist only: no prices, supplier, batches or internal ids', () => {
  const dirty = {
    _id: 'L1', kind: 'medicine', resourceType: 'RARE_MEDICINE', urgency: 'urgent', status: 'ACTIVE', hospital: 'H1', resourceKey: 'med:1',
    offeredQuantity: 50, committedQuantity: 5, transferredQuantity: 0, createdBy: 'U1', transferInstructions: 'Gate 3',
    medicine: { medicineId: 'M1', name: 'Rare Drug', strength: '10mg', dosageForm: 'Injection', unit: 'vial', manufacturer: 'Acme', categoryName: 'Oncology', mrp: 999, purchasePrice: 500, supplier: 'S1', batchNumber: 'B7' },
    purchasePrice: 500, supplier: 'S1', notes: 'Cold chain', createdAt: new Date(), updatedAt: new Date(),
  };
  const pub = toPublicListing(dirty, { hospital: { _id: 'H1', name: 'City Hospital', code: 'CH', city: 'Rajkot', email: 'x@y', phone: '1', registrationNumber: 'R1' }, live: { available: 7, nearestExpiry: new Date(), batches: 2 } });
  const json = JSON.stringify(pub);
  for (const secret of ['mrp', 'purchasePrice', 'supplier', 'batchNumber', 'medicineId', 'resourceKey', 'committedQuantity', 'offeredQuantity', 'createdBy', 'Gate 3', 'x@y', 'R1']) assert.ok(!json.includes(secret), `leaked ${secret}`);
  assert.equal(pub.availableQuantity, 7);
  assert.equal(pub.hospital.name, 'City Hospital');
});

test('public blood listing carries group, component and release status but no bag numbers or donor codes', () => {
  const l = { _id: 'L2', kind: 'blood', resourceType: 'BLOOD_AVAILABILITY', urgency: 'emergency', status: 'ACTIVE', blood: { bloodGroup: 'O-', component: 'Packed Red Cells' }, hospital: 'H1', unitNumber: 'BU-1', donorRef: 'D9' };
  const pub = toPublicListing(l, { hospital: { _id: 'H1', name: 'A' }, live: { available: 3, nearestExpiry: null, earliestCollection: new Date() } });
  assert.equal(pub.blood.bloodGroup, 'O-');
  assert.ok(pub.releaseStatus);
  assert.ok(!JSON.stringify(pub).includes('BU-1') && !JSON.stringify(pub).includes('D9'));
});
