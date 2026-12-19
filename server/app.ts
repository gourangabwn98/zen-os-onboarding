import express, { type ErrorRequestHandler, type RequestHandler } from 'express';
import helmet from 'helmet';
import compression from 'compression';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { config } from './config';
import { AppError, noCredentials } from './lib';
import { publicAuth, privateAuth, requireAuth } from './auth';
import { admin } from './routes/admin';
import { crm } from './routes/crm';
import { crd } from './routes/crd';
import { approvals } from './approvals';
import { sales } from './routes/sales';
import { projects } from './routes/projects';
import { finance } from './routes/finance';
import { support } from './routes/support';
import { insights } from './routes/insights';
import { documents } from './routes/documents';
import { files } from './routes/files';
import { salesPortal } from './routes/salesportal';
import { salesAssist } from './routes/salesassist';
import { customerAdmin, customerPortal } from './routes/customerportal';
import { commsAdmin } from './routes/commsadmin';
import { projectDocs } from './routes/projectdocs';
import { payments } from './routes/payments';
import { phonepeWebhook, shop } from './routes/shop';
import { whatsappWebhook } from './comms';

/** Built files under assets/ have a content hash in their name, so browsers may keep them for a year. HTML is always re-checked. */
const cacheHeaders = (res: express.Response, path: string) => {
  res.setHeader('Cache-Control', /[\\/]assets[\\/]/.test(path) ? 'public, max-age=31536000, immutable' : 'no-cache');
};

export function createApp() {
  const app = express();
  app.disable('x-powered-by');
  // gzip / deflate for JSON and static files (responses under 1 KB are left alone). Files are streamed, so downloads stay compatible.
  app.use(compression({ threshold: 1024 }));
  if (config.trustProxy) app.set('trust proxy', config.trustProxy);
  app.use(helmet({
    contentSecurityPolicy: { directives: { defaultSrc: ["'self'"], styleSrc: ["'self'", "'unsafe-inline'"], imgSrc: ["'self'", 'data:'], fontSrc: ["'self'"], connectSrc: ["'self'"], objectSrc: ["'none'"], frameAncestors: ["'none'"], upgradeInsecureRequests: config.secureCookie ? [] : null } },
    strictTransportSecurity: config.secureCookie,
    // PhonePe checks which site the customer came from. Only the site address is sent, never the full page address.
    referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
  }));

  const hits = new Map<string, { n: number; reset: number }>();
  const rateLimit: RequestHandler = (req, _res, next) => {
    const now = Date.now();
    let r = hits.get(req.ip!);
    if (!r || r.reset < now) hits.set(req.ip!, (r = { n: 0, reset: now + 60_000 }));
    if (hits.size > 10_000) hits.clear();
    if (++r.n > Number(process.env.RATE_LIMIT_PER_MINUTE || 600)) return next(new AppError(429, 'too_many', ['Too many requests. Wait a minute.', 'অনেক বেশি অনুরোধ। একটু অপেক্ষা করুন।']));
    next();
  };
  /* A custom header cannot be added by another website without a CORS permission, which is never given. */
  const csrf: RequestHandler = (req, _res, next) => {
    if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method) && req.headers['x-requested-with'] !== 'ezentix') return next(new AppError(403, 'bad_origin', ['Request refused.', 'অনুরোধ গ্রহণ করা হয়নি।']));
    next();
  };

  // WhatsApp Cloud API delivery receipts (signed by Meta; refused unless WHATSAPP_APP_SECRET is set).
  // Each webhook also answers under /api, because Vercel forwards only /api to this server.
  const rawJson = express.json({ limit: '1mb', verify: (req, _res, buf) => { (req as any).rawBody = buf; } });
  app.post(['/webhooks/phonepe', '/api/webhooks/phonepe'], rawJson, (req, res, next) => { phonepeWebhook(req, res).catch(next); });
  app.get(['/webhooks/whatsapp', '/api/webhooks/whatsapp'], (req, res, next) => { whatsappWebhook(req, res).catch(next); });
  app.post(['/webhooks/whatsapp', '/api/webhooks/whatsapp'], rawJson, (req, res, next) => { whatsappWebhook(req, res).catch(next); });

  const api = express.Router();
  api.use(rateLimit, csrf, express.json({ limit: '1mb' }));
  api.get('/health', (_req, res) => { res.json({ ok: true }); });
  api.use(publicAuth);
  api.use(shop); // public checkout: no sign-in
  api.use(customerPortal); // Customer Portal: own cookie and sessions, never reaches employee routes
  api.use(requireAuth);
  api.use((_req, res, next) => { res.setHeader('Cache-Control', 'no-store'); next(); });
  api.use(noCredentials);
  api.use(privateAuth, admin, crm, crd, approvals, sales, projects, finance, support, insights, documents, files, salesPortal, salesAssist, customerAdmin, commsAdmin, projectDocs, payments);
  api.use((_req, _res, next) => next(new AppError(404, 'not_found', ['Not found.', 'পাওয়া যায়নি।'])));
  app.use('/api', api);

  // Salesman Portal (separate frontend, same API and session) at /sales
  const portal = fileURLToPath(new URL('../salesman-portal/dist', import.meta.url));
  if (existsSync(portal)) {
    app.use('/sales', express.static(portal, { index: false, setHeaders: cacheHeaders }));
    app.get(['/sales', '/sales/*'], (_req, res) => res.sendFile(portal + '/index.html', { headers: { 'Cache-Control': 'no-cache' } }));
  }

  // Customer Portal (separate frontend, same API) at /customer
  const customer = fileURLToPath(new URL('../customer-portal/dist', import.meta.url));
  if (existsSync(customer)) {
    app.use('/customer', express.static(customer, { index: false, setHeaders: cacheHeaders }));
    app.get(['/customer', '/customer/*'], (_req, res) => res.sendFile(customer + '/index.html', { headers: { 'Cache-Control': 'no-cache' } }));
  }

  const dist = fileURLToPath(new URL('../web/dist', import.meta.url));
  if (existsSync(dist)) {
    app.use(express.static(dist, { index: false, setHeaders: cacheHeaders }));
    app.get('*', (_req, res) => res.sendFile(dist + '/index.html', { headers: { 'Cache-Control': 'no-cache' } }));
  }

  const onError: ErrorRequestHandler = (err, _req, res, _next) => {
    let e: AppError;
    if (err instanceof AppError) e = err;
    else if (err?.type === 'entity.parse.failed') e = new AppError(400, 'bad_json', ['The request could not be read.', 'অনুরোধটি পড়া যায়নি।']);
    else if (err?.type === 'entity.too.large' || err?.code === 'LIMIT_FILE_SIZE') e = new AppError(413, 'too_large', ['Too large. Files can be up to 10 MB.', 'অনেক বড়। File সর্বোচ্চ ১০ MB।']);
    else if (err?.code === 11000 || err?.code === '23505') e = new AppError(409, 'conflict', ['This record already exists.', 'এই record আগে থেকেই আছে।']);
    else if (['23503', '23514', '22P02', '22001', '22003', '22007', '22008'].includes(err?.code)) e = new AppError(422, 'invalid', ['Some values are not valid.', 'কিছু তথ্য সঠিক নয়।']);
    else {
      console.error(err); // details stay in the server log
      e = new AppError(500, 'server_error', ['Something went wrong. Try again.', 'কিছু একটা গোলমাল হয়েছে। আবার চেষ্টা করুন।']);
    }
    res.status(e.status).json({ error: e.code, message: { en: e.text[0], bn: e.text[1] }, details: e.details });
  };
  app.use(onError);
  return app;
}
