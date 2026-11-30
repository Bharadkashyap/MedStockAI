# Final System Audit Report: MedStock AI
## Document 04: Bug Reports and Fixes

**Target System**: MedStock AI  
**Scope**: All identified and resolved software defects  

---

### Bug Report 01: Missing Bill Cancellation and Atomic Stock Restoration Endpoint

- **Affected Module**: Pharmacy Sales / Stock Operations (`server/controllers/saleController.js`, `routes/index.js`, `models/Sale.js`)
- **Severity**: High
- **Description**: The application allowed cashiers to generate sales and deduct batches, but provided no mechanism to cancel an erroneous bill or return medicines. Staff attempting to void a transaction were unable to restore the deducted stock, resulting in artificial inventory shrinkage.
- **Root Cause**: The `Sale` schema had no `status` attribute or cancellation timestamps, and `saleController.js` lacked a cancellation handler.
- **Fix Applied**:
  1. Extended `server/models/Sale.js` with `status: { type: String, enum: ['completed', 'cancelled'], default: 'completed', index: true }`, `cancelledAt`, `cancelledBy`, and `cancelReason`.
  2. Implemented `cancelSale(req, res)` in `server/controllers/saleController.js` to iterate over bill lines, invoke `restoreBatch(item.batch, item.quantity)`, write `sale_return` movements, update the bill status, and log the audit event.
  3. Added `POST /api/sales/:id/cancel` route in `server/routes/index.js`.
  4. Added cancellation button and status badges to `client/src/pages/Sales.jsx` and `client/src/components/InvoiceView.jsx`.
- **Verification**: Verified via `server/tests/auditRegression.test.js` where a test sale was cancelled and verified that batch quantity returned to initial balance.

---

### Bug Report 02: Revenue & Sales Report Contamination by Cancelled Bills

- **Affected Module**: Reports & Dashboards (`server/controllers/reportController.js`, `server/controllers/dashboardController.js`)
- **Severity**: Medium
- **Description**: Financial reporting queries in `salesReport` and dashboard trend aggregations grouped all sales matching date ranges regardless of whether the bill was active or cancelled, inflating calculated revenue.
- **Root Cause**: Mongoose aggregation pipeline `$match` conditions omitted the `status` filter.
- **Fix Applied**:
  - In `reportController.js`: updated query match condition to `{ status: { $ne: 'cancelled' }, createdAt: { $gte: from, $lte: to } }`.
  - In `dashboardController.js`: updated `totals()` and `dayTrend()` pipelines to filter with `{ ...match, status: { $ne: 'cancelled' } }`.
- **Verification**: Executed regression assertions confirming cancelled sales are excluded from total revenue and billing count calculations.

---

### Bug Report 03: StockMovement Validation Rejection on Sale Returns

- **Affected Module**: Database Schema (`server/models/StockMovement.js`)
- **Severity**: High
- **Description**: Attempting to record a stock movement of type `sale_return` during bill cancellation resulted in a Mongoose `ValidationError: sale_return is not a valid enum value for path type`.
- **Root Cause**: The schema's `type.enum` definition included `purchase_in`, `manual_in`, `sale_out`, etc., but omitted `sale_return`.
- **Fix Applied**:
  - Added `'sale_return'` to the enum array in `server/models/StockMovement.js`.
  - Added label `'Bill returned / cancelled'` to `MOVEMENT_LABELS` in `client/src/utils/format.js`.
- **Verification**: Sync validation test passed in `auditRegression.test.js`.

---

### Bug Report 04: Potential Unhandled Crash in Expiry Report on Borderline Batches

- **Affected Module**: Stock Controller (`server/controllers/stockController.js`)
- **Severity**: Medium
- **Description**: In `expiryReport`, batches were retrieved with `expiryDate <= limit` and mapped through `withInfo()`. Batches right on the edge of the near-expiry horizon could evaluate to `status: 'ok'`. The summary accumulator loop directly executed `summary[r.status].batches += 1`, throwing an unhandled `TypeError: Cannot read properties of undefined` if status was `'ok'`.
- **Root Cause**: Missing existence check for `summary[r.status]`.
- **Fix Applied**: Added guard clause `const s = summary[r.status]; if (s) { s.batches += 1; s.units += r.quantity; ... }`.
- **Verification**: Tested with batches across all statuses; endpoint returned clean HTTP 200 without throwing errors.

---

### Bug Report 05: Inaccurate Timezone Day Boundaries for Today's Expiry

- **Affected Module**: Inventory Core Utility (`server/utils/inventory.js`)
- **Severity**: Medium
- **Description**: `expiryInfo()` evaluated `daysLeft` via `(new Date(expiryDate) - now) / DAY` and considered a batch expired if `new Date(expiryDate) <= now`. For batches stored at `00:00:00Z`, during normal daytime in India (UTC+5:30), the batch was erroneously categorized as expired rather than expiring today.
- **Root Cause**: Time comparison did not normalize calendar day boundaries in `Asia/Kolkata`.
- **Fix Applied**: Refactored `expiryInfo` to compute day difference via `dayKey()` in `Asia/Kolkata`, returning `daysLeft: 0` for today (critical status) and `daysLeft: 1` for tomorrow.
- **Verification**: Verified via test case in `auditRegression.test.js` across 8 boundary dates.

---

### Bug Report 06: AI Insights Controller Unlinked from Gemini Service

- **Affected Module**: AI Module (`server/controllers/aiController.js`, `client/src/pages/AIInsights.jsx`)
- **Severity**: Low
- **Description**: While `geminiService.js` was fully implemented, `overview` and `forecastOne` in `aiController.js` were simply returning mathematical calculations without attaching the LLM executive briefing or demand analysis.
- **Root Cause**: Controller was not invoking `getOrGenerateInsight`.
- **Fix Applied**:
  - Wired `getOrGenerateInsight` into `overview` (executive briefing) and `forecastOne` (clinical demand insight).
  - Enforced graceful fallback to `getDeterministicFallback()` if API quota is reached or network is unreachable.
  - Added visual executive briefing banner to `client/src/pages/AIInsights.jsx`.
- **Verification**: Tested live API call; verified graceful fallback response upon quota exhaustion and verified frontend rendering.
