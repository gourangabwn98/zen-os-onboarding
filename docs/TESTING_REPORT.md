# Testing report

Run on 16 December 2026 in a Linux workspace with PostgreSQL 16, Node 22 and Google Chrome.

| Check | Result |
|---|---|
| TypeScript (`npm run typecheck`) | No errors |
| Production web build (`npm run build`) | Succeeded |
| API tests against a real database (`npm test`) | 45 of 45 passed |
| Browser checks in Chrome (`npm run test:e2e`) | 15 of 15 passed |

## From a fresh unzipped copy
`npm ci`, type check, build and the 45 API tests succeeded. In production mode `create-admin` worked, `/api/health` answered and sign-in set a `Secure; HttpOnly` cookie. A database dump was restored into an empty scratch database (one user, as expected).

## Faults found by testing and fixed
- A QA engineer not on the customer team could not open the project, and the "ready for QA" notice went to every QA user.
- The visit screen could lose the last second of typing when leaving it inside the app.

## API tests
- lifecycle · 1-3 lead and field visit · creates a lead assigned to the salesperson
- lifecycle · 1-3 lead and field visit · saves an unfinished visit as a draft and resumes it
- lifecycle · 1-3 lead and field visit · lists every missing mandatory field before accepting a submission
- lifecycle · 1-3 lead and field visit · stores the submitted visit as requirements, printers and statuses
- lifecycle · 1-3 lead and field visit · lets only the Technical Lead assess, and demands evidence for compatibility
- lifecycle · 4-5 requirement document · drafts a CRD and refuses review while acceptance criteria are missing
- lifecycle · 4-5 requirement document · needs internal approval, then feasibility for every requirement
- lifecycle · 4-5 requirement document · records customer approval only with a signed confirmation, and prints both languages
- lifecycle · 5-7 quotation and agreement · computes totals on the server and blocks unapproved quotations
- lifecycle · 5-7 quotation and agreement · requires quotation and discount approval from an approver other than the requester
- lifecycle · 5-7 quotation and agreement · keeps versions through negotiation
- lifecycle · 5-7 quotation and agreement · accepts with written confirmation, then an approved agreement converts the lead
- lifecycle · 8 handover and development · blocks development until the handover checklist is complete and approved
- lifecycle · 8 handover and development · limits developers to their own tasks and enforces dependencies
- lifecycle · 9 internal QA · blocks the customer demo until every requirement passes and no Critical/High defect is open
- lifecycle · 10-11 demo, acceptance, defect or change · keeps demo and acceptance separate from QA, and sends a refusal back to revision
- lifecycle · 10-11 demo, acceptance, defect or change · refuses to call something new a defect
- lifecycle · 10-11 demo, acceptance, defect or change · runs a change request through review, estimate, approval, customer approval, work, QA and acceptance
- lifecycle · 12 release, delivery and training · needs release approval, a full checklist and recorded acceptance
- lifecycle · 13 invoice and payment · lets only Finance create it and a manager approve it
- lifecycle · 13 invoice and payment · tracks partial and full payment and refuses overpayment or cancellation
- lifecycle · 14-16 support, feedback and repeat business · moves a ticket only along allowed steps and needs a resolution
- lifecycle · 14-16 support, feedback and repeat business · opens a new opportunity from feedback without losing history
- lifecycle · dashboard, reports and exports · counts from the database
- lifecycle · dashboard, reports and exports · runs every report and exports CSV, Excel and PDF
- lifecycle · dashboard, reports and exports · applies permissions to reports and exports
- lifecycle · dashboard, reports and exports · neutralises spreadsheet formulas in exported text
- lifecycle · dashboard, reports and exports · left an audit trail of the important changes
- security · authentication · refuses a wrong password and an unknown email with the same answer
- security · authentication · stores passwords hashed and sets an HttpOnly cookie
- security · authentication · requires a session and the anti-forgery header
- security · authentication · locks sign-in after eight failures
- security · authentication · forces a temporary password to be changed
- security · authentication · uses a reset code once
- security · authentication · ends the session at sign-out and on deactivation
- security · leads, duplicates and data access · rejects a lead with missing or bad fields and names them
- security · leads, duplicates and data access · creates a lead and records the history
- security · leads, duplicates and data access · warns about a duplicate without revealing its details, and logs an override
- security · leads, duplicates and data access · hides a customer from an employee who is not assigned
- security · leads, duplicates and data access · accepts only real file types
- security · leads, duplicates and data access · refuses passwords, PINs and card numbers in notes
- security · leads, duplicates and data access · keeps the audit log append-only
- security · roles · lets only Super Admin configure roles
- security · roles · applies a permission change immediately
- security · roles · does not let the last Super Admin be removed or anyone change their own role

## Browser checks
- sign-in screen has the EN | বাংলা toggle at the top right
- salesperson adds a lead on a phone
- field visit: draft survives a reload, missing fields are listed, then it submits
- project manager adds pre-sales to the team
- pre-sales prepares the CRD; review is blocked until it is complete
- internal review, technical assessment and feasibility approval
- customer approval of the CRD with a signed file, and PDF download
- quotation is drafted, approved, sent and accepted
- handover checklist, approval and development start
- development, a task, and QA
- demo, customer acceptance and release
- delivery is blocked until Android printing is validated, then completes
- invoice, approval, payment; ticket; dashboard numbers
- every screen opens in both languages on desktop and phone, without sideways scrolling
- the dashboard range buttons and report downloads work

## Not tested
- S3 file storage
- Physical printers and Android printing (none contacted)
- Email, SMS or WhatsApp (not built)
- Load, many users at once, or several server instances
- Browsers other than Chrome; real phones (phone tests used a 390 px wide window)
- Backup restore on a real host, and restoring uploaded files
- Bengali wording by a human reader
