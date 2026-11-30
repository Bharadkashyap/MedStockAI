// Emergency Resource Exchange: requests and transfers.
//
//   Hospital A (requester)                         Hospital B (owner of the listing)
//   ----------------------                         -------------------------------------------------------------
//   create  ───────────────────────────────────►   review (optional)  -> UNDER_REVIEW
//                                                  approve / partially approve (Hospital Admin) -> stock is RESERVED, not deducted
//                                                  reject (Hospital Admin, reason)
//                                                  ready    -> READY_FOR_TRANSFER   (blood: issue checks, bag numbers re-entered)
//                                                  dispatch -> IN_TRANSIT
//   receive (confirms what arrived) ◄──────────────
//                                                  complete -> COMPLETED: THE ONLY STEP THAT MOVES STOCK (once, atomically)
//   cancel (until dispatch)                        cancel (Hospital Admin, until receipt confirmed) -> reservation released
//
// Who may do which step, in which status, is defined once in utils/exchangeRules.js (checkAction) and reused by the UI via `actions`.
// Every cross-hospital query below is explicit about hospital ids; nothing is taken from the request body except the listing and the form fields.
import mongoose from 'mongoose';
import Hospital from '../models/Hospital.js';
import ResourceListing from '../models/ResourceListing.js';
import ResourceRequest from '../models/ResourceRequest.js';
import ResourceReservation from '../models/ResourceReservation.js';
import ResourceTransfer from '../models/ResourceTransfer.js';
import Batch from '../models/Batch.js';
import BloodUnit from '../models/BloodUnit.js';
import Counter from '../models/Counter.js';
import { AppError, asyncHandler, escapeRegex, ok } from '../utils/helpers.js';
import { audit } from '../utils/audit.js';
import { runWithHospital, unscoped } from '../lib/tenant.js';
import { scanAlerts } from '../utils/inventory.js';
import { notify } from './notificationController.js';
import { sendExchangeEmail } from '../services/emailService.js';
import { opt, runAtomic, sess } from '../utils/atomic.js';
import { KINDS, OPEN_STATUSES, REQUEST_STATUS, RESERVED_STATUSES, URGENCIES, allowedActions, approvalOutcome, canUseKind, checkAction, sameUnitSet } from '../utils/exchangeRules.js';
import { applyTransferStock, audienceFor, listingChanged, listingLabel, liveStockFor, releaseReservation, reserveForRequest } from '../utils/exchangeStock.js';
import { kindsFor, pageOf, visibleListings } from './exchangeListingController.js';

const idOf = (x) => String(x?._id || x);
const oid = (x) => new mongoose.Types.ObjectId(String(x?._id || x));
const pick = (o, keys) => Object.fromEntries(keys.filter((k) => o?.[k] !== undefined && o[k] !== null && o[k] !== '').map((k) => [k, o[k]]));
const text = (v, label, { min = 0, max = 1000, required = false } = {}) => {
  const s = v === undefined || v === null ? '' : String(v).trim();
  if (required && !s) throw new AppError(`${label} is required`, 400);
  if (s && s.length < min) throw new AppError(`${label} must be at least ${min} characters`, 400);
  if (s.length > max) throw new AppError(`${label} can be at most ${max} characters`, 400);
  return s || undefined;
};
const sideOf = (r, me) => (idOf(r.ownerHospital) === String(me) ? 'owner' : idOf(r.requesterHospital) === String(me) ? 'requester' : null);
const entry = (req, status, action, note) => ({ status, action, by: req.user._id, byName: req.user.name, role: req.user.role, hospital: req.hospitalId, note, at: new Date() });
const what = (r) => (r.kind === 'medicine' ? `${r.medicine?.name}${r.medicine?.strength ? ' ' + r.medicine.strength : ''}` : `${r.blood?.bloodGroup} ${r.blood?.component}`);
const unitWord = (r, n) => (r.kind === 'blood' ? `unit${n === 1 ? '' : 's'}` : r.medicine?.unit ? `${r.medicine.unit}${n === 1 ? '' : 's'}` : 'unit(s)');

const nextRequestNumber = async () => {
  const c = await unscoped(() => Counter.findOneAndUpdate({ key: 'exchange-request' }, { $inc: { seq: 1 } }, { new: true, upsert: true }));
  return `XRQ-${String(c.seq).padStart(6, '0')}`;
};

// ------------------------------------------------------------------------------------------------ loading + permission guard
async function loadFor(req) {
  const me = req.hospitalId;
  if (!me) throw new AppError('Only hospital users can work with exchange requests', 403);
  if (!mongoose.isValidObjectId(req.params.id)) throw new AppError('Request not found', 404);
  // a request that does not involve the caller's hospital is reported as "not found", so its existence is not revealed
  const r = await ResourceRequest.findOne({ _id: req.params.id, $or: [{ ownerHospital: me }, { requesterHospital: me }] });
  if (!r) throw new AppError('Request not found', 404);
  if (!canUseKind(req.user.role, r.kind)) throw new AppError(`Your role cannot work on ${r.kind} requests`, 403);
  const transfer = await ResourceTransfer.findOne({ request: r._id }).lean();
  return { r, transfer, side: sideOf(r, me) };
}

// Loads the request and verifies this user may perform `action` right now. Throws 403 (not allowed) or 409 (wrong status).
async function guard(req, action) {
  const loaded = await loadFor(req);
  const { r, transfer, side } = loaded;
  const verdict = checkAction(action, { side, role: req.user.role, kind: r.kind, status: r.status, transferStatus: transfer?.status, isCreator: idOf(r.requestedBy) === String(req.user._id) });
  if (!verdict.ok) throw new AppError(verdict.message, verdict.code);
  return loaded;
}

// ------------------------------------------------------------------------------------------------ views
const hospitalCard = (h, full) => h && pick(h, full ? ['_id', 'name', 'code', 'city', 'state', 'phone', 'email', 'type', 'registrationNumber'] : ['_id', 'name', 'code', 'city']);
const HOSP_FIELDS = 'name code city state phone email type registrationNumber';

