# Final System Audit Report: MedStock AI
## Document 10: Notification and Alert Audit

**Scope**: Hospital Notification Pipeline, Priority Levels, Polling, and Emergency Modal System  
**Auditor**: Systems & QA Engineer  

---

### 1. Alert Priority Hierarchy

MedStock AI categorizes notifications into three distinct severity levels:

1. **NORMAL (`severity: 'info'`)**:
   - *Triggers*: Purchase order received, routine disposal submitted, daily report ready.
   - *User Experience*: Displays in the header notification dropdown and `/notifications` page. **Never opens an intrusive modal popup.**
2. **HIGH (`severity: 'warning'`)**:
   - *Triggers*: Batches expiring within 24 hours, critical blood reserves, inter-hospital exchange requests pending review.
   - *User Experience*: Displays in notification list AND triggers the `HighPriorityAlertModal` with an amber warning banner.
3. **CRITICAL (`severity: 'critical'`)**:
   - *Triggers*: Zero stockout on life-saving ICU medicines, failed blood unit screenings, immediate batch expiration.
   - *User Experience*: Triggers immediate high-priority emergency modal with red border, pulsing hazard icon, and action navigation.

---

### 2. Emergency Popup Lifecycle Audit

```mermaid
sequenceDiagram
    participant User as Logged-In User
    participant App as React Frontend (HighPriorityAlertModal)
    participant API as /api/notifications/high-priority
    participant DB as MongoDB (Notification Collection)

    User->>App: Logs in / navigates
    App->>API: GET /notifications/high-priority (every 25s)
    API->>DB: Query { severity: 'critical' } or { severity: 'warning' } & { isRead: false }
    DB-->>API: Active high-priority notifications
    API-->>App: Return alert list
    App->>App: Filter out IDs in localStorage (medstock_ack_alerts_<userId>)
    alt Has Unacknowledged Alerts
        App->>User: Render HighPriorityAlertModal (Modal queue)
        User->>App: Clicks "Acknowledge Alert"
        App->>API: PATCH /notifications/:id/read
        App->>App: Store alert ID in localStorage
        App-->>User: Close modal (or show next alert in queue)
    else No Unacknowledged Alerts
        App-->>User: No modal popup displayed
    end
```

---

### 3. Verification Test Results

- **Automatic Popup on Login**: Verified. Users logging in with pending critical notifications immediately receive the modal popup without needing to open the notification center.
- **Queue Traversal**: Multiple pending alerts appear with pagination buttons (`Next Alert (1/3)`, `Previous`).
- **Deduplication Protection**: Acknowledged or dismissed alerts write to `localStorage` under `medstock_ack_alerts_<userId>` (capped at 500 entries), preventing repeated nuisance popups on page reload.
- **Action Navigation**: Verified navigation links (`Review Expiry`, `Review Low Stock`, `Respond to Request`, `View Inventory`).
