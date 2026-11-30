/**
 * Dedicated Google Gemini AI Service for MedStock AI
 * 
 * Provides an intelligent explanation and insights layer on top of
 * deterministic forecasting and inventory calculations.
 * 
 * Implements 6 core functionalities:
 * 1. AI Demand Forecast Explanation
 * 2. AI Medicine Expiry Risk Analysis
 * 3. AI Low Stock Insights
 * 4. AI Inventory Executive Summary
 * 5. AI Procurement Recommendation Explanation & Admin Justification Draft
 * 6. AI Inventory Assistant (Natural Language Q&A on authorized hospital data)
 * 
 * Architecture Rules:
 * - Gemini NEVER calculates inventory math, stock deductions, or reorder quantities.
 * - Gemini receives pre-calculated metrics and generates advisory explanations.
 * - Strict multi-tenant hospital isolation and zero-PHI enforcement.
 * - Resilient fallback to deterministic explanations when offline or unconfigured.
 */

import { GoogleGenAI } from '@google/genai';
import crypto from 'node:crypto';
import mongoose from 'mongoose';
import { getAiConfig } from '../config/aiConfig.js';
import AIPredictionLog from '../models/AIPredictionLog.js';

const PROMPT_VERSION = 'v2.0';

// ---- In-Memory Rate Limiter for Gemini Provider (Global across backend process) ----
class GeminiRateLimiter {
  constructor() {
    this.requests = [];
  }

  canMakeRequest(maxRpm) {
    const now = Date.now();
    const oneMinuteAgo = now - 60 * 1000;
    this.requests = this.requests.filter((ts) => ts > oneMinuteAgo);
    return this.requests.length < maxRpm;
  }

  recordRequest() {
    this.requests.push(Date.now());
  }

  getResetSeconds() {
    if (this.requests.length === 0) return 0;
    const oldest = this.requests[0];
    const diff = oldest + 60 * 1000 - Date.now();
    return Math.max(1, Math.ceil(diff / 1000));
  }
}

const rateLimiter = new GeminiRateLimiter();

// Lazy Gemini Client initialization
let cachedClient = null;
let cachedKey = null;

function getGeminiClient(apiKey) {
  if (!apiKey) return null;
  if (cachedClient && cachedKey === apiKey) {
    return cachedClient;
  }
  try {
    cachedClient = new GoogleGenAI({ apiKey });
    cachedKey = apiKey;
    return cachedClient;
  } catch (err) {
    console.error('[Gemini Service] Client initialization error:', err.message);
    return null;
  }
}

// ---- Data Sanitizer (Zero-PHI Protection) ----
export function sanitizeInventoryData(data) {
  if (!data || typeof data !== 'object') return {};

  const allowedScalars = [
    'name', 'medicineName', 'genericName', 'category', 'dosageForm', 'unit', 'strength',
    'currentStock', 'daysOfStock', 'reorderPoint', 'reorderLevel', 'suggestedOrder', 'suggestedQty',
    'safetyStock', 'leadTimeDays', 'priority', 'ratePerDay', 'dailyDemand', 'trend', 'observedDays',
    'method', 'batchNumber', 'expiryDate', 'daysLeft', 'expectedUnsold', 'risk',
    'riskPct', 'valueAtRisk', 'sold60', 'daysSinceLastSale', 'coverDays', 'stockValue',
    'supplier', 'unitCost', 'estimatedCost', 'onOrder', 'medicinesAnalysed', 'reorderCount',
    'stockoutCount', 'expiryCount', 'slowCount', 'totalValueAtRisk', 'hospitalName'
  ];

  const sanitized = {};

  for (const key of Object.keys(data)) {
    if (allowedScalars.includes(key)) {
      sanitized[key] = data[key];
    }
  }

  if (Array.isArray(data.weeklySeries)) {
    sanitized.weeklySeries = data.weeklySeries.slice(-8).map((w) => ({
      week: w.week || w.d,
      qty: Number(w.qty || 0),
    }));
  }

  if (Array.isArray(data.batches)) {
    sanitized.batches = data.batches.slice(0, 5).map((b) => ({
      batchNumber: b.batchNumber,
      expiryDate: b.expiryDate,
      daysLeft: b.daysLeft,
      quantity: b.quantity,
      expectedUnsold: b.expectedUnsold,
      valueAtRisk: b.valueAtRisk,
    }));
  }

  if (Array.isArray(data.criticalItems)) {
    sanitized.criticalItems = data.criticalItems.slice(0, 5).map((c) => ({
      name: c.name,
      currentStock: c.currentStock,
      daysOfStock: c.daysOfStock,
      priority: c.priority,
    }));
  }

  if (Array.isArray(data.highExpiryItems)) {
    sanitized.highExpiryItems = data.highExpiryItems.slice(0, 5).map((e) => ({
      name: e.name,
      batchNumber: e.batchNumber,
      daysLeft: e.daysLeft,
      valueAtRisk: e.valueAtRisk,
    }));
  }

  return sanitized;
}