function baseView(r, { side, transferStatus, hospitals, me, role, userId, detail }) {
  const owner = hospitals.get(idOf(r.ownerHospital));
  const requester = hospitals.get(idOf(r.requesterHospital));
  return {
    _id: r._id, requestNumber: r.requestNumber, kind: r.kind, resourceType: r.resourceType, urgency: r.urgency, status: r.status, isOpen: r.isOpen, side,
    medicine: r.medicine, blood: r.blood, requestedQuantity: r.requestedQuantity, approvedQuantity: r.approvedQuantity,
    reason: r.reason, contact: r.contact, requiredBy: r.requiredBy, requestedByName: r.requestedByName, compatibilityAcknowledged: r.compatibilityAcknowledged,
    // the OTHER hospital gets the verified details (owner reviewing a requester sees full details); the caller's own side stays basic
    ownerHospital: pick(owner, detail && side === 'requester' ? ['_id', 'name', 'code', 'city', 'phone'] : ['_id', 'name', 'code', 'city']),
    requesterHospital: hospitalCard(requester, !!detail && side === 'owner'),
    decision: r.decision ? { byName: r.decision.byName, at: r.decision.at, note: r.decision.note, rejectionReason: r.decision.rejectionReason } : undefined,
    cancellation: r.cancellation ? { byName: r.cancellation.byName, at: r.cancellation.at, side: r.cancellation.side, reason: r.cancellation.reason } : undefined,
    readyAt: r.readyAt, dispatchedAt: r.dispatchedAt, completedAt: r.completedAt, createdAt: r.createdAt, updatedAt: r.updatedAt,
    transferStatus,
    actions: allowedActions({ side, role, kind: r.kind, status: r.status, transferStatus, isCreator: idOf(r.requestedBy) === String(userId) }),
  };
}

async function hospitalMap(requests, full) {
  const ids = [...new Set(requests.flatMap((r) => [idOf(r.ownerHospital), idOf(r.requesterHospital)]))];
  const rows = await Hospital.find({ _id: { $in: ids } }).select(HOSP_FIELDS).lean();
  return new Map(rows.map((h) => [String(h._id), h]));
}

async function detailView(req, id) {
  const me = req.hospitalId;
  const r = await ResourceRequest.findOne({ _id: id, $or: [{ ownerHospital: me }, { requesterHospital: me }] });
  const transfer = await ResourceTransfer.findOne({ request: r._id }).lean();
  const side = sideOf(r, me);
  const hospitals = await hospitalMap([r]);
  const view = baseView(r, { side, transferStatus: transfer?.status, hospitals, me, role: req.user.role, userId: req.user._id, detail: true });
  const names = (h) => hospitals.get(idOf(h))?.name;
  view.timeline = (r.timeline || []).map((t) => ({ status: t.status, action: t.action, byName: t.byName, role: t.role, hospitalName: names(t.hospital), note: t.note, at: t.at }));
  if (transfer) {
    view.transfer = {
      status: transfer.status,
      ready: transfer.ready?.at ? { at: transfer.ready.at, byName: transfer.ready.byName, note: transfer.ready.note } : undefined,
      dispatch: transfer.dispatch?.at ? { at: transfer.dispatch.at, byName: transfer.dispatch.byName, handoverTo: transfer.dispatch.handoverTo, note: transfer.dispatch.note, coldChainConfirmed: transfer.dispatch.coldChainConfirmed } : undefined,
      receipt: transfer.receipt?.at ? { at: transfer.receipt.at, byName: transfer.receipt.byName, note: transfer.receipt.note } : undefined,
      completion: transfer.completion?.at ? { at: transfer.completion.at, byName: transfer.completion.byName, note: transfer.completion.note } : undefined,
    };
  }
  // The exact stock lines: always for the owner; for the requester only once the owner has prepared the transfer (they must check them on arrival).
  const showLines = side === 'owner' ? ['APPROVED', 'PARTIALLY_APPROVED', 'READY_FOR_TRANSFER', 'IN_TRANSIT', 'COMPLETED'].includes(r.status) : ['READY_FOR_TRANSFER', 'IN_TRANSIT', 'COMPLETED'].includes(r.status);
  if (showLines) {
    const lines = await unscoped(() => ResourceReservation.find({ hospital: r.ownerHospital, request: r._id, status: { $in: ['ACTIVE', 'CONSUMED'] } }).sort({ expiryDate: 1 }).lean());
    view.lines = lines.map((l) => (l.kind === 'medicine'
      ? { batchNumber: l.batchNumber, expiryDate: l.expiryDate, quantity: l.quantity }
      : { unitNumber: l.unitNumber, bloodGroup: l.bloodGroup, component: l.component, collectionDate: l.collectionDate, expiryDate: l.expiryDate, quantity: 1 }));
  }
  const listing = await unscoped(() => ResourceListing.findOne({ _id: r.listing, hospital: r.ownerHospital }).lean());
  if (listing) {
    // pickup / transfer instructions are shared with the requester only once the request is approved
    if (side === 'owner' || ['APPROVED', 'PARTIALLY_APPROVED', 'READY_FOR_TRANSFER', 'IN_TRANSIT', 'COMPLETED'].includes(r.status)) view.transferInstructions = listing.transferInstructions;
    // "check actual available stock before deciding" (owner, undecided requests only)
    if (side === 'owner' && ['PENDING', 'UNDER_REVIEW'].includes(r.status)) {
      const live = (await liveStockFor([listing])).get(String(listing._id));
      view.stockCheck = { eligibleStock: live.free, onOffer: live.remaining, listingStatus: listing.status, maxApprovable: Math.min(live.available, r.requestedQuantity) };
    }
  }
  return view;
}
const respond = async (req, res, id, message, status = 200) => ok(res, await detailView(req, id), message, status);

