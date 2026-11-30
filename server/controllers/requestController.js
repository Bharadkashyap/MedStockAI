// Hospital-to-hospital requests for medicine or blood.
//
//   Requester hospital                         Donor hospital
//   -------------------                        --------------------------------------------
//   Pharmacist / Blood Bank creates  ───────►  Pharmacist / Blood Bank *responds* (recommendation)
//                                              Hospital Admin  *approves / rejects* (FINAL approval) or assigns staff
//                                              Blood Bank      reserves units (blood only)
//                                              Pharmacist / Blood Bank *dispatches*   (stock leaves donor)
//   Pharmacist / Blood Bank *receives*  ◄───── (stock enters requester inventory)
//
// Staff can never approve a transfer: only the donor's Hospital Admin can.
import mongoose from 'mongoose';
import TransferRequest from '../models/TransferRequest.js';
import Hospital from '../models/Hospital.js';
import Medicine from '../models/Medicine.js';
import Category from '../models/Category.js';
import Batch from '../models/Batch.js';
import BloodUnit, { BLOOD_COMPONENTS, BLOOD_GROUPS } from '../models/BloodUnit.js';
import SystemSetting from '../models/SystemSetting.js';
import User from '../models/User.js';
import { AppError, asyncHandler, ok } from '../utils/helpers.js';
import { deductBatch, fefoBatches, getSystemSettings, recordMovements, restoreBatch, scanAlerts } from '../utils/inventory.js';
import { ROLES } from '../config/roles.js';
import { audit } from '../utils/audit.js';
import { unscoped } from '../lib/tenant.js';
import { notify } from './notificationController.js';
import { sendBloodAlerts } from '../services/emailService.js';

const typeOfRole = (role) => (role === ROLES.PHARMACIST ? 'medicine' : role === ROLES.BLOOD_BANK ? 'blood' : null); // null = both (Hospital Admin)
const roleOfType = (type) => (type === 'medicine' ? ROLES.PHARMACIST : ROLES.BLOOD_BANK);
const audienceFor = (type) => ['hospital_admin', roleOfType(type)];
const POPULATE = [
  { path: 'fromHospital', select: 'name code city phone' },
  { path: 'toHospital', select: 'name code city phone' },
  { path: 'createdBy', select: 'name role' },
  { path: 'assignedTo', select: 'name role' },
  { path: 'approvedBy', select: 'name' },
];
const sideOf = (req, r) => (String(r.fromHospital._id || r.fromHospital) === String(req.hospitalId) ? 'requester' : String(r.toHospital._id || r.toHospital) === String(req.hospitalId) ? 'donor' : null);
const idOf = (x) => String(x?._id || x);

function track(r, req, status, action, note) {
  r.status = status;
  r.timeline.push({ status, action, by: req.user._id, byName: req.user.name, role: req.user.role, hospital: req.hospitalId, note });
}

// loads the request and checks that this user's hospital + role may touch it
async function load(req, { side, roles, statuses } = {}) {
  const r = await TransferRequest.findById(req.params.id);
  if (!r) throw new AppError('Request not found', 404);
  const mySide = sideOf(req, r);
  if (!mySide) throw new AppError('This request does not involve your hospital', 403);
  const t = typeOfRole(req.user.role);
  if (t && t !== r.type) throw new AppError(`Your role cannot work on ${r.type} requests`, 403);
  if (side && mySide !== side) throw new AppError(side === 'donor' ? 'Only the hospital that was asked can do this' : 'Only the requesting hospital can do this', 403);
  if (roles && !roles.includes(req.user.role)) throw new AppError('Your role is not allowed to do this step', 403);
  if (statuses && !statuses.includes(r.status)) throw new AppError(`This request is ${r.status}, so this step is not possible`, 400);
  return r;
}

const nextRequestNumber = async () => {
  const s = await SystemSetting.findOneAndUpdate({ key: 'system' }, { $inc: { requestSeq: 1 } }, { new: true, upsert: true });
  return `REQ-${String(s.requestSeq).padStart(6, '0')}`;
};

