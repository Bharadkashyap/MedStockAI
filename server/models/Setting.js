import mongoose from 'mongoose';
import tenantPlugin from '../lib/tenant.js';

// One document PER HOSPITAL: pharmacy details and alert configuration
const settingSchema = new mongoose.Schema(
  {
    pharmacyName: { type: String, default: 'MedStock Pharmacy' },
    address: { type: String, default: '' },
    phone: { type: String, default: '' },
    gstin: { type: String, default: '' },
    nearExpiryDays: { type: Number, default: 90, min: 1 }, // "near expiry" window
    criticalExpiryDays: { type: Number, default: 30, min: 1 }, // "critical" window
    defaultLeadTimeDays: { type: Number, default: 5, min: 0 }, // used when supplier unknown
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
  { timestamps: true }
);

settingSchema.index({ hospital: 1 }, { unique: true, name: 'one_setting_per_hospital' });

settingSchema.plugin(tenantPlugin);

export default mongoose.model('Setting', settingSchema);
