import mongoose from 'mongoose';
import softDeletePlugin from '../lib/softDelete.js';
import { SystemRecordBase } from './_collections.js';

const statusHistorySchema = new mongoose.Schema(
  {
    previousStatus: { type: String, required: true },
    newStatus: { type: String, required: true },
    note: { type: String, default: '' },
    changedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    changedByName: { type: String, default: 'System' },
    changedAt: { type: Date, default: Date.now },
  },
  { _id: true }
);

const systemErrorSchema = new mongoose.Schema({
  incidentId: { type: String, required: true },
  fingerprint: { type: String, required: true, index: true },
  statusCode: { type: Number, default: 500, index: true },
  errorType: { type: String, default: 'Error', index: true },
  message: { type: String, required: true },
  severity: {
    type: String,
    enum: ['low', 'medium', 'high', 'critical'],
    default: 'medium',
    index: true,
  },
  status: {
    type: String,
    enum: ['unresolved', 'investigating', 'resolved', 'ignored'],
    default: 'unresolved',
    index: true,
  },
  endpoint: { type: String, index: true },
  method: { type: String, default: 'GET' },
  requestId: { type: String, index: true },
  module: { type: String, default: 'System', index: true },
  operation: { type: String },

  // Context & User Identity
  user: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  userRole: { type: String },
  userEmail: { type: String },
  hospital: { type: mongoose.Schema.Types.ObjectId, ref: 'Hospital', index: true },
  hospitalName: { type: String },

  // Technical Diagnostics & Environment
  stackTrace: { type: String },
  serverEnv: { type: String, default: process.env.NODE_ENV || 'production' },
  nodeVersion: { type: String, default: process.version },
  databaseStatus: { type: String, default: 'connected' },
  durationMs: { type: Number, default: 0 },
  requestBody: { type: mongoose.Schema.Types.Mixed },
  requestQuery: { type: mongoose.Schema.Types.Mixed },
  ipAddress: { type: String },
  userAgent: { type: String },

  // Aggregation & Repeated Occurrences
  occurrenceCount: { type: Number, default: 1 },
  firstSeenAt: { type: Date, default: Date.now, index: true },
  lastSeenAt: { type: Date, default: Date.now, index: true },

  // Resolution & Audit History
  resolutionNote: { type: String },
  resolvedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  resolvedByName: { type: String },
  resolvedAt: { type: Date, index: true },
  isProtected: { type: Boolean, default: false, index: true },
  protectionReason: { type: String, default: null },
  history: [statusHistorySchema],
});

// Indexes for high performance filtering and dashboard statistics
systemErrorSchema.index({ incidentId: 1 }, { unique: true, partialFilterExpression: { recordType: 'system_error' } });
systemErrorSchema.index({ recordType: 1, status: 1, severity: 1, lastSeenAt: -1 });
systemErrorSchema.index({ recordType: 1, hospital: 1, lastSeenAt: -1 });
systemErrorSchema.index({ recordType: 1, module: 1, lastSeenAt: -1 });
systemErrorSchema.index({ recordType: 1, statusCode: 1, lastSeenAt: -1 });
systemErrorSchema.index({ recordType: 1, isDeleted: 1, status: 1, resolvedAt: 1 });
systemErrorSchema.plugin(softDeletePlugin);

export default mongoose.models.SystemError || SystemRecordBase.discriminator('SystemError', systemErrorSchema, 'system_error');