// ---------------------------------------------------------------- create / list / get
export const createRequest = asyncHandler(async (req, res) => {
  const { type, toHospital, urgency = 'routine', requiredBy, note } = req.body;
  if (!['medicine', 'blood'].includes(type)) throw new AppError('Request type must be medicine or blood', 400);
  const mine = typeOfRole(req.user.role);
  if (mine && mine !== type) throw new AppError(`Your role can only create ${mine} requests`, 403);
  if (!['routine', 'urgent', 'emergency'].includes(urgency)) throw new AppError('Invalid urgency', 400);
  if (String(toHospital) === String(req.hospitalId)) throw new AppError('You cannot send a request to your own hospital', 400);
  const donor = await Hospital.findOne({ _id: toHospital, status: 'approved' });
  if (!donor) throw new AppError('Selected hospital is not available', 404);
  if (type === 'blood' && !donor.hasBloodBank) throw new AppError(`${donor.name} does not run a blood bank`, 400);

  const doc = { type, fromHospital: req.hospitalId, toHospital: donor._id, urgency, requiredBy: requiredBy || undefined, note, createdBy: req.user._id, requestNumber: await nextRequestNumber() };
  if (type === 'medicine') {
    const m = req.body.medicine || {};
    const quantity = Number(m.quantity);
    if (!Number.isInteger(quantity) || quantity < 1) throw new AppError('Quantity must be a whole number above 0', 400);
    let snap = { name: m.name, genericName: m.genericName, strength: m.strength, dosageForm: m.dosageForm, unit: m.unit, manufacturer: m.manufacturer };
    if (m.donorMedicine) {
      const dm = await unscoped(() => Medicine.findOne({ _id: m.donorMedicine, hospital: donor._id }).populate('category', 'name').lean());
      if (!dm) throw new AppError('That medicine was not found at the selected hospital', 404);
      snap = { donorMedicine: dm._id, name: dm.name, genericName: dm.genericName, strength: dm.strength, dosageForm: dm.dosageForm, unit: dm.unit, manufacturer: dm.manufacturer, categoryName: dm.category?.name, mrp: dm.mrp, gstPercent: dm.gstPercent };
    }
    if (!snap.name) throw new AppError('Choose the medicine you need', 400);
    doc.medicine = { ...snap, quantity };
  } else {
    const b = req.body.blood || {};
    const units = Number(b.units);
    if (!BLOOD_GROUPS.includes(b.bloodGroup)) throw new AppError('Choose a valid blood group', 400);
    if (!BLOOD_COMPONENTS.includes(b.component)) throw new AppError('Choose a valid blood component', 400);
    if (!Number.isInteger(units) || units < 1 || units > 50) throw new AppError('Units must be a whole number between 1 and 50', 400);
    doc.blood = { bloodGroup: b.bloodGroup, component: b.component, units };
  }
  const r = new TransferRequest(doc);
  track(r, req, 'pending', 'created', note);
  await r.save();
  const what = type === 'medicine' ? `${doc.medicine.quantity} x ${doc.medicine.name}${doc.medicine.strength ? ' ' + doc.medicine.strength : ''}` : `${doc.blood.units} unit(s) ${doc.blood.bloodGroup} ${doc.blood.component}`;
  const sys = await getSystemSettings();
  if (sys.notifyOnNewRequest) notify({ hospital: donor._id, audience: audienceFor(type), type: 'request', severity: urgency === 'routine' ? 'info' : 'critical', title: `New ${urgency} ${type} request ${r.requestNumber}`, message: `${req.user.hospital?.name || 'A hospital'} needs ${what}.`, link: `/requests?open=${r._id}` });
  if (type === 'blood') {
    sendBloodAlerts({
      hospitalId: donor._id,
      hospitalName: donor.name,
      urgentRequest: {
        requestNumber: r.requestNumber,
        requesterHospitalName: req.user.hospital?.name || 'Partner Hospital',
        bloodGroup: doc.blood.bloodGroup,
        component: doc.blood.component,
        quantity: doc.blood.units,
        reason: note,
        contactName: req.user.name,
        contactPhone: req.user.phone,
      },
    }).catch(() => {});
  }
  audit(req, 'request.create', { entity: 'TransferRequest', id: r._id, summary: `${r.requestNumber}: asked ${donor.name} for ${what}`, details: { urgency } });
  ok(res, r, `Request ${r.requestNumber} sent to ${donor.name}`, 201);
});

