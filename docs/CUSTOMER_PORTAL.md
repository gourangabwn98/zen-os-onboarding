# Customer Portal, onboarding, documents and communication

One backend (`server/`), one MongoDB database, three portals:

| Portal | Folder | Served at (`npm start`) | Dev server |
|---|---|---|---|
| Admin Panel | `web/` | http://localhost:4000/ | `npm run dev:web` → :5173 |
| Salesman Portal | `salesman-portal/` | http://localhost:4000/sales/ | `npm run dev:sales` → :5174/sales/ |
| Customer Portal | `customer-portal/` | http://localhost:4000/customer/ | `npm run dev:customer` → :5175/customer/ |
| API | `server/` | http://localhost:4000/api | `npm run dev:server` |

## Database: MongoDB

- `server/db.ts` is the only data layer. Records keep whole-number `id`s (atomic counters), so URLs and APIs did not change. `server/migrate.ts` creates indexes (including every uniqueness rule) and default roles on each start; it never deletes data.
- **No multi-document transactions.** The MongoDB on this machine is a standalone server; transactions need a replica set. Safety comes from atomic single-document updates, conditional "compare-and-set" updates (visits, requirements, approvals, follow-ups, invites, outbox), unique indexes and atomic counters. To get full transactions, run MongoDB as a replica set (`replication.replSetName` in `mongod.cfg`) — the code would then be extended to use sessions.
- **Audit log** is append-only by code (no route updates or deletes it; a test checks this). MongoDB has no triggers, so a database administrator could still change it. For hard enforcement, connect with a MongoDB user whose role has only `insert`/`find` on `audit_logs`.
- Tests use a separate database `ezentix_test` (they refuse to wipe any database whose name does not end in `_test`).

## Customer accounts and security

- Staff invite a customer contact from **Customer → Customer portal → Invite**. The link (shown once) works once and expires in 7 days; only its SHA-256 is stored. Customer owners can invite colleagues from Profile.
- Customers have their own accounts, cookie (`ezx_customer`) and sessions. Employee sessions never work on `/api/c/*` and customer sessions never work on staff routes.
- Every customer query is pinned to the customer id of the session; another customer's ids answer 404. Customers see only documents marked *visible to customer*, quotations that were sent, issued invoices, payments recorded by finance, and their own tickets without internal notes.
- Passwords are scrypt-hashed; sign-in is throttled; password change signs out other devices; "Sign out on all devices" revokes every session. Security events are written to the audit log.

## Onboarding and progress

The customer sees the existing 16-stage process in plain language (`shared/customerportal.ts`), computed from real records (`server/workflow.ts`) — nothing is hard-coded. "Waiting for you / eZentix is working on it" is derived from requirements status, quotations awaiting a response, specifications in customer review, unpaid invoices and tickets waiting for the customer.

**Not built (yet):** a separately configurable, database-stored workflow engine with per-stage due dates and responsible roles. The 16 stages and their gates remain the existing, code-defined process.

## Requirement workspace

Sections A–F (`shared/customerreq.ts`): business, website, application, design & branding (with uploads), technical (passwords refused), additional. Drafts save automatically to the server with a revision number, so a second device cannot silently overwrite; the review screen shows everything before submission; each submission is stored as a numbered version. Staff approve or ask for more information from the customer page; the customer is notified.

## Documents

Categories in `shared/customerportal.ts`. Files use the existing storage (`server/storage.ts`, local disk or S3) and are downloaded only through authorised endpoints (`/api/c/files/:id`); storage paths are never exposed. Staff share or un-share any customer file with a category. Customer uploads are versioned by name+category and audited.

**Generated PDFs** (Project page → *Customer documents and links*): user manual, requirement summary, UAT checklist, completion report (all visible to the customer) and handover checklist (internal). They are built from the approved scope, delivery details and tests; manual sections for features outside the scope are omitted; no passwords or secrets are included. English or Bengali; versioned; stored securely; the manual is only available after release approval. PDFs are printed by headless Chrome (`CHROME_PATH`). Screenshots of the delivered project are **not** embedded yet.

## Proposals, approvals and payments

- Customers approve, decline or request changes on quotations they were sent and on specifications in customer review. The response is stored with name, email, time and IP. It is **not** treated as a signed agreement: staff still record the signed agreement as before, and the screen says so.
- A payment appears only after finance records it (`staff_verified`); the same transaction reference cannot be recorded twice; customers cannot record payments; a screenshot is never proof. There is no payment gateway integration yet.

## Communication engine (`server/comms.ts`, `shared/comms.ts`)

Business event → rule → template (EN/BN, editable) → outbox per channel → provider → delivery result → audit.

- 38 lifecycle events with default wording. Events are emitted by the backend from verified actions (quotation sent, invoice issued, payment recorded, handover approved, demo stage, milestone done, delivery approved, ticket updates, requirements, manual generated, …) — never from a button alone.
- **Idempotent:** each event key is stored once (unique index), so a repeated action never sends twice.
- **Never blocks** the business action; failures are logged and visible in the Communication Center.
- **Nothing is marked Sent without a provider.** Unconfigured messages wait as *Provider not configured* and are sent once the provider is configured.
- **Test mode is ON by default** (`COMMS_TEST_MODE`): only addresses in `COMMS_TEST_RECIPIENTS` receive anything.
- **Consent:** email can be switched off per customer; WhatsApp requires a recorded opt-in (customer in Profile, or staff with a note of how consent was given).
- **Retries:** up to 5 attempts with exponential back-off (2, 4, 8, 16 minutes); admins can retry from the Communication Center.
- **Email:** any SMTP provider (`SMTP_*`). **WhatsApp:** Meta WhatsApp Cloud API (`WHATSAPP_*`) with approved templates named as in `shared/comms.ts` (`wa`), two body parameters ({{1}} subject, {{2}} message + link), languages `en` and `bn`. Delivery receipts at `/webhooks/whatsapp`, accepted only when signed with `WHATSAPP_APP_SECRET`.
- Admin **Communication Center** (`comms.manage`): provider status, counts, last sent / failed, message log with retry, template text editor, per-event channel switches, test send (test recipients only). Per customer: message history, preferences/consent and an approved manual send.

## Support and knowledge base

Customers raise tickets (category, priority, screenshots), reply, see resolution notes, reopen resolved tickets, rate the service, and read the knowledge base. Staff replies can be marked internal; internal notes are never sent to the customer.

## Not included / needs configuration

- SMTP and WhatsApp credentials (none configured here — status shows *not configured*; nothing has been sent).
- Meta-approved WhatsApp templates with the names in `shared/comms.ts`.
- Payment gateway and webhooks; electronic signatures; reminder schedules for renewals/warranty (events exist; scheduling is manual via "Send a message").
- Offline mode and a service worker (the portals have a web manifest only).
