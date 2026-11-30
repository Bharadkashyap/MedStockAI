# MedStock AI: Smart Medical Inventory Management System

A full-stack MERN web application for a **network of hospitals**: batch-wise medicine inventory (FEFO, expiry tracking, billing, suppliers, purchase orders, explainable AI forecasting), a **blood bank** inventory with screening and traceability, and **hospital-to-hospital requests / transfers** with approvals, disposal workflow, physical stock counts, tasks and audit logs.

> Four roles: **Super Admin, Hospital Admin, Pharmacist, Blood Bank Staff** (see section 2a). Every hospital's data is isolated from the others.

---

## 1. Tech stack

| Layer | Technology |
|---|---|
| Frontend | React 18, Vite, Tailwind CSS, React Router, Recharts, Lucide icons, Axios, react-hot-toast |
| Backend | Node.js (ES modules), Express |
| Database | MongoDB + Mongoose |
| Auth | JWT + bcrypt (bcryptjs) |
| AI | Holt damped-trend exponential smoothing (written from scratch in `server/utils/ai.js`, no external ML service) |

## 2. Installation (about 5 minutes)

**Prerequisites:** Node.js 18+, and MongoDB running locally (`mongodb://127.0.0.1:27017`) or a free MongoDB Atlas URI.

```bash
# 1) Backend
cd server
npm install
cp .env.example .env        # (Windows: copy .env.example .env)  then edit JWT_SECRET / MONGO_URI
npm run seed                # creates demo users, medicines, batches, 120 days of sales...
npm run dev                 # API on http://localhost:5000

# 2) Frontend (new terminal)
cd client
npm install
npm run dev                 # App on http://localhost:5173
```

Open **http://localhost:5173**.

| Role | Email | Password |
|---|---|---|
| **Sterling Hospital Demo (Rajkot)** | | |
| ↳ Hospital Admin | `bharadkashyap5@gmail.com` | `Admin@123` |
| ↳ Pharmacist | `dp6045463@gmail.com` | `Admin@123` |
| ↳ Blood Bank Staff | `blood.sterling@medstock.com` | `Admin@123` |
| **Super Admin** | `superadmin@medstock.com` | `Super@123` |
| **Shree Sai Multispecialty (Rajkot)** | | |
| ↳ Hospital Admin | `admin@medstock.com` | `Admin@123` |
| ↳ Pharmacists | `staff@medstock.com`, `rahul@medstock.com` | `Staff@123` |
| ↳ Blood Bank Staff | `blood@medstock.com` | `Blood@123` |
| **City Care Hospital (Ahmedabad)** | `admin2@` / `pharma2@` / `blood2@medstock.com` | `Admin@123` / `Staff@123` / `Blood@123` |
| **Lifeline Medical Centre (Surat)** | `admin3@` / `pharma3@` / `blood3@medstock.com` | `Admin@123` / `Staff@123` / `Blood@123` |
| **Green Cross Clinic (pending)** | `admin4@medstock.com` | `Admin@123` (pending Super Admin approval) |

`npm run seed` can be re-run any time; it wipes and rebuilds the demo data. All dates are relative to *today*, so the demo always contains expired, near-expiry, low-stock and slow-moving examples.

## 2a. Roles and permissions

| Feature | Super Admin | Hospital Admin | Pharmacist | Blood Bank Staff |
|---|---|---|---|---|
| System management (settings, thresholds, notification rules) | Yes | No | No | No |
| Hospital management (approve / suspend / deactivate) | All hospitals | Own hospital profile + departments | No | No |
| User management | All users | Own hospital: Pharmacist and Blood Bank accounts | No | No |
| Medicine management | Reports | View + approvals (delete, stock removal) | Add / edit, batches, suppliers, POs, billing | No |
| Blood management | Reports | View + approvals | No | Add units, screening, quarantine |
| QR / barcode scan, physical count | No stock to scan | Scan, review counts | Yes (medicine) | Yes (blood) |
| Medicine requests | Monitor | Final approval | Create, track, respond, dispatch, receive | No |
| Blood requests | Monitor | Final approval | No | Create, track, respond, reserve, dispatch, receive |
| Disposal / stock delete | No | **Finalises** | Reports only | Quarantines + reports only |
| Tasks | No | Assigns | Completes own | Completes own |
| Audit logs | All | Own hospital | Own activity | Own activity |