// GET /api/requests?box=incoming|outgoing&status=&type=
export const listRequests = asyncHandler(async (req, res) => {
  const { box, status, type } = req.query;
  const h = req.hospitalId;
  const filter = box === 'incoming' ? { toHospital: h } : box === 'outgoing' ? { fromHospital: h } : { $or: [{ toHospital: h }, { fromHospital: h }] };
  if (status) filter.status = status;
  const t = typeOfRole(req.user.role) || type;
  if (t) filter.type = t;
  const rows = await TransferRequest.find(filter).populate(POPULATE).sort({ createdAt: -1 }).limit(500).lean();
  const sys = await getSystemSettings();
  ok(res, rows.map((r) => ({ ...r, direction: idOf(r.toHospital) === String(h) ? 'incoming' : 'outgoing', overdue: r.status === 'pending' && Date.now() - new Date(r.createdAt) > sys.pendingRequestAlertHours * 3600 * 1000 })));
});

// GET /api/requests/:id  (+ what the donor currently has, to help the decision)
export const getRequest = asyncHandler(async (req, res) => {
  const r0 = await load(req);
  const r = await TransferRequest.findById(r0._id).populate(POPULATE).populate('reservedUnits', 'unitNumber bloodGroup component expiryDate').lean();
  const direction = idOf(r.toHospital) === String(req.hospitalId) ? 'incoming' : 'outgoing';
  let stock = null;
  if (direction === 'incoming' && ['pending', 'accepted'].includes(r.status)) {
    if (r.type === 'medicine' && r.medicine.donorMedicine) {
      const rows = await Batch.aggregate([{ $match: { medicine: r.medicine.donorMedicine, quantity: { $gt: 0 }, expiryDate: { $gt: new Date() } } }, { $group: { _id: null, sellable: { $sum: '$quantity' }, nextExpiry: { $min: '$expiryDate' } } }]);
      stock = { sellable: rows[0]?.sellable || 0, nextExpiry: rows[0]?.nextExpiry };
    } else if (r.type === 'blood') {
      stock = { sellable: await BloodUnit.countDocuments({ bloodGroup: r.blood.bloodGroup, component: r.blood.component, status: 'available', 'screening.status': 'passed', expiryDate: { $gt: new Date() } }) };
    }
  }
  ok(res, { ...r, direction, stock });
});

// ---------------------------------------------------------------- donor side
// Staff recommendation. It does NOT approve anything.
export const respond = asyncHandler(async (req, res) => {
  const r = await load(req, { side: 'donor', roles: [ROLES.PHARMACIST, ROLES.BLOOD_BANK], statuses: ['pending'] });
  const { decision, offeredQuantity, note } = req.body;
  if (!['can_fulfill', 'partial', 'cannot'].includes(decision)) throw new AppError('Choose can fulfil, partial or cannot', 400);
  r.staffResponse = { decision, offeredQuantity: decision === 'cannot' ? 0 : Number(offeredQuantity) || undefined, note, by: req.user._id, at: new Date() };
  track(r, req, 'pending', 'staff_response', `${decision}${r.staffResponse.offeredQuantity ? ` (${r.staffResponse.offeredQuantity})` : ''}${note ? ': ' + note : ''}`);
  await r.save();
  notify({ hospital: req.hospitalId, audience: ['hospital_admin'], type: 'approval', severity: 'info', title: `Staff response on ${r.requestNumber}`, message: `${req.user.name}: ${decision.replace('_', ' ')}. Your approval is needed.`, link: `/requests?open=${r._id}` });
  audit(req, 'request.respond', { entity: 'TransferRequest', id: r._id, summary: `${r.requestNumber}: staff response ${decision}` });
  ok(res, r, 'Response sent to the Hospital Admin');
});

