// Stock engine of the Emergency Resource Exchange.
//
// Lifecycle of stock for one request (nothing is deducted until step 3):
//   1. APPROVE   -> reserveForRequest():  Batch.reservedQuantity += n   (medicine, FEFO)   |  BloodUnit.status 'available' -> 'reserved'
//   2. CANCEL    -> releaseReservation(): gives the reservation back, quantity untouched
//   3. COMPLETE  -> applyTransferStock(): owner Batch.quantity -= n and reservedQuantity -= n (or bag 'reserved' -> 'dispatched'),
//                   requester stock created, StockMovement rows written, listing counters moved. Runs once (guarded by the caller's claim).
//
// IMPORTANT: these functions work across hospitals, so callers run them inside `unscoped()` (see lib/tenant.js)
// and EVERY query below names its hospital explicitly. Never remove a `hospital:` filter.
import mongoose from 'mongoose';
import Batch from '../models/Batch.js';
import BloodUnit from '../models/BloodUnit.js';
import Medicine from '../models/Medicine.js';
import Category from '../models/Category.js';
import StockMovement from '../models/StockMovement.js';
import ResourceListing from '../models/ResourceListing.js';
import ResourceRequest from '../models/ResourceRequest.js';
import { AppError, DAY } from './helpers.js';
import { unscoped } from '../lib/tenant.js';
import { notify } from '../controllers/notificationController.js';
import { opt, sess } from './atomic.js';
import { AUTO_LISTING_STATUSES, BLOOD_MIN_HOURS, allocateFefo, availableQuantity, deriveListingStatus, minShelfDays, offerRemaining } from './exchangeRules.js';

const oid = (x) => new mongoose.Types.ObjectId(String(x?._id || x));
const uniqIds = (ids) => [...new Map(ids.map((i) => [String(i), oid(i)])).values()];

export const audienceFor = (kind) => ['hospital_admin', kind === 'medicine' ? 'pharmacist' : 'blood_bank_staff'];
export const shelfCutoff = (resourceType, now = new Date()) => new Date(now.getTime() + minShelfDays(resourceType) * DAY);
export const bloodCutoff = (now = new Date()) => new Date(now.getTime() + BLOOD_MIN_HOURS * 3600 * 1000);
export const listingLabel = (l) => (l.kind === 'blood' ? `${l.blood.bloodGroup} ${l.blood.component}` : `${l.medicine.name}${l.medicine.strength ? ' ' + l.medicine.strength : ''}`);

