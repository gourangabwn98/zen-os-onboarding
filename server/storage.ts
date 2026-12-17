/** File storage behind one interface: local disk for development, any S3-compatible bucket in the cloud. */
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { S3Client, PutObjectCommand, GetObjectCommand } from '@aws-sdk/client-s3';
import { config } from './config';

export interface Storage { put(key: string, data: Buffer, mime: string): Promise<void>; get(key: string): Promise<Buffer> }

const local: Storage = {
  async put(key, data) {
    await mkdir(join(config.uploadDir, key.split('/')[0]), { recursive: true });
    await writeFile(join(config.uploadDir, key), data, { flag: 'wx' });
  },
  get: (key) => readFile(join(config.uploadDir, key)),
};
function s3(): Storage {
  if (!config.s3.bucket) throw new Error('S3_BUCKET must be set when STORAGE_DRIVER=s3');
  const client = new S3Client({ region: config.s3.region, endpoint: config.s3.endpoint, forcePathStyle: config.s3.forcePathStyle });
  return {
    async put(key, data, mime) { await client.send(new PutObjectCommand({ Bucket: config.s3.bucket, Key: key, Body: data, ContentType: mime })); },
    async get(key) {
      const r = await client.send(new GetObjectCommand({ Bucket: config.s3.bucket, Key: key }));
      return Buffer.from(await r.Body!.transformToByteArray());
    },
  };
}
export const storage: Storage = config.storage === 's3' ? s3() : local;

/** The type is decided from the file's own bytes, not from what the browser claims. */
export function sniff(data: Buffer, filename: string): string | null {
  const ext = filename.toLowerCase().split('.').pop() ?? '';
  const starts = (...b: number[]) => b.every((v, i) => data[i] === v);
  if (starts(0x25, 0x50, 0x44, 0x46) && ext === 'pdf') return 'application/pdf';
  if (starts(0x89, 0x50, 0x4e, 0x47) && ext === 'png') return 'image/png';
  if (starts(0xff, 0xd8, 0xff) && (ext === 'jpg' || ext === 'jpeg')) return 'image/jpeg';
  if (data.subarray(0, 4).toString() === 'RIFF' && data.subarray(8, 12).toString() === 'WEBP' && ext === 'webp') return 'image/webp';
  if (starts(0x50, 0x4b, 0x03, 0x04) && data.includes('[Content_Types].xml')) {
    if (ext === 'docx') return 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
    if (ext === 'xlsx') return 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
  }
  if ((ext === 'txt' || ext === 'csv') && !data.includes(0)) return ext === 'csv' ? 'text/csv' : 'text/plain';
  return null;
}
