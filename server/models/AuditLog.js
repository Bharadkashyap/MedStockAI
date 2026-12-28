import mongoose from 'mongoose';
import tenantPlugin from '../lib/tenant.js';
import softDeletePlugin from '../lib/softDelete.js';
import { classifyAuditCategory } from '../config/retention.js';
import { SystemRecordBase } from './_collections.js';

// Who did what, when. Stored in `systemrecords` via discriminator. `hospital` is empty for Super Admin system actions.
const auditSchema = new mongoose.Schema({
  user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', index: true },
  userName: String,
  role: String,
  action: { type: String, required: true, index: true }, // e.g. medicine.create, request.approve
  logCategory: { type: String, enum: ['user_activity', 'system_audit'], index: true },
  entity: String, // Medicine, Batch, TransferRequest ...
  entityId: String,
  summary: String,
  details: mongoose.Schema.Types.Mixed,
  ip: String,
  isProtected: { type: Boolean, default: false, index: true },
  protectionReason: { type: String, default: null },
});

auditSchema.pre('save', function () {
  if (!this.logCategory) {
    this.logCategory = classifyAuditCategory(this);
  }
});

auditSchema.pre('insertMany', function (next, docs) {
  for (const d of Array.isArray(docs) ? docs : [docs]) {
    if (d && !d.logCategory) {
      d.logCategory = classifyAuditCategory(d);
    }
  }
  if (typeof next === 'function') next();
});

auditSchema.index({ createdAt: -1 });
auditSchema.index({ recordType: 1, isDeleted: 1, logCategory: 1, createdAt: -1 });
auditSchema.plugin(softDeletePlugin);
auditSchema.plugin(tenantPlugin);

export default mongoose.models.AuditLog || SystemRecordBase.discriminator('AuditLog', auditSchema, 'audit');
