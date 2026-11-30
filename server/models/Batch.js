import mongoose from 'mongoose';
import tenantPlugin from '../lib/tenant.js';

// Stock is ALWAYS stored batch-wise. One medicine -> many batches.
const batchSchema = new mongoose.Schema(
  {
    medicine: { type: mongoose.Schema.Types.ObjectId, ref: 'Medicine', required: true, index: true },
    batchNumber: { type: String, required: [true, 'Batch number is required'], trim: true, uppercase: true },
    manufactureDate: Date,
    expiryDate: { type: Date, required: [true, 'Expiry date is required'], index: true },
    purchasePrice: { type: Number, required: [true, 'Purchase price is required'], min: 0 },
    mrp: { type: Number, required: true, min: 0 },
    quantity: { type: Number, required: true, min: [0, 'Stock cannot go negative'] }, // current stock
    initialQuantity: { type: Number, required: true, min: 0 },
    // Units promised to another hospital through the Emergency Resource Exchange (approved but not yet transferred).
    // Still counted in `quantity`, but they cannot be sold, written off or promised twice (see deductBatch in utils/inventory.js).
    reservedQuantity: { type: Number, default: 0, min: 0 },
    status: { type: String, enum: ['active', 'quarantined', 'recalled'], default: 'active', index: true },
    isQuarantined: { type: Boolean, default: false },
    supplier: { type: mongoose.Schema.Types.ObjectId, ref: 'Supplier' },
    purchaseOrder: { type: mongoose.Schema.Types.ObjectId, ref: 'PurchaseOrder' },
    receivedDate: { type: Date, default: Date.now },
  },
  { timestamps: true }
);

// The same batch number cannot be duplicated for the same medicine
batchSchema.index({ hospital: 1, medicine: 1, batchNumber: 1 }, { unique: true });

batchSchema.plugin(tenantPlugin);

export default mongoose.model('Batch', batchSchema);
