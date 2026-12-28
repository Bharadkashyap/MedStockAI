# Final System Audit Report: MedStock AI
## Document 06: Database and Data Integrity Audit

**Target Database**: `test` on MongoDB Atlas Replica Set `ac-oepgcne-shard-00-00.8rfmew5.mongodb.net`  
**Auditor**: Database Administrator & Data Integrity Specialist  

---

### 1. Database Overview & Collection Inventory

The application connects to MongoDB Atlas using Mongoose 8. The database schema encompasses **37 collections**:

- **Core Organizational**: `hospitals`, `departments`, `users`, `settings`, `systemsettings`
- **Pharmacy & Stock**: `categories`, `medicines`, `batches`, `stockmovements`, `suppliers`, `purchaseorders`, `sales`, `disposals`, `stockcounts`
- **Blood Bank**: `bloodunits`, `bloodrequests`, `bloodissues`, `bloodreservations`
- **Emergency Resource Exchange**: `resourcelistings`, `resourcerequests`, `resourcetransfers`, `resourcereservations`, `interhospitalrequests`, `transferrequests`
- **System, Audit & AI**: `notifications`, `auditlogs`, `systemerrors`, `aipredictionlogs`, `emaillogs`, `counters`, `tasks`, `approvals`, `revokedtokens`

---

### 2. Pre-Audit Backup Verification

To comply strictly with safety mandates, a comprehensive database backup was executed on November 3, 2026:
- **Backup File Location**: `server/backups/backup_test_2026-11-03T06-16-06-722Z.json`
- **Backup Size**: 6,296,207 bytes (~6.29 MB)
- **Collections Archived**: 37 collections completely serialized.

---

### 3. Sterling Hospital Original Data Verification

Sterling Hospital (`6ae450acc645121cc4977220`, code: `STH-RJK`) baseline data before audit operations:
- **Users**: 3 accounts (`bharadkashyap5@gmail.com`, `dp6045463@gmail.com`, `blood.sterling@medstock.com`) $\to$ **Preserved 100%**.
- **Medicines**: 48 existing medicines $\to$ **Preserved 100%**.
- **Batches**: 57 existing batches $\to$ **Preserved 100%**.
- **Blood Units**: 28 existing units $\to$ **Preserved 100%**.
- **Audit Logs**: 42 records $\to$ **Preserved 100%**.

---

### 4. Indexing & Concurrency Integrity Audit

1. **Compound Multi-Tenant Uniqueness**:
   - `Medicine`: `{ hospital: 1, name: 1, strength: 1, manufacturer: 1 }` (unique)
   - `Batch`: `{ hospital: 1, medicine: 1, batchNumber: 1 }` (unique)
   - `PurchaseOrder`: `{ hospital: 1, poNumber: 1 }` (unique)
   - `Sale`: `{ hospital: 1, invoiceNumber: 1 }` (unique)
   - `BloodUnit`: `{ hospital: 1, unitNumber: 1 }` (unique)
2. **Partial Filter Expressions**:
   - `Sale.idempotencyKey`: Unique index with `{ partialFilterExpression: { idempotencyKey: { $type: 'string' } } }`. Eliminates duplicate submits from double-clicks or retries.
   - `ResourceRequest`: `{ listing: 1, requesterHospital: 1 }` with `{ partialFilterExpression: { isOpen: true } }`. Guarantees a hospital cannot have multiple open requests for the same listed item.
3. **Atomic Decrement Guarantees**:
   - `deductBatch` in `server/utils/inventory.js` utilizes `$expr: { $gte: [{ $subtract: ['$quantity', '$reservedQuantity'] }, qty] }`.
   - Inventory can never drop below zero, even under maximum concurrent checkout operations.