**Multi-hospital isolation.** `server/lib/tenant.js` is a Mongoose plugin + `AsyncLocalStorage`: every request runs in its user's hospital context and every query, aggregate and insert on a tenant model is automatically filtered by `hospital`. Hospital users therefore cannot read or write another hospital's data even if a controller forgets a filter. The Super Admin runs without a hospital context (system-wide). Cross-hospital features (network search, transfers) use `unscoped()` explicitly and only expose approved hospitals.

**Transfer workflow** (`controllers/requestController.js`): requester creates → donor staff *respond* (a recommendation) → donor **Hospital Admin approves** (checked against real stock) → blood only: staff *reserve* units → staff *dispatch* (medicine: FEFO deduction; blood: units leave) → requester staff *receive* (medicine batches created in their stock; blood units arrive in **quarantine** until verified). Each step is in the request's tracking timeline and the audit log. Staff can never approve.

**Disposal:** staff *report* damaged / expired / unsuitable stock; stock only changes when the Hospital Admin approves. Blood units are quarantined immediately but disposed only on approval.

**Blood safety note:** clinical suitability, compatibility, testing and release decisions must follow your blood bank's protocols and qualified professionals. The app records screening status and blocks units that are not screened/passed, expired or quarantined from being reserved or dispatched, but it is not a clinical decision system.

## 3. Folder structure

```
medstock-ai/
├── server/
│   ├── server.js                 # entry: Express app, DB connection, hourly alert scan
│   ├── config/db.js              # Mongoose connection
│   ├── models/                   # User, Category, Medicine, Batch, Supplier, PurchaseOrder,
│   │                             # Sale, StockMovement, Notification, Setting, Counter
│   ├── controllers/              # auth, user, category, medicine, stock, sale, supplier,
│   │                             # purchaseOrder, notification, setting, dashboard, report, ai
│   ├── routes/index.js           # every REST endpoint + which role/permission may call it
│   ├── middleware/               # auth.js (JWT, roles, permissions), validate.js, error.js
│   └── utils/
│       ├── inventory.js          # CORE RULES: FEFO, atomic deduction, expiry status, alerts
│       ├── ai.js                 # forecasting, reorder, stock-out, expiry risk, slow movers
│       ├── helpers.js            # AppError, asyncHandler, date helpers
│       └── seed.js               # demo data generator
└── client/
    ├── vite.config.js            # dev proxy: /api -> http://localhost:5000
    └── src/
        ├── api/                  # axios instance (JWT interceptor) + useFetch hook
        ├── context/AuthContext   # login state, role + permission checks
        ├── components/           # Layout (sidebar/topbar), DataTable, Modal, ui kit, InvoiceView
        ├── config/navigation.js  # sidebar menu per role (single source); navigation.test.js checks it against App.jsx routes
        ├── pages/                # 17 pages (see below)
        └── utils/                # formatting, CSV export
```

## 4. Modules and where to find them

| Module | Page | Who |
|---|---|---|
| Login & authentication | `/login` | everyone |
| Dashboard | `/` (a different dashboard per role) | all |
| Medicine CRUD | `/medicines` | view: all · add/edit: permission · delete: admin |
| Category management | `/categories` | admin |
| Batch-wise inventory | `/inventory` | view: all · write-off: permission |
| Stock in / out | `/stock` | permission based |
| Billing (POS) | `/billing` | `billing` permission |
| Sales history & invoice print | `/sales` | staff see own bills, admin sees all |
| Expiry tracking | `/expiry` | both |
| Low-stock alerts | `/low-stock` | both |
| Suppliers | `/suppliers` | admin |
| Purchase orders (create → order → receive) | `/purchase-orders` | admin |
| AI: forecast, reorder, stock-out, expiry risk, slow movers | `/ai` | admin |
| Reports (sales, inventory, purchases, CSV export) | `/reports` | admin |
| Staff management + permissions | `/staff` | admin |
| Transaction history (audit trail) | `/transactions` | both |
| Notifications | `/notifications` | both |
| Profile & settings (alert windows, pharmacy details) | `/profile` | both (settings: admin) |

