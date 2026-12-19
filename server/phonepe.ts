/**
 * PhonePe Payment Gateway, Standard Checkout v2 (official REST API, checked against developer.phonepe.com and the
 * official Node SDK @phonepe-pg/pg-sdk-node 2.0.6).
 *   token   POST {auth}/v1/oauth/token                          pay    POST {pg}/checkout/v2/pay
 *   status  GET  {pg}/checkout/v2/order/{merchantOrderId}/status
 *   refund  POST {pg}/payments/v2/refund                        refund status GET {pg}/payments/v2/refund/{id}/status
 * Amounts are whole paise. Credentials come from the environment only and are never logged or returned.
 */
import { createHash, timingSafeEqual } from 'node:crypto';
import { config } from './config';

const env = process.env;
const HOSTS = {
  sandbox: { auth: 'https://api-preprod.phonepe.com/apis/pg-sandbox', pg: 'https://api-preprod.phonepe.com/apis/pg-sandbox' },
  production: { auth: 'https://api.phonepe.com/apis/identity-manager', pg: 'https://api.phonepe.com/apis/pg' },
} as const;
export type PhonePeEnv = keyof typeof HOSTS;

/** Anything other than exactly "production" is the sandbox, so a typing mistake can never take real money. */
export const phonepeEnv = (): PhonePeEnv => (env.PHONEPE_ENV === 'production' ? 'production' : 'sandbox');

/** Why checkout cannot be offered right now (null = it can). Shown to administrators, never with secret values. */
export function phonepeProblem(): string | null {
  if (!env.PHONEPE_CLIENT_ID || !env.PHONEPE_CLIENT_SECRET || !env.PHONEPE_CLIENT_VERSION) return 'PHONEPE_CLIENT_ID, PHONEPE_CLIENT_SECRET and PHONEPE_CLIENT_VERSION are not all set';
  if (phonepeEnv() === 'production' && (!config.publicUrl.startsWith('https://') || /\/\/(localhost|127\.)/.test(config.publicUrl))) return 'Live PhonePe payments need PUBLIC_URL to be the public https address that PhonePe has whitelisted';
  if (config.isProd && phonepeEnv() === 'sandbox' && env.PHONEPE_ALLOW_SANDBOX !== 'true') return 'PHONEPE_ENV is sandbox on a production server; sandbox money is not real (set PHONEPE_ALLOW_SANDBOX=true only for acceptance testing)';
  return null;
}
export const phonepeConfigured = () => !!(env.PHONEPE_CLIENT_ID && env.PHONEPE_CLIENT_SECRET && env.PHONEPE_CLIENT_VERSION);
export const phonepeWebhookConfigured = () => !!(env.PHONEPE_CALLBACK_USERNAME && env.PHONEPE_CALLBACK_PASSWORD);

/** status 0 = no answer (timeout / network), so the outcome at PhonePe is unknown. */
export class PhonePeError extends Error {
  constructor(public status: number, public code: string, message: string) { super(message); }
  get unknownOutcome() { return this.status === 0 || this.status >= 500; }
}

async function call(url: string, init: RequestInit): Promise<any> {
  let r: Response;
  try { r = await fetch(url, { ...init, signal: AbortSignal.timeout(15_000) }); }
  catch (e) { throw new PhonePeError(0, 'NETWORK', `PhonePe did not answer (${(e as Error).name})`); }
  const body: any = await r.json().catch(() => null);
  if (!r.ok) throw new PhonePeError(r.status, String(body?.code ?? body?.errorCode ?? r.status), `PhonePe ${r.status}: ${String(body?.message ?? body?.code ?? 'request refused').slice(0, 200)}`);
  if (!body) throw new PhonePeError(0, 'BAD_RESPONSE', 'PhonePe sent an answer that could not be read');
  return body;
}