// ---- Cache Key Generator ----
export function generateCacheKey({ hospitalId, insightType, medicineId, dataHash, model }) {
  const parts = [
    hospitalId ? String(hospitalId) : 'unscoped',
    insightType,
    medicineId ? String(medicineId) : 'general',
    dataHash,
    model,
    PROMPT_VERSION,
  ];
  return parts.join(':');
}

export function computeDataHash(data) {
  return crypto.createHash('sha256').update(JSON.stringify(data)).digest('hex').slice(0, 16);
}

// ---- Deterministic Fallback Generators ----
export function getDeterministicFallback(insightType, data) {
  const now = new Date().toISOString();
  const base = {
    isFallback: true,
    model: 'deterministic-rules',
    generatedAt: now,
    disclaimer: 'Advisory insights generated via local deterministic inventory logic. Professional clinical judgment is required.',
  };

  switch (insightType) {
    case 'forecast': {
      const rate = data.ratePerDay ?? data.dailyDemand ?? 0;
      const isRising = data.trend === 'rising' || Number(data.trend) > 0.05;
      const isFalling = data.trend === 'falling' || Number(data.trend) < -0.05;
      const method = data.method === 'holt' ? "Holt's linear exponential smoothing" : 'baseline historical average';

      return {
        ...base,
        summary: `Demand projected at approximately ${rate} units/day based on ${method}.`,
        clinicalRationale: isRising
          ? 'Weekly consumption shows an upward trajectory in recent hospital dispensing logs.'
          : isFalling
          ? 'Weekly consumption shows a declining trend; avoid excessive reordering.'
          : 'Demand has remained steady across recent dispensing intervals.',
        urgency: data.daysOfStock < 3 ? 'critical' : data.daysOfStock < 7 ? 'high' : data.daysOfStock < 14 ? 'medium' : 'low',
        prepareForHigherDemand: isRising || (data.daysOfStock !== null && data.daysOfStock < 7),
        demandDirection: isRising ? 'increase' : isFalling ? 'decrease' : 'stable',
        recommendedAction: data.daysOfStock < 7
          ? 'Initiate purchase order promptly to prevent hospital stockout.'
          : 'Continue standard inventory monitoring.',
        riskWarnings: data.daysOfStock < 5 ? [`Only ${data.daysOfStock} days of usable inventory remaining.`] : [],
      };
    }

    case 'expiry': {
      const daysLeft = data.daysLeft ?? 0;
      const risk = data.risk || (daysLeft <= 30 ? 'high' : daysLeft <= 60 ? 'medium' : 'low');
      const expectedUnsold = data.expectedUnsold ?? 0;
      return {
        ...base,
        summary: `Batch ${data.batchNumber || 'N/A'} has ${expectedUnsold} units at risk of expiring before consumption.`,
        clinicalRationale: `At current dispensing velocity, this batch cannot be fully consumed within the remaining ${daysLeft} days.`,
        urgency: risk === 'high' ? 'critical' : risk === 'medium' ? 'high' : 'medium',
        recommendedAction: expectedUnsold > 0
          ? 'Prioritize dispensing this batch via strict FEFO protocol, request supplier return/credit, or offer on emergency resource exchange.'
          : 'Monitor batch runout rate closely.',
        riskWarnings: [`Estimated value at risk: ₹${data.valueAtRisk || 0}`, `Days until expiry: ${daysLeft}`],
      };
    }

    case 'shortage': {
      const days = data.daysOfStock ?? 0;
      return {
        ...base,
        summary: `Stock shortage risk: ${data.currentStock || 0} units remaining (${days} days of cover).`,
        clinicalRationale: 'Usable stock has fallen below the calculated hospital safety buffer.',
        urgency: days <= 2 ? 'critical' : days <= 5 ? 'high' : 'medium',
        recommendedAction: 'Expedite replenishment order or request inter-hospital emergency transfer.',
        riskWarnings: [`Stockout projected within ${days} days if not replenished.`],
      };
    }

    case 'reorder': {
      const suggested = data.suggestedOrder ?? data.suggestedQty ?? 0;
      return {
        ...base,
        summary: `Recommended order quantity: ${suggested} units to maintain safety buffer.`,
        clinicalRationale: `Current stock (${data.currentStock || 0}) is below calculated reorder threshold (${data.reorderPoint || data.reorderLevel || 0}).`,
        urgency: data.priority === 'critical' ? 'critical' : data.priority === 'high' ? 'high' : 'medium',
        recommendedAction: `Create purchase order for ${suggested} units with verified lead-time supplier.`,
        justificationDraft: `Procurement of ${suggested} units of ${data.name || 'this medicine'} is urgently justified. Current stock has fallen to ${data.currentStock || 0} units, while daily consumption averages ${data.ratePerDay || data.dailyDemand || 0} units/day. Replenishment ensures uninterrupted inpatient care and protects clinical safety buffers.`,
        riskWarnings: [],
      };
    }

    case 'overview':
    default: {
      return {
        ...base,
        summary: 'Hospital inventory status summarized from current statistical calculations.',
        clinicalRationale: 'Automated review of stockout risks, near-expiry batches, and procurement recommendations.',
        urgency: (data.stockoutCount || 0) > 0 ? 'high' : 'low',
        recommendedAction: 'Review critical reorder alerts and near-expiry batches in the tabs below.',
        riskWarnings: [
          `Stockout alerts: ${data.stockoutCount || 0}`,
          `Batches with expiry risk: ${data.expiryCount || 0}`,
          `Total value at risk: ₹${data.totalValueAtRisk || 0}`,
        ],
      };
    }
  }
}