## 5. Business rules and how they are implemented (viva-ready)

1. **Batch-wise stock.** A `Medicine` has no quantity. Stock lives in `Batch` documents (batch number, expiry, purchase price, MRP, quantity). `Batch` has a unique index on `(medicine, batchNumber)`.
2. **FEFO.** `fefoBatches()` in `utils/inventory.js` sorts sellable batches by `expiryDate` ascending. Billing allocates a sale across batches in that order; a bill for 60 Paracetamol with Batch A = 50 and Batch B = 100 takes 50 from A and 10 from B.
3. **Expired stock is never sold.** Every sale query and every deduction filter includes `expiryDate > now`, so even a crafted API call cannot sell expired stock. Expiry itself counts as expired (conservative).
4. **No negative stock / race conditions.** Deduction is one atomic MongoDB operation: `findOneAndUpdate({ _id, quantity: { $gte: qty } }, { $inc: { quantity: -qty } })`. If two cashiers sell the last strip at the same instant, only one succeeds. (Tested: 6 parallel bills for 90 units of stock → exactly 3 succeed.)
5. **No duplicate deductions.** The billing screen sends an `idempotencyKey` (unique per bill). A double-click or network retry returns the already saved bill instead of deducting again.
6. **Rollback.** If anything fails after some batches were deducted, `createSale` restores the quantities. *Note:* Mongo multi-document transactions need a replica set, which a student laptop usually does not have; atomic conditional updates + compensation give the same safety on a standalone server. (Easy to switch to `session.withTransaction()` on Atlas.)
7. **Every movement is recorded.** `StockMovement` rows are written for purchase receipts, manual stock-in, sales, damage, expiry write-off, supplier returns and adjustments, each with the batch balance after the change and a reference (invoice / PO number).
8. **Configurable expiry alerts.** `Setting.nearExpiryDays` / `criticalExpiryDays` (Profile → settings) drive the Expiry page, dashboard and notifications.
9. **Low stock** = sellable (non-expired) quantity ≤ `reorderLevel`; 0 sellable = out of stock.
10. **PO receiving.** `receiveOrder` validates all lines first, then atomically flips the PO `ordered → receiving` (a lock that prevents double receiving), creates/tops-up batches, records movements and sets the status to `received`.
11. **GST.** MRP is GST-inclusive (Indian retail rule). Invoices show the GST contained in the total; profit reports use `revenue − GST − purchase cost`.

## 6. AI features, explained simply

All logic is in `server/utils/ai.js`. It is a transparent statistical model, **not** random numbers.

| Feature | Method |
|---|---|
| Demand forecast | Daily sales (last 120 days) → weekly totals → **Holt's damped-trend exponential smoothing**. Gives next-30-day demand, trend (rising/falling/stable), a likely range, and a confidence level from the model's backtest error (MAE / average demand). |
| Reorder suggestion | `order-up-to = daily forecast × (lead time + horizon) + safety stock`; `safety = 1.28 × σ × √lead time` (~90% service level). Quantity = order-up-to − stock on hand − stock already on order (open POs). Triggered when stock ≤ `max(forecast × (lead time + buffer days), reorder level)`. |
| Stock-out risk | days of stock = sellable ÷ forecast per day, compared with the supplier's lead time. |
| Expiry risk | Simulates FEFO: units of earlier-expiring batches sell first; how many units of each batch remain unsold on its expiry date at the forecast sales rate → expected loss in ₹. |
| Slow-moving | Stock on hand but no sales in 60 days, or stock cover above 120 days at the recent sales rate. |
| **Fallback** | With < 28 days of history or < 8 selling days a medicine uses a **rule-based fallback** (simple average or reorder-level rule). The UI clearly labels it "Rule-based" and explains why. |

