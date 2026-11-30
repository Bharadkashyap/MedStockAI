import mongoose from 'mongoose';
import tenantPlugin from '../lib/tenant.js';

// Auto-increment counters for invoice and PO numbers (one set per hospital)
const counterSchema = new mongoose.Schema({ key: { type: String, required: true }, seq: { type: Number, default: 0 } });
counterSchema.index({ hospital: 1, key: 1 }, { unique: true });

counterSchema.plugin(tenantPlugin);

export default mongoose.model('Counter', counterSchema);
