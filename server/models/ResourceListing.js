import mongoose from 'mongoose';
import tenantPlugin from '../lib/tenant.js';
import { BLOOD_COMPONENTS, BLOOD_GROUPS } from './BloodUnit.js';
import { KINDS, LISTING_STATUS, RESOURCE_TYPES, URGENCIES } from '../utils/exchangeRules.js';
import { ResourceExchangeBase } from './_collections.js';

// A resource a hospital has EXPLICITLY chosen to share through the Emergency Resource Exchange (in `resourceexchange`).
// Tenant-scoped: `hospital` (added by the plugin) is the OWNER. Other hospitals only ever read it through
// utils/exchangeRules.js -> toPublicListing (a whitelist), never the raw document.
//
// Quantities:  offeredQuantity    what the owner put on offer
//              committedQuantity  approved for requests, reserved, not yet transferred
//              transferredQuantity completed transfers
//              still on offer = offered - committed - transferred; live availability also depends on real stock.
const listingSchema = new mongoose.Schema({
  kind: { type: String, enum: KINDS, required: true, index: true },
  resourceType: { type: String, enum: Object.keys(RESOURCE_TYPES), required: true, index: true },
  urgency: { type: String, enum: URGENCIES, default: 'routine' },
  status: { type: String, enum: Object.values(LISTING_STATUS), default: 'ACTIVE', index: true },
  // one open listing per physical stock pool, so an item can never be offered twice at the same time
  resourceKey: { type: String, required: true }, // med:<medicineId> | blood:<group>:<component>
  isOpen: { type: Boolean, default: true }, // false once withdrawn
  offeredQuantity: { type: Number, required: [true, 'Quantity is required'], min: [1, 'Quantity must be at least 1'] },
  committedQuantity: { type: Number, default: 0, min: 0 },
  transferredQuantity: { type: Number, default: 0, min: 0 },
  // public attributes only: NO price, supplier or batch data is ever stored on a listing
  medicine: { medicineId: mongoose.Schema.Types.ObjectId, name: String, genericName: String, strength: String, dosageForm: String, unit: String, manufacturer: String, categoryName: String },
  blood: { bloodGroup: { type: String, enum: BLOOD_GROUPS }, component: { type: String, enum: BLOOD_COMPONENTS } },
  notes: { type: String, trim: true, maxlength: [500, 'Notes can be at most 500 characters'] },
  transferInstructions: { type: String, trim: true, maxlength: [500, 'Instructions can be at most 500 characters'] }, // shown to the requester after approval
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
});

listingSchema.index(
  { hospital: 1, resourceKey: 1 },
  { unique: true, partialFilterExpression: { recordType: 'listing', isOpen: true } }
);
listingSchema.index({ recordType: 1, isOpen: 1, status: 1, kind: 1, createdAt: -1 });
listingSchema.plugin(tenantPlugin);

export default mongoose.models.ResourceListing || ResourceExchangeBase.discriminator('ResourceListing', listingSchema, 'listing');
