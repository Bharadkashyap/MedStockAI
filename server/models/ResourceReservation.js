import mongoose from 'mongoose';
import tenantPlugin from '../lib/tenant.js';
import { KINDS } from '../utils/exchangeRules.js';

// One row per reserved line of an approved request: a batch quantity (medicine) or one blood bag.
// `hospital` (plugin) is the OWNER whose stock is held. ACTIVE rows are what the completion step moves;
// RELEASED rows record reservations that were given back (cancelled request), CONSUMED rows the ones that were transferred.
const reservationSchema = new mongoose.Schema(
  {
    request: { type: mongoose.Schema.Types.ObjectId, ref: 'ResourceRequest', required: true, index: true },
    listing: { type: mongoose.Schema.Types.ObjectId, ref: 'ResourceListing', required: true },
    kind: { type: String, enum: KINDS, required: true },
    status: { type: String, enum: ['ACTIVE', 'CONSUMED', 'RELEASED'], default: 'ACTIVE', index: true },
    quantity: { type: Number, required: true, min: 1 }, // medicine: units from the batch; blood: always 1
    // medicine line
    medicine: mongoose.Schema.Types.ObjectId,
    batch: { type: mongoose.Schema.Types.ObjectId, ref: 'Batch' },
    batchNumber: String, manufactureDate: Date,
    // blood line (traceability: the exact bag)
    bloodUnit: { type: mongoose.Schema.Types.ObjectId, ref: 'BloodUnit' },
    unitNumber: String, bloodGroup: String, component: String, volumeMl: Number, collectionDate: Date, donorRef: String,
    expiryDate: Date,
    releasedReason: String, releasedAt: Date, consumedAt: Date,
  },
  { timestamps: true }
);

reservationSchema.index({ hospital: 1, request: 1, status: 1 });
reservationSchema.plugin(tenantPlugin);

export default mongoose.model('ResourceReservation', reservationSchema);
