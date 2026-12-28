import mongoose from 'mongoose';
import { KINDS, OPEN_STATUSES, REQUEST_STATUS, RESOURCE_TYPES, TRANSFER_STATUS, URGENCIES } from '../utils/exchangeRules.js';
import { ResourceExchangeBase } from './_collections.js';

// A request from hospital A (requester) for a resource listed by hospital B (owner), stored in `resourceexchange`.
// Embeds `reservations[]` (reserved batch/bag lines) and `transfer` (1:1 dispatch/receipt/completion lifecycle).
// NOT tenant-scoped by plugin because two hospitals are involved; controllers check ownerHospital/requesterHospital.
const stamp = { type: Date, default: Date.now };
const timelineSchema = new mongoose.Schema({
  status: String, action: String,
  by: { type: mongoose.Schema.Types.ObjectId, ref: 'User' }, byName: String, role: String,
  hospital: { type: mongoose.Schema.Types.ObjectId, ref: 'Hospital' },
  note: String, at: stamp,
}, { _id: false });

const who = { by: { type: mongoose.Schema.Types.ObjectId, ref: 'User' }, byName: String, at: Date };

const reservationLineSchema = new mongoose.Schema({
  listing: { type: mongoose.Schema.Types.ObjectId, ref: 'ResourceListing' },
  hospital: { type: mongoose.Schema.Types.ObjectId, ref: 'Hospital' },
  kind: { type: String, enum: KINDS, required: true },
  status: { type: String, enum: ['ACTIVE', 'CONSUMED', 'RELEASED'], default: 'ACTIVE' },
  quantity: { type: Number, required: true, min: 1 },
  medicine: mongoose.Schema.Types.ObjectId,
  batch: { type: mongoose.Schema.Types.ObjectId, ref: 'Batch' },
  batchNumber: String, manufactureDate: Date,
  bloodUnit: { type: mongoose.Schema.Types.ObjectId, ref: 'BloodUnit' },
  unitNumber: String, bloodGroup: String, component: String, volumeMl: Number, collectionDate: Date, donorRef: String,
  expiryDate: Date,
  releasedReason: String, releasedAt: Date, consumedAt: Date,
});

const embeddedTransferSchema = new mongoose.Schema({
  status: { type: String, enum: Object.values(TRANSFER_STATUS), default: 'READY' },
  ready: { ...who, note: String, issueChecks: { screeningVerified: Boolean, labelsVerified: Boolean } },
  dispatch: { ...who, handoverTo: String, note: String, coldChainConfirmed: Boolean },
  receipt: { ...who, note: String, conditionOk: Boolean, labelsVerified: Boolean, coldChainOk: Boolean },
  completion: { ...who, note: String },
  stockOutDone: { type: Boolean, default: false },
  stockInDone: { type: Boolean, default: false },
});

const requestSchema = new mongoose.Schema({
  requestNumber: { type: String, required: true },
  kind: { type: String, enum: KINDS, required: true, index: true },
  resourceType: { type: String, enum: Object.keys(RESOURCE_TYPES), required: true },
  listing: { type: mongoose.Schema.Types.ObjectId, ref: 'ResourceListing', required: true, index: true },
  ownerHospital: { type: mongoose.Schema.Types.ObjectId, ref: 'Hospital', required: true },
  requesterHospital: { type: mongoose.Schema.Types.ObjectId, ref: 'Hospital', required: true },
  status: { type: String, enum: Object.values(REQUEST_STATUS), default: 'PENDING', index: true },
  isOpen: { type: Boolean, default: true }, // false in REJECTED / COMPLETED / CANCELLED
  // what was asked for (a snapshot, so history stays readable even if the listing changes)
  medicine: { name: String, genericName: String, strength: String, dosageForm: String, unit: String, manufacturer: String, categoryName: String },
  blood: { bloodGroup: String, component: String },
  requestedQuantity: { type: Number, required: true, min: 1 },
  approvedQuantity: { type: Number, default: 0, min: 0 },
  urgency: { type: String, enum: URGENCIES, default: 'routine' },
  reason: { type: String, required: [true, 'Reason is required'], trim: true, maxlength: 1000 }, // clinical need in general terms, never patient identifiers
  contact: { name: { type: String, trim: true }, phone: { type: String, trim: true }, notes: { type: String, trim: true, maxlength: 500 } },
  requiredBy: Date,
  compatibilityAcknowledged: Boolean, // blood only: the requester accepts that group alone is not compatibility
  idempotencyKey: String,
  requestedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  requestedByName: String,
  review: who,
  decision: { ...who, note: String, rejectionReason: String },
  cancellation: { ...who, side: String, reason: String },
  readyAt: Date, dispatchedAt: Date, completedAt: Date,
  reservations: { type: [reservationLineSchema], default: [] },
  transfer: { type: embeddedTransferSchema, default: undefined },
  timeline: [timelineSchema],
});

requestSchema.index(
  { recordType: 1, requestNumber: 1 },
  { name: 'uniq_exchange_request_number', unique: true, partialFilterExpression: { recordType: 'exchange_request' } }
);
// a hospital cannot hold two open requests for the same listing (also stops double-submits)
requestSchema.index(
  { listing: 1, requesterHospital: 1 },
  { unique: true, partialFilterExpression: { recordType: 'exchange_request', isOpen: true } }
);
requestSchema.index(
  { requesterHospital: 1, idempotencyKey: 1 },
  { unique: true, partialFilterExpression: { recordType: 'exchange_request', idempotencyKey: { $type: 'string' } } }
);
requestSchema.index({ ownerHospital: 1, status: 1, createdAt: -1 });
requestSchema.index({ requesterHospital: 1, status: 1, createdAt: -1 });

export const isOpenStatus = (s) => OPEN_STATUSES.includes(s);
export default mongoose.models.ResourceRequest || ResourceExchangeBase.discriminator('ResourceRequest', requestSchema, 'exchange_request');