// ------------------------------------------------------------------------------------------------ create
export const create = asyncHandler(async (req, res) => {
  const me = req.hospitalId;
  if (!me) throw new AppError('Only hospital users can send requests', 403);
  const b = req.body;
  if (!mongoose.isValidObjectId(b.listingId)) throw new AppError('Choose a listing', 400);
  const qty = Number(b.requestedQuantity);
  if (!Number.isInteger(qty) || qty < 1) throw new AppError('Quantity must be a whole number above 0', 400);
  const urgency = b.urgency || 'routine';
  if (!URGENCIES.includes(urgency)) throw new AppError('Invalid urgency', 400);
  const reason = text(b.reason, 'Reason', { min: 5, max: 1000, required: true });
  const contactName = text(b.contactName, 'Contact name', { min: 2, max: 100, required: true });
  const contactPhone = text(b.contactPhone, 'Contact phone', { min: 5, max: 30, required: true });
  const contactNotes = text(b.contactNotes, 'Coordination notes', { max: 500 });
  if (b.requiredBy && Number.isNaN(new Date(b.requiredBy).getTime())) throw new AppError('Needed-by date is not valid', 400);
  const idempotencyKey = b.idempotencyKey ? String(b.idempotencyKey).slice(0, 100) : undefined;

  if (idempotencyKey) { // duplicate-submit protection: the same key returns the request that was already saved
    const dup = await ResourceRequest.findOne({ requesterHospital: me, idempotencyKey });
    if (dup) return res.status(200).json({ success: true, duplicate: true, message: 'This request was already sent', data: await detailView(req, dup._id) });
  }

  const listing = await unscoped(() => ResourceListing.findById(b.listingId));
  if (!listing || !listing.isOpen) throw new AppError('Listing not found', 404);
  if (idOf(listing.hospital) === String(me)) throw new AppError('You cannot request a resource from your own hospital', 400);
  if (!canUseKind(req.user.role, listing.kind)) throw new AppError(`Your role cannot request ${listing.kind} resources`, 403);
  if (listing.kind === 'blood' && b.compatibilityAcknowledged !== true) throw new AppError('Please confirm that your blood bank will perform compatibility testing. Blood group alone does not establish compatibility.', 400);
  const owner = await Hospital.findOne({ _id: listing.hospital, status: 'approved' }).select('name').lean();
  if (!owner) throw new AppError('Listing not found', 404);
  if (listing.status !== 'ACTIVE') throw new AppError(`This resource is currently ${listing.status.toLowerCase()} and cannot be requested`, 409);
  const live = (await liveStockFor([listing])).get(String(listing._id));
  if (live.available < 1) throw new AppError('This resource is no longer available', 409);
  if (qty > live.available) throw new AppError(`Only ${live.available} ${unitWord(listing, live.available)} available. Request that quantity or less.`, 409);

  const doc = new ResourceRequest({
    requestNumber: await nextRequestNumber(), kind: listing.kind, resourceType: listing.resourceType, listing: listing._id, ownerHospital: listing.hospital, requesterHospital: me,
    medicine: listing.kind === 'medicine' ? pick(listing.medicine, ['name', 'genericName', 'strength', 'dosageForm', 'unit', 'manufacturer', 'categoryName']) : undefined,
    blood: listing.kind === 'blood' ? { bloodGroup: listing.blood.bloodGroup, component: listing.blood.component } : undefined,
    requestedQuantity: qty, urgency, reason, requiredBy: b.requiredBy || undefined, contact: { name: contactName, phone: contactPhone, notes: contactNotes },
    compatibilityAcknowledged: listing.kind === 'blood' ? true : undefined, idempotencyKey, requestedBy: req.user._id, requestedByName: req.user.name,
    timeline: [entry(req, 'PENDING', 'created', reason)],
  });
  try { await doc.save(); } catch (e) {
    if (e.code === 11000) {
      if (e.keyPattern?.idempotencyKey) { const dup = await ResourceRequest.findOne({ requesterHospital: me, idempotencyKey }); if (dup) return res.status(200).json({ success: true, duplicate: true, message: 'This request was already sent', data: await detailView(req, dup._id) }); }
      throw new AppError('Your hospital already has an open request for this listing. Open it from My Requests, or cancel it first.', 409);
    }
    throw e;
  }
  await notify({
    hospital: listing.hospital, audience: audienceFor(listing.kind), type: 'exchange', severity: urgency === 'routine' ? 'info' : 'critical',
    title: `New ${urgency} resource request ${doc.requestNumber}`, message: `${req.user.hospital?.name || 'A hospital'} asks for ${qty} ${unitWord(listing, qty)} of ${what(doc)}.`, link: `/exchange?tab=incoming&open=${doc._id}`,
  });
  sendExchangeEmail({
    type: 'new_request',
    request: doc,
    targetHospitalId: listing.hospital,
    hospitalName: owner.name,
    otherHospitalName: req.user.hospital?.name || 'Partner Hospital',
    actionUser: req.user.name,
    notes: reason,
  }).catch(() => {});
  audit(req, 'exchange.request.create', { entity: 'ResourceRequest', id: doc._id, hospital: me, summary: `${doc.requestNumber}: requested ${qty} x ${what(doc)} from ${owner.name}`, details: { urgency, listing: String(listing._id) } });
  await respond(req, res, doc._id, `Request ${doc.requestNumber} sent to ${owner.name}`, 201);
});

