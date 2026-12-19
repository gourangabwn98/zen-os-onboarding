/**
 * TEST CODE ONLY. Local stand-ins for PhonePe, Meta and an SMTP server, so the payment workflow can be tested without
 * credentials. The application has no switch that uses these: they replace the global fetch from outside, in tests.
 */
import { createServer, type AddressInfo, type Server } from 'node:net';

export interface FakeOrder { merchantOrderId: string; orderId: string; amount: number; state: 'PENDING' | 'COMPLETED' | 'FAILED'; transactionId: string; redirectUrl: string; at: number }
export const phonepe = {
  orders: new Map<string, FakeOrder>(), refunds: new Map<string, { refundId: string; amount: number; state: string }>(),
  /** Full list of calls, to prove how often something was asked. */
  calls: [] as string[], checkoutBase: 'https://mercury.example.test/pay/', refundState: 'PENDING', badCredentials: false,
  /** 'down' = no answer at all; 'lost' = the refund is accepted but the answer never arrives. */
  network: 'ok' as 'ok' | 'down' | 'lost', reportAmount: null as number | null,
  reset() { this.orders.clear(); this.refunds.clear(); this.calls.length = 0; this.refundState = 'PENDING'; this.badCredentials = false; this.network = 'ok'; this.reportAmount = null; },
};
export const meta = { sent: [] as any[], mode: 'ok' as 'ok' | 'error' | 'timeout', n: 0, reset() { this.sent.length = 0; this.mode = 'ok'; } };

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const real = globalThis.fetch;
export const fakeFetch: typeof fetch = async (input, init) => {
  const url = new URL(String(input)), body = typeof init?.body === 'string' ? init.body : '';
  if (url.hostname === 'api-preprod.phonepe.com') {
    const path = url.pathname.replace('/apis/pg-sandbox', '');
    phonepe.calls.push(`${init?.method} ${path}`);
    if (phonepe.network === 'down') throw new TypeError('fetch failed');
    if (path === '/v1/oauth/token') {
      const f = new URLSearchParams(body);
      if (phonepe.badCredentials || f.get('grant_type') !== 'client_credentials' || !f.get('client_id') || !f.get('client_secret') || !f.get('client_version')) return json({ code: 'UNAUTHORIZED', message: 'Client not found' }, 401);
      return json({ access_token: 'fake-token', token_type: 'O-Bearer', issued_at: Math.floor(Date.now() / 1000), expires_at: Math.floor(Date.now() / 1000) + 3600 });
    }
    if ((init?.headers as any)?.Authorization !== 'O-Bearer fake-token') return json({ code: 'UNAUTHORIZED' }, 401);
    if (path === '/checkout/v2/pay') {
      const b = JSON.parse(body);
      if (!/^[\w-]{1,63}$/.test(b.merchantOrderId) || !Number.isInteger(b.amount) || b.amount < 100 || b.paymentFlow?.type !== 'PG_CHECKOUT' || !b.paymentFlow.merchantUrls?.redirectUrl) return json({ code: 'BAD_REQUEST' }, 400);
      const n = phonepe.orders.size + 1, o: FakeOrder = { merchantOrderId: b.merchantOrderId, orderId: `OMO-FAKE-${n}`, amount: b.amount, state: 'PENDING', transactionId: `OM-FAKE-${n}`, redirectUrl: b.paymentFlow.merchantUrls.redirectUrl, at: Date.now() };
      phonepe.orders.set(o.merchantOrderId, o);
      return json({ orderId: o.orderId, state: 'PENDING', expireAt: Date.now() + b.expireAfter * 1000, redirectUrl: phonepe.checkoutBase + o.merchantOrderId });
    }
    const status = path.match(/^\/checkout\/v2\/order\/([^/]+)\/status$/);
    if (status) {
      const o = phonepe.orders.get(status[1]);
      if (!o) return json({ code: 'INVALID_MERCHANT_ORDER_ID', message: 'No entry found' }, 400);
      return json({ orderId: o.orderId, state: o.state, amount: phonepe.reportAmount ?? o.amount, ...(o.state === 'FAILED' ? { errorCode: 'TXN_FAILED', detailedErrorCode: 'ZM' } : {}), paymentDetails: [{ transactionId: o.transactionId, paymentMode: 'UPI_QR', timestamp: o.at, amount: o.amount, state: o.state }] });
    }
    if (path === '/payments/v2/refund') {
      const b = JSON.parse(body);
      phonepe.refunds.set(b.merchantRefundId, { refundId: `OMR-FAKE-${phonepe.refunds.size + 1}`, amount: b.amount, state: phonepe.refundState });
      if (phonepe.network === 'lost') throw new TypeError('fetch failed');
      return json(phonepe.refunds.get(b.merchantRefundId));
    }
    const refund = path.match(/^\/payments\/v2\/refund\/([^/]+)\/status$/);
    if (refund) { const r = phonepe.refunds.get(refund[1]); return r ? json(r) : json({ code: 'REFUND_NOT_FOUND' }, 404); }
    return json({ code: 'NOT_FOUND' }, 404);
  }
  if (url.hostname === 'graph.facebook.com') {
    if (init?.method !== 'POST') return json({ display_phone_number: '+91 90000 00000', verified_name: 'Fake eZentix', data: [] });
    if (meta.mode === 'timeout') throw new DOMException('timed out', 'TimeoutError');
    if (meta.mode === 'error') return json({ error: { message: 'Temporary provider problem' } }, 503);
    meta.sent.push(JSON.parse(body));
    return json({ messages: [{ id: `wamid.FAKE${++meta.n}` }] });
  }
  if (url.hostname === '127.0.0.1' || url.hostname === 'localhost') return real(input, init);
  throw new Error(`Unexpected outside request in a test: ${url.hostname}`);
};

