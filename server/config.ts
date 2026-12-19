const env = process.env;
const isProd = env.NODE_ENV === 'production';
if (isProd && !env.MONGODB_URI) throw new Error('MONGODB_URI must be set in production');

export const config = {
  isProd,
  port: Number(env.PORT || 4000),
  mongoUrl: env.MONGODB_URI || 'mongodb://127.0.0.1:27017',
  mongoDb: env.MONGODB_DB || 'ezentix',
  sessionHours: Number(env.SESSION_HOURS || 12),
  secureCookie: env.SECURE_COOKIE ? env.SECURE_COOKIE === 'true' : isProd,
  /** Number of proxies in front (e.g. 2 = Vercel rewrite + Render load balancer). 'true' means 1. */
  trustProxy: env.TRUST_PROXY === 'true' ? 1 : Number(env.TRUST_PROXY) > 0 ? Number(env.TRUST_PROXY) : 0,
  storage: (env.STORAGE_DRIVER || 'local') as 'local' | 's3',
  uploadDir: env.UPLOAD_DIR || './var/uploads',
  s3: { bucket: env.S3_BUCKET || '', region: env.S3_REGION || 'ap-south-1', endpoint: env.S3_ENDPOINT || undefined, forcePathStyle: env.S3_FORCE_PATH_STYLE === 'true' },
  chromePath: env.CHROME_PATH || '/usr/bin/google-chrome',
  company: 'eZentix Labs LLP',
  /** Public address of this system, used in links inside emails and WhatsApp messages. */
  publicUrl: (env.PUBLIC_URL || `http://localhost:${env.PORT || 4000}`).replace(/\/$/, ''),
  /** Public address of this API server (Render), used only to show the webhook addresses to administrators. */
  backendUrl: (env.BACKEND_URL || env.PUBLIC_URL || `http://localhost:${env.PORT || 4000}`).replace(/\/$/, ''),
};