// ------------------------------------------------------------------------------------------------ list / detail
// GET /api/exchange/requests?box=incoming|outgoing&status=&state=open|closed&kind=&search=&page=&limit=
export const list = asyncHandler(async (req, res) => {
  const me = req.hospitalId;
  if (!me) throw new AppError('Only hospital users can list exchange requests', 403);
  const box = req.query.box === 'outgoing' ? 'outgoing' : 'incoming';
  const kinds = kindsFor(req.user.role);
  const filter = { kind: { $in: kinds } };
  filter[box === 'outgoing' ? 'requesterHospital' : 'ownerHospital'] = me;
  if (req.query.status) { if (!REQUEST_STATUS[req.query.status]) throw new AppError('Invalid status', 400); filter.status = req.query.status; }
  if (req.query.state === 'open') filter.isOpen = true;
  if (req.query.state === 'closed') filter.isOpen = false;
  if (req.query.kind) { if (!KINDS.includes(req.query.kind)) throw new AppError('Invalid kind', 400); filter.kind = kinds.includes(req.query.kind) ? req.query.kind : '__none__'; }
  if (req.query.search && String(req.query.search).trim()) {
    const rx = new RegExp(escapeRegex(String(req.query.search).trim()), 'i');
    filter.$or = [{ requestNumber: rx }, { 'medicine.name': rx }, { 'blood.bloodGroup': rx }, { 'blood.component': rx }];
  }
  const { page, limit } = pageOf(req, 10);
  const [total, rows] = await Promise.all([
    ResourceRequest.countDocuments(filter),
    ResourceRequest.find(filter).sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit),
  ]);
  const hospitals = await hospitalMap(rows);
  const transfers = await ResourceTransfer.find({ request: { $in: rows.map((r) => r._id) } }).select('request status').lean();
  const tMap = new Map(transfers.map((t) => [String(t.request), t.status]));
  const items = rows.map((r) => baseView(r, { side: sideOf(r, me), transferStatus: tMap.get(String(r._id)), hospitals, me, role: req.user.role, userId: req.user._id, detail: false }));
  ok(res, { items, total, page, pages: Math.max(1, Math.ceil(total / limit)), limit });
});

export const get = asyncHandler(async (req, res) => {
  const { r } = await loadFor(req);
  ok(res, await detailView(req, r._id));
});

// ------------------------------------------------------------------------------------------------ owner: review / approve / reject
export const review = asyncHandler(async (req, res) => {
  const { r } = await guard(req, 'review');
  const upd = await ResourceRequest.findOneAndUpdate(
    { _id: r._id, ownerHospital: req.hospitalId, status: 'PENDING' },
    { status: 'UNDER_REVIEW', review: { by: req.user._id, byName: req.user.name, at: new Date() }, $push: { timeline: entry(req, 'UNDER_REVIEW', 'review_started', text(req.body.note, 'Note', { max: 500 })) } }, { new: true }
  );
  if (!upd) throw new AppError('This request is no longer pending', 409);
  audit(req, 'exchange.request.review', { entity: 'ResourceRequest', id: r._id, hospital: req.hospitalId, summary: `${r.requestNumber} taken under review` });
  await respond(req, res, r._id, `${r.requestNumber} is now under review`);
});

export const approve = asyncHandler(async (req, res) => {
  const { r } = await guard(req, 'approve');
  let outcome;
  try { outcome = approvalOutcome(r.requestedQuantity, req.body.approvedQuantity); } catch (e) { throw new AppError(e.message, e.statusCode || 400); }
  const listing = await unscoped(() => ResourceListing.findOne({ _id: r.listing, hospital: r.ownerHospital }));
  if (!listing || !listing.isOpen) throw new AppError('The listing for this request is no longer available', 409);
  const note = text(req.body.note, 'Note', { max: 500 });
  const action = outcome.status === 'APPROVED' ? 'approved' : 'partially_approved';
  const e = entry(req, outcome.status, action, note || `${outcome.qty} of ${r.requestedQuantity} approved`);
  const previous = r.status;
  let lines;

  // ONE unit of work: the decision and the reservation succeed together or not at all. Stock quantity is NOT changed here.
  await unscoped(() => runAtomic(async (tx) => {
    const upd = await ResourceRequest.findOneAndUpdate(
      { _id: r._id, ownerHospital: r.ownerHospital, status: { $in: ['PENDING', 'UNDER_REVIEW'] } },
      { status: outcome.status, approvedQuantity: outcome.qty, decision: { by: req.user._id, byName: req.user.name, at: e.at, note }, $push: { timeline: e } }, opt(tx, { new: true })
    );
    if (!upd) throw new AppError('This request was already decided', 409);
    tx.undo(() => ResourceRequest.updateOne({ _id: r._id }, { status: previous, approvedQuantity: 0, $unset: { decision: 1 }, $pull: { timeline: { action, at: e.at } } }));
    lines = await reserveForRequest(tx, { request: upd, listing, qty: outcome.qty });
  }));

  const unit = unitWord(r, outcome.qty);
  await notify({
    hospital: r.requesterHospital, audience: audienceFor(r.kind), type: 'exchange', severity: 'info',
    title: `${r.requestNumber} ${outcome.status === 'APPROVED' ? 'approved' : 'partially approved'}`,
    message: outcome.status === 'APPROVED' ? `${outcome.qty} ${unit} of ${what(r)} approved. The owner hospital will prepare the transfer.` : `${outcome.qty} of ${r.requestedQuantity} ${unit} of ${what(r)} approved (partial).`,
    link: `/exchange?tab=outgoing&open=${r._id}`,
  });
  await notify({ hospital: r.ownerHospital, audience: [r.kind === 'medicine' ? 'pharmacist' : 'blood_bank_staff'], type: 'exchange', severity: 'info', title: `${r.requestNumber} approved: prepare the transfer`, message: r.kind === 'blood' ? 'Run the issue checks on the reserved bags, then mark the request ready for transfer.' : 'Pack the reserved batches, then mark the request ready for transfer.', link: `/exchange?tab=incoming&open=${r._id}` });
  sendExchangeEmail({
    type: outcome.status === 'APPROVED' ? 'approved' : 'partially_approved',
    request: r,
    targetHospitalId: r.requesterHospital,
    hospitalName: req.user.hospital?.name || 'Owner Hospital',
    otherHospitalName: 'Requester Hospital',
    actionUser: req.user.name,
    notes: note,
    details: `${outcome.qty} ${unit} approved for transfer`,
  }).catch(() => {});
  audit(req, 'exchange.request.approve', { entity: 'ResourceRequest', id: r._id, hospital: req.hospitalId, summary: `${r.requestNumber} ${outcome.status === 'APPROVED' ? 'approved' : 'partially approved'} (${outcome.qty} of ${r.requestedQuantity})`, details: { note } });
  audit(req, 'exchange.stock.reserve', { entity: 'ResourceRequest', id: r._id, hospital: req.hospitalId, summary: `${r.requestNumber}: reserved ${outcome.qty} ${unit} (no stock deducted yet)`, details: { lines: lines.map((l) => (l.kind === 'medicine' ? { batch: l.batchNumber, qty: l.quantity } : { unit: l.unitNumber })) } });
  listingChanged(listing._id, listing.hospital, `${outcome.qty} reserved for ${r.requestNumber}`);
  await respond(req, res, r._id, outcome.status === 'APPROVED' ? `${r.requestNumber} approved and ${outcome.qty} reserved` : `${r.requestNumber} partially approved: ${outcome.qty} of ${r.requestedQuantity} reserved`);
});

