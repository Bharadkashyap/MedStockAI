// Emergency Resource Exchange: pure business rules.
// NO database or framework imports here on purpose, so every rule can be unit-tested without MongoDB
// (see tests/exchangeRules.test.js). Controllers and utils/exchangeStock.js call into this file.
import { ROLES } from '../config/roles.js';

export const KINDS = ['medicine', 'blood'];
export const RESOURCE_TYPES = {
  RARE_MEDICINE: 'Rare Medicine',
  EMERGENCY_MEDICINE: 'Emergency Medicine',
  CRITICAL_SHORTAGE: 'Critical Shortage',
  NEAR_EXPIRY_SHARING: 'Near-Expiry Sharing',
  BLOOD_AVAILABILITY: 'Blood Availability',
};
export const MEDICINE_TYPES = ['RARE_MEDICINE', 'EMERGENCY_MEDICINE', 'CRITICAL_SHORTAGE', 'NEAR_EXPIRY_SHARING'];
export const typesForKind = (kind) => (kind === 'blood' ? ['BLOOD_AVAILABILITY'] : MEDICINE_TYPES);

export const URGENCIES = ['routine', 'urgent', 'emergency']; // same scale the existing hospital requests use
export const URGENCY_RANK = { routine: 0, urgent: 1, emergency: 2 };

// Availability status of a listing. ACTIVE / EXHAUSTED / UNAVAILABLE are maintained automatically from live stock;
// PAUSED and WITHDRAWN are the owner's own decisions.
export const LISTING_STATUS = { ACTIVE: 'ACTIVE', PAUSED: 'PAUSED', WITHDRAWN: 'WITHDRAWN', EXHAUSTED: 'EXHAUSTED', UNAVAILABLE: 'UNAVAILABLE' };
export const AUTO_LISTING_STATUSES = ['ACTIVE', 'EXHAUSTED', 'UNAVAILABLE'];

export const REQUEST_STATUS = {
  PENDING: 'PENDING', UNDER_REVIEW: 'UNDER_REVIEW', APPROVED: 'APPROVED', PARTIALLY_APPROVED: 'PARTIALLY_APPROVED', REJECTED: 'REJECTED',
  READY_FOR_TRANSFER: 'READY_FOR_TRANSFER', IN_TRANSIT: 'IN_TRANSIT', COMPLETED: 'COMPLETED', CANCELLED: 'CANCELLED',
};
export const OPEN_STATUSES = ['PENDING', 'UNDER_REVIEW', 'APPROVED', 'PARTIALLY_APPROVED', 'READY_FOR_TRANSFER', 'IN_TRANSIT'];
export const CLOSED_STATUSES = ['REJECTED', 'COMPLETED', 'CANCELLED'];
export const RESERVED_STATUSES = ['APPROVED', 'PARTIALLY_APPROVED', 'READY_FOR_TRANSFER', 'IN_TRANSIT']; // stock is held for the request

// The physical movement has its own, finer status. RECEIVED exists only here: the request itself stays IN_TRANSIT
// until the completion step has posted the stock movements.
export const TRANSFER_STATUS = { READY: 'READY', IN_TRANSIT: 'IN_TRANSIT', RECEIVED: 'RECEIVED', COMPLETED: 'COMPLETED', CANCELLED: 'CANCELLED' };

export const TRANSITIONS = {
  PENDING: ['UNDER_REVIEW', 'APPROVED', 'PARTIALLY_APPROVED', 'REJECTED', 'CANCELLED'],
  UNDER_REVIEW: ['APPROVED', 'PARTIALLY_APPROVED', 'REJECTED', 'CANCELLED'],
  APPROVED: ['READY_FOR_TRANSFER', 'CANCELLED'],
  PARTIALLY_APPROVED: ['READY_FOR_TRANSFER', 'CANCELLED'],
  READY_FOR_TRANSFER: ['IN_TRANSIT', 'CANCELLED'],
  IN_TRANSIT: ['COMPLETED', 'CANCELLED'],
  REJECTED: [],
  COMPLETED: [],
  CANCELLED: [],
};
export const canTransition = (from, to) => !!TRANSITIONS[from]?.includes(to);
export function assertTransition(from, to) {
  if (!canTransition(from, to)) {
    const e = new Error(`A ${from} request cannot become ${to}`);
    e.statusCode = 409;
    throw e;
  }
}

