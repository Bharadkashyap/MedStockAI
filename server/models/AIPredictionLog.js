import mongoose from 'mongoose';
import tenantPlugin from '../lib/tenant.js';

const aiPredictionLogSchema = new mongoose.Schema(
  {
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
  },
  { timestamps: true }
);

// Hospital-isolated multi-tenant plugin
aiPredictionLogSchema.plugin(tenantPlugin);

// Compound index for fast cache lookup within a hospital context
aiPredictionLogSchema.index({ hospital: 1, cacheKey: 1, createdAt: -1 });

export default mongoose.model('AIPredictionLog', aiPredictionLogSchema);
