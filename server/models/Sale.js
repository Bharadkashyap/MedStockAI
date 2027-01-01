import mongoose from 'mongoose';
import tenantPlugin from '../lib/tenant.js';

// One line per BATCH sold (so a bill for 120 strips may produce 2 lines if it spans 2 batches)
const lineSchema = new mongoose.Schema({
  medicine: { type: mongoose.Schema.Types.ObjectId, ref: 'Medicine', required: true },
  batch: { type: mongoose.Schema.Types.ObjectId, ref: 'Batch', required: true },
  medicineName: String,
  batchNumber: String,
  expiryDate: Date,
  quantity: { type: Number, required: true, min: 1 }, // base inventory units deducted (e.g. tablets when loose-enabled)
  billingUnit: { type: String, enum: ['strip', 'tablet', 'unit'], default: 'unit' },
  billedQuantity: { type: Number, min: 1 }, // e.g. 2 strips or 5 tablets
  unitLabel: String, // e.g. 'strip', 'tablet', 'capsule', 'bottle'
  unitPrice: Number, // price per billed unit (strip price or tablet price)
  unitsPerStrip: { type: Number, default: 1 },
  mrp: { type: Number, required: true },
  gstPercent: { type: Number, default: 0 },
  costPrice: { type: Number, default: 0 },
  lineTotal: {  type: Number,  required: true  },
});

const saleSchema = new mongoose.Schema(
  {
    invoiceNumber: { type: String, required: true },
    customerName: { type: String, trim: true, default: 'Walk-in customer' },
    customerPhone: { type: String, trim: true },
    items: [lineSchema],
    subtotal: Number, // sum of line totals (MRP is GST-inclusive)
    discount: { type: Number, default: 0 },
    gstAmount: Number, // GST contained in the total
    total: Number,
    costTotal: Number, // purchase cost of the goods sold (for profit reports)
    paymentMethod: { type: String, enum: ['cash', 'upi', 'card'], default: 'cash' },
    soldBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    status: { type: String, enum: ['completed', 'cancelled'], default: 'completed', index: true },
    cancelledAt: Date,
    cancelledBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    cancelReason: { type: String, trim: true },
    // Stops the same bill being submitted twice (double click / network retry)
    idempotencyKey: { type: String },
  },
  { timestamps: true }
);

saleSchema.index({ createdAt: -1 });
saleSchema.index({ hospital: 1, invoiceNumber: 1 }, { unique: true });
saleSchema.index({ hospital: 1, idempotencyKey: 1 }, { unique: true, partialFilterExpression: { idempotencyKey: { $type: 'string' } } });

saleSchema.plugin(tenantPlugin);

export default mongoose.model('Sale', saleSchema);
