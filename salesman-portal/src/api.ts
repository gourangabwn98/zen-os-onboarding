/** Calls the shared backend. Same session cookie and anti-forgery header as the Admin Panel. */
import { useCallback, useEffect, useState } from 'react';

export class ApiError extends Error {
  constructor(public status: number, public code: string, public text: { en: string; bn: string }, public details?: any) { super(text.en); }
}

export async function api<T = any>(path: string, body?: unknown, method?: string): Promise<T> {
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
    if (r.status === 401 && path !== '/auth/login' && path !== '/auth/me') window.dispatchEvent(new Event('ezx-signed-out'));
    throw new ApiError(r.status, json?.error ?? 'error', json?.message ?? { en: `Request failed (${r.status})`, bn: `অনুরোধ ব্যর্থ (${r.status})` }, json?.details);
  }
  return json as T;
}

/** Loads data. refreshOnShow reloads when the app comes back to the foreground (not used on forms with unsaved input). */
export function useLoad<T = any>(path: string | null, { refreshOnShow = true } = {}) {
  const [state, set] = useState<{ path: string | null; data?: T; error?: ApiError }>({ path: null });
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (!path) return;
    let live = true;
    api<T>(path).then((data) => live && set({ path, data })).catch((error) => live && set((s) => ({ path, data: s.path === path ? s.data : undefined, error })));
    return () => { live = false; };
  }, [path, tick]);
  // Refresh when the salesperson comes back to the app (e.g. after a phone call).
  useEffect(() => {
    if (!refreshOnShow) return;
    const onShow = () => { if (document.visibilityState === 'visible') setTick((n) => n + 1); };
    document.addEventListener('visibilitychange', onShow);
    return () => document.removeEventListener('visibilitychange', onShow);
  }, [refreshOnShow]);
  return { data: state.path === path ? state.data : undefined, error: state.path === path ? state.error : undefined, reload: useCallback(() => setTick((n) => n + 1), []) };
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
