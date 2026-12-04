// On-device store (IndexedDB) so a period can be taught from start to finish with no internet:
// checked lessons are downloaded ahead of time, and whatever is recorded offline is sent later.
import { useEffect, useState } from 'react';
import { get, set } from 'idb-keyval';
import { api, type ScriptRow } from '../lib/api';
import { rpc } from '../lib/supabase';
import { createOutbox, type FlushResult, type OutboxState } from './outbox';

export { isNetworkError, isLocalId, LOCAL_PREFIX } from './outbox';

// IndexedDB can be unavailable (private windows, locked-down panels): fall back to memory for this visit.
const mem = new Map<string, any>();
export async function cacheGet<T>(key: string): Promise<T | undefined> {
  try { const v = await get<T>(key); return v === undefined ? (mem.get(key) as T | undefined) : v; } catch { return mem.get(key) as T | undefined; }
}
export async function cachePut(key: string, value: unknown): Promise<void> {
  mem.set(key, value);
  try { await set(key, value); } catch { /* memory copy is enough for this visit */ }
}

const lessonKey = (id: string) => `lesson:${id}`;
const sectionKey = (sectionId: string) => `lessons:${sectionId}`;

/** Saves full lessons for a class on this device. Only checked lessons are kept. */
export async function cacheLessons(sectionId: string, rows: ScriptRow[]): Promise<void> {
  const checked = rows.filter((r) => r.status === 'checked');
  for (const row of checked) await cachePut(lessonKey(row.id), row);
  const ids = new Set((await cacheGet<string[]>(sectionKey(sectionId))) ?? []);
  checked.forEach((r) => ids.add(r.id));
  await cachePut(sectionKey(sectionId), [...ids]);
}
export async function cachedLesson(id: string): Promise<ScriptRow | null> {
  return (await cacheGet<ScriptRow>(lessonKey(id))) ?? null;
}
export async function cachedLessons(sectionId: string): Promise<ScriptRow[]> {
  const ids = (await cacheGet<string[]>(sectionKey(sectionId))) ?? [];
  const rows = await Promise.all(ids.map((id) => cachedLesson(id)));
  return rows.filter((r): r is ScriptRow => !!r).sort((a, b) => a.subject.localeCompare(b.subject) || a.title.localeCompare(b.title));
}

/**
 * Downloads every checked lesson for a class that this device does not have yet (or has an older version of),
 * and forgets lessons that are no longer checked. Safe to call often; does nothing useful while offline.
 */
export async function syncLessons(sectionId: string, onProgress?: (done: number, total: number) => void): Promise<{ total: number; downloaded: number; failed: number }> {
  const list = await api.checkedScripts(sectionId);
  let downloaded = 0, failed = 0, done = 0;
  for (const s of list) {
    const have = await cachedLesson(s.id);
    if (!have || have.version !== s.version) {
      try { const row = await api.script(s.id); if (row.status === 'checked') { await cachePut(lessonKey(row.id), row); downloaded++; } }
      catch { failed++; }
    }
    onProgress?.(++done, list.length);
  }
  const kept: string[] = [];
  for (const s of list) if (await cachedLesson(s.id)) kept.push(s.id);
  await cachePut(sectionKey(sectionId), kept);
  return { total: list.length, downloaded, failed };
}

// ───────────────────────── outbox ─────────────────────────
const OUTBOX_KEY = 'outbox:v1';
const outbox = createOutbox(
  { load: () => cacheGet<OutboxState>(OUTBOX_KEY), save: (s) => cachePut(OUTBOX_KEY, s) },
  (name, args) => rpc(name, args),
);
const listeners = new Set<() => void>();
const changed = () => listeners.forEach((f) => f());

/** Records a database call to be made when the internet is back. `localRef`: placeholder id this call will replace. */
export async function queueCall(name: string, args: object, localRef?: string): Promise<void> {
  await outbox.queue(name, args, localRef); changed();
}
export async function flushQueue(): Promise<FlushResult> {
  const r = await outbox.flush(); changed(); return r;
}
export const pendingCount = (): Promise<number> => outbox.count();
/** Real id of something first created offline (e.g. a `local-…` class), once it has been sent. */
export const resolvedId = (localId: string): Promise<string | undefined> => outbox.resolved(localId);

if (typeof window !== 'undefined') window.addEventListener('online', () => { void flushQueue(); });

/** True while the device believes it has internet. */
export function useOnline(): boolean {
  const [online, setOnline] = useState(() => (typeof navigator === 'undefined' ? true : navigator.onLine !== false));
  useEffect(() => {
    const on = () => setOnline(true), off = () => setOnline(false);
    window.addEventListener('online', on); window.addEventListener('offline', off);
    return () => { window.removeEventListener('online', on); window.removeEventListener('offline', off); };
  }, []);
  return online;
}
/** Number of items waiting to be sent; re-reads whenever the outbox changes. */
export function usePending(): number {
  const [n, setN] = useState(0);
  useEffect(() => {
    let alive = true;
    const read = () => { void pendingCount().then((c) => { if (alive) setN(c); }); };
    read(); listeners.add(read);
    return () => { alive = false; listeners.delete(read); };
  }, []);
  return n;
}