// ------------------------------------------------------------------------------------------------ live availability
// For a set of listings (any hospitals) work out what is REALLY shareable right now:
//   medicine: sum over the owner's batches of (quantity - reservedQuantity) that still have enough shelf life
//   blood:    count of the owner's bags that are 'available', screening 'passed' and not expiring within 24 h
// Expired, short-dated, quarantined, recalled/disposed, reserved and dispatched stock is never counted.
// Returns Map(listingId -> { free, nearestExpiry, batches, earliestCollection, remaining, available }).
export async function liveStockFor(listings) {
  const out = new Map();
  if (!listings.length) return out;
  return unscoped(async () => {
    const now = new Date();
    const std = shelfCutoff('RARE_MEDICINE', now);
    const near = shelfCutoff('NEAR_EXPIRY_SHARING', now);
    const meds = listings.filter((l) => l.kind === 'medicine');
    const bloods = listings.filter((l) => l.kind === 'blood');
    const medMap = new Map();
    const bloodMap = new Map();

    if (meds.length) {
      const rows = await Batch.aggregate([
        { $match: { hospital: { $in: uniqIds(meds.map((l) => l.hospital)) }, medicine: { $in: uniqIds(meds.map((l) => l.medicine.medicineId)) }, expiryDate: { $gt: near } } },
        { $project: { hospital: 1, medicine: 1, expiryDate: 1, free: { $subtract: ['$quantity', { $ifNull: ['$reservedQuantity', 0] }] } } },
        { $match: { free: { $gt: 0 } } },
        {
          $group: {
            _id: { h: '$hospital', m: '$medicine' },
            nearFree: { $sum: '$free' }, nearExpiry: { $min: '$expiryDate' }, nearBatches: { $sum: 1 },
            stdFree: { $sum: { $cond: [{ $gt: ['$expiryDate', std] }, '$free', 0] } },
            stdExpiry: { $min: { $cond: [{ $gt: ['$expiryDate', std] }, '$expiryDate', null] } },
            stdBatches: { $sum: { $cond: [{ $gt: ['$expiryDate', std] }, 1, 0] } },
          },
        },
      ]);
      for (const r of rows) medMap.set(`${r._id.h}|${r._id.m}`, r);
    }
    if (bloods.length) {
      const rows = await BloodUnit.aggregate([
        { $match: { hospital: { $in: uniqIds(bloods.map((l) => l.hospital)) }, status: 'available', 'screening.status': 'passed', expiryDate: { $gt: bloodCutoff(now) } } },
        { $group: { _id: { h: '$hospital', g: '$bloodGroup', c: '$component' }, free: { $sum: 1 }, nearestExpiry: { $min: '$expiryDate' }, earliestCollection: { $min: '$collectionDate' } } },
      ]);
      for (const r of rows) bloodMap.set(`${r._id.h}|${r._id.g}|${r._id.c}`, r);
    }

    for (const l of listings) {
      let free = 0, nearestExpiry = null, batches = 0, earliestCollection = null;
      if (l.kind === 'medicine') {
        const r = medMap.get(`${l.hospital}|${l.medicine.medicineId}`);
        if (r) {
          if (l.resourceType === 'NEAR_EXPIRY_SHARING') ({ nearFree: free, nearExpiry: nearestExpiry, nearBatches: batches } = r);
          else ({ stdFree: free, stdExpiry: nearestExpiry, stdBatches: batches } = r);
        }
      } else {
        const r = bloodMap.get(`${l.hospital}|${l.blood.bloodGroup}|${l.blood.component}`);
        if (r) ({ free, nearestExpiry, earliestCollection } = r);
      }
      out.set(String(l._id), { free, nearestExpiry, batches, earliestCollection, remaining: offerRemaining(l), available: availableQuantity(l, free) });
    }
    return out;
  });
}

// Keeps the automatic listing statuses (ACTIVE / EXHAUSTED / UNAVAILABLE) in line with real stock and tells the owner when a listing
// becomes unavailable (and the requesters whose request is still waiting for a decision). Safe to call from anywhere, any number of times.
export async function syncListings(listings, { notifyOwner = true } = {}) {
  const live = await liveStockFor(listings);
  for (const l of listings) {
    if (!AUTO_LISTING_STATUSES.includes(l.status) || !l.isOpen) continue;
    const li = live.get(String(l._id));
    const next = deriveListingStatus(l.status, li);
    if (next === l.status) continue;
    const upd = await unscoped(() => ResourceListing.findOneAndUpdate({ _id: l._id, hospital: l.hospital, status: l.status }, { status: next }));
    if (!upd) continue; // someone else already changed it
    l.status = next;
    if (notifyOwner) notifyStatusChange(l, next, li).catch((e) => console.error('Listing notification failed:', e.message));
  }
  return live;
}

async function notifyStatusChange(l, next, li) {
  const label = listingLabel(l);
  await notify({
    hospital: l.hospital, audience: audienceFor(l.kind), type: 'exchange', severity: next === 'ACTIVE' ? 'info' : 'warning',
    title: next === 'ACTIVE' ? `Listing active again: ${label}` : `Listing ${next === 'EXHAUSTED' ? 'fully committed' : 'unavailable'}: ${label}`,
    message: next === 'ACTIVE' ? `${li.available} available to other hospitals.` : next === 'EXHAUSTED' ? 'The whole offered quantity is committed or transferred.' : 'No eligible stock is left (expired, short-dated, quarantined, sold or already reserved).',
    link: '/exchange?tab=listings',
  });
  if (next === 'ACTIVE') return;
  const waiting = await ResourceRequest.find({ listing: l._id, status: { $in: ['PENDING', 'UNDER_REVIEW'] } }).select('requesterHospital requestNumber kind').lean();
  for (const r of waiting) {
    await notify({ hospital: r.requesterHospital, audience: audienceFor(r.kind), type: 'exchange', severity: 'warning', title: `Listing no longer available: ${label}`, message: `${r.requestNumber} is still waiting, but the resource is currently unavailable at the owner hospital.`, link: `/exchange?tab=outgoing&open=${r._id}` });
  }
}

