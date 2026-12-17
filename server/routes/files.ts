import { Router } from 'express';
import multer from 'multer';
import { randomUUID } from 'node:crypto';
import { insert, one } from '../db';
import { activity, audit, bad, customerFor, forbidden, h, idOf, notFound, can, type User } from '../lib';
import { sniff, storage } from '../storage';
import { containsCredential } from '../../shared/core';

export const files = Router();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024, files: 1, fields: 5 } });

/** Which customer a record belongs to, for each kind of record a file can be attached to. */
export const OWNER: Record<string, (id: number) => Promise<number | undefined>> = {
  visit: async (id) => (await one('visits', { id }))?.customer_id, crd: async (id) => (await one('crds', { id }))?.customer_id,
  quotation: async (id) => (await one('quotations', { id }))?.customer_id, agreement: async (id) => (await one('quotations', { id }))?.customer_id,
  project: async (id) => (await one('projects', { id }))?.customer_id, ticket: async (id) => (await one('tickets', { id }))?.customer_id,
  invoice: async (id) => (await one('invoices', { id }))?.customer_id,
  test: async (id) => { const t = await one('test_cases', { id }); return t ? (await one('projects', { id: t.project_id }))?.customer_id : undefined; },
};
export const MONEY_TYPES = ['quotation', 'agreement', 'invoice'];
/** Optional tag saying which visit step a photo belongs to (Salesman Portal). */
export const PHOTO_LABELS = ['intro', 'business', 'problems', 'tech', 'modules', 'printers', 'android', 'custom', 'confirm'];
const maySee = (u: User, type: string) => !MONEY_TYPES.includes(type) || can(u, 'quotation.view') || can(u, 'invoice.view');

files.post('/customers/:id/attachments', upload.single('file'), h(async (req) => {
  const c = await customerFor(req.user, req.params.id);
  const type = String(req.body?.entity_type || 'customer');
  if (type !== 'customer' && !OWNER[type]) throw bad('Unknown record type.', 'অজানা record।');
  if (!maySee(req.user, type)) throw forbidden();
  const entityId = type === 'customer' ? c.id : idOf(req.body.entity_id);
  if (type !== 'customer' && (await OWNER[type](entityId)) !== c.id) throw bad('That record belongs to another customer.', 'ওই record অন্য গ্রাহকের।');
  if (!req.file?.size) throw bad('Choose a file.', 'একটি file বেছে নিন।');
  const filename = Buffer.from(req.file.originalname, 'latin1').toString('utf8').replace(/[\\/\x00-\x1f"]/g, '_').slice(-150);
  const mime = sniff(req.file.buffer, filename);
  if (!mime) throw bad('Allowed files: PDF, PNG, JPG, WEBP, DOCX, XLSX, TXT, CSV. The content must match the file type.', 'শুধু PDF, PNG, JPG, WEBP, DOCX, XLSX, TXT, CSV। file-এর ভেতরের ধরন নামের সঙ্গে মিলতে হবে।');
  if (mime.startsWith('text/') && containsCredential(req.file.buffer.toString('utf8'))) throw bad('This file seems to contain passwords, PINs or card numbers.', 'এই file-এ password, PIN বা card নম্বর আছে বলে মনে হচ্ছে।');
  const key = `${c.id}/${randomUUID()}`;
  await storage.put(key, req.file.buffer, mime);
  const label = PHOTO_LABELS.includes(String(req.body?.label)) ? String(req.body.label) : null;
  const a = await insert('attachments', { customer_id: c.id, entity_type: type, entity_id: entityId, filename, mime, size: req.file.size, storage_key: key, uploaded_by: req.user.id, label });
  await activity(c.id, 'file', `File added: ${filename}`, req.user.id);
  await audit(req, 'file.upload', 'attachment', a.id, { type, entity: entityId });
  return { id: a.id, filename, mime, label };
}));

files.get('/attachments/:id', h(async (req, res) => {
  const a = await one('attachments', { id: idOf(req.params.id) });
  if (!a) throw notFound();
  await customerFor(req.user, a.customer_id);
  if (!maySee(req.user, a.entity_type)) throw notFound();
  const data = await storage.get(a.storage_key);
  await audit(req, 'file.download', 'attachment', a.id);
  res.setHeader('Content-Type', a.mime);
  // Images may be shown inline (photo thumbnails); everything else downloads.
  const inline = req.query.inline === '1' && a.mime.startsWith('image/');
  res.setHeader('Content-Disposition', `${inline ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(a.filename)}`);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'private, no-store');
  res.end(data);
}));
