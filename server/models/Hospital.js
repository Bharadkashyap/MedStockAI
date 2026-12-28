import mongoose from 'mongoose';

// A registered hospital (the "tenant"). NOT tenant-scoped itself.
// Lifecycle: pending -> approved <-> suspended -> deactivated   (or pending -> rejected)
const departmentSchema = new mongoose.Schema({
  name: { type: String, required: true, trim: true },
  headName: { type: String, trim: true },
  phone: { type: String, trim: true },
});

const hospitalSettingsSchema = new mongoose.Schema(
  {
    pharmacyName: { type: String, default: 'MedStock Pharmacy' },
    addressLine1: { type: String, default: '', trim: true, maxlength: [150, 'Address Line 1 cannot exceed 150 characters'] },
    addressLine2: { type: String, default: '', trim: true, maxlength: [150, 'Address Line 2 cannot exceed 150 characters'] },
    address: { type: String, default: '' },
    phone: { type: String, default: '' },
    gstin: { type: String, default: '' },
    nearExpiryDays: { type: Number, default: 90, min: 1 },
    criticalExpiryDays: { type: Number, default: 30, min: 1 },
    defaultLeadTimeDays: { type: Number, default: 5, min: 0 },
    safetyStockDays: { type: Number, default: 7, min: 0 },
    forecastHorizonDays: { type: Number, default: 30, min: 7, max: 90 },
    emailNotifications: {
      enabled: { type: Boolean, default: true },
      medicineAlerts: { type: Boolean, default: true },
      bloodAlerts: { type: Boolean, default: true },
      exchangeAlerts: { type: Boolean, default: true },
      procurementAlerts: { type: Boolean, default: true },
      securityAlerts: { type: Boolean, default: true },
      discrepancyAlerts: { type: Boolean, default: true },
      automatedReports: {
        enabled: { type: Boolean, default: true },
        frequency: { type: String, enum: ['daily', 'weekly'], default: 'daily' },
        recipients: [{ type: String, trim: true, lowercase: true }],
        lastSentAt: Date,
      },
    },
  },
  { _id: false }
);

const hospitalSchema = new mongoose.Schema(
  {
    name: { type: String, required: [true, 'Hospital name is required'], trim: true },
    code: { type: String, unique: true, uppercase: true, trim: true }, // short public code e.g. SCH-RJK
    registrationNumber: { type: String, trim: true }, // government / clinical establishment licence
    type: { type: String, enum: ['Government', 'Private', 'Trust / Charitable', 'Medical College', 'Clinic / Nursing home'], default: 'Private' },
    addressLine1: { type: String, trim: true, maxlength: [150, 'Address Line 1 cannot exceed 150 characters'] },
    addressLine2: { type: String, trim: true, maxlength: [150, 'Address Line 2 cannot exceed 150 characters'] },
    address: { type: String, trim: true },
    city: { type: String, trim: true },
    state: { type: String, trim: true },
    country: { type: String, default: 'India', trim: true },
    pincode: { type: String, trim: true },
    phone: { type: String, trim: true },
    email: { type: String, lowercase: true, trim: true },
    hasBloodBank: { type: Boolean, default: true },
    departments: [departmentSchema],
    settings: { type: hospitalSettingsSchema, default: () => ({}) },
    status: { type: String, enum: ['pending', 'approved', 'suspended', 'deactivated', 'rejected'], default: 'pending', index: true },
    statusReason: String,
    statusChangedAt: Date,
    statusChangedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    approvedAt: Date,
  },
  { timestamps: true, collection: 'hospitals' }
);

hospitalSchema.pre('save', function (next) {
  if (this.addressLine1 || this.addressLine2) {
    this.address = [this.addressLine1, this.addressLine2].filter(Boolean).join(', ');
  } else if (this.address && !this.addressLine1) {
    this.addressLine1 = this.address;
  }
  if (this.settings) {
    if (this.settings.addressLine1 || this.settings.addressLine2) {
      this.settings.address = [this.settings.addressLine1, this.settings.addressLine2].filter(Boolean).join(', ');
    } else if (this.settings.address && !this.settings.addressLine1) {
      this.settings.addressLine1 = this.settings.address;
    }
  }
  if (typeof next === 'function') next();
});

export default mongoose.models.Hospital || mongoose.model('Hospital', hospitalSchema);
