import mongoose from 'mongoose';
import tenantPlugin from '../lib/tenant.js';
import { MedicineCatalogBase } from './_collections.js';

// A Medicine is the "product definition". Actual stock lives in Batch documents (discriminator in `medicines`).
const medicineSchema = new mongoose.Schema({
  name: { type: String, required: [true, 'Medicine name is required'], trim: true },
  genericName: { type: String, trim: true },
  category: { type: mongoose.Schema.Types.ObjectId, ref: 'Category', required: [true, 'Category is required'] },
  manufacturer: { type: String, trim: true },
  dosageForm: {
    type: String,
    enum: ['Tablet', 'Capsule', 'Syrup', 'Injection', 'Ointment', 'Drops', 'Inhaler', 'Powder', 'Other'],
    default: 'Tablet',
  },
  strength: { type: String, trim: true }, // e.g. 500 mg
  unit: { type: String, enum: ['strip', 'bottle', 'vial', 'tube', 'box', 'pack', 'piece', 'tablet', 'capsule'], default: 'strip' },
  mrp: { type: Number, required: [true, 'MRP is required'], min: [0, 'MRP cannot be negative'] }, // selling price per strip / unit
  // Packaging & Loose Tablet Sale Configuration
  allowLooseSale: { type: Boolean, default: false },
  baseUnit: { type: String, enum: ['Tablet', 'Capsule'], default: 'Tablet' },
  unitsPerStrip: { type: Number, default: 1, min: [1, 'Units per strip must be at least 1'] },
  stripsPerBox: { type: Number, min: [1, 'Strips per box must be at least 1'] },
  stripSellingPrice: { type: Number, min: [0, 'Strip selling price cannot be negative'] },
  tabletSellingPrice: { type: Number, min: [0, 'Tablet selling price cannot be negative'] },
  gstPercent: { type: Number, default: 12, min: 0, max: 28 },
  reorderLevel: { type: Number, default: 20, min: [0, 'Reorder level cannot be negative'] },
  barcode: { type: String, trim: true }, // scanned QR / barcode (unique per hospital, see index below)
  rack: { type: String, trim: true }, // physical location in the store
  prescriptionRequired: { type: Boolean, default: false },
  description: { type: String, trim: true },
  isActive: { type: Boolean, default: true },
});

medicineSchema.index(
  { hospital: 1, name: 1, strength: 1, manufacturer: 1 },
  { unique: true, partialFilterExpression: { recordType: 'medicine' } }
);
medicineSchema.index(
  { hospital: 1, barcode: 1 },
  { unique: true, partialFilterExpression: { recordType: 'medicine', barcode: { $type: 'string' } } }
);

medicineSchema.plugin(tenantPlugin);

export default mongoose.models.Medicine || MedicineCatalogBase.discriminator('Medicine', medicineSchema, 'medicine');