// Re-evaluates a listing after its quantities changed and tells the owner the new availability.
export async function listingChanged(listingId, ownerHospital, reason) {
  try {
    const l = await unscoped(() => ResourceListing.findOne({ _id: listingId, hospital: ownerHospital }));
    if (!l || !l.isOpen) return;
    const live = await syncListings([l]);
    await notify({ hospital: ownerHospital, audience: audienceFor(l.kind), type: 'exchange', severity: 'info', title: `Listing quantity changed: ${listingLabel(l)}`, message: `${reason}. Available now: ${live.get(String(l._id)).available}.`, link: '/exchange?tab=listings' });
  } catch (e) {
    console.error('Listing refresh failed:', e.message);
  }
}

// Hourly safety net (called from server.js): listings whose stock expired or was sold flip to UNAVAILABLE without anyone opening the page.
export async function scanExchange() {
  try {
    const listings = await unscoped(() => ResourceListing.find({ isOpen: true, status: { $in: AUTO_LISTING_STATUSES } }));
    await syncListings(listings);
  } catch (e) {
    console.error('Exchange scan failed:', e.message);
  }
}

// ------------------------------------------------------------------------------------------------ reserve (approval)
// Reserves `qty` for the request. Throws 409 if the listing or the real stock cannot cover it. Nothing is deducted.
// Must run inside runAtomic(): on any failure everything done here is rolled back.
export async function reserveForRequest(tx, { request, listing, qty }) {
  const owner = listing.hospital;

  // (1) the listing's own promise counter: approved quantities can never exceed what is still on offer
  const l = await ResourceListing.findOneAndUpdate(
    { _id: listing._id, hospital: owner, isOpen: true, $expr: { $gte: [{ $subtract: ['$offeredQuantity', { $add: ['$committedQuantity', '$transferredQuantity'] }] }, qty] } },
    { $inc: { committedQuantity: qty } }, opt(tx, { new: true })
  );
  if (!l) throw new AppError('The listing no longer has enough quantity on offer. Approve a smaller quantity.', 409);
  tx.undo(() => ResourceListing.updateOne({ _id: listing._id, hospital: owner }, { $inc: { committedQuantity: -qty } }));

  // (2) the real stock
  const rows = [];
  const base = { listing: listing._id, hospital: owner, kind: listing.kind, status: 'ACTIVE' };
  if (listing.kind === 'medicine') {
    const cutoff = shelfCutoff(listing.resourceType);
    const medicine = listing.medicine.medicineId;
    const candidates = await Batch.find({ hospital: owner, medicine, expiryDate: { $gt: cutoff }, $expr: { $gt: [{ $subtract: ['$quantity', { $ifNull: ['$reservedQuantity', 0] }] }, 0] } })
      .sort({ expiryDate: 1, createdAt: 1 }).session(sess(tx)).lean();
    const { lines, shortfall } = allocateFefo(candidates.map((b) => ({ ...b, free: b.quantity - (b.reservedQuantity || 0) })), qty);
    if (shortfall > 0) throw new AppError(`Only ${qty - shortfall} eligible unit(s) are in stock right now. Expired, short-dated, quarantined and already reserved stock cannot be approved.`, 409);
    for (const { batch, take } of lines) {
      // the filter re-checks free stock, so two approvals racing for the last units cannot both succeed
      const upd = await Batch.findOneAndUpdate(
        { _id: batch._id, hospital: owner, expiryDate: { $gt: cutoff }, $expr: { $gte: [{ $subtract: ['$quantity', { $ifNull: ['$reservedQuantity', 0] }] }, take] } },
        { $inc: { reservedQuantity: take } }, opt(tx, { new: true })
      );
      if (!upd) throw new AppError('Stock changed while it was being reserved. Please try again.', 409);
      tx.undo(() => Batch.updateOne({ _id: batch._id, hospital: owner }, { $inc: { reservedQuantity: -take } }));
      rows.push({ _id: new mongoose.Types.ObjectId(), ...base, quantity: take, medicine, batch: batch._id, batchNumber: batch.batchNumber, manufactureDate: batch.manufactureDate, expiryDate: batch.expiryDate });
    }
  } else {
    const cutoff = bloodCutoff();
    const eligible = { hospital: owner, bloodGroup: listing.blood.bloodGroup, component: listing.blood.component, status: 'available', 'screening.status': 'passed', expiryDate: { $gt: cutoff } };
    const units = await BloodUnit.find(eligible).sort({ expiryDate: 1, collectionDate: 1 }).limit(qty).session(sess(tx)).lean();
    if (units.length < qty) throw new AppError(`Only ${units.length} screened and released unit(s) are available right now.`, 409);
    for (const u of units) {
      const upd = await BloodUnit.findOneAndUpdate({ ...eligible, _id: u._id }, { status: 'reserved', reservedFor: request._id }, opt(tx, { new: true }));
      if (!upd) throw new AppError('A blood unit was just taken or changed. Please try again.', 409);
      tx.undo(() => BloodUnit.updateOne({ _id: u._id, hospital: owner, status: 'reserved', reservedFor: request._id }, { status: 'available', $unset: { reservedFor: 1 } }));
      rows.push({ _id: new mongoose.Types.ObjectId(), ...base, quantity: 1, bloodUnit: u._id, unitNumber: u.unitNumber, bloodGroup: u.bloodGroup, component: u.component, volumeMl: u.volumeMl, collectionDate: u.collectionDate, donorRef: u.donorRef, expiryDate: u.expiryDate });
    }
  }
  await ResourceRequest.updateOne({ _id: request._id }, { $set: { reservations: rows } }, opt(tx));
  tx.undo(() => ResourceRequest.updateOne({ _id: request._id }, { $set: { reservations: [] } }));
  return rows;
}

