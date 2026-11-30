# Final System Audit Report: MedStock AI
## Document 02: System Architecture Audit

**Target System**: MedStock AI Enterprise Hospital Inventory & Resource Exchange  
**Architecture Paradigm**: Multi-Tenant Modular Monolith with Decoupled React Frontend  
**Auditor**: Senior Software Architect  

---

### 1. High-Level Architectural Diagram

```mermaid
flowchart TD
    subgraph ClientLayer ["Client Layer (React 18 + Vite + TailwindCSS)"]
        UI_AUTH["Authentication & OTP UI"]
        UI_DASH["Hospital / Super Admin Dashboard"]
        UI_PHARM["Pharmacy POS & FEFO Billing"]
        UI_BLOOD["Blood Bank Inventory & Screening"]
        UI_EXCH["Emergency Inter-Hospital Exchange"]
        UI_AI["AI Insights & Forecasting UI"]
        UI_POPUP["High Priority Alert System Modal"]
    end

    subgraph APILayer ["Backend API Layer (Express + Node.js ESM)"]
        AUTH_MW["JWT & Multi-Tenant AsyncLocalStorage Context"]
        RATE_LIMIT["Rate Limiters (Auth, OTP Resend, Incident)"]
        ROUTERS["REST API Routers (/api/*)"]
    end

    subgraph ServiceLayer ["Business Logic & Security Services"]
        INV_SRV["Inventory & FEFO Allocation Engine"]
        EXCH_SRV["Inter-Hospital Reservation & Exchange Engine"]
        AUDIT_SRV["Tamper-Evident Audit Logging"]
        ERR_SRV["System Error Incident Recording & Sanitizer"]
        GEMINI_SRV["Google Gemini LLM Service with Rate Limiter & Fallback"]
        EMAIL_SRV["Simulated Nodemailer / EmailLog Engine"]
    end

    subgraph DataLayer ["Data Persistence Layer (MongoDB Atlas Replica Set)"]
        TENANT_PLUGIN["Mongoose Tenant Plugin (AsyncLocalStorage Scoping)"]
        DB_COLLECTIONS[("37 Multi-Tenant Collections")]
    end

    ClientLayer --> |HTTPS / Bearer JWT| APILayer
    APILayer --> ServiceLayer
    ServiceLayer --> DataLayer
    GEMINI_SRV -.-> |Secure API Key / SHA-256 Hashed Payloads| GEMINI_EXT["Google Gemini API Cloud"]
```

---

### 2. Multi-Tenancy Architecture Audit

Multi-tenancy in MedStock AI is implemented using **Node.js `AsyncLocalStorage`** and a custom **Mongoose Plugin** (`server/lib/tenant.js`).

1. **Context Initialization**:
   - In `server/middleware/auth.js`, after verifying the JWT token and user role, the request enters `runWithHospital(user.hospital, next)`.
   - The current tenant ID is securely bound to the active async execution context.
2. **Schema-Level Enforcement**:
   - The `tenantPlugin` automatically appends `hospital: { type: ObjectId, ref: 'Hospital', index: true }` to all tenant-scoped schemas (`Medicine`, `Batch`, `Sale`, `PurchaseOrder`, `BloodUnit`, `Notification`, `StockMovement`, etc.).
   - Pre-find, pre-count, and pre-update Mongoose hooks automatically inject `{ hospital: currentHospital() }` into queries, preventing accidental or deliberate tenant data leakage.
3. **Cross-Tenant Boundary Handling**:
   - Resources shared across hospitals (`ResourceRequest`, `ResourceListing`, `Hospital`) explicitly bypass the plugin but enforce bidirectional authorization in controllers (`req.user.hospital === request.ownerHospital || req.user.hospital === request.requesterHospital`).

---

### 3. Layer Separation & Security Boundaries

- **Zero-PHI Data Contract with External AI**: Gemini is never passed patient identifiable records. Only aggregated medicine sales counts, anonymized batch numbers, and days-of-stock figures are provided.
- **Fail-Safe Deterministic Fallbacks**: If external AI connectivity fails or API quotas are exhausted, `geminiService.js` automatically routes requests to deterministic mathematical rule engines without crashing the user interface or returning empty screens.
- **Atomic Concurrency Protection**: High-concurrency operations like billing and inter-hospital exchange approvals utilize MongoDB atomic operators (`$inc`, `$set`, with `$gte` balance filters) to eliminate race conditions and double-spending of medical stock.