Every suggestion includes a plain-English "Why" sentence.

## 7. Security and access control

* Passwords hashed with bcrypt; sessions are JWTs (7 days) sent as `Authorization: Bearer`.
* **Backend:** `protect` (valid token, active user, approved hospital, sets the hospital context) → `authorize('hospital_admin', ...)` (role). See `routes/index.js`; each route lists exactly what it needs.
* **Frontend:** sidebar hides admin items, `Protected adminOnly` redirects staff, buttons hide per permission. (The backend is the real gatekeeper; the frontend is for usability.)
* Pharmacists and Blood Bank Staff can never: approve transfers, finalise disposals, remove stock directly, manage users or change settings.

## 8. Main API endpoints (all under `/api`)

```
POST /auth/login                      GET /auth/me        PUT /auth/profile      PUT /auth/password
GET  /dashboard                       GET/PUT /settings
CRUD /users            (admin)        CRUD /categories    (admin write)
CRUD /medicines                       CRUD /suppliers     (admin)
GET  /stock/batches | /stock/fefo/:medicineId | /stock/expiry | /stock/low | /stock/movements
POST /stock/in        POST /stock/out
POST /sales           GET /sales      GET /sales/:id
CRUD /purchase-orders (admin)         PATCH /purchase-orders/:id/status     POST /purchase-orders/:id/receive
GET  /notifications   PATCH /notifications/read-all   POST /notifications/scan
GET  /reports/sales | /reports/inventory | /reports/purchases   (admin)
GET  /ai/overview | /ai/forecast/:medicineId                    (admin)
```
Response shape: `{ success, message, data }`. Errors: `{ success: false, message }`.

## 9. Suggested demo script for the viva

1. Log in as **pharmacist** (staff@medstock.com) → show the sidebar; try opening `/staff` (redirected). Then see the 4-role flow: Pharmacist requests Azithromycin from City Care → log in as `admin2@medstock.com` to approve → `pharma2@` dispatches → `staff@` receives.
2. **Billing**: add Ibuprofen (two batches, one expiring in ~20 days) → note the "FEFO" chip picks the near-expiry batch → complete the sale and print the invoice.
3. **Inventory** → batch list shows "Sell first" and the quantities updated; **Transactions** shows the `sale_out` entry.
4. Show that **expired Ciprofloxacin** cannot be billed (not offered in search; API also refuses).
5. Log in as **Hospital Admin** (admin@medstock.com) → Dashboard (real aggregates) → **AI Insights**: open a medicine in *Demand forecast*, read the explanation; show the two *Rule-based* medicines (new items) and why.
6. Create a PO from selected AI suggestions → place it → **Receive** it (batch + expiry) → stock increases; try receiving twice (blocked).
7. Change the near-expiry window in **Profile & settings** and watch the Expiry page change.

## 10. Production notes

* `cd client && npm run build` creates `client/dist`; serve it with any static host and set `VITE_API_URL` to the API URL, or serve `dist` from Express.
* Set a long random `JWT_SECRET` and restrict `CLIENT_URL` (CORS).
* Tables fetch up to 500–2000 recent rows and filter/sort/paginate in the browser, which is plenty for a single store; move to server-side pagination if a store has millions of rows.

## 11. Multi-hospital additions: pages and endpoints

