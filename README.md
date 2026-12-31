<div align="center">
 
<img src="https://capsule-render.vercel.app/api?type=waving&color=0:7C3AED,50:6366F1,100:06B6D4&height=200&section=header&text=MedStock%20AI&fontSize=70&fontColor=ffffff&animation=fadeIn&fontAlignY=38&desc=Smart%20Medical%20Inventory%20for%20Hospital%20Networks&descAlignY=60&descAlign=50" alt="MedStock AI banner" width="100%"/>
 
<br/>
 
[![Typing SVG](https://readme-typing-svg.demolab.com?font=Fira+Code&weight=600&size=22&duration=3000&pause=900&color=7C3AED&center=true&vCenter=true&width=760&lines=Track+every+batch.+Catch+expiries+early.;FEFO+billing+%E2%80%A2+Holt+forecasting+%E2%80%A2+Blood+bank;Hospitals+sharing+stock+safely+across+a+network.)](https://git.io/typing-svg)
 
<br/>
 
![React](https://img.shields.io/badge/React_18-61DAFB?style=for-the-badge&logo=react&logoColor=black)
![Vite](https://img.shields.io/badge/Vite-646CFF?style=for-the-badge&logo=vite&logoColor=white)
![Node.js](https://img.shields.io/badge/Node.js_18+-339933?style=for-the-badge&logo=node.js&logoColor=white)
![Express](https://img.shields.io/badge/Express-000000?style=for-the-badge&logo=express&logoColor=white)
![MongoDB](https://img.shields.io/badge/MongoDB-47A248?style=for-the-badge&logo=mongodb&logoColor=white)
![Tailwind](https://img.shields.io/badge/Tailwind_CSS-06B6D4?style=for-the-badge&logo=tailwindcss&logoColor=white)
 
<br/>
 
**[🚀 Quick start](#-quick-start)** &nbsp;•&nbsp; **[✨ Features](#-features)** &nbsp;•&nbsp; **[🏗️ Architecture](#%EF%B8%8F-architecture)** &nbsp;•&nbsp; **[🔑 Demo accounts](#-demo-accounts)** &nbsp;•&nbsp; **[🧠 AI](#-ai-forecasting)**
 
</div>
 
---
 
> 💡 **In one line:** MedStock AI tracks every medicine batch and blood unit across a network of hospitals, sells the batch that expires first, warns before stock goes to waste, and lets hospitals lend each other what they can spare.
 
## 📊 At a glance
 
<div align="center">
 
| 🏥 Hospitals | 🧑‍⚕️ Roles | 🩸 Blood groups | 🗺️ Indian states + UTs | ✅ Backend tests |
|:---:|:---:|:---:|:---:|:---:|
| **Multi-tenant** | **4** | **8** | **36** | **83 passing** |
 
</div>
 
---
 
## ⚡ Why MedStock stands out
 
<div align="center">
 
| 😓 The usual way hospitals manage stock | 🚀 With MedStock AI |
|:---|:---|
| Spreadsheets that drift out of date | One live database, updated on every bill and receipt |
| Staff pick a box, often the wrong expiry | **FEFO** sends the earliest-expiring batch out first |
| Expired strips discovered during a shelf audit | Expired stock is **blocked from sale** at the database level |
| Reorders guessed from memory | **Holt-smoothed forecasts** with a plain-English reason |
| Hospitals ring each other to find stock | **Resource Exchange**: publish, request, approve, transfer |
| One shared login, no trail | **Role checks, email OTP, and a full audit trail** |
 
</div>
 
> [!NOTE]
> Every feature here is backed by a rule in the code, not only a screen. The "Core rules" section below explains how each one works.
 
---
 
## ✨ Features
 
<table>
<tr>
<td width="50%" valign="top">
 
### 📦 Inventory that thinks
- **Batch-wise stock** with expiry, price, and quantity per batch
- **FEFO billing**: the earliest-expiring batch sells first
- **Expiry protection**: expired stock can never be sold, even via a crafted API call
- **No negative stock**: race-safe atomic deductions
- **Every movement logged** with a reference number
 
</td>
<td width="50%" valign="top">
 
### 🤖 Forecasts you can explain
- **Holt's damped-trend** demand forecast, built from scratch
- **Reorder suggestions** with a safety stock margin
- **Expiry-loss estimates** in ₹
- **Plain-English "Why"** on every suggestion
- **Rule-based fallback** for new medicines, clearly labelled
 
</td>
</tr>
<tr>
<td width="50%" valign="top">
 
### 🩸 Blood bank
- Stock by **group and component** (whole blood, PRBCs, platelets, FFP)
- **Screening and quarantine** before release
- Units that are unscreened, expired, or quarantined **cannot be dispatched**
 
</td>
<td width="50%" valign="top">
 
### 🔁 Emergency Resource Exchange
- Hospitals **publish** surplus stock
- Others **browse and request** with a reason
- Admin **approves, partly approves, or rejects**
- Stock moves **once**, at the final *Complete* step
 
</td>
</tr>
<tr>
<td width="50%" valign="top">
 
### 🔐 Secure by default
- **Email OTP** two-factor sign-in for staff
- **Tenant isolation**: each hospital's data is filtered automatically
- **Role checks** enforced on the backend
- **Hashed** passwords, reset tokens, and OTPs
 
</td>
<td width="50%" valign="top">
 
### 📧 Alerts and reports
- Expiry, low-stock, and blood-shortage **email alerts**
- **Purchase orders** emailed to suppliers
- Scheduled **PDF inventory summaries**
- Super Admin **system health** dashboard with error grouping
 
</td>
</tr>
</table>
 
---
 
## 🧩 Capabilities at a glance
 
```mermaid
mindmap
  root((🩺 MedStock AI))
    📦 Inventory
      FEFO billing
      Expiry protection
      Race-safe stock
      Full movement log
    🧠 Forecasting
      Holt damped trend
      Reorder suggestions
      Expiry-loss estimates
      Plain-English reasons
    🩸 Blood bank
      Screening
      Quarantine
      Group and component stock
    🔁 Network
      Resource Exchange
      Approval workflow
      Tenant isolation
    🔐 Trust
      Role-based access
      Email OTP sign-in
      Audit trail
    📧 Reach
      Email alerts
      Supplier purchase orders
      PDF summaries
```
 
---
 
## 🎬 A sale in 5 steps
 
```mermaid
sequenceDiagram
    autonumber
    actor P as 💊 Pharmacist
    participant API as ⚙️ API
    participant DB as 🍃 MongoDB
 
    P->>API: Bill 60 × Paracetamol
    API->>DB: Find sellable batches<br/>(expiry > now, FEFO order)
    DB-->>API: Batch A: 50 · Batch B: 100
    API->>DB: Atomic deduct (quantity ≥ qty)
    API-->>P: 🧾 Invoice · 50 from A, 10 from B
```
 
---
 
## 🏗️ Architecture
 
```mermaid
flowchart LR
    UI["🖥️ React 18 + Vite<br/>Tailwind · Recharts"]
    API["⚙️ Express REST API<br/>JWT · role checks"]
    TEN["🏢 Tenant plugin<br/>AsyncLocalStorage"]
    DB[("🍃 MongoDB / Atlas")]
    AI["🧠 Forecasting<br/>Holt damped trend"]
    MAIL["📧 Nodemailer + PDFKit<br/>OTP · alerts · reports"]
 
    UI -- "/api + JWT" --> API
    API --> TEN --> DB
    API --> AI
    API --> MAIL
 
    classDef front fill:#EDE9FE,stroke:#7C3AED,color:#3B0764
    classDef back fill:#E0E7FF,stroke:#6366F1,color:#1E1B4B
    classDef data fill:#CFFAFE,stroke:#06B6D4,color:#083344
    class UI front
    class API,TEN,AI,MAIL back
    class DB data
```
 
<details>
<summary><b>🔄 Resource exchange lifecycle</b> (click to expand)</summary>
 
<br/>
 
```mermaid
flowchart LR
    A["📢 Publish<br/>listing"] --> B["🔍 Browse &<br/>request"]
    B --> C{"👩‍⚕️ Hospital Admin<br/>review"}
    C -- "approve / partial" --> D["📦 Ready for<br/>transfer"]
    C -- "reject" --> X["❌ Rejected"]
    D --> E["🚚 Dispatch<br/>cold chain checked"]
    E --> F["✅ Receipt<br/>confirmed"]
    F --> G["🏁 Completed<br/>stock moves once"]
 
    classDef ok fill:#DCFCE7,stroke:#16A34A,color:#052E16
    classDef warn fill:#FEF9C3,stroke:#CA8A04,color:#422006
    classDef bad fill:#FEE2E2,stroke:#DC2626,color:#450A0A
    class G,F ok
    class C,D warn
    class X bad
```
 
Approval **reserves** stock. Only the final *Complete* step moves it.
 
</details>
 
---
 
## 🎓 Three-minute demo walkthrough
 
Use the Sterling Hospital accounts from the [demo table](#-demo-accounts). The password is `Admin@123` for each.
 
| # | Log in as | Do this | What it shows |
|:---:|---|---|---|
| 1️⃣ | **Pharmacist** `dp604546@gmail.com` | Create a bill for Ibuprofen | The FEFO batch with the nearest expiry is picked automatically |
| 2️⃣ | **Pharmacist** | Try to bill an expired medicine | It is not offered in search, and the API refuses it too |
| 3️⃣ | **Hospital Admin** `bharadkashyap@gmail.com` | Open **AI Insights** → demand forecast | The forecast and its plain-English reason |
| 4️⃣ | **Hospital Admin** | Open **Approvals** | Transfer and disposal requests wait for admin sign-off |
| 5️⃣ | **Blood Bank** `blood.sterling@medstock.com` | Open **Blood inventory** | Stock by blood group, screening state, and critical alerts |
| 6️⃣ | **Super Admin** `superadmin@medstock.com` / `Super@123` | Open the system overview | Every hospital, open requests, and database health |
 
> [!TIP]
> Give each step about 30 seconds. Steps 1 and 2 together show the two core safety rules: FEFO and expiry protection.
 
---
 
## 🚀 Quick start
 
**You need:** Node.js 18+ and MongoDB, either local (`mongodb://127.0.0.1:27017`) or an Atlas URI.
 
```bash
# 1 · Backend
cd server
npm install
cp .env.example .env        # Windows: copy .env.example .env
npm run seed                # demo hospitals, medicines, batches, 120 days of sales
npm run dev                 # → http://localhost:5000
 
# 2 · Frontend (new terminal)
cd client
npm install
npm run dev                 # → http://localhost:5173
```
 
Open **http://localhost:5173** and sign in with a demo account below.
 
> 🔁 `npm run seed` can be re-run at any time. It resets the demo data, and every date is relative to today, so expired, near-expiry, and low-stock examples always appear.
 
---
 
## 🔑 Demo accounts
 
<details open>
<summary><b>Show / hide demo logins</b></summary>
 
<br/>
 
| 🏥 Hospital | 🎭 Role | 📧 Email | 🔒 Password |
|---|---|---|---|
| **Sterling Hospital** *(Rajkot)* | Hospital Admin | `bharadkashyap@gmail.com` | `Admin@123` |
| | Pharmacist | `dp604546@gmail.com` | `Admin@123` |
| | Blood Bank Staff | `blood.sterling@medstock.com` | `Admin@123` |
| **Shree Sai Multispecialty** *(Rajkot)* | Hospital Admin | `admin@medstock.com` | `Admin@123` |
| | Pharmacists | `staff@medstock.com` · `rahul@medstock.com` | `Staff@123` |
| | Blood Bank Staff | `blood@medstock.com` | `Blood@123` |
| **City Care Hospital** *(Ahmedabad)* | Admin · Pharmacist · Blood | `admin2@` · `pharma2@` · `blood2@medstock.com` | `Admin@123` · `Staff@123` · `Blood@123` |
| **Lifeline Medical Centre** *(Surat)* | Admin · Pharmacist · Blood | `admin3@` · `pharma3@` · `blood3@medstock.com` | `Admin@123` · `Staff@123` · `Blood@123` |
| **Platform** | 👑 Super Admin | `superadmin@medstock.com` | `Super@123` |
 
</details>
 
---
 
## 👥 Roles and permissions
 
| Capability | 👑 Super Admin | 🏥 Hospital Admin | 💊 Pharmacist | 🩸 Blood Bank Staff |
|---|:---:|:---:|:---:|:---:|
| Hospital settings | ✅ | Own hospital | ❌ | ❌ |
| Users | All | Own hospital | ❌ | ❌ |
| Medicines and billing | 📊 Reports | ✔️ Approvals | ✅ | ❌ |
| Blood stock | 📊 Reports | ✔️ Approvals | ❌ | ✅ |
| **Transfer approval** | ❌ | ✅ **Only here** | ❌ | ❌ |
| **Disposal approval** | ❌ | ✅ **Only here** | ❌ | ❌ |
 
> 🛡️ Staff **cannot** approve transfers, finalise disposals, change settings, or manage users. The backend enforces this. The frontend only hides buttons for usability.
 
---
 
## 🧠 How the core rules work
 
<details>
<summary><b>💊 FEFO: "First Expiry, First Out"</b></summary>
 
<br/>
 
Every batch has its own expiry date. When a bill is created, stock comes from the batch that expires soonest.
 
> **Example:** a sale of **60 units** with Batch A = **50** (expires first) and Batch B = **100** takes **50 from A** and **10 from B**.
 
Every deduction is a single conditional database update, so two sales can never take the same last units.
 
</details>
 
<details>
<summary><b>🚫 Expired stock is never sold</b></summary>
 
<br/>
 
Every sale query and every deduction includes `expiryDate > now`. Expiry day itself counts as expired, which is the conservative choice. Expired batches are blocked even when someone calls the API directly.
 
</details>
 
<details>
<summary><b>🔁 Transfers: approval reserves, completion moves</b></summary>
 
<br/>
 
Approving a request **reserves** stock; it does not deduct it. Only the final *Complete* step moves stock, and it runs exactly once. Every step is written to the audit log.
 
</details>
 
---
 
> [!WARNING]
> **Blood safety:** MedStock AI records screening status and blocks units that are unscreened, expired, or quarantined. It is **not** a clinical decision system. Compatibility, testing, and release decisions must follow your blood bank's protocols and qualified professionals.
 
---
 
## 🧠 AI forecasting
 
All logic lives in `server/utils/ai.js`. It is a transparent statistical model with no external ML service.
 
| | Feature | How it works |
|:---:|---|---|
| 📈 | **Demand forecast** | Holt's damped-trend smoothing on the last 120 days of sales. Gives next-30-day demand and a trend. |
| 🛒 | **Reorder suggestion** | Order-up-to level from forecast, lead time, and a safety margin (about 90% service level). |
| ⏰ | **Expiry risk** | Simulates FEFO to estimate how much stock will expire unsold, and its value in ₹. |
| 🐢 | **Slow movers** | Stock with no sales for 60 days, or more than 120 days of cover. |
| 🧮 | **Rule-based fallback** | Medicines with under 28 days of history use a simple rule, labelled as such in the UI. |
 
---
 
## 🧰 Tech stack
 
| Layer | Tools |
|---|---|
| 🎨 **Frontend** | React 18 · Vite · Tailwind CSS · React Router · Recharts · Axios |
| ⚙️ **Backend** | Node.js (ES modules) · Express |
| 🍃 **Database** | MongoDB · Mongoose |
| 🔐 **Auth** | JWT · bcrypt |
| 📧 **Email & PDF** | Nodemailer · PDFKit |
 
---
 
## 📁 Project structure
 
```
medstock-ai/
├── 🗄️ server/
│   ├── models/          database models
│   ├── controllers/     request handlers
│   ├── routes/          API routes and role checks
│   ├── utils/           FEFO, forecasting, seed data
│   └── lib/tenant.js    hospital data isolation
└── 🖥️ client/
    ├── src/pages/       one screen per module
    └── src/components/  shared UI
```
 
---
 
## 🧬 Under the hood
 
<details>
<summary><b>⚛️ The "no negative stock" guarantee</b> (simplified)</summary>
 
<br/>
 
Stock is never read, checked and then written in two steps. Each deduction is one atomic update that only succeeds when enough units remain:
 
```js
// Simplified from server/utils/inventory.js
const updated = await Batch.findOneAndUpdate(
  { _id: batch._id, quantity: { $gte: qty } },   // only if enough stock is left
  { $inc: { quantity: -qty } },                  // deduct in the same operation
  { new: true }
);
if (!updated) throw new Error("Insufficient stock, deduction refused");
```
 
**Tested result:** six parallel bills competing for 90 units → exactly three succeed.
 
</details>
 
<details>
<summary><b>🔄 Why bills can be retried safely</b></summary>
 
<br/>
 
The billing screen sends an `idempotencyKey` with every bill. A double-click or a network retry returns the bill that was already saved, instead of deducting stock a second time.
 
</details>
 
---
 
## 🧪 Tests
 
```bash
cd server && npm test        # 83 backend tests (unit + integration)
cd client && npm test        # 6 client route and permission tests
cd client && npm run build   # production bundle
```
 
---
 
## 🔌 API
 
<details>
<summary><b>Endpoints</b> (all under <code>/api</code>)</summary>
 
<br/>
 
Responses have the shape `{ success, message, data }`.
 
| Area | Examples |
|---|---|
| 🔐 Auth | `POST /auth/login` · `GET /auth/me` |
| 📦 Stock | `GET /stock/batches` · `POST /stock/in` · `POST /stock/out` |
| 🧾 Sales | `POST /sales` · `GET /sales/:id` |
| 🛒 Purchase orders | `/purchase-orders` · `POST /purchase-orders/:id/receive` |
| 🔁 Transfers | `/requests` |
| 🤝 Exchange | `/exchange/listings` · `/exchange/requests` |
| 🩸 Blood | `/blood/units` |
| 🧠 AI | `GET /ai/overview` · `GET /ai/forecast/:medicineId` |
 
</details>
 
---
 
## 🗺️ Roadmap
 
<div align="center">
 
| Upcoming | Status |
|:---|:---:|
| 📊 Platform-wide reports for Super Admin | ![planned](https://img.shields.io/badge/status-planned-7C3AED) |
| 🧪 Blood screening and release page | ![planned](https://img.shields.io/badge/status-planned-7C3AED) |
| 📜 Blood issue history | ![planned](https://img.shields.io/badge/status-planned-7C3AED) |
| 🌐 Server-side pagination for very large stores | ![idea](https://img.shields.io/badge/status-idea-06B6D4) |
 
</div>
 
---
 
<div align="center">
 
**Built with** React · Node · Express · MongoDB
 
⭐ **Found it useful? Star the repo** to follow along as it grows.
 
<img src="https://capsule-render.vercel.app/api?type=waving&color=0:06B6D4,50:6366F1,100:7C3AED&height=100&section=footer" alt="footer" width="100%"/>
 
</div>
 
