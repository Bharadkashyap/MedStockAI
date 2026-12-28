import mongoose from 'mongoose';
import tenantPlugin from '../lib/tenant.js';
import { InventoryBase } from './_collections.js';

// Staff REPORT damaged / expired / unsuitable stock; only the Hospital Admin FINALISES the disposal (stored in `inventory`).
const disposalSchema = new mongoose.Schema({
  kind: { type: String, enum: ['medicine', 'blood'], required: true },
  reason: { type: String, enum: ['damaged', 'expired', 'failed_screening', 'unsuitable', 'other'], required: true },
  note: String,
  status: { type: String, enum: ['pending', 'approved', 'rejected'], default: 'pending', index: true },
  // medicine
  batch: { type: mongoose.Schema.Types.ObjectId, ref: 'Batch' },
  medicine: { type: mongoose.Schema.Types.ObjectId, ref: 'Medicine' },
  medicineName: String,
  batchNumber: String,
  quantity: Number,
  valueAtCost: Number,
  // blood
  bloodUnit: { type: mongoose.Schema.Types.ObjectId, ref: 'BloodUnit' },
  unitNumber: String,
  bloodGroup: String,
  component: String,
  reportedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  decidedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  decidedAt: Date,
  decisionNote: String,
});

disposalSchema.index({ createdAt: -1 });
disposalSchema.plugin(tenantPlugin);

export default mongoose.models.Disposal || InventoryBase.discriminator('Disposal', disposalSchema, 'disposal');
