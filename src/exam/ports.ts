// Wires ExamSession to this device: IndexedDB storage, battery, free space, the outbox, the lock and the camera check.
import { del, get, set } from 'idb-keyval';
import { createOutbox, type OutboxState } from '../offline/outbox';
import { ServerClock, realClock } from './clock';
import { runFaceCheck } from './face';
import { createExamLock, type ExamLock } from './lock';
import { examApi } from './rpc';
import type { ExamEnv, ExamPorts, KV } from './session';
import { fn } from '../lib/supabase';

const mem = new Map<string, unknown>();
export const deviceKv: KV = {
  async get<T>(k: string) { try { const v = await get<T>(k); return v === undefined ? (mem.get(k) as T | undefined) : v; } catch { return mem.get(k) as T | undefined; } },
  async set(k, v) { mem.set(k, v); try { await set(k, v); } catch { /* memory copy is enough until storage works again */ } },
  async remove(k) { mem.delete(k); try { await del(k); } catch { /* nothing stored */ } },
};

export const deviceEnv: ExamEnv = {
  async battery() {
    try { const b = await (navigator as any).getBattery?.(); return b ? { level: b.level as number, charging: !!b.charging } : null; } catch { return null; }
  },
  async freeStorageMb() {
    try { const e = await navigator.storage?.estimate?.(); return e?.quota != null && e.usage != null ? (e.quota - e.usage) / 1_000_000 : null; } catch { return null; }
  },
  online: () => (typeof navigator === 'undefined' ? true : navigator.onLine !== false),
};

export function createDevicePorts(lock: ExamLock = createExamLock()): ExamPorts {
  const outbox = createOutbox(
    { load: async () => (await deviceKv.get<OutboxState>('exam.outbox')) ?? null, save: async (s) => { await deviceKv.set('exam.outbox', s); } },
    async (name, args) => { if (name === 'exam_submit') return fn('exam_submit', args); throw new Error(`Unknown exam call ${name}`); },
  );
  return { api: examApi, kv: deviceKv, env: deviceEnv, lock, clock: new ServerClock(realClock), src: realClock, outbox, identity: () => runFaceCheck() };
}
