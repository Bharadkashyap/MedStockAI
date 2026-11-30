import mongoose from 'mongoose';

// A registered hospital (the "tenant"). NOT tenant-scoped itself.
// Lifecycle: pending -> approved <-> suspended -> deactivated   (or pending -> rejected)
const departmentSchema = new mongoose.Schema({
  name: { type: String, required: true, trim: true },
  headName: { type: String, trim: true },
  phone: { type: String, trim: true },
});

const hospitalSchema = new mongoose.Schema(
  {
    name: { type: String, required: [true, 'Hospital name is required'], trim: true },
    code: { type: String, unique: true, uppercase: true, trim: true }, // short public code e.g. SCH-RJK
    registrationNumber: { type: String, trim: true }, // government / clinical establishment licence
    type: { type: String, enum: ['Government', 'Private', 'Trust / Charitable', 'Medical College', 'Clinic / Nursing home'], default: 'Private' },
    address: { type: String, trim: true },
    city: { type: String, trim: true },
    state: { type: String, trim: true },
    pincode: { type: String, trim: true },
    phone: { type: String, trim: true },
    email: { type: String, lowercase: true, trim: true },
    hasBloodBank: { type: Boolean, default: true },
    departments: [departmentSchema],
    status: { type: String, enum: ['pending', 'approved', 'suspended', 'deactivated', 'rejected'], default: 'pending', index: true },
    statusReason: String,
    statusChangedAt: Date,
    statusChangedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    approvedAt: Date,
  },
  { timestamps: true }
);

export default mongoose.model('Hospital', hospitalSchema);
