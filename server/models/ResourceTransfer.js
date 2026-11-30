import mongoose from 'mongoose';
import { KINDS, TRANSFER_STATUS } from '../utils/exchangeRules.js';

// The physical movement of an approved request. Created when the owner marks the request READY_FOR_TRANSFER.
// Its own status keeps dispatch, receipt and final completion apart:
//   READY -> IN_TRANSIT (owner dispatched) -> RECEIVED (requester confirmed receipt) -> COMPLETED (stock movements posted, once)
// Stock moves ONLY on the RECEIVED -> COMPLETED step (see completeTransfer in exchangeRequestController.js).
// NOT tenant-scoped: both hospitals are involved.
const actor = { by: { type: mongoose.Schema.Types.ObjectId, ref: 'User' }, byName: String, at: Date };

const transferSchema = new mongoose.Schema(
  {
    request: { type: mongoose.Schema.Types.ObjectId, ref: 'ResourceRequest', required: true, unique: true },
    requestNumber: String,
    kind: { type: String, enum: KINDS, required: true },
    ownerHospital: { type: mongoose.Schema.Types.ObjectId, ref: 'Hospital', required: true },
    requesterHospital: { type: mongoose.Schema.Types.ObjectId, ref: 'Hospital', required: true },
    status: { type: String, enum: Object.values(TRANSFER_STATUS), default: 'READY', index: true },
    ready: { ...actor, note: String, issueChecks: { screeningVerified: Boolean, labelsVerified: Boolean } },
    dispatch: { ...actor, handoverTo: String, note: String, coldChainConfirmed: Boolean },
    receipt: { ...actor, note: String, conditionOk: Boolean, labelsVerified: Boolean, coldChainOk: Boolean },
    completion: { ...actor, note: String },
    // markers written in the same transaction as the stock movements, so a movement can never be applied twice
    stockOutDone: { type: Boolean, default: false },
    stockInDone: { type: Boolean, default: false },
  },
  { timestamps: true }
);

transferSchema.index({ ownerHospital: 1, status: 1 });
transferSchema.index({ requesterHospital: 1, status: 1 });

export default mongoose.model('ResourceTransfer', transferSchema);
