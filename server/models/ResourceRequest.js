import mongoose from 'mongoose';
import { KINDS, OPEN_STATUSES, REQUEST_STATUS, RESOURCE_TYPES, URGENCIES } from '../utils/exchangeRules.js';

// A request from hospital A (requester) for a resource listed by hospital B (owner).
// NOT tenant-scoped by the plugin because two hospitals are involved; controllers check which side the user belongs to
// (ownerHospital / requesterHospital) on every read and write.
const stamp = { type: Date, default: Date.now };
const timelineSchema = new mongoose.Schema({
  status: String, action: String,
  by: { type: mongoose.Schema.Types.ObjectId, ref: 'User' }, byName: String, role: String,
  hospital: { type: mongoose.Schema.Types.ObjectId, ref: 'Hospital' },
  note: String, at: stamp,
}, { _id: false });

const who = { by: { type: mongoose.Schema.Types.ObjectId, ref: 'User' }, byName: String, at: Date };

const requestSchema = new mongoose.Schema(
  {
    requestNumber: { type: String, unique: true, required: true },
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
    transfer: { type: mongoose.Schema.Types.ObjectId, ref: 'ResourceTransfer' },
    timeline: [timelineSchema],
  },
  { timestamps: true }
);

// a hospital cannot hold two open requests for the same listing (also stops double-submits)
requestSchema.index({ listing: 1, requesterHospital: 1 }, { unique: true, partialFilterExpression: { isOpen: true } });
requestSchema.index({ requesterHospital: 1, idempotencyKey: 1 }, { unique: true, partialFilterExpression: { idempotencyKey: { $type: 'string' } } });
requestSchema.index({ ownerHospital: 1, status: 1, createdAt: -1 });
requestSchema.index({ requesterHospital: 1, status: 1, createdAt: -1 });

export const isOpenStatus = (s) => OPEN_STATUSES.includes(s);
export default mongoose.model('ResourceRequest', requestSchema);