export const reject = asyncHandler(async (req, res) => {
  const { r } = await guard(req, 'reject');
  const reason = text(req.body.reason, 'Reason for rejecting', { min: 3, max: 500, required: true });
  // nothing is reserved before approval, so a rejection can never touch stock
  const upd = await ResourceRequest.findOneAndUpdate(
    { _id: r._id, ownerHospital: r.ownerHospital, status: { $in: ['PENDING', 'UNDER_REVIEW'] } },
    { status: 'REJECTED', isOpen: false, decision: { by: req.user._id, byName: req.user.name, at: new Date(), rejectionReason: reason }, $push: { timeline: entry(req, 'REJECTED', 'rejected', reason) } }, { new: true }
  );
  if (!upd) throw new AppError('This request was already decided', 409);
  await notify({ hospital: r.requesterHospital, audience: audienceFor(r.kind), type: 'exchange', severity: 'warning', title: `${r.requestNumber} rejected`, message: reason, link: `/exchange?tab=outgoing&open=${r._id}` });
  sendExchangeEmail({
    type: 'rejected',
    request: r,
    targetHospitalId: r.requesterHospital,
    hospitalName: req.user.hospital?.name || 'Owner Hospital',
    otherHospitalName: 'Requester Hospital',
    actionUser: req.user.name,
    notes: reason,
  }).catch(() => {});
  audit(req, 'exchange.request.reject', { entity: 'ResourceRequest', id: r._id, hospital: req.hospitalId, summary: `${r.requestNumber} rejected: ${reason}` });
  await respond(req, res, r._id, `${r.requestNumber} rejected`);
});

// ------------------------------------------------------------------------------------------------ owner: ready / dispatch
export const ready = asyncHandler(async (req, res) => {
  const { r } = await guard(req, 'ready');
  const b = req.body;
  if (r.kind === 'blood') {
    // authorised issue: the blood bank confirms screening and labels and re-enters the bag numbers (traceability)
    if (b.screeningVerified !== true || b.labelsVerified !== true) throw new AppError('Confirm that screening status and bag labels were verified before issue', 400);
  }
  const note = text(b.note, 'Note', { max: 500 });
  const now = new Date();
  const previous = r.status;
  const e = entry(req, 'READY_FOR_TRANSFER', 'ready_for_transfer', note);

  await unscoped(() => runAtomic(async (tx) => {
    const upd = await ResourceRequest.findOneAndUpdate({ _id: r._id, ownerHospital: r.ownerHospital, status: { $in: ['APPROVED', 'PARTIALLY_APPROVED'] } }, { status: 'READY_FOR_TRANSFER', readyAt: now, $push: { timeline: e } }, opt(tx, { new: true }));
    if (!upd) throw new AppError('This request changed. Reload and try again.', 409);
    tx.undo(() => ResourceRequest.updateOne({ _id: r._id }, { status: previous, $unset: { readyAt: 1 }, $pull: { timeline: { action: 'ready_for_transfer', at: e.at } } }));

    // the reservation must still be intact and eligible before anything is released for transfer
    const lines = await ResourceReservation.find({ hospital: r.ownerHospital, request: r._id, status: 'ACTIVE' }).session(sess(tx)).lean();
    if (!lines.length || lines.reduce((s, l) => s + l.quantity, 0) !== upd.approvedQuantity) throw new AppError('The reservation for this request is missing or incomplete. Cancel the request and approve it again.', 409);
    if (r.kind === 'medicine') {
      for (const l of lines) {
        const batch = await Batch.findOne({ _id: l.batch, hospital: r.ownerHospital }).session(sess(tx)).lean();
        if (!batch || batch.quantity < l.quantity || (batch.reservedQuantity || 0) < l.quantity || new Date(batch.expiryDate) <= now) throw new AppError(`Batch ${l.batchNumber} can no longer be released (stock changed or expired). Cancel this request and re-approve.`, 409);
      }
    } else {
      if (!sameUnitSet(b.confirmUnitNumbers, lines.map((l) => l.unitNumber))) throw new AppError('The bag numbers you entered do not match the reserved units. Check each bag label and enter every reserved bag number.', 400);
      const ok2 = await BloodUnit.countDocuments({ _id: { $in: lines.map((l) => l.bloodUnit) }, hospital: r.ownerHospital, status: 'reserved', reservedFor: r._id, 'screening.status': 'passed', expiryDate: { $gt: now } }).session(sess(tx));
      if (ok2 !== lines.length) throw new AppError('A reserved bag is no longer screened, released and in date. Cancel this request and review the unit.', 409);
    }
    const [t] = await ResourceTransfer.create([{
      request: r._id, requestNumber: r.requestNumber, kind: r.kind, ownerHospital: r.ownerHospital, requesterHospital: r.requesterHospital, status: 'READY',
      ready: { by: req.user._id, byName: req.user.name, at: now, note, issueChecks: r.kind === 'blood' ? { screeningVerified: true, labelsVerified: true } : undefined },
    }], opt(tx));
    tx.undo(() => ResourceTransfer.deleteOne({ _id: t._id }));
    await ResourceRequest.updateOne({ _id: r._id }, { transfer: t._id }, opt(tx));
  }));

  await notify({ hospital: r.requesterHospital, audience: audienceFor(r.kind), type: 'exchange', severity: 'info', title: `${r.requestNumber} is ready for transfer`, message: 'The owner hospital has prepared the items. Dispatch details will follow.', link: `/exchange?tab=outgoing&open=${r._id}` });
  sendExchangeEmail({
    type: 'ready_for_transfer',
    request: r,
    targetHospitalId: r.requesterHospital,
    hospitalName: req.user.hospital?.name || 'Owner Hospital',
    otherHospitalName: 'Requester Hospital',
    actionUser: req.user.name,
    notes: note,
  }).catch(() => {});
  audit(req, 'exchange.transfer.ready', { entity: 'ResourceRequest', id: r._id, hospital: req.hospitalId, summary: `${r.requestNumber} marked ready for transfer${r.kind === 'blood' ? ' (issue checks done, bag numbers verified)' : ''}` });
  await respond(req, res, r._id, `${r.requestNumber} is ready for transfer`);
});

