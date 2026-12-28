import mongoose from 'mongoose';
import tenantPlugin from '../lib/tenant.js';
import { SupplierBase } from './_collections.js';

const itemSchema = new mongoose.Schema({
  medicine: { type: mongoose.Schema.Types.ObjectId, ref: 'Medicine', required: true },
  quantity: { type: Number, required: true, min: [1, 'Quantity must be at least 1'] },
  unitPrice: { type: Number, required: true, min: 0 },
  receivedQuantity: { type: Number, default: 0 },
  batchNumber: String, // filled when the order is received
  expiryDate: Date,
});

const purchaseOrderSchema = new mongoose.Schema({
  poNumber: { type: String, required: true },
  supplier: { type: mongoose.Schema.Types.ObjectId, ref: 'Supplier', required: true },
  items: { type: [itemSchema], validate: [(v) => v.length > 0, 'Add at least one medicine'] },
  // 'receiving' is a short-lived lock state that prevents double receiving
  status: { type: String, enum: ['draft', 'ordered', 'receiving', 'received', 'cancelled'], default: 'draft' },
  totalAmount: { type: Number, default: 0 },
  expectedDate: Date,
  notes: String,
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  receivedAt: Date,
  receivedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
});

purchaseOrderSchema.index(
  { hospital: 1, poNumber: 1 },
  { unique: true, partialFilterExpression: { recordType: 'purchase_order' } }
);

purchaseOrderSchema.plugin(tenantPlugin);

export default mongoose.models.PurchaseOrder || SupplierBase.discriminator('PurchaseOrder', purchaseOrderSchema, 'purchase_order');
