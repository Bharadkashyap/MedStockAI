# Phase 2: Gemini API Integration Foundation Report

## Overview
Phase 2 establishes the secure, enterprise-grade Google Gemini AI foundation in the MedStock AI MERN backend. It introduces an intelligent explanation and advisory insights layer **without modifying, replacing, or interfering with existing deterministic forecasting or inventory calculations**.

---

## 1. Packages Installed
* **Package**: `@google/genai` (v2.32.0)
* **Scope**: Backend only (`server/package.json`).
* **Client Frontend**: The React frontend does **not** install or import the Gemini SDK. All interactions proxy through protected Express endpoints.

---

## 2. Environment Variables Configuration

The following variables have been defined and documented in [`server/.env.example`](file:///f:/medstock-ai/server/.env.example):

| Variable | Default Value | Description |
| :--- | :--- | :--- |
| `GEMINI_API_KEY` | *(empty string / placeholder)* | Secret Google AI Studio API key. Never committed or exposed to the client. |
| `GEMINI_MODEL` | `gemini-2.0-flash` | The Gemini model name, configurable without altering application code. |
| `GEMINI_RPM_LIMIT` | `15` | Maximum allowed requests per minute to honor the free-tier quota. |
| `GEMINI_TIMEOUT_MS` | `6000` | Abort timeout in milliseconds before triggering graceful fallback. |
| `GEMINI_CACHE_TTL_MINUTES` | `360` | Duration (6 hours) to retain cached hospital insights in MongoDB. |

### Safe Configuration Validation ([`server/config/aiConfig.js`](file:///f:/medstock-ai/server/config/aiConfig.js))
* Checks for valid API key format and detects placeholder strings (`your_gemini_api_key_here`).
* If `GEMINI_API_KEY` is missing or placeholder, the server does **not** crash; it marks the provider status as `UNCONFIGURED_DETERMINISTIC_FALLBACK` and gracefully routes requests to local deterministic explanations.
* Exposes `getAiStatus()`, which returns sanitized provider metadata without leaking secrets.

---

## 3. Model Selected
* **Primary Model**: `gemini-2.0-flash`
* **Alternate Compatible Model**: `gemini-1.5-flash`
* **Selection Rationale**:
  * Free-tier friendly with native structured JSON output support.
  * Fast inference (< 1.5s latency), ideal for responsive pharmacy dashboards.
  * Strong clinical comprehension of pharmaceutical dosage forms, strengths, and inventory turnover.

---

## 4. Service Architecture

### Service Modules Created & Enhanced
1. **`server/config/aiConfig.js`**:
   Safe environment loader and sanitized status reporter.
2. **`server/models/AIPredictionLog.js`**:
   Mongoose model enabled with `tenantPlugin` for multi-tenant isolation, caching, and audit logging.
3. **`server/services/geminiService.js`**:
   * Encapsulates all Gemini API communication.
   * Enforces zero-PHI data sanitization.
   * Manages token-bucket rate limiting (15 RPM).
   * Implements timeout and transient error retries (1 retry for 503/429; zero retries for 400/401/403).
   * Provides deterministic fallback generators for all 5 insight categories (`forecast`, `expiry`, `shortage`, `reorder`, `overview`).
4. **`server/controllers/aiController.js`**:
   Added `status` and `getMedicineInsight`, plus optional `?ai=true` query enrichment on `forecastOne`.
5. **`server/routes/index.js`**:
   Bound routes to `medicineSide` role authorization (`Hospital Admin` and `Pharmacist`).

---

## 5. API Endpoints

### 1. `GET /api/ai/status`
* **Access**: Authenticated (`Hospital Admin`, `Pharmacist`).
* **Response**:
  ```json
  {
    "success": true,
    "data": {
      "provider": "Google Gemini",
      "model": "gemini-2.0-flash",
      "isConfigured": false,
      "rpmLimit": 15,
      "timeoutMs": 6000,
      "cacheTtlMinutes": 360,
      "status": "UNCONFIGURED_DETERMINISTIC_FALLBACK"
    }
  }
  ```

### 2. `GET /api/ai/insight/:medicineId?type=forecast|expiry|shortage|reorder`
* **Access**: Authenticated (`Hospital Admin`, `Pharmacist`).
* **Tenant Protection**: Scoped to the authenticated hospital. Accessing another hospital's medicine returns `404 Not Found`.
* **Response Structure**:
  ```json
  {
    "success": true,
    "data": {
      "medicineId": "65f1a1a1a1a1a1a1a1a1a1a1",
      "name": "Amoxicillin 500mg",
      "insightType": "forecast",
      "insight": {
        "summary": "Demand projected at approximately 5.2 units/day based on Holt's linear exponential smoothing.",
        "clinicalRationale": "Steady consumption observed in recent hospital billing.",
        "urgency": "medium",
        "recommendedAction": "Continue standard inventory monitoring.",
        "riskWarnings": [],
        "isFallback": true,
        "model": "deterministic-rules",
        "disclaimer": "Advisory insights generated via local deterministic inventory logic. Professional clinical judgment is required."
      }
    }
  }
  ```

### 3. `GET /api/ai/forecast/:medicineId?ai=true`
* Preserves 100% backward compatibility for existing callers.
* When `?ai=true` is appended, `forecast.aiInsight` is attached to the payload.

---

## 6. Security & Multi-Tenant Isolation Measures

1. **Zero-PHI Sanitization**:
   Before any data touches prompt builders, `sanitizeInventoryData()` filters out patient names, customer phone numbers, prescription IDs, doctor names, and credentials. Only aggregated medicine and inventory counts are processed.
2. **Hospital Boundary Enforcement**:
   * Uses `req.hospitalId` bound by JWT verification and `runWithHospital()`.
   * Cache keys incorporate the hospital ID (`${hospitalId}:${insightType}:${medicineId}:${hash}:${model}:v1.0`).
   * `AIPredictionLog` implements `tenantPlugin` so one hospital can never read another hospital's cached predictions.
3. **Strict Read-Only Boundary**:
   Gemini outputs are marked as advisory text and cannot execute database mutations or approve purchase orders.

---

## 7. Rate Limiting, Timeouts & Error Resilience

* **Rate Limiter**: In-memory sliding window checks requests across the backend process. If the 15 RPM limit is reached, it seamlessly falls back to the deterministic engine with `fallbackReason: 'GEMINI_RATE_LIMITED'`.
* **Timeout Shield**: A 6000ms `Promise.race` cancels slow API calls and serves the deterministic response immediately.
* **Network & Quota Failures**: Transient errors (503, 429) trigger a single retry after 1000ms. Authentication failures (401, 403) trigger immediate fallback without wasteful retries.
* **Deterministic Fallback**: In all failure conditions, the user receives actionable structured insights generated by deterministic rules.

---

## 8. Test Verification Results

All 97 unit and integration tests across the MedStock AI backend passed with **0 failures**:

```
▶ Gemini AI Integration Foundation Unit & Security Tests
  ✔ Safe environment configuration handles missing and placeholder keys safely (3.11ms)
  ✔ Data Sanitizer enforces strict Zero-PHI and strips personal records (0.84ms)
  ✔ Deterministic Fallback produces complete, valid structured schemas (3.77ms)
  ✔ Cache key incorporates hospital isolation and payload hashing (0.66ms)
  ✔ Resilience: Unconfigured or offline provider safely returns fallback without throwing (2.12ms)
✔ Gemini AI Integration Foundation Unit & Security Tests (14.78ms)
▶ Gemini AI Endpoints, Hospital Isolation & RBAC Integration Tests
  ✔ Authentication & Authorization: Unauthenticated request is rejected (401) (81.23ms)
  ✔ Role-based access: Blood Bank staff is forbidden from medicine AI endpoints (403) (63.15ms)
  ✔ Role-based access: Hospital Admin and Pharmacist can access AI status (200) (40.98ms)
  ✔ Multi-tenant isolation: Hospital A cannot access Hospital B medicine insight (404) (23.07ms)
  ✔ Valid Hospital access: Pharmacist A gets structured insight for medAlpha (200) (159.77ms)
  ✔ Forecast endpoint backward compatibility: returns standard math by default, enriches when ?ai=true (134.94ms)
✔ Gemini AI Endpoints, Hospital Isolation & RBAC Integration Tests (8219.45ms)
ℹ tests 97
ℹ suites 0
ℹ pass 97
ℹ fail 0
```

---

## 9. Developer Setup Instructions

To enable live Google Gemini calls:
1. Visit [Google AI Studio](https://aistudio.google.com/) and create a free API key.
2. In `server/.env`, set:
   ```env
   GEMINI_API_KEY=AIzaSy...your_actual_key_here
   GEMINI_MODEL=gemini-2.0-flash
   ```
3. Restart the backend server (`npm run dev` in `server/`).
4. Query `GET /api/ai/status` with an authorized bearer token to verify `status: "READY"`.
