// Emergency Resource Exchange: listings (what a hospital chooses to share) and browsing other hospitals' listings.
//
// Privacy rules enforced here:
//   * Only the listing's owner can create / edit / pause / withdraw it, and only for its own hospital (the hospital always comes
//     from the JWT, never from the request body).
//   * Other hospitals only ever receive `toPublicListing()` output (a whitelist). They never see prices, suppliers, batch numbers,
//     stock totals or any other part of the owner's inventory.
//   * Only eligible stock can be offered: not expired, not short-dated, not quarantined / reserved / disposed; blood only if screened and released.
import mongoose from 'mongoose';
import Hospital from '../models/Hospital.js';
import Medicine from '../models/Medicine.js';
import Batch from '../models/Batch.js';
import BloodUnit, { BLOOD_COMPONENTS, BLOOD_GROUPS } from '../models/BloodUnit.js';
import ResourceListing from '../models/ResourceListing.js';
import ResourceRequest from '../models/ResourceRequest.js';
import { AppError, asyncHandler, escapeRegex, ok } from '../utils/helpers.js';
import { audit } from '../utils/audit.js';
import { unscoped } from '../lib/tenant.js';
import { notify } from './notificationController.js';
import { AUTO_LISTING_STATUSES, KINDS, MEDICINE_TYPES, RESERVED_STATUSES, RESOURCE_TYPES, URGENCIES, URGENCY_RANK, canUseKind, kindForRole, toPublicListing, typesForKind } from '../utils/exchangeRules.js';
import { audienceFor, bloodCutoff, listingLabel, liveStockFor, shelfCutoff, syncListings } from '../utils/exchangeStock.js';

const oid = (x) => new mongoose.Types.ObjectId(String(x?._id || x));
export const kindsFor = (role) => (kindForRole(role) ? [kindForRole(role)] : KINDS);
export const pageOf = (req, def = 12) => {
  const page = Math.max(1, parseInt(req.query.page, 10) || 1);
  const limit = Math.min(50, Math.max(1, parseInt(req.query.limit, 10) || def));
  return { page, limit };
};
const cleanText = (v, label) => {
  if (v === undefined || v === null) return undefined;
  const s = String(v).trim();
  if (s.length > 500) throw new AppError(`${label} can be at most 500 characters`, 400);
  return s || undefined;
};

const ownerView = (l, live, extra = {}) => ({
  _id: l._id, kind: l.kind, resourceType: l.resourceType, urgency: l.urgency, status: l.status, isOpen: l.isOpen,
  medicine: l.kind === 'medicine' ? { name: l.medicine.name, genericName: l.medicine.genericName, strength: l.medicine.strength, dosageForm: l.medicine.dosageForm, unit: l.medicine.unit, categoryName: l.medicine.categoryName } : undefined,
  blood: l.kind === 'blood' ? { bloodGroup: l.blood.bloodGroup, component: l.blood.component } : undefined,
  offeredQuantity: l.offeredQuantity, committedQuantity: l.committedQuantity, transferredQuantity: l.transferredQuantity,
  remainingOffer: live?.remaining ?? 0, eligibleStock: live?.free ?? 0, availableQuantity: live?.available ?? 0,
  nearestExpiry: live?.nearestExpiry || null, batchCount: l.kind === 'medicine' ? live?.batches ?? 0 : undefined, earliestCollection: live?.earliestCollection || null,
  notes: l.notes, transferInstructions: l.transferInstructions, createdAt: l.createdAt, updatedAt: l.updatedAt, ...extra,
});