| Page | Route | Role |
|---|---|---|
| Hospitals (approve / suspend / deactivate / create) | `/hospitals` | Super Admin |
| Users & roles, permission matrix | `/admin-users` | Super Admin |
| Stock availability of all hospitals | `/system-exchange?tab=stock` (also `/system-inventory`) | Super Admin |
| Request activity + pending monitor | `/system-exchange?tab=requests` (also `/system-requests`) | Super Admin |
| System settings, notification rules, alert thresholds | `/system-settings` | Super Admin |
| Audit logs | `/audit` | all (scope differs) |
| Approvals (requests, disposals, stock counts) | `/approvals` | Hospital Admin |
| Hospital profile + departments | `/hospital` | Hospital Admin |
| Staff accounts of own hospital | `/staff` | Hospital Admin |
| Tasks | `/tasks` | Hospital Admin assigns, staff complete |
| Blood inventory | `/blood` | Blood Bank Staff (+ Hospital Admin view) |
| Find medicine / blood in other hospitals | `/network`, `/blood/network` | Pharmacist / Blood Bank / Admin |
| Requests (incoming / outgoing, tracking) | `/requests` | all hospital roles |
| Scan QR / barcode | `/scan` | Hospital Admin, Pharmacist, Blood Bank |
| Physical stock count | `/counts` | Pharmacist, Blood Bank |
| Report / quarantine & disposal | `/disposals` | Pharmacist, Blood Bank |
| Hospital registration (public) | `/register` | anyone (needs Super Admin approval) |

```
POST /auth/register-hospital
/admin/*  overview | inventory | requests | hospitals | users | roles | system-settings          (Super Admin)
GET/PUT /hospital         /users (Hospital Admin)       /tasks      /counts      /disposals
/blood/units | /blood/summary | /blood/units/:id/screening | /blood/units/:id/quarantine
/network/hospitals | /network/medicines?search= | /network/blood?bloodGroup=&component=
/requests  + /:id/respond | assign | approve | reject | reserve | dispatch | receive | cancel
GET /scan/:code      GET /audit      GET /reports/blood | /reports/wastage
```
Tests: with MongoDB running, `npm run seed`, then call the endpoints above with the demo accounts. The permission rules live in one place: `server/routes/index.js` plus the step checks inside `requestController.js`.

---

## Emergency Resource Exchange (hospital-to-hospital sharing)

Sidebar: **Emergency Resource Exchange** (Hospital Admin, Pharmacist, Blood Bank Staff) and **Resource Exchange** (Super Admin, monitor only; its tabs show Stock availability and Request activity).
This is separate from the older *Find Medicine / Requests* flow, which is unchanged.

**How it works**

1. Hospital B **publishes** one item it is willing to share (rare / emergency / critical-shortage / near-expiry medicine, or screened blood). Only eligible stock can be offered.
2. Hospital A **browses** (search + filters) and **requests** a quantity with a reason and contact details.
3. Hospital B's **Hospital Admin** reviews, checks live stock, then **approves (fully or partly)** or **rejects**. Approval **reserves** stock; it never deducts it.
4. B's staff mark it **ready**, then **dispatch** (blood: issue checks + bag numbers re-entered, cold chain confirmed).
5. A's staff **confirm receipt** (blood: bag numbers re-entered).
6. B **completes** the transfer. This is the only step that moves stock: B is deducted, A is credited, stock movements are logged. It runs once.

Statuses: `PENDING, UNDER_REVIEW, APPROVED, PARTIALLY_APPROVED, REJECTED, READY_FOR_TRANSFER, IN_TRANSIT, COMPLETED, CANCELLED`.
The transfer record has its own finer status (`READY, IN_TRANSIT, RECEIVED, COMPLETED, CANCELLED`) so dispatch, receipt and completion stay distinct.

**Safety rules enforced by the API**

- Hospital id always comes from the JWT. A request that does not involve your hospital returns 404.
- Other hospitals only receive a whitelisted public view of a listing (no prices, suppliers, batch numbers, stock totals, bag numbers).
- Expired, short-dated (< 14 days; < 2 days for near-expiry sharing), quarantined, reserved, unscreened or unreleased stock cannot be offered or approved.
- Reservations: `Batch.reservedQuantity` (medicine, FEFO) and blood unit status `reserved`. `deductBatch` refuses to sell or write off reserved units.
- Blood is issued only by Blood Bank Staff. Received blood enters the requester's inventory in **quarantine, screening pending**. Blood group alone is never treated as compatibility.
- Approval and rejection are Hospital Admin only (consistent with the existing "final approval" rule). Change `APPROVER_ROLES` in `server/utils/exchangeRules.js` to widen it.
- Approve / cancel / complete run in a **MongoDB transaction** on Atlas or any replica set. On a standalone dev MongoDB they fall back to atomic conditional updates with compensating rollback. Force the fallback with `EXCHANGE_USE_TRANSACTIONS=false`.
- Every step writes an audit log (`exchange.*`) and notifications reuse the existing notification system (type `exchange`).