export const assign = asyncHandler(async (req, res) => {
  const r = await load(req, { side: 'donor', roles: [ROLES.HOSPITAL_ADMIN], statuses: ['pending', 'accepted'] });
  const staff = await User.findOne({ _id: req.body.userId, hospital: req.hospitalId, role: roleOfType(r.type), isActive: true });
  if (!staff) throw new AppError(`Choose an active ${roleOfType(r.type).replace(/_/g, ' ')} of your hospital`, 400);
  r.assignedTo = staff._id;
  track(r, req, r.status, 'assigned', `Assigned to ${staff.name}`);
  await r.save();
  notify({ hospital: req.hospitalId, user: staff._id, type: 'request', severity: 'info', title: `Request ${r.requestNumber} assigned to you`, message: 'Please review it and send your response.', link: `/requests?open=${r._id}` });
  audit(req, 'request.assign', { entity: 'TransferRequest', id: r._id, summary: `${r.requestNumber} assigned to ${staff.name}` });
  ok(res, r, `Assigned to ${staff.name}`);
});

// FINAL approval of the transfer
export const approve = asyncHandler(async (req, res) => {
  const r = await load(req, { side: 'donor', roles: [ROLES.HOSPITAL_ADMIN], statuses: ['pending'] });
  const asked = r.type === 'medicine' ? r.medicine.quantity : r.blood.units;
  const qty = req.body.approvedQuantity === undefined || req.body.approvedQuantity === '' ? asked : Number(req.body.approvedQuantity);
  if (!Number.isInteger(qty) || qty < 1 || qty > asked) throw new AppError(`Approved quantity must be a whole number between 1 and ${asked}`, 400);
  // the donor must really have it
  if (r.type === 'medicine') {
    if (!r.medicine.donorMedicine) throw new AppError('This request is not linked to a medicine in your stock. Ask the requester to pick it from the network search.', 400);
    const rows = await Batch.aggregate([{ $match: { medicine: r.medicine.donorMedicine, quantity: { $gt: 0 }, expiryDate: { $gt: new Date() } } }, { $group: { _id: null, n: { $sum: '$quantity' } } }]);
    if ((rows[0]?.n || 0) < qty) throw new AppError(`Only ${rows[0]?.n || 0} sellable unit(s) in stock, cannot approve ${qty}`, 400);
  } else {
    const n = await BloodUnit.countDocuments({ bloodGroup: r.blood.bloodGroup, component: r.blood.component, status: 'available', 'screening.status': 'passed', expiryDate: { $gt: new Date() } });
    if (n < qty) throw new AppError(`Only ${n} suitable unit(s) available, cannot approve ${qty}`, 400);
  }
  r.approvedQuantity = qty;
  r.approvedBy = req.user._id;
  r.approvedAt = new Date();
  track(r, req, 'accepted', 'approved', req.body.note);
  await r.save();
  notify({ hospital: r.fromHospital, audience: audienceFor(r.type), type: 'request', severity: 'info', title: `${r.requestNumber} approved`, message: `${req.user.hospital?.name || 'The hospital'} approved ${qty}. Dispatch will follow.`, link: `/requests?open=${r._id}` });
  notify({ hospital: req.hospitalId, audience: [roleOfType(r.type)], type: 'request', severity: 'info', title: `${r.requestNumber} approved: prepare dispatch`, message: r.type === 'blood' ? 'Reserve the units, then dispatch.' : 'Dispatch the approved quantity (FEFO).', link: `/requests?open=${r._id}` });
  audit(req, 'request.approve', { entity: 'TransferRequest', id: r._id, summary: `${r.requestNumber} approved (${qty} of ${asked})` });
  ok(res, r, `${r.requestNumber} approved`);
});