/** A tiny SMTP server that keeps what it receives. */
export async function smtpServer() {
  const mails: string[] = [];
  const state = { mode: 'ok' as 'ok' | 'busy' };
  const server: Server = createServer((socket) => {
    let buffer = '', data = false;
    socket.on('error', () => {});
    socket.write('220 fake ESMTP\r\n');
    socket.on('data', (chunk) => {
      buffer += chunk.toString('utf8');
      for (;;) {
        if (data) {
          const end = buffer.indexOf('\r\n.\r\n');
          if (end < 0) return;
          mails.push(buffer.slice(0, end)); buffer = buffer.slice(end + 5); data = false;
          socket.write('250 queued\r\n');
          continue;
        }
        const nl = buffer.indexOf('\r\n');
        if (nl < 0) return;
        const line = buffer.slice(0, nl).toUpperCase(); buffer = buffer.slice(nl + 2);
        if (line.startsWith('MAIL') && state.mode === 'busy') socket.write('451 try again later\r\n');
        else if (line.startsWith('DATA')) { data = true; socket.write('354 go\r\n'); }
        else if (line.startsWith('QUIT')) { socket.write('221 bye\r\n'); socket.end(); }
        else socket.write('250 ok\r\n');
      }
    });
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  return { port: (server.address() as AddressInfo).port, mails, state, close: () => new Promise<void>((r) => server.close(() => r())) };
}
/** Decodes the quoted-printable / base64 parts of a raw mail enough to search its text. */
export const mailText = (raw: string) => {
  const qp = Buffer.from(raw.replace(/=\r\n/g, '').replace(/=([0-9A-F]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16))), 'latin1').toString('utf8');
  const b64 = raw.split(/\r\n\r\n/).filter((p) => /^[A-Za-z0-9+/=\r\n]+(\r\n--.*)?$/.test(p)).map((p) => Buffer.from(p.split('\r\n--')[0], 'base64').toString('utf8')).join('\n');
  return `${qp}\n${b64}`;
};