// ---------------------------------------------------------------- who may do what
const { HOSPITAL_ADMIN: HA, PHARMACIST: PH, BLOOD_BANK: BB } = ROLES;
export const APPROVER_ROLES = [HA]; // final approval stays with the Hospital Admin, like every other transfer in MedStock AI
export const kindForRole = (role) => (role === PH ? 'medicine' : role === BB ? 'blood' : null); // null = both (Hospital Admin)
export const canUseKind = (role, kind) => role === HA || kindForRole(role) === kind; // publish a listing / send a request
export const canReview = (role, kind) => canUseKind(role, kind);
// Physical work (prepare, dispatch, receive, complete). Blood is issued only by the blood bank: a Hospital Admin cannot bypass it.
export const canOperateKind = (role, kind) => (kind === 'blood' ? role === BB : role === PH || role === HA);

// ---------------------------------------------------------------- step rules (single source of truth for API and UI)
const RULES = {
  review: { owner: { statuses: ['PENDING'], role: canReview } },
  approve: { owner: { statuses: ['PENDING', 'UNDER_REVIEW'], role: (role) => APPROVER_ROLES.includes(role) } },
  reject: { owner: { statuses: ['PENDING', 'UNDER_REVIEW'], role: (role) => APPROVER_ROLES.includes(role) } },
  ready: { owner: { statuses: ['APPROVED', 'PARTIALLY_APPROVED'], role: canOperateKind } },
  dispatch: { owner: { statuses: ['READY_FOR_TRANSFER'], role: canOperateKind } },
  complete: { owner: { statuses: ['IN_TRANSIT'], transfer: ['RECEIVED'], role: canOperateKind } },
  receive: { requester: { statuses: ['IN_TRANSIT'], transfer: ['IN_TRANSIT'], role: canOperateKind } },
  cancel: {
    // the owner withdraws a promise (never after the receiver confirmed receipt)
    owner: { statuses: ['APPROVED', 'PARTIALLY_APPROVED', 'READY_FOR_TRANSFER', 'IN_TRANSIT'], transferNot: ['RECEIVED', 'COMPLETED'], role: (role) => role === HA },
    // the requester may cancel until the goods are on their way
    requester: { statuses: ['PENDING', 'UNDER_REVIEW', 'APPROVED', 'PARTIALLY_APPROVED', 'READY_FOR_TRANSFER'], role: (role, kind, isCreator) => role === HA || !!isCreator },
  },
};
export const ACTION_NAMES = Object.keys(RULES);

// ctx = { side: 'owner' | 'requester', role, kind, status, transferStatus, isCreator }
export function checkAction(action, ctx) {
  const rule = RULES[action]?.[ctx.side];
  if (!rule) return { ok: false, code: 403, message: ctx.side === 'owner' ? 'Only the hospital that requested the resource can do this' : 'Only the hospital that owns the resource can do this' };
  if (!rule.role(ctx.role, ctx.kind, ctx.isCreator)) return { ok: false, code: 403, message: 'Your role is not allowed to perform this step' };
  if (!rule.statuses.includes(ctx.status)) return { ok: false, code: 409, message: `This request is ${ctx.status}, so this step is not possible` };
  if (rule.transfer && !rule.transfer.includes(ctx.transferStatus)) return { ok: false, code: 409, message: 'The transfer is not at the right stage for this step' };
  if (rule.transferNot && rule.transferNot.includes(ctx.transferStatus)) return { ok: false, code: 409, message: 'Receipt has already been confirmed, so this step is no longer possible' };
  return { ok: true };
}
export const allowedActions = (ctx) => ACTION_NAMES.filter((a) => checkAction(a, ctx).ok);

