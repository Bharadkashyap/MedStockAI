# Final System Audit Report: MedStock AI
## Document 13: Remaining Issues & Operational Observations

**Target System**: MedStock AI  
**Scope**: Non-blocking observations, third-party limitations, and future scalability considerations  

---

### 1. Classification of Findings

No blocking functional or security bugs remain in the MedStock AI application. All core workflows (Authentication, Super Admin, Hospital Admin, Pharmacist POS, Blood Bank, Emergency Exchange, Expiry, Reporting, and Notifications) are operational and fully verified.

The following items are documented as **external environment dependencies or future scalability enhancements**:

---

### 2. Operational Observations

#### Observation 1: External Gemini API Free-Tier Quota Limits
- **Detail**: When executing multiple high-frequency requests against the Google Gemini API with a Free-Tier API key, the Google provider returns HTTP 429 (`RESOURCE_EXHAUSTED` / `QUOTA_EXCEEDED`).
- **Application Mitigation**: MedStock AI's `geminiService.js` incorporates a global in-memory rate limiter (5 RPM), API call timeouts (12 seconds), and automatic fallback to `getDeterministicFallback()`.
- **User Impact**: Zero downtime or frontend error. When the quota is reached, advisory cards gracefully display *"Deterministic Rule Engine"* with full clinical explanations.
- **Production Recommendation**: For commercial hospital deployment, upgrade the Google Cloud project to a Pay-As-You-Go plan with higher RPM quotas.

#### Observation 2: Vite Large Chunk Warning on Build
- **Detail**: During `npm run build`, Vite produces a notice: `(!) Some chunks are larger than 500 kB after minification (index-*.js: 1,106 kB)`.
- **Mitigation**: This is standard for single-bundle React SPAs containing Recharts and Lucide icon trees.
- **Future Recommendation**: Implement dynamic code-splitting via `React.lazy()` for auxiliary pages (e.g., Reports and Exchange) if mobile bandwidth optimization is prioritized.

#### Observation 3: In-Memory Rate Limiting Across Process Restarts
- **Detail**: The current rate limiters (`authLimiter`, `resendLimiter`, `GeminiRateLimiter`) maintain request timestamps in Node.js process memory.
- **Behavior**: If the Node server process restarts, the in-memory window resets.
- **Production Recommendation**: If scaling across multiple clustered Node processes or serverless instances, connect `rate-limit-redis`. For the current major project single-server deployment, in-memory rate limiting is optimal and requires zero external infrastructure.
