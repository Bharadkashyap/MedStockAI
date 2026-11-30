# 06 - AI Security, Privacy & Testing Specification: MedStock AI

## Core Security & Privacy Principles

### 1. Multi-Tenant Hospital Data Isolation
MedStock AI serves multiple hospitals on a shared multi-tenant MongoDB cluster. Data leakage between healthcare institutions is an unacceptable compliance and security violation.

* **Enforcement Mechanism**:
  * Every AI route must pass through the `authenticate` middleware, which decodes the JWT and binds `req.user.hospitalId`.
  * The Mongoose `tenantPlugin` automatically injects `{ hospitalId: req.user.hospitalId }` into all database queries (`Sale`, `Batch`, `Medicine`, `PurchaseOrder`, `AIPredictionLog`).
  * In the AI service layer, data aggregation pipelines must explicitly enforce:
    ```javascript
    const matchStage = {
      hospitalId: new mongoose.Types.ObjectId(req.user.hospitalId),
      // ...other query filters
    };
    ```
  * Under no circumstances can Gemini be prompted with cross-hospital comparative metrics without explicit anonymization and cryptographic salt hashing.

---

### 2. Zero-PHI (Protected Health Information) Ingestion Policy
To comply with HIPAA, GDPR, and Indian Digital Personal Data Protection (DPDP) Act standards, **no patient or clinical personal data may ever be transmitted to external LLM APIs**.

```
[ Incoming Billing / Patient Data ]
                |
                v
     +--------------------+
     |   Data Sanitizer   |  <--- Strips Patient Name, Phone, Aadhaar, IPD/OPD Bed Number, Doctor Name
     +--------------------+
                |
                v Pure Quantitative Inventory Metrics
    [ Amoxicillin 500mg: 40 sold, 10 stock, 2 batches expiring ]
                |
                v
     [ Google Gemini API ]
```

* **Permitted Outbound Fields**:
  * `medicineName`, `category`, `dosageForm`, `strength`
  * `currentStockUnits`, `weeklyConsumptionRate`
  * `batchExpiryDaysRemaining`, `purchaseCost`
  * `safetyStockRequirement`, `leadTimeDays`
* **Prohibited Outbound Fields**:
  * `customerName`, `customerPhone` (from `Sale`)
  * `doctorName`, `prescriptionNumber`
  * `patientBedNumber`, `patientAge`, `patientGender`

---

### 3. Read-Only Autonomous Decision Boundary
To ensure clinical safety:
* The AI service layer has **zero write permissions** on inventory stock tables (`Batch.currentStock`, `Sale`, `PurchaseOrder`).
* AI recommendations are strictly advisory:
  * Gemini outputs suggestions with a confidence score and explanation.
  * Creating a purchase order or adjusting stock requires a licensed pharmacist or hospital admin to explicitly click `"Approve & Order"` or `"Acknowledge Risk"`.

---

### 4. Graceful Degradation & Fault Tolerance
A healthcare inventory management system must remain 100% operational even during cloud outages or API quotas:

| Failure Mode | Trigger | System Behavior |
| :--- | :--- | :--- |
| **API Rate Limit Exceeded** | HTTP 429 from Google Gemini | Silently falls back to local deterministic templates. Increments `rateLimitCount` in logs. UI displays: *"Statistical recommendation active"*. |
| **Network Timeout** | Response time > 5000ms | Promise.race cancels the wait and immediately returns mathematical forecast with fallback copy. |
| **Invalid JSON Returned** | Malformed LLM response | JSON parser catch block intercepts error, logs prompt to `AIPredictionLog`, and serves sanitized fallback. |
| **Missing API Key** | `GEMINI_API_KEY` unset | Server boots normally. AI features revert to deterministic formulas without throwing fatal exceptions. |

---

## Testing & Quality Assurance Plan

### 1. Unit Testing
* **Forecasting Formulas**:
  * Test `server/utils/ai.js` against known benchmark time series (e.g., standard Box-Jenkins datasets, zero-sales intermittent series).
  * Verify that standard deviation calculation handles single-item and empty arrays without throwing `NaN` or dividing by zero.
* **Safety Stock Bounds**:
  * Verify safety stock calculation produces values strictly $> 0$ when demand variance $> 0$.

### 2. Integration Testing
* **Gemini Service Mock**:
  * Implement an integration test suite using `nock` or a mock adapter to simulate Gemini responses without consuming live Google API tokens.
  * Verify JSON schema validation catches missing fields in simulated Gemini payloads.
* **Tenant Isolation Verification**:
  * Automated penetration test: User with Token for `Hospital A` makes a request to `/api/ai/forecast/:medicineId` where `:medicineId` belongs to `Hospital B`.
  * Expected Result: HTTP `404 Not Found` or `403 Forbidden`. Under no circumstances should Hospital B's sales data be read or passed to Gemini.

### 3. Privacy Leak Audit Test
* Run an automated regex inspection on outbound prompt strings:
  * Regex checks for phone numbers: `/\b[6-9]\d{9}\b/`
  * Regex checks for names / common PII structures.
  * Build pipeline fails immediately if any prompt payload contains un-sanitized customer fields.