export const reject = asyncHandler(async (req, res) => {
  const r = await load(req, { side: 'donor', roles: [ROLES.HOSPITAL_ADMIN], statuses: ['pending', 'accepted'] });
  if (!req.body.reason?.trim()) throw new AppError('Please give a reason for rejecting', 400);
  await releaseReservations(r);
  r.rejectionReason = req.body.reason.trim();
  track(r, req, 'rejected', 'rejected', r.rejectionReason);
  await r.save();
  notify({ hospital: r.fromHospital, audience: audienceFor(r.type), type: 'request', severity: 'warning', title: `${r.requestNumber} rejected`, message: r.rejectionReason, link: `/requests?open=${r._id}` });
  audit(req, 'request.reject', { entity: 'TransferRequest', id: r._id, summary: `${r.requestNumber} rejected: ${r.rejectionReason}` });
  ok(res, r, `${r.requestNumber} rejected`);
});

async function releaseReservations(r) {
  if (r.type === 'blood' && r.reservedUnits?.length) {
    await unscoped(() => BloodUnit.updateMany({ _id: { $in: r.reservedUnits }, status: 'reserved' }, { status: 'available', $unset: { reservedFor: 1 } }));
    r.reservedUnits = [];
  }
}

// Blood only: pick the physical units for an approved request (earliest expiry first)
export const reserve = asyncHandler(async (req, res) => {
  const r = await load(req, { side: 'donor', roles: [ROLES.BLOOD_BANK], statuses: ['accepted'] });
  if (r.type !== 'blood') throw new AppError('Only blood requests need unit reservation', 400);
  if (r.reservedUnits.length) throw new AppError('Units are already reserved for this request', 400);
  const need = r.approvedQuantity;
  const base = { bloodGroup: r.blood.bloodGroup, component: r.blood.component, status: 'available', 'screening.status': 'passed', expiryDate: { $gt: new Date() } };
  let candidates;
  if (Array.isArray(req.body.unitIds) && req.body.unitIds.length) {
    if (req.body.unitIds.length !== need) throw new AppError(`Select exactly ${need} unit(s)`, 400);
    candidates = await BloodUnit.find({ ...base, _id: { $in: req.body.unitIds } });
  } else {
    candidates = await BloodUnit.find(base).sort({ expiryDate: 1 }).limit(need);
  }
  if (candidates.length < need) throw new AppError(`Only ${candidates.length} suitable unit(s) found, ${need} needed`, 400);
  const got = [];
  for (const u of candidates) {
    const done = await BloodUnit.findOneAndUpdate({ _id: u._id, status: 'available' }, { status: 'reserved', reservedFor: r._id }, { new: true });
    if (!done) { await BloodUnit.updateMany({ _id: { $in: got } }, { status: 'available', $unset: { reservedFor: 1 } }); throw new AppError('A unit was just taken by someone else. Please try again.', 409); }
    got.push(done._id);
  }
  r.reservedUnits = got;
  track(r, req, 'accepted', 'reserved', `${got.length} unit(s) reserved`);
  await r.save();
  audit(req, 'request.reserve', { entity: 'TransferRequest', id: r._id, summary: `${r.requestNumber}: ${got.length} blood unit(s) reserved` });
  ok(res, r, `${got.length} unit(s) reserved`);
});

