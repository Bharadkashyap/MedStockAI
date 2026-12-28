import mongoose from 'mongoose';
import tenantPlugin from '../lib/tenant.js';
import { SystemRecordBase } from './_collections.js';

// Auto-increment counters for invoice and PO numbers (one set per hospital, stored in `systemrecords`)
const counterSchema = new mongoose.Schema({ key: { type: String, required: true }, seq: { type: Number, default: 0 } });
counterSchema.index(
  { hospital: 1, key: 1 },
  { unique: true, partialFilterExpression: { recordType: 'counter' } }
);

counterSchema.plugin(tenantPlugin);

export default mongoose.models.Counter || SystemRecordBase.discriminator('Counter', counterSchema, 'counter');
