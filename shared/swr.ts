/**
 * Data loading for the three frontends (browser only; the server never imports this).
 *  - In-flight de-duplication: identical GET requests made at the same time share one network request.
 *  - Optional stale-while-revalidate cache (opt-in per screen with { cache: true }): a screen visited before shows its
 *    last data instantly — no skeleton — and is refreshed in the background. Used only on read-only screens (lists,
 *    dashboards); forms that edit data load fresh every time, so they never start from stale values.
 *  - The cache lives in memory only (never localStorage), is per portal and per signed-in user, and is cleared on
 *    sign-in, sign-out and session expiry.
 */
import { lazy, useCallback, useEffect, useRef, useState, type ComponentType } from 'react';

const MAX_ENTRIES = 80;
const cache = new Map<string, unknown>();
const inflight = new Map<string, Promise<unknown>>();

export function clearLoadCache() { cache.clear(); inflight.clear(); }
/** Run fn once for concurrent callers with the same key. */
export function dedupe<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const running = inflight.get(key);
  if (running) return running as Promise<T>;
  const p = fn().finally(() => inflight.delete(key));
  inflight.set(key, p);
  return p;
}
function remember(path: string, data: unknown) {
  cache.delete(path); cache.set(path, data); // newest last
  if (cache.size > MAX_ENTRIES) cache.delete(cache.keys().next().value!);
}

/** keepPrevious: while a new path loads (e.g. “Load more”), keep showing the previous path's data instead of a skeleton. */
export interface LoadOptions { cache?: boolean; refreshOnShow?: boolean; keepPrevious?: boolean }
/**
 * Loads `path` with `get`. Returns data (possibly cached while a refresh runs), error (only when there is nothing to
 * show) and reload(). `refreshing` is true while a background refresh of shown data is running.
 */
export function useCachedLoad<T, E>(path: string | null, get: (path: string) => Promise<T>, { cache: useCache = false, refreshOnShow = false, keepPrevious = false }: LoadOptions = {}) {
  const initial = path && useCache && cache.has(path) ? { path, data: cache.get(path) as T } : { path: null as string | null };
  const [state, set] = useState<{ path: string | null; data?: T; error?: E }>(initial);
  const [tick, setTick] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  const lastFetch = useRef(0);
  useEffect(() => {
    if (!path) return;
    let live = true;
    if (useCache && cache.has(path)) set((s) => (s.path === path && s.data !== undefined ? s : { path, data: cache.get(path) as T }));
    setRefreshing(true);
    lastFetch.current = Date.now();
    get(path)
      .then((data) => { if (useCache) remember(path, data); if (live) set({ path, data }); })
      // Keep showing what we have; report the error only when there is nothing to show.
      .catch((error) => live && set((s) => ({ path, data: s.path === path ? s.data : undefined, error })))
      .finally(() => live && setRefreshing(false));
    return () => { live = false; };
  }, [path, tick]); // eslint-disable-line react-hooks/exhaustive-deps
  // Refresh when the app comes back to the foreground (e.g. after a phone call), at most every 15 seconds.
  useEffect(() => {
    if (!refreshOnShow) return;
    const onShow = () => { if (document.visibilityState === 'visible' && Date.now() - lastFetch.current > 15_000) setTick((n) => n + 1); };
    document.addEventListener('visibilitychange', onShow);
    return () => document.removeEventListener('visibilitychange', onShow);
  }, [refreshOnShow]);
  const same = state.path === path;
  return { data: same ? state.data : keepPrevious ? state.data : undefined, error: same && state.data === undefined ? state.error : undefined, refreshing, reload: useCallback(() => setTick((n) => n + 1), []) };
}

/**
 * A lazily loaded page (code splitting). If its file is missing — typically because a new version was deployed while
 * the app was open — the page reloads once to fetch the new version instead of showing a broken screen.
 */
export function lazyPage<K extends string>(load: () => Promise<Record<K, ComponentType<any>>>, name: K) {
  const KEY = 'ezx-chunk-reload';
  const store = { get: () => { try { return sessionStorage.getItem(KEY); } catch { return '1'; } }, set: (v: string | null) => { try { if (v) sessionStorage.setItem(KEY, v); else sessionStorage.removeItem(KEY); } catch { /* storage blocked */ } } };
  return lazy(() => load().then((m) => { store.set(null); return { default: m[name] }; }).catch((e) => {
    if (!store.get()) { store.set('1'); location.reload(); return new Promise<never>(() => {}); }
    throw e;
  }));
}