**API** (all under `/api/exchange`)

| Method | Path | Purpose |
|---|---|---|
| GET | `/summary` | dashboard counts for the caller's hospital |
| GET | `/publishable` | the caller's own shareable stock |
| GET / POST | `/listings` | browse other hospitals' listings / publish |
| GET | `/listings/mine`, `/listings/:id` | own listings / one listing |
| PUT, PATCH | `/listings/:id`, `/listings/:id/state` | edit / pause, resume, withdraw |
| GET / POST | `/requests` | list (`box=incoming\|outgoing`, filters, pagination) / submit |
| GET | `/requests/:id` | detail with history, stock lines, allowed actions |
| POST | `/requests/:id/{review,approve,reject,ready,dispatch,receive,complete,cancel}` | workflow steps |
| GET | `/admin/summary`, `/admin/requests`, `/admin/audit` | Super Admin monitoring (read only) |

**Database changes** (no migration needed): new collections `resourcelistings`, `resourcerequests`, `resourcereservations`, `resourcetransfers`; new optional field `Batch.reservedQuantity`; new notification type `exchange`.
Counter `exchange-request` (global) numbers requests `XRQ-000001`.

**Tests**

```bash
cd server && npm install
npm run test:unit   # pure rules: status machine, permissions, FEFO, privacy whitelist (no database)
npm test            # also runs tests/exchange.integration.test.js against mongodb-memory-server (replica set + fallback modes)
```

Sidebar check (client):

```bash
cd client && npm test   # every role's menu, each link's route and role guard in App.jsx
```

