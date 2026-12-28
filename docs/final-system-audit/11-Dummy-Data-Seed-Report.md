# Final System Audit Report: MedStock AI
## Document 11: Dummy Data Seed Report

**Target Facility**: Sterling Hospital (`6ae450acc645121cc4977220`)  
**Hard Limit**: $\le 50$ total new records across all MongoDB collections combined  
**Seed Script**: `server/scripts/seedAuditData.mjs`  
**Tag Identifier**: `{ isAuditDemo: true }`  
**Execution Timestamp**: November 3, 2026  

---

### 1. Pre-Seed vs Post-Seed Collection Audit

| Collection Name | Pre-Seed Count | New Records Added | Post-Seed Count | Reused Items | Purpose / Scenario Covered |
| :--- | :---: | :---: | :---: | :---: | :--- |
| **`medicines`** | 48 | **3** | 51 | 13 categories | Amoxicillin (Critical), Azithromycin (Low), Remdesivir (Normal) |
| **`batches`** | 57 | **8** | 65 | 4 suppliers | Expired (-5d), Today (0d), Tomorrow (1d), 3d, 7d, 20d, 1-yr, Critical stock |
| **`purchaseorders`** | 0 | **3** | 3 | Sterling Admin/Pharm | PO Pending (`ordered`), Received (`received`), Cancelled (`cancelled`) |
| **`sales`** | 2 | **3** | 5 | Sterling Pharmacist | Multi-item bill, single-item bill, cancelled bill with stock restoration |
| **`bloodunits`** | 28 | **6** | 34 | Sterling Blood Staff | O- (avail), A+ (avail), B+ (quarantine), AB- (avail), O+ (near exp), B- (expired) |
| **`resourcelistings`**| 2 | **3** | 5 | Sterling Hospital | Critical medicine listing, Emergency O- blood listing, Closed listing |
| **`resourcerequests`**| 0 | **5** | 5 | Sai & City Care Hosps | Pending, Approved (reserved), Dispatched, Received, Rejected |
| **`notifications`** | 27 | **5** | 32 | Sterling Staff | 2 Critical, 2 High, 1 Normal |
| **TOTALS** | **164** | **36** | **200** | — | **STRICT LIMIT: 50 -> 36 INSERTED (COMPLIANT)** |

---

### 2. Breakdown of Generated Records

#### 1. Medicines (3 Records)
1. `6ae99001c645121cc497d001`: *Amoxicillin 500mg Capsules* (Antibiotics, MRP ₹120, Reorder: 50, Barcode: `AUDIT-BC-001`)
2. `6ae99001c645121cc497d002`: *Azithromycin Oral Suspension* (Antibiotics, MRP ₹95, Reorder: 30, Barcode: `AUDIT-BC-002`)
3. `6ae99001c645121cc497d003`: *Remdesivir 100mg Injection* (Critical Care, MRP ₹1800, Reorder: 10, Barcode: `AUDIT-BC-003`)

#### 2. Batches (8 Records)
1. `AUDIT-EXP-01` (Amoxicillin): Expired 5 days ago (Qty: 15, MRP: ₹120)
2. `AUDIT-TOD-02` (Amoxicillin): Expiring Today 2026-11-03 (Qty: 20, MRP: ₹120)
3. `AUDIT-TOM-03` (Amoxicillin): Expiring Tomorrow 2026-11-04 (Qty: 25, MRP: ₹120)
4. `AUDIT-3D-04` (Azithromycin): Expiring in 3 Days 2026-11-06 (Qty: 12, MRP: ₹95)
5. `AUDIT-7D-05` (Azithromycin): Expiring in 7 Days 2026-11-10 (Qty: 18, MRP: ₹95)
6. `AUDIT-30D-06` (Remdesivir): Expiring in 20 Days 2026-11-23 (Qty: 8, MRP: ₹1800)
7. `AUDIT-LNG-07` (Remdesivir): Normal stock 1 year validity (Qty: 85, MRP: ₹1800)
8. `AUDIT-CRT-08` (Amoxicillin): Critical stock batch (Qty: 4, MRP: ₹120)

#### 3. Purchase Orders (3 Records)
1. `PO-AUDIT-2026-001`: Saurashtra Medical Agencies (`ordered`, ₹7,000)
2. `PO-AUDIT-2026-002`: Sterling Pharma Distributors (`received`, ₹11,000)
3. `PO-AUDIT-2026-003`: Apex Healthcare Logistics (`cancelled`, ₹2,200)

#### 4. Sales Invoices (3 Records)
1. `INV-AUDIT-001`: Ramesh Patel (Cash, completed multi-item bill, ₹335)
2. `INV-AUDIT-002`: Suresh Shah (UPI, completed single-item bill, ₹120)
3. `INV-AUDIT-003-CAN`: Mahesh Vyas (Card, cancelled bill with restored stock, ₹1800)

#### 5. Blood Bank Units (6 Records)
1. `BLD-AUDIT-O-01`: O- Whole Blood (`available`, passed screening)
2. `BLD-AUDIT-AP-02`: A+ Packed Red Cells (`available`, passed screening)
3. `BLD-AUDIT-BP-03`: B+ Platelets (`quarantined`, pending screening)
4. `BLD-AUDIT-ABM-04`: AB- Fresh Frozen Plasma (`available`, passed screening)
5. `BLD-AUDIT-OP-05`: O+ Whole Blood (`available`, near-expiry in 2 days)
6. `BLD-AUDIT-BM-06`: B- Whole Blood (`quarantined`, expired & failed screening)

#### 6. Emergency Resource Listings (3 Records)
1. `med:6ae99001c645121cc497d001`: Amoxicillin (Offered: 50, Committed: 10, `ACTIVE`)
2. `blood:O-:Whole Blood`: O- Blood Units (Offered: 2, Committed: 1, `ACTIVE`)
3. `med:6ae99001c645121cc497d002`: Azithromycin (Offered: 20, Transferred: 20, `CLOSED`)

#### 7. Inter-Hospital Resource Requests (5 Records)
1. `REQ-AUDIT-001`: Medicine request from Shree Sai Hospital (`PENDING`)
2. `REQ-AUDIT-002`: Medicine request from City Care Hospital (`APPROVED` / Reserved)
3. `REQ-AUDIT-003`: O- blood request from Shree Sai Hospital (`DISPATCHED`)
4. `REQ-AUDIT-004`: Outpatient surplus transfer (`RECEIVED` / Completed)
5. `REQ-AUDIT-005`: Bulk buffer request (`REJECTED` due to ICU emergency reservation)

#### 8. Notifications & Alerts (5 Records)
1. `audit-crit-amox-stock`: CRITICAL Low Stockout Warning (Amoxicillin)
2. `audit-warn-tom-expiry`: HIGH Near-Expiry Warning (Batch `AUDIT-TOM-03`)
3. `audit-info-po-rec`: NORMAL Purchase Order Received Notification
4. `audit-warn-exch-app`: HIGH Resource Exchange Request Approved Notification
5. `audit-crit-bld-o-low`: CRITICAL Blood Bank O- Negative Reserve Depleted

---

### 3. Idempotency Verification

The seed script was executed a second time immediately following creation:
- **Created**: 0
- **Reused**: 36
- **Skipped**: 0
- **Result**: Zero duplicates were created. Complete idempotency verified.
