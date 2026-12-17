# System architecture

```mermaid
flowchart LR
  B[Browser: React app, phone or desktop] -- HTTPS, session cookie --> A[Node.js + Express API]
  A --> P[(PostgreSQL)]
  A --> S[(File storage: local disk or S3-compatible)]
  A --> C[Chrome, headless: PDF only]
```

One service serves both the API (`/api`) and the built web app. There is no other backend.

## Choices

| Choice | Reason |
|---|---|
| PostgreSQL, not MongoDB | Approvals, versions, invoices and payments are strongly related and need transactions and unique rules |
| Sessions stored in the database | Deactivating an employee ends access at once |
| Shared field definitions (`shared/core.ts`) | Screen and server apply the same required fields and choices |
| Plain SQL migrations | Readable and reviewable; applied once, recorded in `schema_migrations` |
| Browser storage | Only the language and theme choice. All business data is in PostgreSQL |

## Where rules live

| File | Holds |
|---|---|
| `server/lib.ts` | Permissions, record visibility, audit, credential blocking |
| `server/approvals.ts` | Approval gates and what each decision changes |
| `server/rules.ts` | Handover, QA, release and delivery checklists |
| `server/workflow.ts` | Position of a customer in the 16 stages and decisions, derived from records |

## History that is not overwritten

CRD and quotation revisions are new versions. Lead activities are only added. The audit log refuses update and delete at database level (a database owner can still disable that).

## Limits of this design

- Rate limiting and sign-in lockout are kept in memory, per server instance. Run one instance, or move them to shared storage before adding more.
- Reminders run inside the web server every 15 minutes.
- Notifications are in-app only. No email, SMS or WhatsApp is connected.
- Times are handled as Asia/Kolkata.
- Timeline entries, audit log actions and text typed by employees are stored and shown as written (system entries are in English), even when the screen is in Bengali.
- No printer is contacted by this system. It records requirements and test results only.