When a medicine is new to the receiving hospital it is created with **MRP 0** (the owner's prices are never shared). Set the MRP before billing.

## 8. Integrated Email System & 2FA Security

MedStock AI includes a complete hospital-grade email notification, automated reporting, and multi-factor authentication system powered by **Nodemailer** and **PDFKit**.

### Key Email Features

1. **Role-Based Email OTP Authentication**:
   - Hospital staff roles (`hospital_admin`, `pharmacist`, `blood_bank_staff`) require mandatory two-factor authentication via a single-use 6-digit numeric OTP sent to their registered email address.
   - `super_admin` logs in directly with credentials without OTP requirement, ensuring unimpeded multi-tenant system administration.
   - Enforced strictly on the backend: credentials exchange returns a temporary restricted token (`otp_pending`); authenticated session JWTs are only issued upon OTP validation.
   - Security controls: 5-minute code expiration, single-use invalidation, max 5 verification attempts, and 60-second resend cooldown.
   - Raw OTP codes and credentials are never exposed in API responses or plain-text application logs.

2. **Secure Password Reset**:
   - Time-limited (15-minute) password reset links sent via email.
   - Crypto-random 32-byte tokens hashed with SHA-256 in the database.
   - Generic API responses prevent account enumeration.

3. **Operational Hospital Alerts**:
   - **Medicine Alerts**: Automated notifications for expired batches, near-expiry medications (FEFO guidance), and out-of-stock / low-stock reorder thresholds.
   - **Blood Bank Alerts**: Critical blood inventory shortages by group, expiring blood bags, and urgent cross-hospital blood requests.
   - **Emergency Resource Exchange**: Notifications across all 8 lifecycle events (new requests, approvals, rejections, ready for transfer, dispatch with cold-chain confirmation, receipt, completion, and cancellation).
   - **Procurement & Purchase Orders**: Automatic purchase orders emailed to suppliers upon order confirmation, plus delivery receipt updates to hospital pharmacists.
   - **Stock Discrepancy Alerts**: Real-time alerts to Hospital Admins when physical counts differ from system quantities.
   - **Security Alerts**: Instant notifications for password updates, account activation/deactivation, and suspicious authentication attempts.

4. **Automated Inventory Reports with PDF Attachments**:
   - Scheduled daily or weekly hospital inventory summaries.
   - Professional PDF report generated in-memory with PDFKit containing executive KPIs, stock valuation by category, critical expiry items, and blood bank availability.
   - Manual trigger option in hospital settings.

5. **Email Delivery Logs & Audit Trail**:
   - Every outbound email is recorded in the `EmailLog` database collection with recipient, subject, template type, delivery status (`sent`, `simulated`, or `failed`), and error details.
   - Hospital Admins can view delivery logs, test SMTP connectivity, and customize alert preferences under **Profile & Settings**.

### SMTP Configuration

Configure your SMTP credentials in `server/.env`:

```env
# SMTP Configuration
SMTP_HOST=smtp.gmail.com
SMTP_PORT=587
SMTP_SECURE=false
SMTP_USER=notifications@yourhospital.com
SMTP_PASS=your_app_specific_password
EMAIL_FROM="MedStock AI" <notifications@yourhospital.com>
```

> **Simulation / Development Mode**: If SMTP variables are left blank, MedStock AI automatically activates safe simulation mode. Authentication and operational events log simulated delivery with message IDs in `EmailLog`, allowing full offline local development without external dependencies.

---

## 9. System Health Monitoring, Error Diagnostics & 2FA Password Change

### 1. System Health & Error Logs (`/system-errors`)
- **Dedicated Super Admin Section**: Comprehensive incident monitoring dashboard accessible from Platform Dashboard and sidebar (`/system-errors`).
- **Persistent Error Capture**: Automatically records 500 server errors, database connection exceptions, API failures, and unhandled exceptions into MongoDB Atlas collection `systemerrors`.
- **Diagnostics & Correlation**: Captures HTTP status code, error type, message, request method, endpoint, request correlation ID (`req.id`), affected module, user ID & role, hospital ID, latency duration, server environment, Node version, and database state.
- **Intelligent Error Grouping**: SHA-256 fingerprinting deduplicates identical recurring exceptions within 24 hours, tracking `occurrenceCount` and timestamps without flooding the database.
- **Client Render Error Boundary**: React `<ErrorBoundary>` automatically catches client render crashes and posts diagnostic reports to `/api/system-errors/client`.
- **Search, Filter & KPI Analytics**: Real-time stats for Total Incidents, Unresolved, 5xx Server Errors, 4xx Client Errors, and Critical Incidents. Filterable by status, severity, module, HTTP status code, and date range.
- **Detailed Technical Reports & Protected Status Transitions**:
  - Modal panel providing deep technical stack traces, sanitized request payloads, and diagnostics.
  - Lifecycle state machine: `unresolved` → `investigating` → `resolved` → `ignored`.
  - Resolution enforcement: Critical incidents require a meaningful resolution note (at least 5 characters).
  - Append-only audit history tracking administrator identity, timestamp, previous status, and notes.
- **Strict Role Isolation**: All error logs and management APIs (`/api/system-errors`) are strictly restricted to Super Admin (`super_admin`); hospital roles receive 403 Forbidden.

### 2. OTP-Verified Password Change
- **Multi-Factor Profile Security**: Integrated into **Profile & Settings** (`/profile`).
- **3-Stage Security Workflow**:
  1. Authenticated user requests password change OTP (`POST /api/auth/password-change/request-otp`).
  2. Single-use 6-digit OTP dispatched via email; user verifies OTP (`POST /api/auth/password-change/verify-otp`).
  3. Upon verification, server issues a cryptographic single-use 15-minute `changeTicket` enabling new password submission (`PUT /api/auth/password-change`).
- **Security Controls**:
  - 5-minute OTP expiration, SHA-256 hashed storage, single-use invalidation.
  - Max 5 verification attempts before invalidation.
  - 60-second resend cooldown timer.
  - Replay protection: `changeTicket` is cleared immediately after single use.
  - Bcrypt password hashing and automatic security alert email upon change.

### 3. Hospital Identity & Partitioning in Hospital Admin Dashboard
- **Prominent Header Identity**: Displays official hospital name, unique hospital code/ID (`hosp.code`), verification badge, hospital type, city, state, licence/registration number, and blood bank status directly on the Hospital Admin Dashboard.
- **Trusted Attribution**: Retrieved strictly from the authenticated user-to-hospital database relationship, never trusting frontend-supplied parameters.
- **Enforced Data Isolation**: Enforced by `tenantPlugin` via `AsyncLocalStorage` across medicines, batches, blood units, sales, purchase orders, tasks, and audit logs. Cross-hospital transfers strictly validated by owning and requesting parties.

---

## 10. Role-Based Dashboards, Form Validation & Indian State-City Dropdowns

### 1. Consistent Role-Based Dashboards & Hospital Identity
- **Universal Hospital Identity Banner (`HospitalIdentityBanner.jsx`)**: Rendered consistently at the top of dashboards for **Hospital Admin**, **Pharmacist**, and **Blood Bank Staff**.
- Displays hospital name, hospital code (`code`), verified approval status pill, user role pill (`Hospital Admin`, `Pharmacist`, `Blood Bank Staff`), blood bank capability indicator, geographic location (`City, State`), licence number, official contact phone, and active tenant data-isolation status.
- Maintains unified layout styling, quick-action links to Hospital Profile, and seamless responsive design across all viewports.

### 2. Sterling Hospital Demo Setup
- **Pre-configured Turnkey Demo**:
  - **Hospital Admin**: `bharadkashyap5@gmail.com` (Password: `Admin@123`)
  - **Pharmacist**: `dp6045463@gmail.com` (Password: `Admin@123`)
  - **Blood Bank Staff**: `blood.sterling@medstock.com` (Password: `Admin@123`)
- **Rich Seed Data**: Includes 25 medicines across categories, healthy batches, near-expiry alerts, low-stock notifications, 62 blood units across all 8 blood groups (Whole Blood, PRBCs, Platelets, FFP), suppliers, purchase orders, 1,600+ historical billing transactions, physical counts, pending tasks, and inter-hospital transfer requests with full data isolation.

### 3. Indian State & Dependent City Dropdowns (`StateCitySelect.jsx`)
- Complete data set covering all **28 Indian States** and **8 Union Territories** mapped to their commercial and medical hubs (`client/src/data/indianStatesCities.js`).
- Applied across **Hospital Registration** (`Register.jsx`), **Hospital Profile** (`HospitalProfile.jsx`), and **Super Admin Hospital Creation/Editing** (`Hospitals.jsx`).
- **Interactive Dependency**: The City dropdown remains disabled until a State is selected; changing the selected State automatically resets the City to prevent invalid state-city pairs.

### 4. Comprehensive Validation for Every Form
- **Frontend & Backend Dual Enforcement**: All forms feature mandatory field checks, inline error banners, email regex format checks, 10-digit Indian phone validation, password strength criteria (6+ characters), non-negative numeric constraints, future expiry date requirements, and date ordering (`expiry > manufacture`).
- **Duplicate Submission Protection**: All submit buttons enforce `disabled={busy}` with active `<Spinner />` indicators to prevent accidental double-submitting during network operations.

### 5. Automated Verification
- **Backend Tests**: 83/83 unit and integration tests passing (`npm --prefix server test`).
- **Client Tests**: 6/6 navigation and permission route tests passing (`npm --prefix client test`).
- **Production Build**: Verified with Vite production bundling (`npm --prefix client run build`).

---

## Deferred (future scope)

These are intentionally not in the sidebar because they are not implemented. No placeholder pages exist for them.

- **Super Admin Reports & Analytics:** the reporting APIs are hospital-scoped. A platform-wide report needs aggregated, non-sensitive endpoints first.
- **Blood Screening & Release as its own page:** screening is recorded in Blood Inventory today, and there is no separate release step.
- **Blood Issue History:** no issue log page exists yet.
- **Hospital Admin stock-out menu entry:** the stock-out tool on `/stock` is reachable only by URL.

