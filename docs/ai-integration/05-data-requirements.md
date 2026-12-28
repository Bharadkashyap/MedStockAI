# 05 - Data Requirements & Cold-Start Strategy: MedStock AI

## Audit of Existing Data Structures

An inspection of the MedStock AI database schemas reveals the following data assets and operational gaps:

### 1. Existing Collections & Fields
* **`Sale` & `SaleItem`** ([`server/models/Sale.js`](file:///f:/medstock-ai/server/models/Sale.js)):
  * Captures `createdAt`, `totalAmount`, `items.medicineId`, `items.batchId`, `items.quantity`, `items.unitPrice`.
  * **Status**: Suitable for calculating historical daily and weekly consumption rates.
* **`Batch`** ([`server/models/Batch.js`](file:///f:/medstock-ai/server/models/Batch.js)):
  * Captures `batchNumber`, `expiryDate`, `initialStock`, `currentStock`, `purchasePrice`, `mrp`.
  * **Status**: Directly enables FEFO (First-Expiry-First-Out) analysis and remaining shelf-life calculations.
* **`PurchaseOrder`** ([`server/models/PurchaseOrder.js`](file:///f:/medstock-ai/server/models/PurchaseOrder.js)):
  * Captures order statuses (`PENDING`, `ORDERED`, `RECEIVED`, `CANCELLED`), order date, expected delivery date, supplier reference.
  * **Status**: Provides inbound supply pipeline data.
* **`StockMovement`** ([`server/models/StockMovement.js`](file:///f:/medstock-ai/server/models/StockMovement.js)):
  * Captures transaction type (`SALE`, `PURCHASE`, `ADJUSTMENT`, `RETURN`, `EXPIRED`), quantity change, previous/new stock.
  * **Status**: Complete transactional audit trail.

---

## Critical Data Gaps

While current schemas support basic operational tracking, advanced AI forecasting requires capturing several missing data points:

| Missing Data Dimension | Impact on AI & Forecasting | Remediation Strategy |
| :--- | :--- | :--- |
| **Actual Delivery Timestamp** | Cannot measure real supplier lead time variance ($\sigma_L$). Safety stock currently relies on a hardcoded 3-day assumption. | Add `deliveredAt` timestamp to `PurchaseOrder` upon receiving batches. |
| **Lost Sales / Stockout Events** | When a medicine is out of stock, sales drop to 0. The model interprets 0 sales as "zero demand" rather than "unfulfilled demand". | Add an "Unfulfilled Request / Stockout Log" feature in the billing interface. |
| **Hospital Operational Context** | Cannot explain sudden demand changes (e.g., flu outbreak, medical camp, surgeon on leave). | Allow pharmacy admins to tag events on an operational calendar (e.g., "Free Health Camp"). |
| **Standardized Wastage Reason** | Ambiguous classification of expired vs. broken/damaged medicine write-offs. | Enforce structured reason codes on stock adjustment write-offs. |

---

## Historical Data Sufficiency Assessment

### Reality Check in Production
* **Current Database State**: Active development and test environments contain limited sales history (e.g., tens to hundreds of recent records created over test sessions).
* **Statistical Threshold Requirements**:
  * **< 2 weeks of history**: Insufficient for time-series forecasting. Any statistical or ML projection will have high error margins.
  * **2 to 8 weeks of history**: Suitable for baseline exponential smoothing (Holt's damped trend) and 7-day rolling averages.
  * **8 to 26 weeks of history**: Suitable for Croston's intermittent demand modeling and reliable variance-based safety stocks.
  * **> 52 weeks (1 full year)**: Required for true seasonal machine learning models (detecting winter/summer respiratory patterns).

> [!CAUTION]
> **No Fake Data Generation**: Do NOT generate artificial or synthetic sales records and present them as genuine machine learning training data. Synthetic data creates deceptive confidence in predictions and can lead to dangerous stockouts of life-saving hospital medicines.

---

## The Cold-Start Strategy

When a new hospital joins MedStock AI or a new medicine is introduced, historical sales data is zero. MedStock AI implements a graceful **Multi-Stage Cold-Start Protocol**:

```
Data Available:  0 Weeks            2 Weeks              8 Weeks             26+ Weeks
Level:           [ LEVEL 0 ] ------> [ LEVEL 1 ] ------> [ LEVEL 2 ] ------> [ LEVEL 3 ]
Engine:          Rule-Based          Basic Rolling       Holt & Croston      Seasonal ML
                 Minimums            Average             Smoothing           Forecasting
```

### Stage 0: Pure Rule-Based Baseline (0 – 2 Weeks)
* **Status Badge**: `INSUFFICIENT_DATA_BASELINE`
* **Logic**: Uses the hospital pharmacist's manually configured `minStockLevel` and `reorderPoint` set during medicine creation.
* **UI Notification**:
  > *"Collecting sales history. 2 weeks of transaction data required before initial AI forecast becomes active."*

### Stage 1: Rolling Average Transition (2 – 4 Weeks)
* **Status Badge**: `INITIAL_ESTIMATE`
* **Logic**: Computes a simple 7-day and 14-day moving average.
* **UI Notification**:
  > *"Preliminary forecast based on 2 weeks of data. Trend accuracy will improve as billing history grows."*

### Stage 2: Adaptive Time-Series Smoothing (4 – 26 Weeks)
* **Status Badge**: `AI_POWERED_SMOOTHING`
* **Logic**: Full Holt's damped smoothing or Croston's intermittent model, with dynamic safety stock bounds.

### Stage 3: Full Contextual AI & Seasonal Models (> 26 Weeks)
* **Status Badge**: `HIGH_CONFIDENCE_FORECAST`
* **Logic**: Advanced pattern recognition paired with full Gemini contextual narratives.
