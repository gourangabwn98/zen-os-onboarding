# Deployment guide

**Nothing has been deployed. No cloud account was created.** Each step below needs your approval.

## Decisions needed first
| Decision | Options |
|---|---|
| Server | A small VM or a Node hosting service that can run Chrome |
| Database | Managed PostgreSQL with daily backups and point-in-time recovery |
| Files | S3-compatible bucket (the driver exists but is **untested**) or a backed-up disk |
| Domain and HTTPS | Your domain with a TLS certificate |

## Steps
1. Install Node.js 22 and Chrome/Chromium.
2. Set the variables from `.env.example`. At least: `NODE_ENV=production`, `DATABASE_URL`, `CHROME_PATH`, storage settings, and `TRUST_PROXY=true` behind your reverse proxy.
3. `npm ci --include=dev && npm run build` (the build needs the development packages)
4. `npm run create-admin` once (never `npm run seed`).
5. `npm start` under a process manager. Migrations run at start.
6. Put HTTPS in front. The cookie is `Secure` in production, so sign-in will not work over plain HTTP.
7. Check `GET /api/health`, sign in, change the password, add employees, and confirm the approval rules.
8. Upload one test file and download it; make one PDF.

## Backup and recovery
```bash
pg_dump -Fc "$DATABASE_URL" -f ezentix-$(date +%F).dump
pg_restore --clean --if-exists -d "$DATABASE_URL" ezentix-YYYY-MM-DD.dump
tar czf uploads-$(date +%F).tgz "$UPLOAD_DIR"    # if files are on local disk
```
- Back up the database **and** the files; one without the other is incomplete.
- Keep a copy away from the server, encrypted.
- Practise a restore on a separate database before going live, then regularly.
- How long to keep backups and how much data loss is acceptable are management decisions [MCR].

`pg_restore --clean` overwrites data. Never run it on production without approval.

## Updates
Back up → deploy to a test copy → `npm test` → deploy → check health and sign-in. Migrations only go forward; to go back, restore the backup.