// ------------------------------------------------------------------------------------------------ release (cancel)
// Gives back every ACTIVE reservation of the request. Quantity in stock is never touched. Returns the number of units released.
export async function releaseReservation(tx, { request, reason }) {
  const owner = request.ownerHospital;
  const fresh = await ResourceRequest.findById(request._id).session(sess(tx)).lean();
  const lines = (fresh?.reservations || []).filter((r) => r.status === 'ACTIVE');
  if (!lines.length) return 0;
  let qty = 0;
  for (const r of lines) {
    if (r.kind === 'medicine') {
      const upd = await Batch.updateOne({ _id: r.batch, hospital: owner, reservedQuantity: { $gte: r.quantity } }, { $inc: { reservedQuantity: -r.quantity } }, opt(tx));
      if (upd.modifiedCount) tx.undo(() => Batch.updateOne({ _id: r.batch, hospital: owner }, { $inc: { reservedQuantity: r.quantity } }));
    } else {
      const upd = await BloodUnit.updateOne({ _id: r.bloodUnit, hospital: owner, status: 'reserved', reservedFor: request._id }, { status: 'available', $unset: { reservedFor: 1 } }, opt(tx));
      if (upd.modifiedCount) tx.undo(() => BloodUnit.updateOne({ _id: r.bloodUnit, hospital: owner, status: 'available' }, { status: 'reserved', reservedFor: request._id }));
    }
    qty += r.quantity;
  }
  const ids = lines.map((r) => r._id);
  const now = new Date();
  await ResourceRequest.updateOne(
    { _id: request._id },
    { $set: { 'reservations.$[elem].status': 'RELEASED', 'reservations.$[elem].releasedReason': reason, 'reservations.$[elem].releasedAt': now } },
    opt(tx, { arrayFilters: [{ 'elem._id': { $in: ids }, 'elem.status': 'ACTIVE' }] })
  );
  tx.undo(() =>
    ResourceRequest.updateOne(
      { _id: request._id },
      { $set: { 'reservations.$[elem].status': 'ACTIVE' }, $unset: { 'reservations.$[elem].releasedAt': 1, 'reservations.$[elem].releasedReason': 1 } },
      { arrayFilters: [{ 'elem._id': { $in: ids }, 'elem.status': 'RELEASED' }] }
    )
  );
  const lst = await ResourceListing.updateOne({ _id: request.listing, hospital: owner, committedQuantity: { $gte: qty } }, { $inc: { committedQuantity: -qty } }, opt(tx));
  if (lst.modifiedCount) tx.undo(() => ResourceListing.updateOne({ _id: request.listing, hospital: owner }, { $inc: { committedQuantity: qty } }));
  return qty;
}

