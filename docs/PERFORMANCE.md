# Performance

Measured on a fictional dataset of 20 000 customers, 200 000 activities, 40 000 follow-ups, 10 000 visits,
300 000 audit records and 20 000 notifications (`scripts/perf-seed.ts`), local MongoDB, one server process.

## What was slow and what changed

| Problem | Change |
|---|---|
| No HTTP compression; JSON and JS sent raw | `compression` middleware (gzip) for API and static files |
| Hashed assets served without cache headers | `assets/*` → `Cache-Control: public, max-age=31536000, immutable`; HTML → `no-cache` (new deploys show at once) |
| Admin dashboard: 7 sequential counts **per employee** + ~25 sequential counts; all customers loaded to tally statuses | One grouped count per measure (`countBy`), all independent numbers fetched in parallel, status tally by aggregation |
| `/sales-team`: ~13 sequential counts per salesperson | One grouped count per measure, in parallel |
| Admin customer list computed sort fields on every customer before sorting | Computed fields only for the sorts that need them, so "newest" uses the `id` index; total counted in parallel |
| Missing indexes for dashboard, report, list and Salesman Portal filters | 34 additional indexes in `server/migrate.ts` (created at start-up; no data changes) |
| Salesman tasks / follow-ups returned a card for every customer (1.3 MB / 0.8 MB) | Optional `?cat=` / `?limit=` paging with complete `counts`; the app loads 30 at a time with "Load more". Without the parameters the old response is unchanged |
| Salesman snapshot scanned every list once per customer (O(customers × records)) | Lists grouped by customer once (linear) |
| "Last interaction" read up to 2 000 activities and missed customers | One aggregation: exactly the newest activity per customer |
| Salesman home ran its queries one after another | Run in parallel |
| Notification badges downloaded 50 full notifications on every page change | `GET /notifications/unread` (count only) |
| Each portal shipped every page in one 270–460 KB bundle | Route-level code splitting (`React.lazy`) + a long-cached `vendor` chunk (React, router) |
| Every revisit blanked the screen and refetched; duplicate concurrent requests | `shared/swr.ts`: in-flight GET de-duplication for all requests; opt-in stale-while-revalidate cache for read-only screens (lists, dashboards, notifications). Edit forms always load fresh. Cache is in memory only, per user, cleared on sign-in / sign-out / session expiry |
| Admin and Customer Portal showed "Loading…" text | Skeleton placeholders |
| A deploy while the app is open could break lazy pages | A failed page download reloads the app once to fetch the new version |

## Results

API (median of 7, bytes on the wire with `Accept-Encoding: gzip`):

| Endpoint | Before | After |
|---|---|---|
| Admin dashboard (month) | 1 398 ms | 128 ms |
| Admin dashboard (all time) | 1 095 ms | 165 ms |
| `/sales-team` | 669 ms | 33 ms |
| Admin customer list | 67 ms | 11 ms |
| Salesman home | 280 ms, 40 KB | 62 ms, 2 KB |
| Salesman tasks (as the app calls it) | 119 ms, 1 265 KB | 56 ms, 1.3 KB |
| Salesman follow-ups (as the app calls it) | 172 ms, 831 KB | 67 ms, 6.5 KB |
| Salesman performance | 128 ms | 32 ms |
| Notification badge | 5 ms, 13.5 KB | 3 ms, 0.03 KB |
| Invoices list | 40 ms, 94 KB | 33 ms, 3 KB |

Page load in Chrome, Slow 4G + 4× CPU slowdown, 390 px phone, time until real data is visible (same backend for both):

| Portal | First visit before → after | Revisit before → after | JS downloaded |
|---|---|---|---|
| Admin Panel | 3 847 → 1 957 ms | 332 → 103 ms | 451 → 139 KB |
| Customer Portal | 2 969 → 2 045 ms | 316 → 56 ms | 262 → 81 KB |
| Salesman Portal | — → 2 115 ms | — → 210 ms | 451 → 110 KB |

## Measuring again

```bash
MONGODB_DB=ezentix_perf npx tsx scripts/perf-seed.ts            # wipes and fills ezentix_perf only (name must end in _perf)
MONGODB_DB=ezentix_perf PORT=4200 RATE_LIMIT_PER_MINUTE=100000 npx tsx server/index.ts
BENCH_URL=http://localhost:4200 BENCH_COMPARE=var/perf/before.json npx tsx scripts/perf-bench.ts
LOAD_URL=http://localhost:4200 CHROME_PATH=... node scripts/perf-pageload.mjs
SMOKE_URL=http://localhost:4200 CHROME_PATH=... node tests/portals.smoke.mjs   # every Admin / Customer screen
```

## Remaining

- Customer **search** (≈80 ms on 20 000 customers) is a case-insensitive "contains" match across five fields and
  cannot use an index. A MongoDB text or Atlas Search index would fix it but changes matching behaviour.
- The dashboard's "pending CRD" figure still loads the ids of all active customers (≈130–165 ms in total).
- Salesman tasks / follow-ups still assess every owned customer on the server (≈55–65 ms for 1 000 customers);
  fine at this scale, worth caching per user if one salesperson ever owns tens of thousands.
- Authentication reads the session, user and role permissions on every request (≈2–3 ms). Caching permissions would
  delay permission changes taking effect, so it was not done.
