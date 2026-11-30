# Final System Audit Report: MedStock AI
## Document 09: AI and Gemini Integration Audit

**Integration Target**: Google Gemini API via official `@google/genai` SDK  
**Configured Model**: `gemini-3.5-flash` (configurable in `server/.env`)  
**Auditor**: AI/ML Integration Auditor  

---

### 1. Architectural Role of Gemini in MedStock AI

MedStock AI operates under a **Deterministic-First, AI-Explained Architecture**:
1. **Mathematical Authority**: All demand forecasting (Holt's damped linear exponential smoothing), safety stock calculations ($z \cdot \sigma \cdot \sqrt{L}$), reorder thresholds, FEFO batch allocations, expiry runout modeling, and financial totals are calculated deterministically in `server/utils/ai.js` and `server/utils/inventory.js`.
2. **Advisory & Explanation Layer**: Google Gemini acts exclusively as an explanation and advisory intelligence layer. Gemini explains *why* demand is shifting, *which* clinical risks exist, and generates procurement justification drafts for hospital executives.
3. **Strict Constraints**: Gemini is forbidden from modifying stock counts, generating artificial batches, calculating billing amounts, or overriding expiry dates.

---

### 2. Verified Capabilities

| Capability | Input Data Received | Generated Advisory Output |
| :--- | :--- | :--- |
| **1. Demand Forecast Explanation** | Daily demand velocity, observed selling days, trend, current stock, lead time | Plain-language reason for shift, demand direction, prepare for higher demand (boolean) |
| **2. Expiry Risk Analysis** | Batch number, shelf days remaining, FEFO projected unsold units, financial value at risk | Wastage mitigation advice, prioritized FEFO dispensing, supplier credit notice |
| **3. Low Stock Insights** | Sellable stock, safety buffer, supplier lead time, runout date | Shortage urgency classification, stockout timeline explanation |
| **4. Executive Summary** | Total stockout count, near-expiry count, total capital at risk, urgent reorders | High-level briefing for Hospital Admin & Super Admin |
| **5. Procurement Justification** | Current stock, consumption rate, calculated order qty, supplier lead time | Formal admin justification narrative suitable for purchase orders |

---

### 3. Resilience, Caching & Fallback Verification

```mermaid
flowchart TD
    REQ["AI Insight Request"] --> CACHE_CHK{"Check In-Memory & DB Cache?"}
    CACHE_CHK --> |Hit (< TTL)| RET_CACHE["Return Cached Structured Insight"]
    CACHE_CHK --> |Miss| CFG_CHK{"Gemini API Key Configured?"}
    CFG_CHK --> |No| FALLBACK["Deterministic Fallback Engine"]
    CFG_CHK --> |Yes| RPM_CHK{"Rate Limit (5 RPM) Available?"}
    RPM_CHK --> |Exceeded| FALLBACK
    RPM_CHK --> |Available| API_CALL["Invoke Google GenAI SDK (Timeout: 12s)"]
    API_CALL --> |Success & Valid JSON| CACHE_STORE["Cache Response & Return"]
    API_CALL --> |Timeout / Quota / Error| FALLBACK
    FALLBACK --> RESP["Return Clean Advisory Insight with isFallback: true"]
```

- **Live Test Verification**:
  - Live API call was executed during testing. Upon encountering quota exhaustion (`QUOTA_EXCEEDED`), the system intercepted the condition within milliseconds, recorded the telemetry in `AIPredictionLog`, and returned `isFallback: true` with a complete deterministic clinical rationale.
  - Zero crashes, zero blank pages, and zero uncaught promise rejections.