export const dispatch = asyncHandler(async (req, res) => {
  const { r, transfer } = await guard(req, 'dispatch');
  const b = req.body;
  const handoverTo = text(b.handoverTo, 'Courier / handover person', { min: 2, max: 150, required: true });
  const note = text(b.note, 'Note', { max: 500 });
  if (r.kind === 'blood' && b.coldChainConfirmed !== true) throw new AppError('Confirm that the cold chain / transport conditions were maintained for the blood units', 400);
  const now = new Date();
  const e = entry(req, 'IN_TRANSIT', 'dispatched', `Handed to ${handoverTo}${note ? ': ' + note : ''}`);

  await unscoped(() => runAtomic(async (tx) => {
    const upd = await ResourceRequest.findOneAndUpdate({ _id: r._id, ownerHospital: r.ownerHospital, status: 'READY_FOR_TRANSFER' }, { status: 'IN_TRANSIT', dispatchedAt: now, $push: { timeline: e } }, opt(tx, { new: true }));
    if (!upd) throw new AppError('This request is not ready for dispatch (it may already be dispatched)', 409);
    tx.undo(() => ResourceRequest.updateOne({ _id: r._id }, { status: 'READY_FOR_TRANSFER', $unset: { dispatchedAt: 1 }, $pull: { timeline: { action: 'dispatched', at: e.at } } }));
    const t = await ResourceTransfer.findOneAndUpdate({ _id: transfer._id, status: 'READY' }, { status: 'IN_TRANSIT', dispatch: { by: req.user._id, byName: req.user.name, at: now, handoverTo, note, coldChainConfirmed: r.kind === 'blood' ? true : undefined } }, opt(tx, { new: true }));
    if (!t) throw new AppError('This transfer was already dispatched', 409);
    tx.undo(() => ResourceTransfer.updateOne({ _id: transfer._id }, { status: 'READY', $unset: { dispatch: 1 } }));
    const held = await ResourceReservation.countDocuments({ hospital: r.ownerHospital, request: r._id, status: 'ACTIVE' }).session(sess(tx));
    if (!held) throw new AppError('The reservation for this request is no longer active', 409);
  }));

  await notify({ hospital: r.requesterHospital, audience: audienceFor(r.kind), type: 'exchange', severity: 'info', title: `${r.requestNumber} dispatched`, message: `Handed to ${handoverTo}. Confirm receipt in the app when it arrives and you have checked it.`, link: `/exchange?tab=outgoing&open=${r._id}` });
  sendExchangeEmail({
    type: 'dispatched',
    request: r,
    targetHospitalId: r.requesterHospital,
    hospitalName: req.user.hospital?.name || 'Owner Hospital',
    otherHospitalName: 'Requester Hospital',
    actionUser: req.user.name,
    notes: `Handed to ${handoverTo}${note ? ': ' + note : ''}`,
    details: r.kind === 'blood' ? 'Cold chain transport verified' : '',
  }).catch(() => {});
  audit(req, 'exchange.transfer.dispatch', { entity: 'ResourceRequest', id: r._id, hospital: req.hospitalId, summary: `${r.requestNumber} dispatched to ${handoverTo} (no stock deducted until completion)` });
  await respond(req, res, r._id, `${r.requestNumber} dispatched`);
});

// ------------------------------------------------------------------------------------------------ requester: receive
// Receipt is a CONFIRMATION by the requesting hospital. It does not move stock; the owner's completion step does, once.
export const receive = asyncHandler(async (req, res) => {
  const { r, transfer } = await guard(req, 'receive');
  const b = req.body;
  if (b.conditionOk !== true) throw new AppError('Confirm that you checked the received quantities, batch / bag details and expiry against the dispatch details', 400);
  const note = text(b.note, 'Note', { max: 500 });
  if (r.kind === 'blood') {
    if (b.labelsVerified !== true || b.coldChainOk !== true) throw new AppError('Confirm that the bag labels were verified and the cold chain was maintained', 400);
    const lines = await unscoped(() => ResourceReservation.find({ hospital: r.ownerHospital, request: r._id, status: 'ACTIVE' }).lean());
    if (!sameUnitSet(b.confirmUnitNumbers, lines.map((l) => l.unitNumber))) throw new AppError('The bag numbers you entered do not match the dispatched units. Check each bag label and enter every bag number.', 400);
  }
  const now = new Date();
  const e = entry(req, 'IN_TRANSIT', 'received', note || 'Receipt confirmed');
  await runAtomic(async (tx) => {
    const t = await ResourceTransfer.findOneAndUpdate({ _id: transfer._id, requesterHospital: req.hospitalId, status: 'IN_TRANSIT' }, { status: 'RECEIVED', receipt: { by: req.user._id, byName: req.user.name, at: now, note, conditionOk: true, labelsVerified: r.kind === 'blood' ? true : undefined, coldChainOk: r.kind === 'blood' ? true : undefined } }, opt(tx, { new: true }));
    if (!t) throw new AppError('Receipt was already confirmed for this transfer', 409);
    tx.undo(() => ResourceTransfer.updateOne({ _id: transfer._id }, { status: 'IN_TRANSIT', $unset: { receipt: 1 } }));
    const upd = await ResourceRequest.findOneAndUpdate({ _id: r._id, status: 'IN_TRANSIT' }, { $push: { timeline: e } }, opt(tx, { new: true }));
    if (!upd) throw new AppError('This request is no longer in transit', 409);
  });
  await notify({ hospital: r.ownerHospital, audience: audienceFor(r.kind), type: 'exchange', severity: 'info', title: `${r.requestNumber}: receipt confirmed`, message: 'The receiving hospital confirmed delivery. Complete the transfer to update stock.', link: `/exchange?tab=incoming&open=${r._id}` });
  sendExchangeEmail({
    type: 'received',
    request: r,
    targetHospitalId: r.ownerHospital,
    hospitalName: req.user.hospital?.name || 'Requester Hospital',
    otherHospitalName: 'Owner Hospital',
    actionUser: req.user.name,
    notes: note,
  }).catch(() => {});
  audit(req, 'exchange.transfer.receive', { entity: 'ResourceRequest', id: r._id, hospital: req.hospitalId, summary: `${r.requestNumber} receipt confirmed` });
  await respond(req, res, r._id, `Receipt confirmed. ${r.requestNumber} now waits for the owner hospital to complete the transfer.`);
});