// ------------------------------------------------------------------------------------------------ owner: what can I publish?
// GET /api/exchange/publishable  -> the caller's OWN eligible stock (never other hospitals')
export const publishable = asyncHandler(async (req, res) => {
  const me = req.hospitalId;
  const kinds = kindsFor(req.user.role);
  const open = await ResourceListing.find({ hospital: me, isOpen: true }).select('resourceKey').lean();
  const listed = new Set(open.map((o) => o.resourceKey));
  const out = { medicines: [], blood: [], hasBloodBank: false };

  if (kinds.includes('medicine')) {
    const std = shelfCutoff('RARE_MEDICINE');
    const near = shelfCutoff('NEAR_EXPIRY_SHARING');
    const rows = await Batch.aggregate([
      { $match: { hospital: oid(me), expiryDate: { $gt: near } } },
      { $project: { medicine: 1, expiryDate: 1, free: { $subtract: ['$quantity', { $ifNull: ['$reservedQuantity', 0] }] } } },
      { $match: { free: { $gt: 0 } } },
      { $group: { _id: '$medicine', nearFree: { $sum: '$free' }, stdFree: { $sum: { $cond: [{ $gt: ['$expiryDate', std] }, '$free', 0] } }, nearestExpiry: { $min: '$expiryDate' } } },
    ]);
    const meds = await Medicine.find({ hospital: me, _id: { $in: rows.map((r) => r._id) }, isActive: true }).populate('category', 'name').lean();
    const byId = new Map(rows.map((r) => [String(r._id), r]));
    out.medicines = meds.map((m) => {
      const r = byId.get(String(m._id));
      return { medicineId: m._id, name: m.name, strength: m.strength, dosageForm: m.dosageForm, unit: m.unit, categoryName: m.category?.name, eligibleStandard: r.stdFree, eligibleNearExpiry: r.nearFree, nearestExpiry: r.nearestExpiry, listed: listed.has(`med:${m._id}`) };
    }).sort((a, b) => a.name.localeCompare(b.name));
  }
  if (kinds.includes('blood')) {
    const h = await Hospital.findById(me).select('hasBloodBank').lean();
    out.hasBloodBank = !!h?.hasBloodBank;
    if (out.hasBloodBank) {
      const rows = await BloodUnit.aggregate([
        { $match: { hospital: oid(me), status: 'available', 'screening.status': 'passed', expiryDate: { $gt: bloodCutoff() } } },
        { $group: { _id: { g: '$bloodGroup', c: '$component' }, eligible: { $sum: 1 }, nearestExpiry: { $min: '$expiryDate' } } },
      ]);
      out.blood = rows.map((r) => ({ bloodGroup: r._id.g, component: r._id.c, eligible: r.eligible, nearestExpiry: r.nearestExpiry, listed: listed.has(`blood:${r._id.g}:${r._id.c}`) }))
        .sort((a, b) => BLOOD_GROUPS.indexOf(a.bloodGroup) - BLOOD_GROUPS.indexOf(b.bloodGroup) || a.component.localeCompare(b.component));
    }
  }
  ok(res, out);
});

// ------------------------------------------------------------------------------------------------ owner: publish / edit / pause / withdraw
export const create = asyncHandler(async (req, res) => {
  const me = req.hospitalId;
  const b = req.body;
  if (!KINDS.includes(b.kind)) throw new AppError('Choose whether you are sharing medicine or blood', 400);
  if (!canUseKind(req.user.role, b.kind)) throw new AppError(`Your role cannot publish ${b.kind} resources`, 403);
  const resourceType = b.kind === 'blood' ? 'BLOOD_AVAILABILITY' : b.resourceType;
  if (!typesForKind(b.kind).includes(resourceType)) throw new AppError('Choose a valid resource type', 400);
  const urgency = b.urgency || 'routine';
  if (!URGENCIES.includes(urgency)) throw new AppError('Invalid urgency', 400);
  const offered = Number(b.offeredQuantity);
  if (!Number.isInteger(offered) || offered < 1) throw new AppError('Quantity must be a whole number above 0', 400);

  const doc = { hospital: me, kind: b.kind, resourceType, urgency, offeredQuantity: offered, notes: cleanText(b.notes, 'Notes'), transferInstructions: cleanText(b.transferInstructions, 'Instructions'), createdBy: req.user._id, updatedBy: req.user._id };
  if (b.kind === 'medicine') {
    if (!mongoose.isValidObjectId(b.medicineId)) throw new AppError('Choose a medicine from your stock', 400);
    const med = await Medicine.findOne({ _id: b.medicineId, hospital: me, isActive: true }).populate('category', 'name');
    if (!med) throw new AppError('That medicine was not found in your hospital', 404);
    doc.resourceKey = `med:${med._id}`;
    doc.medicine = { medicineId: med._id, name: med.name, genericName: med.genericName, strength: med.strength, dosageForm: med.dosageForm, unit: med.unit, manufacturer: med.manufacturer, categoryName: med.category?.name };
  } else {
    const h = await Hospital.findById(me).select('hasBloodBank').lean();
    if (!h?.hasBloodBank) throw new AppError('Your hospital does not run a blood bank', 400);
    if (!BLOOD_GROUPS.includes(b.bloodGroup)) throw new AppError('Choose a valid blood group', 400);
    if (!BLOOD_COMPONENTS.includes(b.component)) throw new AppError('Choose a valid blood component', 400);
    doc.resourceKey = `blood:${b.bloodGroup}:${b.component}`;
    doc.blood = { bloodGroup: b.bloodGroup, component: b.component };
  }

  // never offer more than the eligible stock that exists right now
  const live = (await liveStockFor([{ ...doc, _id: 'new', committedQuantity: 0, transferredQuantity: 0 }])).get('new');
  const what = b.kind === 'blood' ? 'screened and released unit(s)' : 'eligible unit(s)';
  if (live.free <= 0) throw new AppError(b.kind === 'blood' ? 'You have no screened and released units of this group and component. Units that are pending screening, quarantined, reserved or about to expire cannot be shared.' : 'You have no eligible stock of this medicine. Expired, short-dated, reserved and unavailable stock cannot be shared.', 409);
  if (offered > live.free) throw new AppError(`You can offer at most ${live.free} ${what} right now`, 409);

  let listing;
  try { listing = await ResourceListing.create(doc); } catch (e) {
    if (e.code === 11000) throw new AppError('You already have an open listing for this resource. Edit that listing instead.', 409);
    throw e;
  }
  audit(req, 'exchange.listing.create', { entity: 'ResourceListing', id: listing._id, hospital: me, summary: `Published ${listingLabel(listing)} (${RESOURCE_TYPES[resourceType]}), ${offered} offered`, details: { urgency } });
  ok(res, ownerView(listing, live), 'Resource published to the exchange', 201);
});