// ---- Prompt Builder ----
function buildPrompt(insightType, sanitizedData) {
  const jsonSchemaInstruction = `
Respond strictly with a single valid JSON object. Do not include markdown fences (\`\`\`json), raw prose, or explanations outside the JSON object.
`;

  switch (insightType) {
    case 'forecast':
      return `You are a Senior Clinical Hospital Pharmacy Specialist for MedStock AI.
Analyze this demand forecast data for ${sanitizedData.name || 'this medicine'} (${sanitizedData.dosageForm || ''} ${sanitizedData.strength || ''}):
Data:
- Daily Consumption Rate: ${sanitizedData.ratePerDay || sanitizedData.dailyDemand || 0} units/day
- Current Usable Stock: ${sanitizedData.currentStock} units
- Days of Stock Left: ${sanitizedData.daysOfStock} days
- Calculation Method: ${sanitizedData.method}
- Trend: ${sanitizedData.trend}

Instructions:
1. Explain why this medicine's future demand may increase or decrease in simple, plain language.
2. Suggest clearly whether the hospital should prepare for higher demand (true/false).
3. Provide practical advice for the pharmacy staff.
4. Output strictly valid JSON with these exact keys:
{
  "summary": "1 concise sentence explaining the forecast in simple language.",
  "clinicalRationale": "Clear 1-2 sentence explanation of why demand is moving up or down.",
  "urgency": "low" | "medium" | "high" | "critical",
  "prepareForHigherDemand": true | false,
  "demandDirection": "increase" | "decrease" | "stable",
  "recommendedAction": "1 practical operational recommendation.",
  "riskWarnings": ["Short risk alert 1", "Short risk alert 2"]
}
${jsonSchemaInstruction}`;

    case 'expiry':
      return `You are a Senior Clinical Hospital Pharmacy Specialist for MedStock AI.
Analyze this expiry risk assessment:
Data:
- Medicine: ${sanitizedData.name}
- Batch Number: ${sanitizedData.batchNumber}
- Days Remaining to Expiry: ${sanitizedData.daysLeft} days
- Batch Quantity: ${sanitizedData.quantity} units
- Projected Unsold Units at Expiry: ${sanitizedData.expectedUnsold} units
- Financial Value at Risk: ₹${sanitizedData.valueAtRisk}
- Calculated Risk Category: ${sanitizedData.risk}

Instructions:
1. Explain clearly why this batch has higher expiry risk based on consumption velocity vs shelf life.
2. Suggest practical actions to reduce medicine wastage (e.g. strict FEFO dispensing, supplier returns/credits, or emergency exchange listing).
3. NEVER calculate, alter, or fabricate expiry dates.
4. Output strictly valid JSON with these exact keys:
{
  "summary": "1 concise sentence highlighting the batch expiry risk.",
  "clinicalRationale": "Explanation of why units may remain unsold before expiry.",
  "urgency": "low" | "medium" | "high" | "critical",
  "recommendedAction": "Actionable steps to avoid financial loss and clinical wastage.",
  "riskWarnings": ["Warning 1", "Warning 2"]
}
${jsonSchemaInstruction}`;

    case 'shortage':
      return `You are a Senior Clinical Hospital Pharmacy Specialist for MedStock AI.
Analyze this stock shortage risk:
Data:
- Medicine: ${sanitizedData.name}
- Current Stock: ${sanitizedData.currentStock} units
- Days of Supply Remaining: ${sanitizedData.daysOfStock} days
- Reorder Point: ${sanitizedData.reorderPoint || sanitizedData.reorderLevel} units
- Lead Time: ${sanitizedData.leadTimeDays || 3} days
- Shortage Priority: ${sanitizedData.priority}

Instructions:
1. Explain why this medicine is at risk of shortage.
2. Explain the urgency and clinical consequences of running out.
3. Suggest appropriate replenishment actions. Do NOT recalculate reorder quantities.
4. Output strictly valid JSON with these exact keys:
{
  "summary": "1 concise sentence stating the shortage risk.",
  "clinicalRationale": "Why this shortage is occurring relative to daily usage and lead time.",
  "urgency": "low" | "medium" | "high" | "critical",
  "recommendedAction": "Immediate operational action.",
  "riskWarnings": ["Short risk alert 1", "Short risk alert 2"]
}
${jsonSchemaInstruction}`;

    case 'reorder':
      return `You are a Senior Clinical Hospital Pharmacy Specialist for MedStock AI.
Analyze this purchase recommendation:
Data:
- Medicine: ${sanitizedData.name}
- Category: ${sanitizedData.category || 'General'}
- Current Stock: ${sanitizedData.currentStock} units
- On Order: ${sanitizedData.onOrder || 0} units
- Reorder Level: ${sanitizedData.reorderLevel} units
- Daily Demand: ${sanitizedData.ratePerDay || sanitizedData.dailyDemand || 0} units/day
- Suggested Order Quantity: ${sanitizedData.suggestedOrder || sanitizedData.suggestedQty || 0} units
- Estimated Order Cost: ₹${sanitizedData.estimatedCost || 0}
- Supplier: ${sanitizedData.supplier || 'Primary Distributor'} (Lead time: ${sanitizedData.leadTimeDays || 3} days)
- Priority: ${sanitizedData.priority}

Instructions:
1. Explain why procurement is necessary based on past consumption, safety stock, and lead times.
2. Generate a professional draft procurement justification that a Hospital Admin or Pharmacist can use for purchase order approval.
3. Never automatically create or approve purchase orders.
4. Output strictly valid JSON with these exact keys:
{
  "summary": "1 concise sentence explaining the procurement need.",
  "clinicalRationale": "Detailed justification based on consumption rate, lead time, and stock exhaustion risk.",
  "urgency": "low" | "medium" | "high" | "critical",
  "recommendedAction": "Actionable procurement step.",
  "justificationDraft": "A professional 2-3 sentence administrative procurement justification memo ready for Hospital Admin approval.",
  "riskWarnings": ["Warning 1", "Warning 2"]
}
${jsonSchemaInstruction}`;

    case 'overview':
    default:
      return `You are a Senior Hospital Pharmacy Administrator for MedStock AI.
Analyze this comprehensive hospital inventory health snapshot:
Data:
- Hospital: ${sanitizedData.hospitalName || 'Authorized Hospital'}
- Total Medicines Monitored: ${sanitizedData.medicinesAnalysed || 0}
- Items Needing Reorder: ${sanitizedData.reorderCount || 0}
- Critical Stockout Alerts: ${sanitizedData.stockoutCount || 0}
- Batches with Expiry Risk: ${sanitizedData.expiryCount || 0}
- Total Value at Risk: ₹${sanitizedData.totalValueAtRisk || 0}
- Slow-Moving Items: ${sanitizedData.slowCount || 0}
- Top Critical Shortages: ${JSON.stringify(sanitizedData.criticalItems || [])}
- Top High-Risk Expiry Batches: ${JSON.stringify(sanitizedData.highExpiryItems || [])}

Instructions:
1. Generate an Executive Summary of hospital inventory condition understandable to Hospital Admins and Super Admins.
2. Highlight low-stock medicines, expiry risks, wastage trends, and urgent operational issues.
3. Provide prioritized recommendations for hospital leadership.
4. Output strictly valid JSON with these exact keys:
{
  "summary": "1-2 sentence high-level executive state of the hospital pharmacy inventory.",
  "clinicalRationale": "Analysis of key inventory vulnerabilities, wastage risks, and supply continuity.",
  "urgency": "low" | "medium" | "high" | "critical",
  "recommendedAction": "Top 2-3 leadership action items for procurement and inventory directors.",
  "riskWarnings": ["Key risk 1", "Key risk 2", "Key risk 3"]
}
${jsonSchemaInstruction}`;
  }
}