// ------------------------------------------------------------------------------------------------ owner: complete (the only step that moves stock)
export const complete = asyncHandler(async (req, res) => {
  const { r, transfer } = await guard(req, 'complete');
  const note = text(req.body.note, 'Note', { max: 500 });
  const [owner, requester] = await Promise.all([Hospital.findById(r.ownerHospital).select('name').lean(), Hospital.findById(r.requesterHospital).select('name').lean()]);
  const now = new Date();
  const e = entry(req, 'COMPLETED', 'completed', note || 'Stock movements posted');
  let result;

  await unscoped(() => runAtomic(async (tx) => {
    // (1) CLAIM. Only one caller can move the transfer RECEIVED -> COMPLETED, so a double click, retry or race can never post stock twice.
    const t = await ResourceTransfer.findOneAndUpdate(
      { _id: transfer._id, ownerHospital: r.ownerHospital, status: 'RECEIVED', stockOutDone: false, stockInDone: false },
      { status: 'COMPLETED', completion: { by: req.user._id, byName: req.user.name, at: now, note }, stockOutDone: true, stockInDone: true }, opt(tx, { new: true })
    );
    if (!t) throw new AppError('This transfer was already completed, or its receipt has not been confirmed yet', 409);
    tx.undo(() => ResourceTransfer.updateOne({ _id: transfer._id }, { status: 'RECEIVED', stockOutDone: false, stockInDone: false, $unset: { completion: 1 } }));
    const upd = await ResourceRequest.findOneAndUpdate({ _id: r._id, ownerHospital: r.ownerHospital, status: 'IN_TRANSIT' }, { status: 'COMPLETED', isOpen: false, completedAt: now, $push: { timeline: e } }, opt(tx, { new: true }));
    if (!upd) throw new AppError('This request is not in transit', 409);
    tx.undo(() => ResourceRequest.updateOne({ _id: r._id }, { status: 'IN_TRANSIT', isOpen: true, $unset: { completedAt: 1 }, $pull: { timeline: { action: 'completed', at: e.at } } }));
    // (2) MOVE STOCK: owner deducted, requester credited, movements logged, listing counters updated
    const lines = await ResourceReservation.find({ hospital: r.ownerHospital, request: r._id, status: 'ACTIVE' }).session(sess(tx)).lean();
    result = await applyTransferStock(tx, { request: upd, transfer: t, lines, ownerName: owner?.name, requesterName: requester?.name, completedBy: req.user._id, receivedBy: transfer.receipt?.by });
  }));

  const unit = unitWord(r, result.qty);
  await notify({ hospital: r.requesterHospital, audience: audienceFor(r.kind), type: 'exchange', severity: 'info', title: `${r.requestNumber} completed`, message: r.kind === 'blood' ? `${result.qty} ${unit} were added to your blood inventory in QUARANTINE. Verify, screen and cross-match them before any issue.` : `${result.qty} ${unit} of ${what(r)} were added to your stock.${result.createdMedicine ? ' This medicine was new to your hospital: set its MRP before billing.' : ''}`, link: `/exchange?tab=outgoing&open=${r._id}` });
  await notify({ hospital: r.ownerHospital, audience: audienceFor(r.kind), type: 'exchange', severity: 'info', title: `${r.requestNumber} completed`, message: `${result.qty} ${unit} of ${what(r)} left your stock for ${requester?.name}.`, link: `/exchange?tab=incoming&open=${r._id}` });
  sendExchangeEmail({
    type: 'completed',
    request: r,
    targetHospitalId: r.requesterHospital,
    hospitalName: requester?.name || 'Requester Hospital',
    otherHospitalName: owner?.name || 'Owner Hospital',
    actionUser: req.user.name,
    notes: note,
  }).catch(() => {});
  sendExchangeEmail({
    type: 'completed',
    request: r,
    targetHospitalId: r.ownerHospital,
    hospitalName: owner?.name || 'Owner Hospital',
    otherHospitalName: requester?.name || 'Requester Hospital',
    actionUser: req.user.name,
    notes: note,
  }).catch(() => {});
  audit(req, 'exchange.stock.out', { entity: 'ResourceTransfer', id: transfer._id, hospital: r.ownerHospital, summary: `${r.requestNumber}: ${result.qty} ${unit} of ${what(r)} deducted from stock (transfer to ${requester?.name})` });
  audit(req, 'exchange.stock.in', { entity: 'ResourceTransfer', id: transfer._id, hospital: r.requesterHospital, summary: `${r.requestNumber}: ${result.qty} ${unit} of ${what(r)} added to stock (received from ${owner?.name})${r.kind === 'blood' ? ', held in quarantine' : ''}` });
  audit(req, 'exchange.transfer.complete', { entity: 'ResourceRequest', id: r._id, hospital: r.ownerHospital, summary: `${r.requestNumber} completed` });
  listingChanged(r.listing, r.ownerHospital, `${result.qty} transferred for ${r.requestNumber}`);
  for (const h of [r.ownerHospital, r.requesterHospital]) Promise.resolve(runWithHospital(h, () => scanAlerts())).catch((e) => console.error('Alert refresh failed:', e.message)); // refresh low-stock alerts, fire and forget
  await respond(req, res, r._id, `${r.requestNumber} completed. Stock was updated at both hospitals.`);
});

