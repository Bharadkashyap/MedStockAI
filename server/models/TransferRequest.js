import mongoose from 'mongoose';
import { ResourceExchangeBase } from './_collections.js';

// A direct request from one hospital to another for medicine or blood (stored in `resourceexchange`).
// NOT tenant-scoped by plugin because two hospitals are involved: fromHospital = requester, toHospital = donor.
const stamp = { type: Date, default: Date.now };
const timelineSchema = new mongoose.Schema({
  status: String,
  action: String,
  by: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  byName: String,
  role: String,
  hospital: { type: mongoose.Schema.Types.ObjectId, ref: 'Hospital' },
  note: String,
  at: stamp,
}, { _id: false });

const transferSchema = new mongoose.Schema({
  requestNumber: { type: String, required: true },
  type: { type: String, enum: ['medicine', 'blood'], required: true, index: true },
  fromHospital: { type: mongoose.Schema.Types.ObjectId, ref: 'Hospital', required: true, index: true },
  toHospital: { type: mongoose.Schema.Types.ObjectId, ref: 'Hospital', required: true, index: true },
  urgency: { type: String, enum: ['routine', 'urgent', 'emergency'], default: 'routine' },
  status: { type: String, enum: ['pending', 'accepted', 'rejected', 'cancelled', 'processing', 'dispatched', 'received'], default: 'pending', index: true },
  requiredBy: Date,
  note: String,
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },

  // ---- medicine request ----
  medicine: {
    donorMedicine: { type: mongoose.Schema.Types.ObjectId }, // medicine _id in the DONOR hospital
    name: String, genericName: String, strength: String, dosageForm: String, unit: String, manufacturer: String, categoryName: String,
    mrp: Number, gstPercent: Number,
    quantity: Number,
  },
  // ---- blood request ----
  blood: { bloodGroup: String, component: String, units: Number },

  approvedQuantity: Number, // units of medicine / blood units that the donor Hospital Admin approved
  // donor staff (Pharmacist / Blood Bank Staff) response: a recommendation, not a final approval
  staffResponse: { decision: { type: String, enum: ['can_fulfill', 'partial', 'cannot'] }, offeredQuantity: Number, note: String, by: { type: mongoose.Schema.Types.ObjectId, ref: 'User' }, at: Date },
  assignedTo: { type: mongoose.Schema.Types.ObjectId, ref: 'User' }, // donor-side staff assigned by the Hospital Admin
  approvedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  approvedAt: Date,
  rejectionReason: String,
  reservedUnits: [{ type: mongoose.Schema.Types.ObjectId, ref: 'BloodUnit' }],

  dispatch: {
    by: { type: mongoose.Schema.Types.ObjectId, ref: 'User' }, at: Date, note: String,
    lines: [{ batchNumber: String, expiryDate: Date, quantity: Number, purchasePrice: Number, mrp: Number, manufactureDate: Date }],
    units: [{ unitNumber: String, bloodGroup: String, component: String, volumeMl: Number, collectionDate: Date, expiryDate: Date, donorRef: String }],
  },
  received: { by: { type: mongoose.Schema.Types.ObjectId, ref: 'User' }, at: Date, note: String },
  timeline: [timelineSchema],
});

transferSchema.index(
  { recordType: 1, requestNumber: 1 },
  { name: 'uniq_direct_transfer_number', unique: true, partialFilterExpression: { recordType: 'direct_transfer' } }
);
transferSchema.index({ createdAt: -1 });

export default mongoose.models.TransferRequest || ResourceExchangeBase.discriminator('TransferRequest', transferSchema, 'direct_transfer');
