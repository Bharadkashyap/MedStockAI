import mongoose from 'mongoose';
import softDeletePlugin from '../lib/softDelete.js';
import { NotificationBase } from './_collections.js';

const emailLogSchema = new mongoose.Schema({
  hospital: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Hospital',
    index: true,
    default: null,
  },
  recipient: {
    type: String,
    required: true,
    lowercase: true,
    trim: true,
    index: true,
  },
  recipientName: {
    type: String,
    trim: true,
  },
  subject: {
    type: String,
    required: true,
    trim: true,
  },
  template: {
    type: String,
    required: true,
    index: true,
  },
  status: {
    type: String,
    enum: ['sent', 'failed', 'simulated'],
    default: 'sent',
    index: true,
  },
  error: {
    type: String,
  },
  messageId: {
    type: String,
  },
  hasAttachment: {
    type: Boolean,
    default: false,
  },
  metadata: {
    type: mongoose.Schema.Types.Mixed,
    default: {},
  },
});

emailLogSchema.index({ createdAt: -1 });
emailLogSchema.index({ recordType: 1, hospital: 1, createdAt: -1 });
emailLogSchema.plugin(softDeletePlugin);

export default mongoose.models.EmailLog || NotificationBase.discriminator('EmailLog', emailLogSchema, 'email_log');
