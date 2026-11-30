import mongoose from 'mongoose';
import tenantPlugin from '../lib/tenant.js';

// Who did what, when. Written by utils/audit.js. `hospital` is empty for Super Admin system actions.
const auditSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', index: true },
    userName: String,
    role: String,
    action: { type: String, required: true, index: true }, // e.g. medicine.create, request.approve
    entity: String, // Medicine, Batch, TransferRequest ...
    entityId: String,
    summary: String,
    details: mongoose.Schema.Types.Mixed,
    ip: String,
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);

auditSchema.index({ createdAt: -1 });
auditSchema.plugin(tenantPlugin);

export default mongoose.model('AuditLog', auditSchema);
