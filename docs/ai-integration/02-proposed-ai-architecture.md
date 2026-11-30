# 02 - Proposed AI Architecture: MedStock AI

## Architectural Philosophy
In hospital pharmacy inventory management, numerical reliability and clinical safety are paramount. An LLM (Large Language Model) must **never** be used to calculate raw quantities, inventory balances, financial values, or reorder levels, because LLMs are prone to arithmetic hallucinations.

MedStock AI adopts a **Hybrid Two-Tier Architecture**:
1. **Tier 1: Quantitative / Statistical Engine (Deterministic & ML)**: Computes accurate time-series forecasts, safety stock levels, reorder points, and expiry timelines using mathematical formulas and statistical algorithms.
2. **Tier 2: Generative Intelligence Layer (Google Gemini LLM)**: Ingests the structured quantitative outputs from Tier 1, combines them with hospital-specific context, and produces natural language executive summaries, clinical reasoning, risk justifications, and conversational pharmacy assistant responses.

```
+-------------------------------------------------------------------------------------------------+
|                                        FRONTEND (React + Vite)                                  |
|   - AI Insights Dashboard   - Purchase Recommendation Drawer   - Natural Language Pharmacy Chat  |
+-------------------------------------------------+-----------------------------------------------+
                                                  | HTTPS / JWT
                                                  v
+-------------------------------------------------------------------------------------------------+
|                                  MERN BACKEND (Node.js + Express)                               |
|                                                                                                 |
|   +-----------------------------------------------------------------------------------------+   |
|   | Authentication & Multi-Tenant Isolation Middleware (tenantPlugin: hospitalId scoped)    |   |
|   +-----------------------------------------------------------------------------------------+   |
|                                                  |                                              |
|                                                  v                                              |
|   +-----------------------------------------------------------------------------------------+   |
|   |                                  aiController.js                                        |   |
|   +----------------------------------------------+------------------------------------------+   |
|                          |                                               |                      |
|                          v                                               v                      |
|       +------------------------------------+          +------------------------------------+    |
|       |     forecastingService.js          |          |        geminiService.js            |    |
|       |  (Mathematical & ML Engine)        |          |  (Generative Reasoning Layer)      |    |
|       +------------------------------------+          +------------------------------------+    |
|         - Exponential Smoothing / Holt                  - Official @google/genai SDK            |
|         - Dynamic Safety Stock Calculation              - System Instruction Prompts            |
|         - Expiry Risk Timeline Analysis                 - Structured JSON Output Validation     |
|         - Supplier Lead Time Evaluation                 - Rate Limiter & Fallback Circuit       |
|                          |                                               |                      |
|                          +-----------------------+-----------------------+                      |
|                                                  |                                              |
|                                                  v                                              |
|   +-----------------------------------------------------------------------------------------+   |
|   |                                   MongoDB Atlas                                         |   |
|   |   - Medicines, Batches, Sales, Purchases (Scoped by hospitalId)                         |   |
|   |   - AIPredictionLog & AIConversationHistory (Audit & Caching)                           |   |
|   +-----------------------------------------------------------------------------------------+   |
+-------------------------------------------------------------------------------------------------+
                                                  |
                                                  v Outbound API Call (No PHI, Aggregates only)
                                 +---------------------------------+
                                 |     Google Gemini API Engine    |
                                 |  (gemini-2.0-flash free tier)   |
                                 +---------------------------------+
```

---

## Service Layer Breakdown

### 1. `server/routes/aiRoutes.js`
Exposes authenticated, role-guarded endpoints under `/api/ai/`:
* `GET /api/ai/overview`: Returns current inventory health metrics, top shortage risks, and an AI executive summary.
* `GET /api/ai/forecast/:medicineId`: Returns weekly quantitative forecast and Gemini-powered demand interpretation.
* `GET /api/ai/recommendations`: Returns deterministic purchase orders supplemented by AI supplier negotiation & priority advice.
* `POST /api/ai/ask`: Conversational endpoint allowing authorized pharmacy staff to query hospital inventory data in natural language.
* `GET /api/ai/report-summary`: Generates a monthly wastage & inventory health briefing for hospital administrators.

### 2. `server/services/forecastingService.js` (Tier 1)
* Responsible for raw data extraction and numerical execution.
* Operates completely offline without external API latency or cost.
* Extends existing Holt's smoothing into seasonal decomposition and Croston's method for intermittent demand (common in rare medicines).
* Emits a strictly structured **Analytics Payload**:
  ```json
  {
    "medicineName": "Amoxicillin 500mg",
    "historicalWeeklyAverage": 42.5,
    "projectedWeeklyDemand": 58.0,
    "confidenceInterval": [49.2, 66.8],
    "currentStock": 30,
    "daysOfCover": 3.6,
    "reorderPoint": 50,
    "suggestedOrder": 120,
    "riskLevel": "HIGH",
    "nearExpiryStock": 0
  }
  ```

### 3. `server/services/geminiService.js` (Tier 2)
* Built on the official `@google/genai` Node.js SDK.
* Takes the Tier 1 Analytics Payload as structured context.
* Formats a zero-shot or few-shot system prompt instructing Gemini to act as a **Senior Clinical Pharmacy Inventory Specialist**.
* Strictly enforces JSON schema validation on Gemini's response (using Gemini's native `responseSchema` or Zod).
* Implements caching via MongoDB to prevent redundant LLM invocations for identical daily analytics.
* Handles timeouts (5-second hard limit) with graceful degradation to Tier 1 default text if the API is unreachable.

### 4. `server/models/AIPredictionLog.js` (Audit & History)
Every AI invocation is logged to MongoDB for traceability:
```javascript
const aiPredictionLogSchema = new mongoose.Schema({
  hospitalId: { type: mongoose.Schema.Types.ObjectId, ref: 'Hospital', required: true, index: true },
  requestedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  actionType: { type: String, enum: ['DEMAND_FORECAST', 'MONTHLY_SUMMARY', 'REORDER_EXPLANATION', 'QUERY'], required: true },
  entityId: { type: mongoose.Schema.Types.ObjectId, ref: 'Medicine' },
  modelUsed: { type: String, default: 'gemini-2.0-flash' },
  inputTokens: Number,
  outputTokens: Number,
  promptSummary: String, // Cleaned, zero-PHI summary of context sent
  generatedOutput: mongoose.Schema.Types.Mixed,
  latencyMs: Number,
  status: { type: String, enum: ['SUCCESS', 'FALLBACK_TRIGGERED', 'RATE_LIMITED', 'ERROR'] },
  createdAt: { type: Date, default: Date.now, expires: '90d' } // Auto-prune after 90 days
});
```

---

## Safety & Decision Boundary
1. **Advisory Role Only**: AI suggestions never directly trigger purchase orders, stock deductions, or financial transactions. A human pharmacist or hospital admin must review and confirm any recommendation.
2. **Transparent Timestamping**: Every AI-generated output displayed on the UI includes a `"Generated on [timestamp] by Gemini AI"` tag and a `"Review calculations"` drawer showing raw mathematical inputs.
3. **Graceful Fallback**: If the Gemini API fails (rate limit 429, timeout, network error), the system immediately returns the deterministic output from Tier 1 with an informative UI badge: `"Statistical calculation (AI narrative temporarily unavailable)"`. Normal hospital operations are never blocked.
