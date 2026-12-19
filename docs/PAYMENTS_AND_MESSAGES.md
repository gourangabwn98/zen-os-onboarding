# Online payments, email and WhatsApp

## How it works

1. A buyer opens `/customer/buy`, chooses a product and enters name, email and WhatsApp number. A signed-in customer can also press **Pay now** on an issued invoice.
2. The server creates an order with **its own** price and opens PhonePe Standard Checkout v2 in the same tab.
3. PhonePe sends the buyer back to `/customer/payment/<secret link>` and calls the webhook. Both only start a check. The server then asks PhonePe's order status API.
4. The order becomes **Paid** only if PhonePe answers `COMPLETED` for the same order and exactly the same amount. A different amount goes to **Needs review**.
5. After that the server creates the customer record (if there is none), records the payment, and queues one email and one WhatsApp message.
6. Anything unfinished is checked again in the background with growing gaps for about two days.

| File | Job |
|---|---|
| `server/phonepe.ts` | PhonePe API calls and webhook sign-in check |
| `server/payments.ts` | Orders, verification, what happens after payment, refunds, background check |
| `server/routes/shop.ts` | Public checkout, result page data, PhonePe webhook |
| `server/routes/payments.ts` | Admin: products, transactions, refunds, analytics, export, switches |
| `server/comms.ts` | Messages, retries, delivery receipts, connection tests |

**Duplicates** are stopped by unique database indexes: one order per form, one open payment per invoice, one payment per order, one customer per order, and one message per event, channel and address.

**Existing customers are never linked automatically.** If the buyer's email or phone matches a customer, staff get a notice and decide.

## Settings

Put these in `.env` on your computer or in Render's Environment page. Never commit them.

| Variable | Meaning |
|---|---|
| `PUBLIC_URL` | Address customers use (the Vercel address) |
| `BACKEND_URL` | Address of the API server (the Render address); shown in the webhook URLs |
| `PHONEPE_ENV` | `sandbox` or `production` |
| `PHONEPE_CLIENT_ID`, `PHONEPE_CLIENT_SECRET`, `PHONEPE_CLIENT_VERSION` | From the PhonePe Business dashboard |
| `PHONEPE_CALLBACK_USERNAME`, `PHONEPE_CALLBACK_PASSWORD` | The values you type when you create the PhonePe webhook |
| `PHONEPE_ALLOW_SANDBOX` | `true` only to test sandbox payments on a server with `NODE_ENV=production` |
| `CHECKOUT_LIMIT` | Checkouts one address can open in 10 minutes (default 10) |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASSWORD`, `SMTP_FROM` | Email |
| `WHATSAPP_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_API_VERSION` | WhatsApp sending |
| `WHATSAPP_BUSINESS_ACCOUNT_ID` | WABA ID, for the template approval screen |
| `WHATSAPP_VERIFY_TOKEN`, `WHATSAPP_APP_SECRET` | WhatsApp delivery receipts |
| `WHATSAPP_LANG_EN`, `WHATSAPP_LANG_BN` | Language codes of your approved templates (default `en`, `bn`) |
| `WHATSAPP_PURCHASE_TEMPLATE` | Name of the purchase template (default `purchase_confirmed`) |
| `COMMS_TEST_MODE`, `COMMS_TEST_RECIPIENTS` | Messages go only to the listed addresses until test mode is `false` |

Live payments are refused unless `PUBLIC_URL` is a public `https://` address.

## PhonePe credentials

1. Sign in to the PhonePe Business dashboard and open the developer settings.
2. Copy the client ID, client secret and client version. Sandbox and production have **different** values.
3. Create a webhook with the URL shown in **Communication Center → Connections → PhonePe** (`https://<render-address>/webhooks/phonepe`). Type a username and password that you make up, and put the same two values in the settings above.
4. Select the events `checkout.order.completed`, `checkout.order.failed`, `pg.refund.completed` and `pg.refund.failed`.
5. For production, ask PhonePe to whitelist your website address. One merchant account has one whitelisted domain.

## WhatsApp credentials

1. In Meta for Developers, create a Business app and add WhatsApp.
2. Copy the phone number ID and the WhatsApp Business Account ID.
3. In Business Settings create a **system user** and a permanent token with `whatsapp_business_messaging` and `whatsapp_business_management`. The token on the API Setup page expires quickly.
4. Copy the **App secret** from App settings → Basic. It is 32 letters and digits.
5. Under WhatsApp → Configuration set the callback URL `https://<render-address>/webhooks/whatsapp`, your verify token, and subscribe to `messages`.
6. In **Communication Center → WhatsApp approval** submit the purchase template and wait until both languages say `APPROVED`.

## Email credentials

Use any SMTP provider. With Brevo: verify your sender domain, then create an **SMTP key** under SMTP & API. The SMTP key is not your account password. Port 587 needs `SMTP_SECURE=false`; port 465 needs `true`.

## Test on your computer

```bash
npm test                     # includes tests/payments.test.ts (stand-ins for PhonePe, Meta and SMTP)
npm run build && npm start   # then open http://localhost:4000/customer/buy
```

With **sandbox** credentials and `PHONEPE_ENV=sandbox`, the checkout works on `http://localhost:4000`. PhonePe cannot reach your computer, so no webhook arrives; the return page and the background check confirm the payment instead. Use the test cards from PhonePe's sandbox page.

The browser test is described at the top of `tests/payments.browser.mjs`.

## Go live

1. **Render:** add the variables above. Keep `COMMS_TEST_MODE=true` at first. A free instance sleeps when idle, which delays webhooks, rechecks and retries, so use an always-on plan for real payments.
2. **Vercel:** deploy as usual. `vercel.json` must contain your Render address. It also sends the referrer policy PhonePe needs.
3. In the Communication Center press **Test connection** for all three providers.
4. Make one sandbox payment on the deployed site and check that its webhook appears on the transaction page.
5. Switch to the production credentials, make one small real payment, and refund it.
6. Set `COMMS_TEST_MODE=false`.

## Everyday use

- **Pending for long:** open the transaction and press **Check with PhonePe**. There is no way to mark an order paid by hand.
- **Needs review:** compare it with the PhonePe dashboard before doing anything.
- **Message failed:** Message log → Retry. If it says the message may have been delivered, ask the customer first.
- **Refunds** need the permission “manage payments” and are written to the audit log.
