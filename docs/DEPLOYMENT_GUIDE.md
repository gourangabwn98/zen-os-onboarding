# Deployment guide

The current setup is **Vercel** (three portals, `vercel.json`) plus **Render** (API, `render.yaml`) plus **MongoDB Atlas**. Payments, email and WhatsApp: [PAYMENTS_AND_MESSAGES.md](PAYMENTS_AND_MESSAGES.md).

Deploying, and changing anything on a live server, needs the owner's approval.

## Decisions needed first
| Decision | Options |
|---|---|
| Server | A small VM or a Node hosting service that can run Chrome |
| Database | Managed MongoDB with daily backups and point-in-time recovery |
| Files | S3-compatible bucket (the driver exists but is **untested**) or a backed-up disk |
| Domain and HTTPS | Your domain with a TLS certificate |

## Steps
1. Install Node.js 22 and Chrome/Chromium.
2. Set the variables from `.env.example`. At least: `NODE_ENV=production`, `MONGODB_URI`, `MONGODB_DB`, `PUBLIC_URL`, `BACKEND_URL`, `CHROME_PATH`, storage settings, and `TRUST_PROXY` (the number of proxies in front; 2 for Vercel + Render).
3. `npm ci --include=dev && npm run build` (the build needs the development packages)
4. `npm run create-admin` once (never `npm run seed`).
5. `npm start` under a process manager. Migrations run at start.
6. Put HTTPS in front. The cookie is `Secure` in production, so sign-in will not work over plain HTTP.
7. Check `GET /api/health`, sign in, change the password, add employees, and confirm the approval rules.
8. Upload one test file and download it; make one PDF.

## Backup and recovery
```bash
mongodump --uri "$MONGODB_URI" --db "$MONGODB_DB" --gzip --archive=ezentix-$(date +%F).gz
mongorestore --uri "$MONGODB_URI" --gzip --archive=ezentix-YYYY-MM-DD.gz --drop
tar czf uploads-$(date +%F).tgz "$UPLOAD_DIR"    # if files are on local disk
```
- Back up the database **and** the files; one without the other is incomplete.
- Keep a copy away from the server, encrypted.
- Practise a restore on a separate database before going live, then regularly.
- How long to keep backups and how much data loss is acceptable are management decisions [MCR].

`mongorestore --drop` overwrites data. Never run it on production without approval.

## Updates
Back up → deploy to a test copy → `npm test` → deploy → check health and sign-in. Migrations only go forward; to go back, restore the backup.
