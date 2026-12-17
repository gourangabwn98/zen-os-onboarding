# Salesman Portal

A separate, mobile-first frontend for field sales staff. It uses the **same backend, the same database and the same sign-in** as the Admin Panel.

```
ezentix-zen-os/
├── web/               Admin Panel (React)            → served at  /
├── salesman-portal/   Salesman Portal (React, PWA)   → served at  /sales/
├── server/            the one backend (Express + PostgreSQL) → /api
└── shared/            rules used by all three (fields, statuses, the 10 visit steps)
```

| | Development | Production / `npm start` |
|---|---|---|
| Backend API | `npm run dev:server` → http://localhost:4000/api | http://localhost:4000/api |
| Admin Panel | `npm run dev:web` → http://localhost:5173 | http://localhost:4000/ |
| Salesman Portal | `npm run dev:sales` → http://localhost:5174/sales/ | http://localhost:4000/sales/ |

Both development servers forward `/api` to port 4000, so both frontends talk to one backend. `npm run build` builds both; the backend serves `web/dist` at `/` and `salesman-portal/dist` at `/sales`.

## Who can use it

Anyone whose role has the **Record field visits** permission (`visits.create`): by default Sales, Pre-Sales and Project Manager. Others are told to use the Admin Panel. Create salesman accounts in **Admin → Sales team → Create salesman account** (or Employees). New accounts must change their temporary password on first sign-in.

## Privacy rules (enforced by the backend, not by the screens)

- A customer is visible to its **current owner** (`customers.assigned_to`), to delivery-team members (`customer_team`) and to roles with *View all customers*. The original creator is **not** included any more, so a reassigned customer disappears from the previous salesperson's view.
- Every single-record endpoint answers **404 Not found** for records the user may not see — the same answer as for a missing record — so changing an ID in the URL reveals nothing.
- Visit answers can be written only by the employee who owns the visit, only while it is a draft, and only while they still own the customer.
- Each step save carries the visit's `version`. A save based on an older version is refused with `409 stale`; nothing is silently overwritten. The screen offers *Load latest*.

## The guided visit

Ten steps, one per screen, each with *What to do / Why it matters / What to ask / What to enter / Check before continuing* in English and Bengali:

1 Customer Introduction · 2 Understand the Business · 3 Identify Customer Problems · 4 Technology and Device Assessment · 5 Zen OS Module Selection · 6 Printer Assessment · 7 Android Phone Printing · 8 Additional Requirements · 9 Customer Confirmation · 10 Submit Visit

- Each step is **Not Started / In Progress / Completed / Needs Attention**, stored in `visits.steps`. Overall progress = completed steps ÷ 10, from stored states only.
- *Save Draft* (and a quiet autosave 4 s after typing stops) stores the answers on the server: the salesperson can close the browser or switch phones and continue.
- *Complete Step* saves and then checks the step's required answers on the server. A step becomes **Completed** only when that save succeeded and nothing required is missing; otherwise it becomes **Needs Attention** and the missing fields are listed.
- Each step may write only its own part of the visit (`STEP_PARTS` in `shared/salesportal.ts`).
- Step 1 also updates the customer record (name, owner, phone, address, location…). *Use my current location* fills a Google Maps link from the phone's GPS.
- Photos (devices, printer labels, requirements) are uploaded immediately to the visit (`attachments.label` = step), shrunk on the phone to ≤ 1600 px.
- Step 9 shows a readable summary. Ticking "reviewed with the customer" is the employee's record only — the screen says it is **not** a customer signature or binding approval.
- Submit re-checks every step and the same whole-visit rules as the Admin Panel form, then (in one transaction) creates/updates requirements and printers (all printers stay *Pending Technical Validation*), updates the customer status, creates the follow-up (not twice on resubmission), assigns a reference `VIS-YYYY-NNN`, and notifies management.

## Admin → Sales team

- **Salesmen**: accounts, active/deactivated, assigned customers, new leads, visits in progress / submitted / awaiting review / approved, follow-ups due and late, this month's work, last activity. Create and activate/deactivate accounts.
- **Visits & progress**: every visit with its 10 step states and progress, filterable by status and salesperson.
- **Customer ownership**: assign or reassign a customer with a reason. Reassignment is written to `customer_assignments` (previous owner, new owner, who, when, why), moves the customer's **open** follow-ups to the new owner, notifies both people, and keeps all visit history.
- **Visit review** (`/sales-team/visits/:id`): all answers and photos per step; *Approve*, *Reject* (reason required) or *Request correction* (reason + steps to fix). A correction sends the visit back to the salesperson as a draft, marks the chosen steps *Needs Attention* and notifies them; resubmission keeps the same reference. Reviewing needs the **sales.review** permission (Super Admin, Admin, Project Manager by default). Nobody can review their own visit.
- **Updates**: there is no push/WebSocket channel in this system, so these pages re-read the server every **15 seconds** while visible and show the time of the last refresh.

## API added

| Method & path | Who | Purpose |
|---|---|---|
| `PUT /api/me/language` | anyone signed in | store `en` / `bn` |
| `GET /api/sp/dashboard` | visits.create | own counts, today's visits, follow-ups, drafts, corrections, completed work |
| `GET /api/sp/customers?kind=&search=` | visits.create | own customers/leads (owner = me) with draft progress |
| `GET /api/sp/customers/:id` | visits.create | one visible customer with visits, follow-ups, requirements, history |
| `GET /api/sp/visits/:id` | anyone who can see the customer | visit, step states, progress, missing answers, photos |
| `PUT /api/sp/visits/:id/steps/:step` | visit owner | save a step (`data`, `customer` for step 1, `complete`, `version`) |
| `POST /api/sp/visits/:id/submit` | visit owner | submit (`version`) |
| `GET /api/customers/:id/assignments` | anyone who can see the customer | ownership history |
| `GET /api/sales-team`, `GET /api/sales-team/visits` | sales.review or employees.view | management views |
| `POST /api/sales-team/visits/:id/review` | sales.review | approve / reject / request_correction |

Existing endpoints reused: sign-in, `POST /customers`, `POST /customers/:id/visits` (start or resume), follow-ups, attachments, notifications. `POST /customers/:id/assign` now records history and moves open follow-ups.

## Database changes (`server/migrations/002_sales_portal.sql`, additive only)

`users.language`; `visits.steps`, `version`, `reference`, `review_status`, `review_note`, `reviewed_by`, `reviewed_at`; `attachments.label`; new table `customer_assignments` (filled with each existing customer's current owner); permission `sales.review` for existing installs. The migration runs automatically on server start.

## Not included

- **Offline work**: drafts are saved to the server; without internet a save fails with a clear message and *Retry*. Answers stay on screen but are not stored on the phone.
- **Installable app**: a web manifest and icon are included so Chrome can "Add to Home screen". There is no service worker, so there is no offline cache.
- **Push updates**: the admin pages poll every 15 s.
- The Admin Panel's own language choice still lives in the browser; the stored per-employee language is applied by the Salesman Portal.
