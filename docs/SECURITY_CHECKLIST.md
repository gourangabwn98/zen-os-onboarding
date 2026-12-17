# Security checklist

"Tested" means an automated test covers it. No independent security review or penetration test has been done.

| Item | State |
|---|---|
| Password hashing (scrypt), HttpOnly SameSite cookie | Done, tested |
| Lockout after 8 failures, same answer for unknown email | Done, tested |
| One-time reset codes, forced change of temporary password | Done, tested |
| Sessions end on sign-out and deactivation | Done, tested |
| Role permissions and record visibility on the server | Done, tested |
| CSRF header check | Done, tested |
| Input validation, parameterised SQL | Done |
| Upload type check by file content, 10 MB limit | Done, tested (no virus scanning) |
| Credential-like text refused | Done, tested (pattern based, not complete) |
| Spreadsheet formula injection | Done, tested |
| Append-only audit log | Done, tested |
| Content Security Policy and security headers | Done |
| Safe error messages | Done |
| Rate limiting | Done, per instance only |
| Two-factor sign-in | **Not built** |
| Virus scanning of uploads | **Not built** |
| Encryption at rest | Depends on the host you choose |
| Backup and restore | Database dump and restore tried once with scratch data in the workspace. **Not rehearsed on a real host; file restore not tried** |

## Known dependency advisories (checked with `npm audit`)
8 remain (6 moderate, 2 high), all reached through `exceljs` (`unzipper`, `uuid`, `glob`). The high one concerns unpacking a malicious archive. This app uses `exceljs` only to **write** spreadsheets and never opens uploaded ones with it, so I assess the risk as low; that is a judgement, not a proof. Recheck with `npm audit` before going live.

## Before going live
- [ ] HTTPS only; database not open to the internet
- [ ] Secrets in the host's secret store, not in files
- [ ] Remove `ADMIN_PASSWORD` after creating the first admin
- [ ] No demo users or demo data
- [ ] Management confirms roles and approvers
- [ ] Restore rehearsal done
- [ ] Decide who reviews the audit log, and how long data is kept [MCR] [LGR]
