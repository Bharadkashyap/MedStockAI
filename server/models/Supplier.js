import mongoose from 'mongoose';
import tenantPlugin from '../lib/tenant.js';

const supplierSchema = new mongoose.Schema(
  {
    name: { type: String, required: [true, 'Supplier name is required'], trim: true },
    contactPerson: { type: String, trim: true },
    phone: { type: String, required: [true, 'Phone is required'], trim: true },
    email: { type: String, lowercase: true, trim: true },
    address: { type: String, trim: true },
    gstNumber: { type: String, trim: true, uppercase: true },
    drugLicense: { type: String, trim: true },
    paymentTerms: { type: String, default: '30 days credit' },
    leadTimeDays: { type: Number, default: 3, min: 0 }, // used by the AI reorder logic
    isActive: { type: Boolean, default: true },
  },
  { timestamps: true }
);

supplierSchema.index({ hospital: 1, name: 1 }, { unique: true });

supplierSchema.plugin(tenantPlugin);

export default mongoose.model('Supplier', supplierSchema);
