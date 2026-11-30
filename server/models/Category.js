import mongoose from 'mongoose';
import tenantPlugin from '../lib/tenant.js';

const categorySchema = new mongoose.Schema(
  {
    name: { type: String, required: [true, 'Category name is required'], trim: true },
    description: { type: String, trim: true },
  },
  { timestamps: true }
);

categorySchema.index({ hospital: 1, name: 1 }, { unique: true });

categorySchema.plugin(tenantPlugin);

export default mongoose.model('Category', categorySchema);
