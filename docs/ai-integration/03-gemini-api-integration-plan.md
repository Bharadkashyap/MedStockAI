# 03 - Google Gemini API Integration Plan: MedStock AI

## Overview
This document specifies the exact technical plan to integrate the Google Gemini API into the MedStock AI backend using Google's official SDK, operating within the Google AI Studio Free Tier constraints.

---

## SDK & Model Selection

### 1. Recommended SDK
* **Package**: `@google/genai` (The latest unified official Google Gen AI SDK)
* **Runtime**: Node.js v18+ (Compatible with MedStock AI's current Node runtime)
* **Client Isolation**: The SDK is initialized **strictly within the Express backend** (`server/services/geminiService.js`). The client frontend never receives or imports the SDK.

### 2. Recommended Model: `gemini-2.0-flash`
* **Alternate**: `gemini-1.5-flash`
* **Rationale**:
  * **Ultra-low latency**: Average response time under 1.2 seconds for short structured prompts.
  * **High reasoning capability**: Excellent comprehension of tabular inventory data and clinical pharmaceutical terms.
  * **Native Structured JSON Output**: Native schema enforcement (`responseMimeType: "application/json"`) guarantees zero JSON parsing failures.
  * **Generous Free Tier Quota**: Fits typical hospital pharmacy daily operational volume.

---

## Free Tier Limitations & Quota Management

### Free Tier Specifications (as of 2025/2026)
| Metric | Limit | MedStock AI Strategy |
| :--- | :--- | :--- |
| **Requests Per Minute (RPM)** | 15 RPM | In-memory token-bucket rate limiter; batching background jobs |
| **Tokens Per Minute (TPM)** | 1,000,000 TPM | Concise system prompts; payload size capped to < 2,000 tokens |
| **Requests Per Day (RPD)** | 1,500 RPD | Aggressive caching (6-hour TTL per medicine forecast) |
| **Cost** | \$0.00 | Completely free tier without credit card requirements |

### Rate Limiting & Throttling Design
To protect against the 15 RPM barrier:
1. **In-Memory Leaky Bucket**: Outbound calls to Gemini are routed through a request queue with a minimum 4-second gap between consecutive calls if bursting occurs.
2. **Deterministic Response Caching**: Forecast summaries are cached in MongoDB (`AIPredictionLog`) indexed by `{ hospitalId, medicineId, dateKey }`. If a pharmacy user views the same medicine forecast multiple times a day, the LLM is only called once unless inventory changes significantly.

---

## Acquisition & Environment Variable Setup

### Step-by-Step API Key Acquisition
1. Navigate to [Google AI Studio](https://aistudio.google.com/).
2. Sign in with a standard Google account.
3. Click **"Get API key"** $\rightarrow$ **"Create API key in new project"**.
4. Copy the secret API key.

### Secure Environment Configuration
Add the key to `server/.env` only:
```env
# Google Gemini API
GEMINI_API_KEY=AIzaSy...your_actual_key_here
GEMINI_MODEL=gemini-2.0-flash
AI_CACHE_TTL_MINUTES=360
```
* **Security Check**: Verify `server/.gitignore` contains `.env` to prevent accidental credential leakage into Git repositories.
* **Frontend Verification**: Ensure no `VITE_GEMINI_API_KEY` or client-side references are introduced. All requests must proxy through `server/routes/aiRoutes.js`.

---

## Implementation Design: `geminiService.js`

### 1. Initialization Pattern
```javascript
import { GoogleGenAI } from '@google/genai';

const apiKey = process.env.GEMINI_API_KEY;
let aiClient = null;

if (apiKey) {
  aiClient = new GoogleGenAI({ apiKey });
} else {
  console.warn('⚠️ GEMINI_API_KEY not configured. Falling back to deterministic heuristics.');
}
```

### 2. Structured Prompt Engineering
When generating insights, Gemini must receive clean, aggregated analytical metrics and return strongly typed JSON:

#### System Prompt Template
```
You are an expert Clinical Pharmacy Inventory Specialist for MedStock AI.
Your role is to analyze quantitative inventory forecasting data and provide actionable, clear, professional insights for hospital pharmacists and administrators.
Guidelines:
1. Do not recalculate reorder quantities; trust the provided quantitative statistics.
2. Explain the clinical risk, demand spikes, and supplier urgency in concise language.
3. Highlight potential wastage if stock is near expiry.
4. Output strictly in valid JSON adhering to the specified schema.
```

#### Structured JSON Output Schema
```json
{
  "summary": "Brief 1-sentence executive finding.",
  "urgency": "LOW | MEDIUM | HIGH | CRITICAL",
  "clinicalRationale": "Explanation of why this medicine demand shifted (e.g. seasonal respiratory spike, rapid stock depletion).",
  "recommendedAction": "Actionable procurement or rotation advice.",
  "riskWarnings": ["List of critical warnings, e.g. batch expiring in 18 days"]
}
```

### 3. Timeout & Graceful Fallback Architecture
```javascript
export async function generateInventoryInsight(payload) {
  if (!aiClient) {
    return generateFallbackInsight(payload);
  }

  try {
    const timeoutPromise = new Promise((_, reject) =>
      setTimeout(() => reject(new Error('AI_TIMEOUT')), 5000)
    );

    const apiPromise = aiClient.models.generateContent({
      model: process.env.GEMINI_MODEL || 'gemini-2.0-flash',
      contents: buildPrompt(payload),
      config: {
        responseMimeType: 'application/json',
        temperature: 0.2 // Low temperature for high factual consistency
      }
    });

    const response = await Promise.race([apiPromise, timeoutPromise]);
    return JSON.parse(response.text);
  } catch (error) {
    console.error('Gemini API call failed or timed out:', error.message);
    // Graceful fallback to deterministic template generator
    return generateFallbackInsight(payload);
  }
}
```

---

## Testing & Validation Plan
1. **Mock Service Mode**: Support a `MOCK_AI=true` flag in development that returns simulated Gemini responses without consuming API quota.
2. **Schema Validation**: Validate Gemini's output using standard schema checks before returning to the UI to prevent rendering errors.
3. **Usage Logging**: Record every call's token count and response latency in `AIPredictionLog` to monitor usage trends against the 1,500 RPD quota.