// Stock physically leaves the donor
export const dispatch = asyncHandler(async (req, res) => {
  const r = await load(req, { side: 'donor', roles: [ROLES.PHARMACIST, ROLES.BLOOD_BANK], statuses: ['accepted'] });
  const locked = await TransferRequest.findOneAndUpdate({ _id: r._id, status: 'accepted' }, { status: 'processing' });
  if (!locked) throw new AppError('This request is already being processed', 409);
  const lines = [];
  const units = [];
  const done = [];
  try {
    if (r.type === 'medicine') {
      const medId = r.medicine.donorMedicine;
      const med = await Medicine.findById(medId);
      if (!med) throw new AppError('Medicine not found in your stock', 404);
      let remaining = r.approvedQuantity;
      for (const b of await fefoBatches(medId)) {
        if (remaining <= 0) break;
        const take = Math.min(b.quantity, remaining);
        const updated = await deductBatch(b._id, take);
        if (!updated) continue; // changed meanwhile, try the next batch
        done.push({ batch: b, take, balanceAfter: updated.quantity });
        lines.push({ batchNumber: b.batchNumber, expiryDate: b.expiryDate, manufactureDate: b.manufactureDate, quantity: take, purchasePrice: b.purchasePrice, mrp: b.mrp || med.mrp });
        remaining -= take;
      }
      if (remaining > 0) throw new AppError(`Only ${r.approvedQuantity - remaining} sellable unit(s) could be taken from stock`, 400);
      await recordMovements(done.map((d) => ({ medicine: medId, batch: d.batch._id, batchNumber: d.batch.batchNumber, type: 'transfer_out', direction: 'out', quantity: d.take, balanceAfter: d.balanceAfter, reference: { model: 'TransferRequest', id: r._id, number: r.requestNumber }, note: `Transfer to ${idOf(r.fromHospital)}`, performedBy: req.user._id })));
    } else {
      if (r.reservedUnits.length !== r.approvedQuantity) throw new AppError('Reserve the blood units before dispatching', 400);
      const found = await BloodUnit.find({ _id: { $in: r.reservedUnits }, status: 'reserved', reservedFor: r._id });
      if (found.length !== r.approvedQuantity) throw new AppError('Some reserved units are no longer available. Cancel the reservation and reserve again.', 400);
      for (const u of found) {
        if (u.screening.status !== 'passed' || u.expiryDate <= new Date()) throw new AppError(`Unit ${u.unitNumber} is not suitable for release (screening / expiry)`, 400);
      }
      await BloodUnit.updateMany({ _id: { $in: r.reservedUnits } }, { status: 'dispatched' });
      for (const u of found) units.push({ unitNumber: u.unitNumber, bloodGroup: u.bloodGroup, component: u.component, volumeMl: u.volumeMl, collectionDate: u.collectionDate, expiryDate: u.expiryDate, donorRef: u.donorRef });
    }
    r.dispatch = { by: req.user._id, at: new Date(), note: req.body.note, lines, units };
    track(r, req, 'dispatched', 'dispatched', req.body.note);
    await r.save();
  } catch (err) {
    for (const d of done) await restoreBatch(d.batch._id, d.take);
    await TransferRequest.updateOne({ _id: r._id }, { status: 'accepted' });
    throw err;
  }
  notify({ hospital: r.fromHospital, audience: audienceFor(r.type), type: 'request', severity: 'info', title: `${r.requestNumber} dispatched`, message: 'The items are on the way. Receive them in the app when they arrive.', link: `/requests?open=${r._id}` });
  audit(req, 'request.dispatch', { entity: 'TransferRequest', id: r._id, summary: `${r.requestNumber} dispatched (${r.type === 'medicine' ? lines.reduce((s, l) => s + l.quantity, 0) + ' units' : units.length + ' blood unit(s)'})` });
  scanAlerts();
  ok(res, r, `${r.requestNumber} dispatched`);
});