// ---- Clean JSON Parser Helper ----
function parseGeminiJson(rawText) {
  if (!rawText || typeof rawText !== 'string') return null;
  let cleaned = rawText.trim();
  if (cleaned.startsWith('```json')) {
    cleaned = cleaned.replace(/^```json\s*/, '').replace(/\s*```$/, '');
  } else if (cleaned.startsWith('```')) {
    cleaned = cleaned.replace(/^```\s*/, '').replace(/\s*```$/, '');
  }
  try {
    const parsed = JSON.parse(cleaned);
    if (parsed && typeof parsed === 'object') {
      const out = {
        summary: String(parsed.summary || '').trim(),
        clinicalRationale: String(parsed.clinicalRationale || '').trim(),
        urgency: ['low', 'medium', 'high', 'critical'].includes(parsed.urgency?.toLowerCase())
          ? parsed.urgency.toLowerCase()
          : 'medium',
        recommendedAction: String(parsed.recommendedAction || '').trim(),
        riskWarnings: Array.isArray(parsed.riskWarnings) ? parsed.riskWarnings.map(String) : [],
      };

      if (parsed.justificationDraft) {
        out.justificationDraft = String(parsed.justificationDraft).trim();
      }
      if (typeof parsed.prepareForHigherDemand === 'boolean') {
        out.prepareForHigherDemand = parsed.prepareForHigherDemand;
      }
      if (parsed.demandDirection) {
        out.demandDirection = String(parsed.demandDirection).trim();
      }

      return out;
    }
  } catch (err) {
    // Handled by caller
  }
  return null;
}

