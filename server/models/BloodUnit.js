import mongoose from 'mongoose';
import tenantPlugin from '../lib/tenant.js';

export const BLOOD_GROUPS = ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'];
export const BLOOD_COMPONENTS = ['Whole Blood', 'Packed Red Cells', 'Platelets', 'Fresh Frozen Plasma', 'Cryoprecipitate'];
// default shelf life (days) used when no expiry date is typed; always editable by the blood bank
export const SHELF_LIFE = { 'Whole Blood': 35, 'Packed Red Cells': 42, Platelets: 5, 'Fresh Frozen Plasma': 365, Cryoprecipitate: 365 };

// One document = one blood unit / bag, identified by its unit (bag) number.
const bloodUnitSchema = new mongoose.Schema(
  {
    unitNumber: { type: String, required: [true, 'Unit / bag number is required'], trim: true, uppercase: true },
    bloodGroup: { type: String, enum: BLOOD_GROUPS, required: [true, 'Blood group is required'] },
    component: { type: String, enum: BLOOD_COMPONENTS, default: 'Whole Blood' },
    volumeMl: { type: Number, default: 350, min: 1 },
    collectionDate: { type: Date, required: [true, 'Collection date is required'] },
    expiryDate: { type: Date, required: [true, 'Expiry date is required'] },
    donorRef: { type: String, trim: true }, // anonymised donor code, NOT a name
    storageLocation: { type: String, trim: true },
    // Screening / verification record. Units are only issuable after screening has passed.
    screening: {
      status: { type: String, enum: ['pending', 'passed', 'failed'], default: 'pending' },
      notes: String,
      verifiedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
      verifiedAt: Date,
    },
    status: { type: String, enum: ['available', 'reserved', 'dispatched', 'quarantined', 'disposed'], default: 'quarantined', index: true },
    reservedFor: { type: mongoose.Schema.Types.ObjectId, ref: 'TransferRequest' },
    // set when the unit came from another hospital
    source: { hospital: { type: mongoose.Schema.Types.ObjectId, ref: 'Hospital' }, hospitalName: String, request: { type: mongoose.Schema.Types.ObjectId, ref: 'TransferRequest' } },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  },
  { timestamps: true, collection: 'bloodinventory' }
);

bloodUnitSchema.index({ hospital: 1, unitNumber: 1 }, { unique: true });
bloodUnitSchema.index({ hospital: 1, bloodGroup: 1, component: 1, status: 1 });
bloodUnitSchema.plugin(tenantPlugin);

export default mongoose.models.BloodUnit || mongoose.model('BloodUnit', bloodUnitSchema);