export const update = asyncHandler(async (req, res) => {
  const me = req.hospitalId;
  const l = await ResourceListing.findOne({ _id: req.params.id, hospital: me, isOpen: true });
  if (!l) throw new AppError('Listing not found', 404);
  if (!canUseKind(req.user.role, l.kind)) throw new AppError(`Your role cannot change ${l.kind} listings`, 403);
  const b = req.body;
  const set = { updatedBy: req.user._id };
  let type = l.resourceType;
  if (b.resourceType !== undefined && l.kind === 'medicine') {
    if (!MEDICINE_TYPES.includes(b.resourceType)) throw new AppError('Choose a valid resource type', 400);
    set.resourceType = type = b.resourceType;
  }
  if (b.urgency !== undefined) { if (!URGENCIES.includes(b.urgency)) throw new AppError('Invalid urgency', 400); set.urgency = b.urgency; }
  if (b.notes !== undefined) set.notes = cleanText(b.notes, 'Notes') ?? '';
  if (b.transferInstructions !== undefined) set.transferInstructions = cleanText(b.transferInstructions, 'Instructions') ?? '';
  let offered = l.offeredQuantity;
  if (b.offeredQuantity !== undefined && b.offeredQuantity !== '') {
    offered = Number(b.offeredQuantity);
    if (!Number.isInteger(offered) || offered < 1) throw new AppError('Quantity must be a whole number above 0', 400);
    if (offered < l.committedQuantity + l.transferredQuantity) throw new AppError(`${l.committedQuantity} unit(s) are already approved and ${l.transferredQuantity} transferred, so the offer cannot go below ${l.committedQuantity + l.transferredQuantity}`, 409);
    set.offeredQuantity = offered;
  }
  // growing the offer (or changing the shelf-life class) must still be backed by real stock
  if (offered > l.offeredQuantity || type !== l.resourceType) {
    const live = (await liveStockFor([{ ...l.toObject(), resourceType: type, offeredQuantity: offered }])).get(String(l._id));
    if (offered - l.committedQuantity - l.transferredQuantity > live.free) throw new AppError(`Only ${live.free} eligible unit(s) are free to offer right now`, 409);
  }
  const upd = await ResourceListing.findOneAndUpdate(
    { _id: l._id, hospital: me, isOpen: true, $expr: { $gte: [offered, { $add: ['$committedQuantity', '$transferredQuantity'] }] } },
    set, { new: true, runValidators: true }
  );
  if (!upd) throw new AppError('The listing changed while you were editing it. Reload and try again.', 409);
  const live = await syncListings([upd]);
  audit(req, 'exchange.listing.update', { entity: 'ResourceListing', id: upd._id, hospital: me, summary: `Updated listing ${listingLabel(upd)}`, details: { fields: Object.keys(set).filter((k) => k !== 'updatedBy') } });
  ok(res, ownerView(upd, live.get(String(upd._id))), 'Listing updated');
});