// ---- Main Gemini Service Function (Features 1 to 5) ----
/**
 * Generates or retrieves an intelligent AI explanation for inventory data.
 */
export async function getOrGenerateInsight({ hospitalId, userId, insightType, medicineId = null, data = {} }) {
  const config = getAiConfig();
  const sanitized = sanitizeInventoryData(data);
  const dataHash = computeDataHash(sanitized);
  const cacheKey = generateCacheKey({ hospitalId, insightType, medicineId, dataHash, model: config.model });

  // 1. Check Hospital-Isolated Cache in MongoDB
  if (mongoose.connection.readyState === 1) {
    try {
      const cached = await AIPredictionLog.findOne({ cacheKey, isFallback: false })
        .sort({ createdAt: -1 })
        .lean();

      if (cached) {
        const cacheAgeMinutes = (Date.now() - new Date(cached.createdAt).getTime()) / (60 * 1000);
        if (cacheAgeMinutes < config.cacheTtlMinutes) {
          return {
            ...cached.structuredInsight,
            fromCache: true,
            cachedAt: cached.createdAt,
            isFallback: false,
          };
        }
      }
    } catch (cacheErr) {
      // Non-fatal
    }
  }

  // 2. If unconfigured, immediately return deterministic fallback
  if (!config.isConfigured) {
    const fallback = getDeterministicFallback(insightType, sanitized);
    fallback.fallbackReason = 'GEMINI_NOT_CONFIGURED';
    return fallback;
  }

  // 3. Provider Rate Limit Check
  if (!rateLimiter.canMakeRequest(config.rpmLimit)) {
    const fallback = getDeterministicFallback(insightType, sanitized);
    fallback.fallbackReason = 'GEMINI_RATE_LIMITED';
    if (hospitalId && userId && mongoose.connection.readyState === 1) {
      AIPredictionLog.create({
        hospital: hospitalId,
        requestedBy: userId,
        insightType,
        medicine: medicineId || null,
        cacheKey,
        modelUsed: config.model,
        promptVersion: PROMPT_VERSION,
        inputPayloadHash: dataHash,
        structuredInsight: fallback,
        isFallback: true,
        fallbackReason: 'GEMINI_RATE_LIMITED',
        status: 'RATE_LIMITED',
      }).catch(() => {});
    }
    return fallback;
  }

  // 4. Call Gemini Provider with Timeout & Single Retry
  const client = getGeminiClient(config.apiKey);
  if (!client) {
    const fallback = getDeterministicFallback(insightType, sanitized);
    fallback.fallbackReason = 'CLIENT_INIT_FAILED';
    return fallback;
  }

  const prompt = buildPrompt(insightType, sanitized);
  const startTime = Date.now();
  let rawText = null;
  let lastError = null;

  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      rateLimiter.recordRequest();

      const timeoutPromise = new Promise((_, reject) => {
        setTimeout(() => reject(new Error('GEMINI_TIMEOUT')), config.timeoutMs);
      });

      const callPromise = client.models.generateContent({
        model: config.model,
        contents: prompt,
        config: {
          responseMimeType: 'application/json',
          temperature: 0.2,
        },
      });

      const response = await Promise.race([callPromise, timeoutPromise]);
      rawText = response.text;
      break;
    } catch (err) {
      lastError = err;
      const isTransient = err.message === 'GEMINI_TIMEOUT' || err.status === 503 || err.status === 429;
      if (attempt === 1 && isTransient) {
        await new Promise((res) => setTimeout(res, 1000));
        continue;
      }
      break;
    }
  }

  const latencyMs = Date.now() - startTime;

  // 5. Validate & Parse Gemini Response
  const parsed = parseGeminiJson(rawText);

  if (parsed && parsed.summary) {
    const result = {
      ...parsed,
      isFallback: false,
      model: config.model,
      generatedAt: new Date().toISOString(),
      disclaimer: 'Advisory insights generated via Google Gemini AI. Clinical and purchasing decisions must be verified by a licensed pharmacist.',
    };

    if (hospitalId && userId && mongoose.connection.readyState === 1) {
      AIPredictionLog.create({
        hospital: hospitalId,
        requestedBy: userId,
        insightType,
        medicine: medicineId || null,
        cacheKey,
        modelUsed: config.model,
        promptVersion: PROMPT_VERSION,
        inputPayloadHash: dataHash,
        structuredInsight: result,
        isFallback: false,
        latencyMs,
        status: 'SUCCESS',
      }).catch(() => {});
    }

    return result;
  }

  // 6. Fallback on Failure
  const fallbackReason = lastError?.message === 'GEMINI_TIMEOUT'
    ? 'TIMEOUT'
    : lastError?.status === 429
    ? 'QUOTA_EXCEEDED'
    : lastError?.status === 401 || lastError?.status === 403
    ? 'AUTHENTICATION_ERROR'
    : 'PROVIDER_ERROR';

  const fallback = getDeterministicFallback(insightType, sanitized);
  fallback.fallbackReason = fallbackReason;

  if (hospitalId && userId && mongoose.connection.readyState === 1) {
    AIPredictionLog.create({
      hospital: hospitalId,
      requestedBy: userId,
      insightType,
      medicine: medicineId || null,
      cacheKey,
      modelUsed: config.model,
      promptVersion: PROMPT_VERSION,
      inputPayloadHash: dataHash,
      structuredInsight: fallback,
      isFallback: true,
      fallbackReason,
      latencyMs,
      status: fallbackReason === 'TIMEOUT' ? 'TIMEOUT' : 'FALLBACK',
    }).catch(() => {});
  }

  return fallback;
}

