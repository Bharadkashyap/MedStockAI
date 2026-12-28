import mongoose from 'mongoose';
import tenantPlugin from '../lib/tenant.js';
import softDeletePlugin from '../lib/softDelete.js';
import { NotificationBase } from './_collections.js';

const notificationSchema = new mongoose.Schema({
  type: { type: String, enum: ['low_stock', 'out_of_stock', 'near_expiry', 'expired', 'po_received', 'system', 'blood_low', 'blood_near_expiry', 'blood_expired', 'request', 'disposal', 'task', 'approval', 'exchange'], required: true },
  severity: { type: String, enum: ['info', 'warning', 'critical'], default: 'info' },
  title: { type: String, required: true },
  message: String,
  medicine: { type: mongoose.Schema.Types.ObjectId, ref: 'Medicine' },
  // dedupeKey makes sure the same alert is not created again and again
  dedupeKey: { type: String },
  // Who should see it: empty audience = everyone in the hospital. `user` = personal notification.
  audience: { type: [String], default: [] },
  user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  link: String,
  isRead: { type: Boolean, default: false },
});

notificationSchema.index({ createdAt: -1 });
notificationSchema.index(
  { hospital: 1, dedupeKey: 1 },
  { unique: true, partialFilterExpression: { recordType: 'notification', dedupeKey: { $type: 'string' } } }
);

notificationSchema.plugin(softDeletePlugin);
notificationSchema.plugin(tenantPlugin);

export default mongoose.models.Notification || NotificationBase.discriminator('Notification', notificationSchema, 'notification');
