/**
 * TEST CODE ONLY. Starts the real server against local stand-ins for PhonePe, Meta and SMTP, for the browser test:
 *   MONGODB_DB=ezentix_perf PORT=4200 node --import tsx --import ./tests/support/preload.ts server/index.ts
 * It refuses any database whose name does not end in _perf, never reads .env, and blocks every other outside request.
 */
import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import { fakeFetch, phonepe, smtpServer } from './fakes';

const env = process.env;
if (!env.MONGODB_DB?.endsWith('_perf')) throw new Error('Refusing to start: MONGODB_DB must end in _perf');
const port = Number(env.PORT || 4200), payPort = port + 1, smtp = await smtpServer(), real = globalThis.fetch;
Object.assign(env, {
  NO_DOTENV: 'true', PUBLIC_URL: `http://localhost:${port}`, PHONEPE_CLIENT_ID: 'FAKE', PHONEPE_CLIENT_SECRET: 'fake-secret', PHONEPE_CLIENT_VERSION: '1', PHONEPE_ENV: 'sandbox', PHONEPE_CALLBACK_USERNAME: 'fakeuser', PHONEPE_CALLBACK_PASSWORD: 'fakepass',
  SMTP_HOST: '127.0.0.1', SMTP_PORT: String(smtp.port), SMTP_USER: '', SMTP_PASSWORD: '', SMTP_FROM: 'eZentix <fake@example.test>', WHATSAPP_TOKEN: 'fake', WHATSAPP_PHONE_NUMBER_ID: '1234567890', WHATSAPP_BUSINESS_ACCOUNT_ID: '99', WHATSAPP_APP_SECRET: 'fake', WHATSAPP_VERIFY_TOKEN: 'fake',
  COMMS_TEST_MODE: 'false', CHECKOUT_LIMIT: '500', RATE_LIMIT_PER_MINUTE: '100000',
});
globalThis.fetch = fakeFetch;
phonepe.checkoutBase = `http://localhost:${payPort}/pay/`;
phonepe.refundState = 'COMPLETED';

createServer(async (req, res) => {
  const url = new URL(req.url ?? '/', 'http://x'), o = phonepe.orders.get(url.pathname.split('/').pop() ?? ''), state = url.searchParams.get('state');
  if (!o) { res.statusCode = 404; return res.end('unknown order'); }
  if (state) {
    if (state === 'COMPLETED' || state === 'FAILED') {
      o.state = state;
      await real(`http://localhost:${port}/webhooks/phonepe`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: createHash('sha256').update('fakeuser:fakepass').digest('hex') }, body: JSON.stringify({ event: `checkout.order.${state.toLowerCase()}`, payload: { merchantOrderId: o.merchantOrderId, state } }) }).catch(() => {});
    }
    res.writeHead(302, { location: o.redirectUrl }); return res.end();
  }
  res.setHeader('content-type', 'text/html');
  res.end(`<h1>FAKE PhonePe (test)</h1><p id="amount">${o.amount}</p><p id="ref">${req.headers.referer ?? ''}</p><a id="ok" href="?state=COMPLETED">Pay</a> <a id="fail" href="?state=FAILED">Fail</a> <a id="close" href="?state=close">Close</a>`);
}).listen(payPort);