// ---- Feature 6: AI Inventory Assistant ----
/**
 * Answers natural language inventory queries using strictly authorized hospital data.
 * 
 * @param {Object} params
 * @param {string} params.hospitalId
 * @param {Object} params.user
 * @param {string} params.question
 * @param {Object} params.inventoryContext - Authorized, pre-computed inventory metrics
 */
export async function askInventoryAssistant({ hospitalId, user, question, inventoryContext }) {
  const config = getAiConfig();
  const qClean = String(question || '').trim();

  if (!qClean) {
    return {
      answer: 'Please enter a question about your hospital inventory.',
      intent: 'empty',
      suggestedFollowUps: ['Which medicines have the highest expiry risk?', 'Which medicines may run out soon?'],
      isFallback: true,
    };
  }

  // Sanitize context: allow only aggregate summaries, top shortage/expiry lists
  const sanitizedContext = {
    hospitalName: inventoryContext.hospitalName || 'Your Hospital Pharmacy',
    totalMedicines: inventoryContext.medicinesAnalysed || 0,
    reorderCount: inventoryContext.reorderCount || 0,
    stockoutCount: inventoryContext.stockoutCount || 0,
    expiryCount: inventoryContext.expiryCount || 0,
    totalValueAtRisk: inventoryContext.totalValueAtRisk || 0,
    topStockouts: (inventoryContext.stockout || []).slice(0, 8).map((s) => ({
      name: s.name,
      currentStock: s.currentStock,
      daysOfStock: s.daysOfStock,
      dailyDemand: s.dailyDemand,
      risk: s.risk,
    })),
    topExpiries: (inventoryContext.expiry || []).slice(0, 8).map((e) => ({
      name: e.name,
      batchNumber: e.batchNumber,
      expiryDate: e.expiryDate,
      daysLeft: e.daysLeft,
      quantity: e.quantity,
      expectedUnsold: e.expectedUnsold,
      valueAtRisk: e.valueAtRisk,
      risk: e.risk,
    })),
    topReorders: (inventoryContext.reorder || []).slice(0, 8).map((r) => ({
      name: r.name,
      currentStock: r.currentStock,
      suggestedQty: r.suggestedQty,
      priority: r.priority,
      supplier: r.supplier,
    })),
  };

  // Deterministic Fallback if Gemini unconfigured or rate limited
  const runFallbackAssistant = () => {
    const qLower = qClean.toLowerCase();
    if (qLower.includes('expiry') || qLower.includes('expire')) {
      const items = sanitizedContext.topExpiries.slice(0, 3);
      if (!items.length) {
        return {
          answer: 'Good news: There are currently no medicines identified at high risk of expiring unsold.',
          intent: 'expiry_query',
          suggestedFollowUps: ['Which medicines may run out soon?', 'Summarize this hospital inventory condition.'],
          isFallback: true,
        };
      }
      const list = items.map((i) => `• ${i.name} (Batch ${i.batchNumber}): ~${i.expectedUnsold} units may expire in ${i.daysLeft} days (₹${i.valueAtRisk} at risk)`).join('\n');
      return {
        answer: `Top medicines currently at risk of expiring:\n${list}\n\nRecommended Action: Prioritize dispensing these batches first under FEFO protocol, or consider returning them to the supplier.`,
        intent: 'expiry_query',
        suggestedFollowUps: ['What actions should the hospital take to reduce wastage?', 'Which medicines may run out soon?'],
        isFallback: true,
      };
    }

    if (qLower.includes('run out') || qLower.includes('stockout') || qLower.includes('shortage')) {
      const items = sanitizedContext.topStockouts.slice(0, 3);
      if (!items.length) {
        return {
          answer: 'Current inventory levels are stable. No medicines are currently at high risk of stocking out.',
          intent: 'stockout_query',
          suggestedFollowUps: ['Which medicines have the highest expiry risk?', 'Summarize this hospital inventory condition.'],
          isFallback: true,
        };
      }
      const list = items.map((i) => `• ${i.name}: ${i.currentStock} units left (${i.daysOfStock} days of supply remaining at ${i.dailyDemand}/day)`).join('\n');
      return {
        answer: `Medicines at risk of running out soon:\n${list}\n\nRecommended Action: Initiate purchase orders immediately to avoid disruptions in patient care.`,
        intent: 'stockout_query',
        suggestedFollowUps: ['Why is my medicine showing low stock?', 'Summarize this hospital inventory condition.'],
        isFallback: true,
      };
    }

    if (qLower.includes('wastage') || qLower.includes('reduce')) {
      return {
        answer: `To reduce medicine wastage at ${sanitizedContext.hospitalName}:\n1. Enforce strict First-Expiry-First-Out (FEFO) dispensing across all pharmacy counters.\n2. Monitor the ${sanitizedContext.expiryCount} batches with near-expiry flags (₹${sanitizedContext.totalValueAtRisk} total value at risk).\n3. For batches with low turnover, initiate supplier returns at least 60 days prior to expiry.\n4. Utilize the MedStock Emergency Resource Exchange to transfer surplus near-expiry stock to partner hospitals.`,
        intent: 'wastage_guidance',
        suggestedFollowUps: ['Which medicines have the highest expiry risk?', 'Which medicines may run out soon?'],
        isFallback: true,
      };
    }

    // Default overview response
    return {
      answer: `Inventory Overview for ${sanitizedContext.hospitalName}:\n• Total Medicines Monitored: ${sanitizedContext.totalMedicines}\n• Reorder Recommendations: ${sanitizedContext.reorderCount}\n• Critical Stockout Alerts: ${sanitizedContext.stockoutCount}\n• Expiry Risk Alerts: ${sanitizedContext.expiryCount} (Total Value at Risk: ₹${sanitizedContext.totalValueAtRisk})\n\nOverall Status: Urgent attention recommended on ${sanitizedContext.stockoutCount} shortage alert(s).`,
      intent: 'summary_query',
      suggestedFollowUps: ['Which medicines have the highest expiry risk?', 'Which medicines may run out soon?', 'What actions should the hospital take to reduce wastage?'],
      isFallback: true,
    };
  };

  if (!config.isConfigured || !rateLimiter.canMakeRequest(config.rpmLimit)) {
    return runFallbackAssistant();
  }

  const client = getGeminiClient(config.apiKey);
  if (!client) return runFallbackAssistant();

  const prompt = `You are the MedStock AI Intelligent Hospital Pharmacy Assistant.
You assist authorized hospital pharmacists and administrators by answering questions about their authorized hospital inventory.

Authorized Hospital Context:
- Hospital: ${sanitizedContext.hospitalName}
- Total Medicines Monitored: ${sanitizedContext.totalMedicines}
- Reorder Alerts: ${sanitizedContext.reorderCount}
- Critical Stockouts: ${sanitizedContext.stockoutCount}
- Near-Expiry Batches: ${sanitizedContext.expiryCount}
- Financial Value at Risk: ₹${sanitizedContext.totalValueAtRisk}
- Top Stockout Items: ${JSON.stringify(sanitizedContext.topStockouts)}
- Top Expiry Items: ${JSON.stringify(sanitizedContext.topExpiries)}
- Top Reorder Recommendations: ${JSON.stringify(sanitizedContext.topReorders)}

User Question: "${qClean}"

Guidelines:
1. Answer strictly using the authorized hospital data above. Do not invent medicines or external data.
2. If the user asks about a specific medicine present in the data, explain its exact stock, days left, or expiry details.
3. If the question asks about something not in the data, state clearly that the record is not in the active alerts for this hospital.
4. Keep the answer clear, professional, concise (2-4 paragraphs maximum), and actionable for hospital staff.
5. Provide 2-3 short relevant follow-up questions the user might ask.
6. Output strictly valid JSON with these exact keys:
{
  "answer": "Detailed, professional answer in markdown format.",
  "intent": "short intent tag (e.g. expiry_query, shortage_query, summary, wastage_advice)",
  "suggestedFollowUps": ["Follow up question 1?", "Follow up question 2?"]
}
Do not include markdown fences (\`\`\`json) outside the JSON.`;

  try {
    rateLimiter.recordRequest();
    const timeoutPromise = new Promise((_, reject) => setTimeout(() => reject(new Error('GEMINI_TIMEOUT')), config.timeoutMs));
    const callPromise = client.models.generateContent({
      model: config.model,
      contents: prompt,
      config: {
        responseMimeType: 'application/json',
        temperature: 0.2,
      },
    });

    const res = await Promise.race([callPromise, timeoutPromise]);
    let cleaned = res.text.trim();
    if (cleaned.startsWith('```json')) cleaned = cleaned.replace(/^```json\s*/, '').replace(/\s*```$/, '');
    else if (cleaned.startsWith('```')) cleaned = cleaned.replace(/^```\s*/, '').replace(/\s*```$/, '');

    const parsed = JSON.parse(cleaned);
    if (parsed && parsed.answer) {
      return {
        answer: String(parsed.answer).trim(),
        intent: String(parsed.intent || 'general').trim(),
        suggestedFollowUps: Array.isArray(parsed.suggestedFollowUps) ? parsed.suggestedFollowUps.map(String) : [],
        isFallback: false,
        model: config.model,
      };
    }
    return runFallbackAssistant();
  } catch (err) {
    console.warn('[Gemini Assistant] API call failed, using fallback:', err.message);
    return runFallbackAssistant();
  }
}
