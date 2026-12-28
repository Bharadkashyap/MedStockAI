import mongoose from 'mongoose';
import tenantPlugin from '../lib/tenant.js';
import softDeletePlugin from '../lib/softDelete.js';
import { SystemRecordBase } from './_collections.js';

const aiPredictionLogSchema = new mongoose.Schema({
  requestedBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true,
  },
  insightType: {
    type: String,
    enum: ['forecast', 'expiry', 'shortage', 'reorder', 'wastage', 'overview'],
    required: true,
    index: true,
  },
  medicine: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Medicine',
    index: true,
  },
  cacheKey: {
    type: String,
    index: true,
  },
  modelUsed: {
    type: String,
    default: 'gemini-2.0-flash',
  },
  promptVersion: {
    type: String,
    default: 'v1.0',
  },
  inputPayloadHash: {
    type: String,
  },
  structuredInsight: {
    type: mongoose.Schema.Types.Mixed,
    required: true,
  },
  isFallback: {
    type: Boolean,
    default: false,
  },
  fallbackReason: {
    type: String,
    default: null,
  },
  latencyMs: {
    type: Number,
    default: 0,
  },
  status: {
    type: String,
    enum: ['SUCCESS', 'RATE_LIMITED', 'TIMEOUT', 'PROVIDER_ERROR', 'FALLBACK'],
    default: 'SUCCESS',
  },
});

// Hospital-isolated multi-tenant plugin
aiPredictionLogSchema.plugin(softDeletePlugin);
aiPredictionLogSchema.plugin(tenantPlugin);

// Compound index for fast cache lookup within a hospital context
aiPredictionLogSchema.index({ recordType: 1, hospital: 1, cacheKey: 1, createdAt: -1 });

export default mongoose.models.AIPredictionLog || SystemRecordBase.discriminator('AIPredictionLog', aiPredictionLogSchema, 'ai_prediction');