// PATCH /api/exchange/listings/:id/state  { action: pause | resume | withdraw }
export const setState = asyncHandler(async (req, res) => {
  const me = req.hospitalId;
  const action = req.body.action;
  if (!['pause', 'resume', 'withdraw'].includes(action)) throw new AppError('Action must be pause, resume or withdraw', 400);
  const l = await ResourceListing.findOne({ _id: req.params.id, hospital: me, isOpen: true });
  if (!l) throw new AppError('Listing not found', 404);
  if (!canUseKind(req.user.role, l.kind)) throw new AppError(`Your role cannot change ${l.kind} listings`, 403);
  const base = { _id: l._id, hospital: me, isOpen: true };
  let upd;

  if (action === 'pause') {
    upd = await ResourceListing.findOneAndUpdate({ ...base, status: { $in: AUTO_LISTING_STATUSES } }, { status: 'PAUSED', updatedBy: req.user._id }, { new: true });
    if (!upd) throw new AppError('Only a listing that is not already paused can be paused', 409);
  } else if (action === 'resume') {
    upd = await ResourceListing.findOneAndUpdate({ ...base, status: 'PAUSED' }, { status: 'ACTIVE', updatedBy: req.user._id }, { new: true });
    if (!upd) throw new AppError('Only a paused listing can be resumed', 409);
    await syncListings([upd]); // goes straight to EXHAUSTED / UNAVAILABLE if there is nothing to share
  } else {
    const blocking = await ResourceRequest.countDocuments({ listing: l._id, ownerHospital: me, status: { $in: RESERVED_STATUSES } });
    if (blocking) throw new AppError(`${blocking} approved request(s) still depend on this listing. Complete or cancel them first.`, 409);
    upd = await ResourceListing.findOneAndUpdate({ ...base, committedQuantity: 0 }, { status: 'WITHDRAWN', isOpen: false, updatedBy: req.user._id }, { new: true });
    if (!upd) throw new AppError('A request was approved just now. Complete or cancel it before withdrawing.', 409);
    // requests still waiting for a decision are rejected with a clear reason
    const waiting = await ResourceRequest.find({ listing: l._id, ownerHospital: me, status: { $in: ['PENDING', 'UNDER_REVIEW'] } }).select('_id requesterHospital requestNumber kind status').lean();
    for (const r of waiting) {
      const at = new Date();
      const done = await ResourceRequest.updateOne({ _id: r._id, status: r.status }, {
        status: 'REJECTED', isOpen: false, 'decision.by': req.user._id, 'decision.byName': req.user.name, 'decision.at': at, 'decision.rejectionReason': 'The listing was withdrawn by the owner hospital',
        $push: { timeline: { status: 'REJECTED', action: 'rejected', by: req.user._id, byName: req.user.name, role: req.user.role, hospital: me, note: 'Listing withdrawn by the owner hospital', at } },
      });
      if (done.modifiedCount) await notify({ hospital: r.requesterHospital, audience: audienceFor(r.kind), type: 'exchange', severity: 'warning', title: `${r.requestNumber} rejected`, message: 'The listing was withdrawn by the owner hospital.', link: `/exchange?tab=outgoing&open=${r._id}` });
    }
  }
  audit(req, `exchange.listing.${action}`, { entity: 'ResourceListing', id: l._id, hospital: me, summary: `${action[0].toUpperCase() + action.slice(1)} listing ${listingLabel(l)}` });
  const live = upd.isOpen ? await liveStockFor([upd]) : new Map();
  ok(res, ownerView(upd, live.get(String(upd._id))), { pause: 'Listing paused. Other hospitals can no longer see it.', resume: 'Listing resumed', withdraw: 'Listing withdrawn' }[action]);
});

// GET /api/exchange/listings/mine
export const mine = asyncHandler(async (req, res) => {
  const me = req.hospitalId;
  const filter = { hospital: me, kind: { $in: kindsFor(req.user.role) } };
  if (req.query.status) filter.status = String(req.query.status);
  const listings = await ResourceListing.find(filter).sort({ isOpen: -1, createdAt: -1 }).limit(500);
  const live = await syncListings(listings.filter((l) => l.isOpen));
  const waiting = await ResourceRequest.aggregate([
    { $match: { ownerHospital: oid(me), listing: { $in: listings.map((l) => l._id) }, status: { $in: ['PENDING', 'UNDER_REVIEW'] } } },
    { $group: { _id: '$listing', n: { $sum: 1 } } },
  ]);
  const wMap = new Map(waiting.map((w) => [String(w._id), w.n]));
  ok(res, listings.map((l) => ownerView(l, live.get(String(l._id)), { waitingRequests: wMap.get(String(l._id)) || 0 })));
});

