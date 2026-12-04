// Outbox: things recorded while the school's internet is down, replayed in order when it returns.
// Pure logic (storage and the network call are passed in) so it can be unit-tested.

export interface QueuedCall {
  id: string;
  name: string;                       // database function name, e.g. `session_event`
  args: Record<string, any>;
  at: number;
  /** A placeholder id (e.g. `local-…` class session) that the result of this call replaces in later calls. */
  localRef?: string;
}
export interface OutboxState { calls: QueuedCall[]; ids: Record<string, string> }
export interface OutboxStore { load(): Promise<OutboxState | undefined | null>; save(state: OutboxState): Promise<void> }
export type Exec = (name: string, args: Record<string, any>) => Promise<any>;
export interface FlushResult { sent: number; dropped: number; left: number }

export const LOCAL_PREFIX = 'local-';
export const isLocalId = (id: unknown): id is string => typeof id === 'string' && id.startsWith(LOCAL_PREFIX);

export function isNetworkError(e: unknown): boolean {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return true;
  const msg = String((e as any)?.message ?? e ?? '');
  return /failed to fetch|fetch failed|networkerror|network error|network request failed|load failed|timed? ?out|err_internet|err_network|connection (refused|reset|closed)|offline/i.test(msg);
}

function mapIds(value: any, ids: Record<string, string>): any {
  if (typeof value === 'string') return ids[value] ?? value;
  if (Array.isArray(value)) return value.map((v) => mapIds(v, ids));
  if (value && typeof value === 'object') { const out: Record<string, any> = {}; for (const k of Object.keys(value)) out[k] = mapIds(value[k], ids); return out; }
  return value;
}
function hasLocalId(value: any): boolean {
  if (isLocalId(value)) return true;
  if (Array.isArray(value)) return value.some(hasLocalId);
  if (value && typeof value === 'object') return Object.values(value).some(hasLocalId);
  return false;
}
function newId(): string {
  try { return crypto.randomUUID(); } catch { return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`; }
}

export function createOutbox(store: OutboxStore, exec: Exec, networkError: (e: unknown) => boolean = isNetworkError) {
  let state: OutboxState | null = null;
  let chain: Promise<any> = Promise.resolve();
  /** One operation at a time, so queueing during a flush can never reorder or lose calls. */
  const locked = <T>(f: () => Promise<T>): Promise<T> => { const p = chain.then(f, f); chain = p.catch(() => undefined); return p; };
  const load = async (): Promise<OutboxState> => {
    if (!state) { const s = await store.load().catch(() => null); state = { calls: [...(s?.calls ?? [])], ids: { ...(s?.ids ?? {}) } }; }
    return state;
  };
  const save = async () => { if (state) await store.save({ calls: [...state.calls], ids: { ...state.ids } }).catch(() => undefined); };

  return {
    queue: (name: string, args: object, localRef?: string) => locked(async () => {
      const s = await load();
      s.calls.push({ id: newId(), name, args: args as Record<string, any>, at: Date.now(), localRef });
      await save();
    }),
    /** Replays queued calls oldest first. Stops at the first network failure; a call the server refuses is dropped. */
    flush: () => locked(async (): Promise<FlushResult> => {
      const s = await load();
      const out: FlushResult = { sent: 0, dropped: 0, left: 0 };
      while (s.calls.length) {
        const call = s.calls[0];
        const args = mapIds(call.args, s.ids);
        if (hasLocalId(args)) { s.calls.shift(); out.dropped++; await save(); continue; } // its class was never saved
        try {
          const res = await exec(call.name, args);
          if (call.localRef) { const real = typeof res === 'string' ? res : res?.id; if (typeof real === 'string') s.ids[call.localRef] = real; }
          s.calls.shift(); out.sent++;
        } catch (e) {
          if (networkError(e)) break;
          s.calls.shift(); out.dropped++;
        }
        await save();
      }
      out.left = s.calls.length;
      return out;
    }),
    count: () => locked(async () => (await load()).calls.length),
    /** The real id a placeholder turned into once it was synced (or undefined while still offline). */
    resolved: (localId: string) => locked(async () => (await load()).ids[localId]),
  };
}
export type Outbox = ReturnType<typeof createOutbox>;