// ---------------------------------------------------------------- requester side
export const receive = asyncHandler(async (req, res) => {
  const r = await load(req, { side: 'requester', roles: [ROLES.PHARMACIST, ROLES.BLOOD_BANK], statuses: ['dispatched'] });
  const locked = await TransferRequest.findOneAndUpdate({ _id: r._id, status: 'dispatched' }, { status: 'processing' });
  if (!locked) throw new AppError('This request is already being received', 409);
  const donor = await Hospital.findById(r.toHospital).select('name');
  try {
    if (r.type === 'medicine') {
      const m = r.medicine;
      let med = await Medicine.findOne({ name: m.name, strength: m.strength ?? null, manufacturer: m.manufacturer ?? null });
      if (!med) {
        const catName = m.categoryName || 'Transferred stock';
        let cat = await Category.findOne({ name: catName });
        if (!cat) cat = await Category.create({ name: catName, description: 'Created from a hospital transfer' });
        med = await Medicine.create({ name: m.name, genericName: m.genericName, category: cat._id, manufacturer: m.manufacturer, dosageForm: m.dosageForm || 'Tablet', strength: m.strength, unit: m.unit || 'strip', mrp: m.mrp || 0, gstPercent: m.gstPercent ?? 12 });
      }
      const moves = [];
      for (const l of r.dispatch.lines) {
        let batch = await Batch.findOne({ medicine: med._id, batchNumber: l.batchNumber.toUpperCase() });
        if (batch && batch.expiryDate.toISOString().slice(0, 10) !== new Date(l.expiryDate).toISOString().slice(0, 10)) batch = null; // same number, different expiry: keep separate
        if (batch) batch = await Batch.findByIdAndUpdate(batch._id, { $inc: { quantity: l.quantity, initialQuantity: l.quantity } }, { new: true });
        else {
          const clash = await Batch.exists({ medicine: med._id, batchNumber: l.batchNumber.toUpperCase() });
          batch = await Batch.create({ medicine: med._id, batchNumber: clash ? `${l.batchNumber}-${r.requestNumber.slice(-4)}` : l.batchNumber, expiryDate: l.expiryDate, manufactureDate: l.manufactureDate, purchasePrice: l.purchasePrice || 0, mrp: l.mrp || med.mrp, quantity: l.quantity, initialQuantity: l.quantity });
        }
        moves.push({ medicine: med._id, batch: batch._id, batchNumber: batch.batchNumber, type: 'transfer_in', direction: 'in', quantity: l.quantity, balanceAfter: batch.quantity, reference: { model: 'TransferRequest', id: r._id, number: r.requestNumber }, note: `Received from ${donor?.name}`, performedBy: req.user._id });
      }
      await recordMovements(moves);
    } else {
      for (const u of r.dispatch.units) {
        const clash = await BloodUnit.exists({ unitNumber: u.unitNumber.toUpperCase() });
        // Received units are held in quarantine until the receiving blood bank verifies (scans + screens) them.
        await BloodUnit.create({
          unitNumber: clash ? `${u.unitNumber}-${r.requestNumber.slice(-4)}` : u.unitNumber, bloodGroup: u.bloodGroup, component: u.component, volumeMl: u.volumeMl, collectionDate: u.collectionDate, expiryDate: u.expiryDate, donorRef: u.donorRef,
          screening: { status: 'pending', notes: `Received from ${donor?.name} (${r.requestNumber}). Verify on receipt.` }, status: 'quarantined', source: { hospital: r.toHospital, hospitalName: donor?.name, request: r._id }, createdBy: req.user._id,
        });
      }
    }
    r.received = { by: req.user._id, at: new Date(), note: req.body.note };
    track(r, req, 'received', 'received', req.body.note);
    await r.save();
  } catch (err) {
    await TransferRequest.updateOne({ _id: r._id }, { status: 'dispatched' });
    throw err;
  }
  notify({ hospital: r.toHospital, audience: audienceFor(r.type), type: 'request', severity: 'info', title: `${r.requestNumber} received`, message: 'The receiving hospital confirmed delivery.', link: `/requests?open=${r._id}` });
  audit(req, 'request.receive', { entity: 'TransferRequest', id: r._id, summary: `${r.requestNumber} received${r.type === 'blood' ? ' (units held in quarantine until verified)' : ''}` });
  scanAlerts();
  ok(res, r, r.type === 'blood' ? `${r.requestNumber} received. Verify the units (scan and record screening) before they become available.` : `${r.requestNumber} received and added to stock`);
});

export const cancel = asyncHandler(async (req, res) => {
  const r = await load(req, { side: 'requester', statuses: ['pending', 'accepted'] });
  if (req.user.role !== ROLES.HOSPITAL_ADMIN && String(r.createdBy) !== String(req.user._id)) throw new AppError('Only the creator or the Hospital Admin can cancel this request', 403);
  await releaseReservations(r);
  track(r, req, 'cancelled', 'cancelled', req.body.reason);
  await r.save();
  notify({ hospital: r.toHospital, audience: audienceFor(r.type), type: 'request', severity: 'info', title: `${r.requestNumber} cancelled by requester`, message: req.body.reason || '', link: `/requests?open=${r._id}` });
  audit(req, 'request.cancel', { entity: 'TransferRequest', id: r._id, summary: `${r.requestNumber} cancelled` });
  ok(res, r, `${r.requestNumber} cancelled`);
});