// ------------------------------------------------------------------------------------------------ other hospitals: browse
// Builds the list of listings the caller may see. Used by browse and by the dashboard summary.
export async function visibleListings(req, q = {}) {
  const me = req.hospitalId;
  const kinds = kindsFor(req.user.role);
  return unscoped(async () => {
    const hospitals = await Hospital.find({ status: 'approved', _id: { $ne: me } }).select('name code city').lean();
    const hMap = new Map(hospitals.map((h) => [String(h._id), h]));
    let ids = hospitals.map((h) => h._id);
    const filter = { isOpen: true, status: 'ACTIVE', kind: { $in: kinds } };

    if (q.hospital) {
      const rx = new RegExp(escapeRegex(String(q.hospital).trim()), 'i');
      ids = hospitals.filter((h) => rx.test(h.name) || rx.test(h.city || '')).map((h) => h._id);
    }
    if (q.resourceType) {
      if (!RESOURCE_TYPES[q.resourceType]) throw new AppError('Invalid resource type', 400);
      filter.resourceType = q.resourceType;
    }
    if (q.urgency) {
      if (!URGENCIES.includes(q.urgency)) throw new AppError('Invalid urgency', 400);
      filter.urgency = q.urgency;
    }
    if (q.bloodGroup) { if (!BLOOD_GROUPS.includes(q.bloodGroup)) throw new AppError('Invalid blood group', 400); filter['blood.bloodGroup'] = q.bloodGroup; }
    if (q.component) { if (!BLOOD_COMPONENTS.includes(q.component)) throw new AppError('Invalid blood component', 400); filter['blood.component'] = q.component; }
    if (q.kind) { if (!KINDS.includes(q.kind)) throw new AppError('Invalid kind', 400); filter.kind = kinds.includes(q.kind) ? q.kind : '__none__'; }
    if (q.search && String(q.search).trim()) {
      const term = String(q.search).trim();
      const rx = new RegExp(escapeRegex(term), 'i');
      const group = BLOOD_GROUPS.find((g) => g.toLowerCase() === term.toLowerCase());
      const hospIds = hospitals.filter((h) => rx.test(h.name) || rx.test(h.city || '')).map((h) => h._id);
      filter.$or = [{ 'medicine.name': rx }, { 'medicine.genericName': rx }, { 'medicine.categoryName': rx }, { 'blood.component': rx }, { hospital: { $in: hospIds } }, ...(group ? [{ 'blood.bloodGroup': group }] : [])];
    }
    filter.hospital = { $in: ids };

    const listings = await ResourceListing.find(filter).sort({ createdAt: -1 }).limit(1000);
    const live = await syncListings(listings); // refreshes statuses, so a listing without eligible stock never shows as available
    return listings
      .filter((l) => l.status === 'ACTIVE' && live.get(String(l._id)).available > 0)
      .map((l) => toPublicListing(l, { hospital: hMap.get(String(l.hospital)), live: live.get(String(l._id)) }))
      .sort((a, b) => URGENCY_RANK[b.urgency] - URGENCY_RANK[a.urgency] || new Date(b.createdAt) - new Date(a.createdAt));
  });
}

// GET /api/exchange/listings?search=&resourceType=&urgency=&bloodGroup=&component=&hospital=&kind=&page=&limit=
export const browse = asyncHandler(async (req, res) => {
  const rows = await visibleListings(req, req.query);
  const { page, limit } = pageOf(req);
  ok(res, { items: rows.slice((page - 1) * limit, page * limit), total: rows.length, page, pages: Math.max(1, Math.ceil(rows.length / limit)), limit });
});

// GET /api/exchange/listings/:id  (owner sees the full own record, everybody else the public view)
export const get = asyncHandler(async (req, res) => {
  const me = req.hospitalId;
  const l = await unscoped(() => ResourceListing.findById(req.params.id));
  if (!l) throw new AppError('Listing not found', 404);
  if (String(l.hospital) === String(me)) {
    const live = l.isOpen ? await syncListings([l]) : new Map();
    return ok(res, ownerView(l, live.get(String(l._id))));
  }
  if (!l.isOpen || l.status !== 'ACTIVE') throw new AppError('Listing not found', 404);
  if (!canUseKind(req.user.role, l.kind)) throw new AppError(`Your role cannot work with ${l.kind} resources`, 403);
  const owner = await Hospital.findOne({ _id: l.hospital, status: 'approved' }).select('name code city').lean();
  if (!owner) throw new AppError('Listing not found', 404);
  const live = await syncListings([l]);
  if (l.status !== 'ACTIVE' || live.get(String(l._id)).available <= 0) throw new AppError('Listing not found', 404);
  ok(res, toPublicListing(l, { hospital: owner, live: live.get(String(l._id)) }));
});
