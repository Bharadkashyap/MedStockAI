import mongoose from 'mongoose';

// ONE system-wide document, managed by the Super Admin (not tenant-scoped).
// Holds defaults for new hospitals, notification rules and alert thresholds.
const systemSettingSchema = new mongoose.Schema(
  {
    key: { type: String, default: 'system', unique: true },
    // defaults copied into a hospital's own settings when it is approved
    defaultNearExpiryDays: { type: Number, default: 90, min: 1 },
    defaultCriticalExpiryDays: { type: Number, default: 30, min: 1 },
    // blood alert thresholds (apply to every hospital)
    bloodLowStockThreshold: { type: Number, default: 5, min: 0 }, // available units per blood group
    bloodNearExpiryDays: { type: Number, default: 7, min: 1 },
    // notification rules
    notifyOnLowStock: { type: Boolean, default: true },
    notifyOnExpiry: { type: Boolean, default: true },
    notifyOnBloodShortage: { type: Boolean, default: true },
    notifyOnNewRequest: { type: Boolean, default: true },
    pendingRequestAlertHours: { type: Number, default: 24, min: 1 }, // a request pending longer than this is flagged "overdue"
    requireAdminApprovalForTransfers: { type: Boolean, default: true }, // policy (always on in this version, shown for transparency)
    requestSeq: { type: Number, default: 0 },
    lastAlertScanAt: Date,
  },
  { timestamps: true }
);

export default mongoose.model('SystemSetting', systemSettingSchema);