let cached: { key: string; value: string; refreshAt: number } | null = null;
let fetching: Promise<string> | null = null;
const credentialKey = () => createHash('sha256').update([phonepeEnv(), env.PHONEPE_CLIENT_ID, env.PHONEPE_CLIENT_SECRET, env.PHONEPE_CLIENT_VERSION].join('|')).digest('hex');
async function fetchToken(): Promise<string> {
  const key = credentialKey();
  const t = await call(`${HOSTS[phonepeEnv()].auth}/v1/oauth/token`, {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
    body: new URLSearchParams({ client_id: env.PHONEPE_CLIENT_ID!, client_version: env.PHONEPE_CLIENT_VERSION!, client_secret: env.PHONEPE_CLIENT_SECRET!, grant_type: 'client_credentials' }).toString(),
  });
  if (!t.access_token) throw new PhonePeError(502, 'NO_TOKEN', 'PhonePe did not return an access token');
  const now = Date.now(), expires = Number(t.expires_at) * 1000 || now + 10 * 60_000;
  cached = { key, value: `${t.token_type || 'O-Bearer'} ${t.access_token}`, refreshAt: Math.min(now + (expires - now) / 2, expires - 5 * 60_000) };
  return cached.value;
}
async function token(fresh = false): Promise<string> {
  if (!fresh && cached && cached.key === credentialKey() && cached.refreshAt > Date.now()) return cached.value;
  fetching ??= fetchToken().finally(() => { fetching = null; });
  return fetching;
}
async function api(method: 'GET' | 'POST', path: string, body?: unknown): Promise<any> {
  const run = async (authorization: string) => call(HOSTS[phonepeEnv()].pg + path, { method, headers: { 'Content-Type': 'application/json', Accept: 'application/json', Authorization: authorization }, body: body === undefined ? undefined : JSON.stringify(body) });
  try { return await run(await token()); }
  catch (e) {
    if (e instanceof PhonePeError && e.status === 401) return run(await token(true)); // refused before processing, so safe to repeat
    throw e;
  }
}

/** Connection test: a fresh token proves the credentials work. It moves no money. */
export const phonepeTest = () => token(true).then(() => undefined);

export interface PayResult { orderId: string; state: string; expireAt: number; redirectUrl: string }
export async function createPayment(p: { merchantOrderId: string; amountPaise: number; redirectUrl: string; expireAfter: number; message: string; reference: string }): Promise<PayResult> {
  const r = await api('POST', '/checkout/v2/pay', {
    merchantOrderId: p.merchantOrderId, amount: p.amountPaise, expireAfter: p.expireAfter, metaInfo: { udf1: p.reference },
    paymentFlow: { type: 'PG_CHECKOUT', message: p.message.slice(0, 100), merchantUrls: { redirectUrl: p.redirectUrl } },
  });
  if (!r.redirectUrl || !r.orderId) throw new PhonePeError(0, 'NO_REDIRECT', 'PhonePe did not return a checkout address');
  return r;
}
export interface OrderStatus { orderId: string; state: 'PENDING' | 'COMPLETED' | 'FAILED'; amount: number; errorCode?: string; detailedErrorCode?: string; paymentDetails?: { transactionId?: string; paymentMode?: string; timestamp?: number; amount?: number; state?: string; errorCode?: string; detailedErrorCode?: string }[] }
export const orderStatus = (merchantOrderId: string): Promise<OrderStatus> => api('GET', `/checkout/v2/order/${encodeURIComponent(merchantOrderId)}/status?details=true`);
export const createRefund = (p: { merchantRefundId: string; merchantOrderId: string; amountPaise: number }): Promise<{ refundId: string; amount: number; state: string }> =>
  api('POST', '/payments/v2/refund', { merchantRefundId: p.merchantRefundId, originalMerchantOrderId: p.merchantOrderId, amount: p.amountPaise });
export const refundStatus = (merchantRefundId: string): Promise<{ refundId: string; amount: number; state: string; errorCode?: string; detailedErrorCode?: string }> =>
  api('GET', `/payments/v2/refund/${encodeURIComponent(merchantRefundId)}/status`);

/** The webhook's Authorization header is the hex SHA-256 of "username:password" (as the official SDK checks it). */
export function validCallback(header: unknown): boolean {
  if (!phonepeWebhookConfigured()) return false;
  const expected = createHash('sha256').update(`${env.PHONEPE_CALLBACK_USERNAME}:${env.PHONEPE_CALLBACK_PASSWORD}`).digest('hex');
  const given = String(header ?? '').trim().toLowerCase();
  return given.length === expected.length && timingSafeEqual(Buffer.from(given), Buffer.from(expected));
}