// ---------------------------------------------------------------- listings
// An item with less shelf life than this can never be offered or reserved (Near-Expiry Sharing deliberately allows shorter shelf life).
export const minShelfDays = (resourceType) => (resourceType === 'NEAR_EXPIRY_SHARING' ? 2 : 14);
export const BLOOD_MIN_HOURS = 24;

export const offerRemaining = (l) => (l.offeredQuantity || 0) - (l.committedQuantity || 0) - (l.transferredQuantity || 0);

export function deriveListingStatus(current, { remaining, free }) {
  if (!AUTO_LISTING_STATUSES.includes(current)) return current; // PAUSED / WITHDRAWN are manual
  if (remaining <= 0) return 'EXHAUSTED';
  if (free <= 0) return 'UNAVAILABLE';
  return 'ACTIVE';
}

export const availableQuantity = (l, free) => Math.max(0, Math.min(offerRemaining(l), free));

// Medicine: first-expiry-first-out allocation over batches that have `free` (= quantity - reserved) units.
export function allocateFefo(batches, qty) {
  const sorted = batches
    .filter((b) => b.free > 0)
    .sort((a, b) => new Date(a.expiryDate) - new Date(b.expiryDate) || new Date(a.createdAt || 0) - new Date(b.createdAt || 0));
  let remaining = qty;
  const lines = [];
  for (const b of sorted) {
    if (remaining <= 0) break;
    const take = Math.min(b.free, remaining);
    lines.push({ batch: b, take });
    remaining -= take;
  }
  return { lines, shortfall: Math.max(0, remaining) };
}

// Blood issue / receipt check: the person must re-enter the bag numbers, and they must match the reserved set exactly.
const normUnit = (s) => String(s || '').trim().toUpperCase();
export function sameUnitSet(entered, expected) {
  const a = [...new Set((Array.isArray(entered) ? entered : String(entered || '').split(/[\s,;]+/)).map(normUnit).filter(Boolean))].sort();
  const b = [...new Set(expected.map(normUnit))].sort();
  return a.length === b.length && a.every((x, i) => x === b[i]);
}

// Parses an approved quantity: whole number 1..requested. Returns the quantity and the resulting request status.
export function approvalOutcome(requested, raw) {
  const qty = raw === undefined || raw === null || raw === '' ? requested : Number(raw);
  if (!Number.isInteger(qty) || qty < 1 || qty > requested) {
    const e = new Error(`Approved quantity must be a whole number between 1 and ${requested}`);
    e.statusCode = 400;
    throw e;
  }
  return { qty, status: qty < requested ? 'PARTIALLY_APPROVED' : 'APPROVED' };
}

// ---------------------------------------------------------------- privacy: what other hospitals may see of a listing
const pick = (o, keys) => Object.fromEntries(keys.filter((k) => o?.[k] !== undefined && o[k] !== null && o[k] !== '').map((k) => [k, o[k]]));

// Explicit WHITELIST. Nothing else (prices, supplier, batch numbers/quantities, stock totals, bag numbers, donor codes, internal ids) can leak,
// because nothing is copied unless it is named here.
export function toPublicListing(l, { hospital, live }) {
  return {
    _id: l._id,
    kind: l.kind,
    resourceType: l.resourceType,
    urgency: l.urgency,
    status: l.status,
    hospital: hospital ? pick(hospital, ['_id', 'name', 'code', 'city']) : null,
    medicine: l.kind === 'medicine' ? pick(l.medicine, ['name', 'genericName', 'strength', 'dosageForm', 'unit', 'manufacturer', 'categoryName']) : undefined,
    blood: l.kind === 'blood' ? pick(l.blood, ['bloodGroup', 'component']) : undefined,
    availableQuantity: live.available,
    nearestExpiry: live.nearestExpiry || null,
    batchCount: l.kind === 'medicine' ? live.batches || 0 : undefined,
    earliestCollection: l.kind === 'blood' ? live.earliestCollection || null : undefined,
    releaseStatus: l.kind === 'blood' ? 'Screening passed and released for issue' : undefined,
    notes: l.notes || undefined,
    createdAt: l.createdAt,
    updatedAt: l.updatedAt,
  };
}