// ------------------------------------------------------------------------------------------------ cancel
export const cancel = asyncHandler(async (req, res) => {
  const { r, transfer, side } = await guard(req, 'cancel');
  const reason = text(req.body.reason, 'Reason for cancelling', { min: 3, max: 500, required: true });
  const now = new Date();
  const e = entry(req, 'CANCELLED', 'cancelled', reason);
  const previous = r.status;
  let released = 0;

  await unscoped(() => runAtomic(async (tx) => {
    if (transfer) { // a transfer whose receipt was confirmed can no longer be cancelled
      const t = await ResourceTransfer.findOneAndUpdate({ _id: transfer._id, status: { $in: ['READY', 'IN_TRANSIT'] } }, { status: 'CANCELLED' }, opt(tx, { new: true }));
      if (!t) throw new AppError('Receipt was confirmed or the transfer is already closed, so it can no longer be cancelled', 409);
      tx.undo(() => ResourceTransfer.updateOne({ _id: transfer._id }, { status: transfer.status }));
    }
    const upd = await ResourceRequest.findOneAndUpdate({ _id: r._id, status: previous }, { status: 'CANCELLED', isOpen: false, cancellation: { by: req.user._id, byName: req.user.name, at: now, side, reason }, $push: { timeline: e } }, opt(tx, { new: true }));
    if (!upd) throw new AppError('This request changed while you were cancelling it. Reload and try again.', 409);
    tx.undo(() => ResourceRequest.updateOne({ _id: r._id }, { status: previous, isOpen: true, $unset: { cancellation: 1 }, $pull: { timeline: { action: 'cancelled', at: e.at } } }));
    released = await releaseReservation(tx, { request: upd, reason: `Cancelled by the ${side} hospital: ${reason}` }); // stock quantity is untouched
  }));

  const otherHospital = side === 'owner' ? r.requesterHospital : r.ownerHospital;
  await notify({ hospital: otherHospital, audience: audienceFor(r.kind), type: 'exchange', severity: 'warning', title: `${r.requestNumber} cancelled`, message: `Cancelled by the ${side === 'owner' ? 'owner' : 'requesting'} hospital: ${reason}`, link: `/exchange?tab=${side === 'owner' ? 'outgoing' : 'incoming'}&open=${r._id}` });
  sendExchangeEmail({
    type: 'cancelled',
    request: r,
    targetHospitalId: otherHospital,
    hospitalName: req.user.hospital?.name || 'Partner Hospital',
    otherHospitalName: 'Partner Hospital',
    actionUser: req.user.name,
    notes: reason,
  }).catch(() => {});
  audit(req, 'exchange.request.cancel', { entity: 'ResourceRequest', id: r._id, hospital: req.hospitalId, summary: `${r.requestNumber} cancelled by the ${side} hospital: ${reason}`, details: { releasedReservation: released } });
  if (released) listingChanged(r.listing, r.ownerHospital, `${released} released from cancelled ${r.requestNumber}`);
  await respond(req, res, r._id, released ? `${r.requestNumber} cancelled and the reservation was released` : `${r.requestNumber} cancelled`);
});

// ------------------------------------------------------------------------------------------------ dashboard
// GET /api/exchange/summary: every number is counted from the database for the caller's hospital and role.
export const summary = asyncHandler(async (req, res) => {
  const me = req.hospitalId;
  if (!me) throw new AppError('Only hospital users have an exchange summary', 403);
  const kinds = kindsFor(req.user.role);
  const [visible, awaitingReview, submitted, submittedOpen, awaitingIn, awaitingOut, completed, myListings] = await Promise.all([
    visibleListings(req, {}),
    ResourceRequest.countDocuments({ ownerHospital: me, kind: { $in: kinds }, status: { $in: ['PENDING', 'UNDER_REVIEW'] } }),
    ResourceRequest.countDocuments({ requesterHospital: me, kind: { $in: kinds } }),
    ResourceRequest.countDocuments({ requesterHospital: me, kind: { $in: kinds }, isOpen: true }),
    ResourceRequest.countDocuments({ ownerHospital: me, kind: { $in: kinds }, status: { $in: ['APPROVED', 'PARTIALLY_APPROVED', 'READY_FOR_TRANSFER'] } }),
    ResourceRequest.countDocuments({ requesterHospital: me, kind: { $in: kinds }, status: { $in: ['APPROVED', 'PARTIALLY_APPROVED', 'READY_FOR_TRANSFER'] } }),
    ResourceRequest.countDocuments({ $or: [{ ownerHospital: me }, { requesterHospital: me }], kind: { $in: kinds }, status: 'COMPLETED' }),
    ResourceListing.countDocuments({ hospital: me, kind: { $in: kinds }, isOpen: true }),
  ]);
  ok(res, {
    sharedMedicineListings: visible.filter((l) => l.kind === 'medicine').length,
    sharedBloodListings: visible.filter((l) => l.kind === 'blood').length,
    sharedBloodUnits: visible.filter((l) => l.kind === 'blood').reduce((s, l) => s + l.availableQuantity, 0),
    urgentResources: visible.filter((l) => l.urgency !== 'routine').length,
    awaitingMyReview: awaitingReview,
    submitted, submittedOpen,
    awaitingTransfer: { incoming: awaitingIn, outgoing: awaitingOut, total: awaitingIn + awaitingOut },
    completed, myActiveListings: myListings,
  });
});