// ------------------------------------------------------------------------------------------------ complete (the only place stock moves)
// Caller has ALREADY claimed the transfer (RECEIVED -> COMPLETED) inside the same runAtomic, so this runs at most once per transfer.
export async function applyTransferStock(tx, { request, transfer, lines, ownerName, requesterName, completedBy, receivedBy }) {
  const owner = request.ownerHospital;
  const requester = request.requesterHospital;
  const qty = lines.reduce((s, l) => s + l.quantity, 0);
  if (!lines.length || qty !== request.approvedQuantity) throw new AppError('The reserved stock does not match the approved quantity. Cancel this request and approve it again.', 409);
  const ref = { model: 'ResourceRequest', id: transfer?._id || request._id, number: request.requestNumber };
  const suffix = request.requestNumber.slice(-4);
  let createdMedicine = false;

  if (request.kind === 'medicine') {
    // ---- owner: deduct exactly the reserved quantities (the filter refuses to go below the reservation, so stock cannot turn negative)
    const outs = [];
    for (const l of lines) {
      const upd = await Batch.findOneAndUpdate(
        { _id: l.batch, hospital: owner, quantity: { $gte: l.quantity }, reservedQuantity: { $gte: l.quantity } },
        { $inc: { quantity: -l.quantity, reservedQuantity: -l.quantity } }, opt(tx, { new: true })
      );
      if (!upd) throw new AppError(`Batch ${l.batchNumber} no longer holds the reserved stock (it may have been written off). Cancel this request and resolve the stock difference first.`, 409);
      tx.undo(() => Batch.updateOne({ _id: l.batch, hospital: owner }, { $inc: { quantity: l.quantity, reservedQuantity: l.quantity } }));
      outs.push({ hospital: owner, medicine: l.medicine, batch: l.batch, batchNumber: l.batchNumber, type: 'transfer_out', direction: 'out', quantity: l.quantity, balanceAfter: upd.quantity, reference: ref, note: `Emergency exchange ${request.requestNumber} to ${requesterName}`, performedBy: completedBy });
    }
    await StockMovement.insertMany(outs, opt(tx));
    tx.undo(() => StockMovement.deleteMany({ hospital: owner, 'reference.id': transfer._id, type: 'transfer_out' }));

    // ---- requester: find or create the medicine, then add the batches received
    const m = request.medicine;
    let med = await Medicine.findOne({ hospital: requester, name: m.name, strength: m.strength ?? null, manufacturer: m.manufacturer ?? null }).session(sess(tx));
    if (!med) {
      const catName = m.categoryName || 'Transferred stock';
      let cat = await Category.findOne({ hospital: requester, name: catName }).session(sess(tx));
      if (!cat) {
        [cat] = await Category.create([{ hospital: requester, name: catName, description: 'Created from an Emergency Resource Exchange transfer' }], opt(tx));
        tx.undo(() => Category.deleteOne({ _id: cat._id }));
      }
      // The owner's prices are never shared, so the MRP starts at 0 and must be set by the pharmacist before billing.
      [med] = await Medicine.create([{
        hospital: requester, name: m.name, genericName: m.genericName, category: cat._id, manufacturer: m.manufacturer, dosageForm: m.dosageForm || 'Tablet', strength: m.strength, unit: m.unit || 'strip',
        mrp: 0, description: `Created by Emergency Resource Exchange ${request.requestNumber}. Set the MRP before billing.`,
      }], opt(tx));
      tx.undo(() => Medicine.deleteOne({ _id: med._id }));
      createdMedicine = true;
    }
    const ins = [];
    for (const l of lines) {
      const num = String(l.batchNumber).toUpperCase();
      let batch = await Batch.findOne({ hospital: requester, medicine: med._id, batchNumber: num }).session(sess(tx));
      const sameExpiry = batch && new Date(batch.expiryDate).toISOString().slice(0, 10) === new Date(l.expiryDate).toISOString().slice(0, 10);
      if (batch && sameExpiry) {
        batch = await Batch.findOneAndUpdate({ _id: batch._id, hospital: requester }, { $inc: { quantity: l.quantity, initialQuantity: l.quantity } }, opt(tx, { new: true }));
        const id = batch._id;
        tx.undo(() => Batch.updateOne({ _id: id, hospital: requester }, { $inc: { quantity: -l.quantity, initialQuantity: -l.quantity } }));
      } else {
        const [b] = await Batch.create([{
          hospital: requester, medicine: med._id, batchNumber: batch ? `${num}-${suffix}` : num, expiryDate: l.expiryDate, manufactureDate: l.manufactureDate,
          purchasePrice: 0, mrp: med.mrp || 0, quantity: l.quantity, initialQuantity: l.quantity, // the owner's purchase price is never shared
        }], opt(tx));
        batch = b;
        tx.undo(() => Batch.deleteOne({ _id: b._id }));
      }
      ins.push({ hospital: requester, medicine: med._id, batch: batch._id, batchNumber: batch.batchNumber, type: 'transfer_in', direction: 'in', quantity: l.quantity, balanceAfter: batch.quantity, reference: ref, note: `Received from ${ownerName} (exchange ${request.requestNumber})`, performedBy: receivedBy });
    }
    await StockMovement.insertMany(ins, opt(tx));
    tx.undo(() => StockMovement.deleteMany({ hospital: requester, 'reference.id': transfer._id, type: 'transfer_in' }));
  } else {
    // ---- blood, owner: each bag must still be reserved for THIS request and still screened (traceable, never issued twice)
    for (const l of lines) {
      const upd = await BloodUnit.findOneAndUpdate(
        { _id: l.bloodUnit, hospital: owner, status: 'reserved', reservedFor: request._id, 'screening.status': 'passed' }, { status: 'dispatched' }, opt(tx, { new: true })
      );
      if (!upd) throw new AppError(`Blood unit ${l.unitNumber} is no longer reserved and released for issue. Cancel this request and review the unit.`, 409);
      tx.undo(() => BloodUnit.updateOne({ _id: l.bloodUnit, hospital: owner }, { status: 'reserved' }));
    }
    // ---- blood, requester: bags arrive in QUARANTINE with screening pending; the receiving blood bank must verify them before any issue
    for (const l of lines) {
      const num = String(l.unitNumber).toUpperCase();
      const clash = await BloodUnit.exists({ hospital: requester, unitNumber: num }).session(sess(tx));
      const [u] = await BloodUnit.create([{
        hospital: requester, unitNumber: clash ? `${num}-${suffix}` : num, bloodGroup: l.bloodGroup, component: l.component, volumeMl: l.volumeMl, collectionDate: l.collectionDate, expiryDate: l.expiryDate, donorRef: l.donorRef,
        screening: { status: 'pending', notes: `Received from ${ownerName} (${request.requestNumber}). Verify the bag, re-screen and cross-match per hospital protocol before issue.` },
        status: 'quarantined', source: { hospital: owner, hospitalName: ownerName, request: request._id }, createdBy: receivedBy,
      }], opt(tx));
      tx.undo(() => BloodUnit.deleteOne({ _id: u._id }));
    }
  }

  // ---- ledger + listing counters
  const lineIds = lines.map((l) => l._id);
  const consumedAt = new Date();
  const done = await ResourceRequest.updateOne(
    { _id: request._id, 'reservations.status': 'ACTIVE' },
    { $set: { 'reservations.$[elem].status': 'CONSUMED', 'reservations.$[elem].consumedAt': consumedAt } },
    opt(tx, { arrayFilters: [{ 'elem._id': { $in: lineIds }, 'elem.status': 'ACTIVE' }] })
  );
  if (!done.modifiedCount) throw new AppError('The reservation was already used or released.', 409);
  tx.undo(() =>
    ResourceRequest.updateOne(
      { _id: request._id },
      { $set: { 'reservations.$[elem].status': 'ACTIVE' }, $unset: { 'reservations.$[elem].consumedAt': 1 } },
      { arrayFilters: [{ 'elem._id': { $in: lineIds }, 'elem.status': 'CONSUMED' }] }
    )
  );
  const lst = await ResourceListing.updateOne({ _id: request.listing, hospital: owner, committedQuantity: { $gte: qty } }, { $inc: { committedQuantity: -qty, transferredQuantity: qty } }, opt(tx));
  if (!lst.modifiedCount) throw new AppError('The listing counters are inconsistent. Contact the system administrator.', 409);
  tx.undo(() => ResourceListing.updateOne({ _id: request.listing, hospital: owner }, { $inc: { committedQuantity: qty, transferredQuantity: -qty } }));
  return { qty, createdMedicine };
}
