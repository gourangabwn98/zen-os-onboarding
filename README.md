# Zen OS · Employee, Sales and Client Operations (eZentix Labs LLP)

One backend, one MongoDB database, three portals: Admin Panel, Salesman Portal and Customer Portal. English / বাংলা, light and dark theme, works on phones.

Tested only in a development workspace. **It is not deployed.**

## Run it on your computer (Windows)

You need Node.js 22+, MongoDB running on 127.0.0.1:27017 and Google Chrome (for PDFs).

```bash
npm install
npm run seed          # demo staff + one demo customer account; prints a random password (database "ezentix")
npm run build         # all three frontends
CHROME_PATH="C:/Program Files/Google/Chrome/Application/chrome.exe" npm start
```

- Admin Panel: http://localhost:4000/
- Salesman Portal: http://localhost:4000/sales/
- Customer Portal: http://localhost:4000/customer/
- Public checkout: http://localhost:4000/customer/buy ([payments, email and WhatsApp guide](docs/PAYMENTS_AND_MESSAGES.md))
- API: http://localhost:4000/api/health

Settings come from environment variables (see `.env.example`). Demo sign-ins after `npm run seed`: `demo.<role>@example.test` (staff) and `demo.customer@example.test` (Customer Portal).

For a real installation do **not** seed. Create the first Super Admin instead:

```bash
ADMIN_EMAIL=you@yourdomain ADMIN_NAME="Your Name" ADMIN_PASSWORD='a long temporary one' npm run create-admin
```

## Commands

| Command | What it does |
|---|---|
| `npm run dev:server` / `dev:web` / `dev:sales` / `dev:customer` | Development with reload (API :4000, Admin :5173, Sales :5174, Customer :5175) |
| `npm run build` | Builds all three frontends |
| `npm run typecheck` | TypeScript check |
| `npm test` | All tests, against MongoDB database `ezentix_test` (wiped; refuses any name not ending in `_test`) |
| `npm run docs` | Regenerates the schema, API, permission and workflow documents |

## Layout

`server/` the one API · `web/` Admin Panel · `salesman-portal/` ([guide](docs/SALESMAN_PORTAL.md)) · `customer-portal/` ([guide](docs/CUSTOMER_PORTAL.md)) · `shared/` rules used by all · `tests/` · `docs/`
