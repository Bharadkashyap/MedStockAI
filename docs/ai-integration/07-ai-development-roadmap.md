# 07 - AI Development Roadmap: MedStock AI

## Phased Implementation Roadmap

This roadmap structures the transformation of MedStock AI from its current deterministic state into a genuine AI-enabled hospital pharmacy inventory management platform.

```
+---------------------------------------------------------------------------------------------------------+
|                                    MEDSTOCK AI IMPLEMENTATION ROADMAP                                   |
|                                                                                                         |
|   Phase 1        Phase 2        Phase 3        Phase 4        Phase 5        Phase 6        Phase 7     |
|  [ AUDIT ] ---> [ GEMINI ] ---> [ EXPLAIN ] -> [ FORECAST ] -> [ RISK & ] ---> [ UI/UX ] ---> [ VERIFY &|
|  (Completed)    (Backend SDK)   (LLM Insights)  (Stat/ML)     (Shortages)   (Dashboards)   (Security)   |
+---------------------------------------------------------------------------------------------------------+
```

---

### Phase 1: Audit & Gap Analysis *(Status: COMPLETE)*
* **Objective**: Fully catalog existing "AI" features and establish technical baselines.
* **Deliverables**:
  * Line-by-line inspection of [`server/utils/ai.js`](file:///f:/medstock-ai/server/utils/ai.js) and [`server/controllers/aiController.js`](file:///f:/medstock-ai/server/controllers/aiController.js).
  * Completion of the 7-part architecture and specification documentation in `docs/ai-integration/`.

---

### Phase 2: Gemini API Integration Foundation
* **Objective**: Establish secure, multi-tenant Google Gemini API connectivity in the Express backend.
* **Tasks**:
  * Add `@google/genai` to `server/package.json`.
  * Configure `GEMINI_API_KEY` and `GEMINI_MODEL=gemini-2.0-flash` in `server/.env`.
  * Create `server/services/geminiService.js`:
    * Implement API client initialization with graceful absence check.
    * Build token-bucket rate limiter (cap at 15 RPM).
    * Implement 5-second hard timeout using `Promise.race()`.
    * Implement fallback generator for offline resilience.
  * Create `server/models/AIPredictionLog.js` for quota tracking and prompt auditing.

---

### Phase 3: AI-Generated Explanations & Executive Insights
* **Objective**: Replace hardcoded JavaScript template strings with contextual LLM reasoning.
* **Tasks**:
  * Implement structured prompts for `getDemandForecast` explanations:
    * Feed historical weekly demand + Holt projection.
    * Gemini generates clinical context (e.g., explaining seasonal shifts, pediatric vs. adult demand).
  * Implement `GET /api/ai/report-summary`:
    * Aggregates month-to-date sales, stockout incidents, and near-expiry batches.
    * Gemini drafts an "Executive Hospital Inventory Briefing" with key action items for the Pharmacy Director.
  * Implement conversational inventory assistant endpoint (`POST /api/ai/ask`):
    * Staff can ask questions like: *"Which antibiotics have more than 60 days of cover?"*
    * Queries scoped database metrics and returns a natural language response.

---

### Phase 4: Advanced Statistical & Demand Forecasting Engine
* **Objective**: Upgrade the quantitative forecasting engine beyond basic linear smoothing.
* **Tasks**:
  * Refactor `server/utils/ai.js` into a comprehensive `server/services/forecastingService.js`.
  * Add **Croston's Method** for intermittent demand (essential for non-daily hospital drugs).
  * Implement **Demand Pattern Classifier**:
    * Automatically calculates Average Demand Interval ($ADI$) and Squared Coefficient of Variation ($CV^2$) to choose between Holt's smoothing and Croston's algorithm.
  * Dynamic Safety Stock: Incorporate lead-time variance ($\sigma_L$) into safety stock formulas.

---

### Phase 5: Expiry-Risk Runout & Stockout Prediction Engine
* **Objective**: Replace simple calendar subtraction with velocity-based runout simulations.
* **Tasks**:
  * Implement **FEFO Runout Simulation**:
    * Projects daily sales velocity against sorted batch expiry dates.
    * Computes predicted unsold units for each batch before its expiration timestamp.
  * Implement **Predicted Stockout Date**:
    * Calculates the exact projected date inventory will drop below critical thresholds.
  * Calculate **Financial Wastage Risk Exposure**:
    * Multiplies predicted unsold batch units by purchase unit cost to forecast expected financial loss if no rotation occurs.

---

### Phase 6: UI / UX Dashboard Integration
* **Objective**: Surface genuine AI insights cleanly in the React frontend.
* **Tasks**:
  * Enhance [`client/src/pages/AIInsights.jsx`](file:///f:/medstock-ai/client/src/pages/AIInsights.jsx):
    * Replace static strings with dynamic Gemini insight cards (Urgency pill, Clinical Rationale, Actionable Advice).
    * Add "AI Confidence Level" indicator (Cold-start vs. High-confidence badge).
  * Update Reorder Recommendations drawer:
    * Add AI-drafted supplier procurement notes.
  * Add "Ask MedStock AI" conversational floating assistant for authorized hospital pharmacy users.

---

### Phase 7: Security Verification, Load & Accuracy Testing
* **Objective**: Verify data isolation, zero-PHI leakage, rate limiting, and mathematical reliability.
* **Tasks**:
  * Multi-tenant penetration test: Ensure no cross-hospital data leakage under any prompt injection or API request.
  * Zero-PHI audit: Run automated regex scanners across all Gemini outbound payload logs.
  * Rate-limit load test: Simulate burst traffic and verify that 429 errors gracefully trigger deterministic fallback without user disruption.
  * Quantitative benchmark test: Compare Holt and Croston projections against historical hospital sales data.

---

## Recommended Immediate Next Step
**Begin with Phase 2 (Gemini API Integration Foundation)**. 
Phase 2 establishes the SDK, environment configuration, rate-limiting wrapper, and error fallback foundation without modifying any existing production forecasting calculations, creating the secure pipeline needed for all subsequent features.
