/** Calls the shared backend. Same session cookie and anti-forgery header as the Admin Panel. */
import { clearLoadCache, dedupe, useCachedLoad, type LoadOptions } from '../../shared/swr';
export { clearLoadCache };

export class ApiError extends Error {
  constructor(public status: number, public code: string, public text: { en: string; bn: string }, public details?: any) { super(text.en); }
}

export async function api<T = any>(path: string, body?: unknown, method?: string): Promise<T> {
  // Identical GET requests made at the same moment share one network request.
  if (body === undefined && (!method || method === 'GET')) return dedupe(path, () => send<T>(path));
  return send<T>(path, body, method);
}
async function send<T>(path: string, body?: unknown, method?: string): Promise<T> {
  const isForm = body instanceof FormData;
  let r: Response;
  try {
    r = await fetch('/api' + path, {
      method: method ?? (body === undefined ? 'GET' : 'POST'), credentials: 'same-origin',
      headers: { 'x-requested-with': 'ezentix', ...(body !== undefined && !isForm ? { 'content-type': 'application/json' } : {}) },
      body: body === undefined ? undefined : isForm ? body : JSON.stringify(body),
    });
  } catch {
    throw new ApiError(0, 'offline', { en: 'No connection to the server. Nothing was saved — try again when you have internet.', bn: 'Server-এর সঙ্গে সংযোগ নেই। কিছু save হয়নি — internet এলে আবার চেষ্টা করুন।' });
  }
  const json = await r.json().catch(() => null);
  if (!r.ok) {
    if (r.status === 401 && path !== '/auth/login' && path !== '/auth/me') { clearLoadCache(); window.dispatchEvent(new Event('ezx-signed-out')); }
    throw new ApiError(r.status, json?.error ?? 'error', json?.message ?? { en: `Request failed (${r.status})`, bn: `অনুরোধ ব্যর্থ (${r.status})` }, json?.details);
  }
  // A new sign-in or a sign-out starts with an empty cache, so nobody sees the previous user's data.
  if (/\/auth\/(login|logout)$/.test(path)) clearLoadCache();
  return json as T;
}

/**
 * Loads data. cache: true shows the last data instantly on a revisit and refreshes it in the background (read-only
 * screens only). refreshOnShow reloads when the app comes back to the foreground (not used on forms with unsaved input).
 */
export function useLoad<T = any>(path: string | null, { refreshOnShow = true, cache = false, keepPrevious = false }: LoadOptions = {}) {
  return useCachedLoad<T, ApiError>(path, (p) => api<T>(p), { refreshOnShow, cache, keepPrevious });
}

/** Shrinks a phone photo to at most 1600 px as JPEG before upload (saves mobile data). Falls back to the original. */
export async function shrinkPhoto(file: File): Promise<File> {
  if (!file.type.startsWith('image/') || file.size < 400_000) return file;
  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(bitmap.width * scale); canvas.height = Math.round(bitmap.height * scale);
    canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const blob: Blob | null = await new Promise((res) => canvas.toBlob(res, 'image/jpeg', 0.82));
    return blob ? new File([blob], `photo-${Date.now()}.jpg`, { type: 'image/jpeg' }) : file;
  } catch { return file; }
}
