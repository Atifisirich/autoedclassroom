import { describe, expect, it, vi } from 'vitest';
import { createOutbox, isNetworkError, type OutboxState } from './outbox';

function memStore(initial?: OutboxState) {
  let state: OutboxState | undefined = initial;
  return { load: async () => state, save: async (s: OutboxState) => { state = JSON.parse(JSON.stringify(s)); }, peek: () => state };
}
const netErr = (e: unknown) => /network/i.test(String((e as any)?.message));

describe('offline outbox', () => {
  it('replays queued calls in the order they were recorded', async () => {
    const rpc = vi.fn(async (_name: string, _args: Record<string, any>) => null);
    const box = createOutbox(memStore(), rpc, netErr);
    await box.queue('session_event', { n: 1 });
    await box.queue('session_event', { n: 2 });
    await box.queue('session_end', { n: 3 });
    expect(await box.count()).toBe(3);
    const r = await box.flush();
    expect(r).toEqual({ sent: 3, dropped: 0, left: 0 });
    expect(rpc.mock.calls.map((c) => [c[0], c[1].n])).toEqual([['session_event', 1], ['session_event', 2], ['session_end', 3]]);
    expect(await box.count()).toBe(0);
  });

  it('stops at a network failure and keeps the rest, in order, for next time', async () => {
    let online = false;
    const seen: number[] = [];
    const rpc = vi.fn(async (_n: string, a: Record<string, any>) => { if (!online && a.n >= 2) throw new Error('Network request failed'); seen.push(a.n); });
    const store = memStore();
    const box = createOutbox(store, rpc, netErr);
    for (const n of [1, 2, 3]) await box.queue('session_event', { n });
    expect(await box.flush()).toEqual({ sent: 1, dropped: 0, left: 2 });
    expect(store.peek()!.calls.map((c) => c.args.n)).toEqual([2, 3]);
    online = true;
    await box.queue('session_event', { n: 4 });
    expect(await box.flush()).toEqual({ sent: 3, dropped: 0, left: 0 });
    expect(seen).toEqual([1, 2, 3, 4]);
  });

  it('drops a call the server refuses and carries on', async () => {
    const seen: number[] = [];
    const rpc = vi.fn(async (_n: string, a: Record<string, any>) => { if (a.n === 2) throw new Error('permission denied'); seen.push(a.n); });
    const box = createOutbox(memStore(), rpc, netErr);
    for (const n of [1, 2, 3]) await box.queue('x', { n });
    expect(await box.flush()).toEqual({ sent: 2, dropped: 1, left: 0 });
    expect(seen).toEqual([1, 3]);
    await box.flush();
    expect(rpc).toHaveBeenCalledTimes(3); // the refused call is not retried
  });

  it('swaps a class started offline for its real id in later calls', async () => {
    const calls: [string, any][] = [];
    const rpc = vi.fn(async (name: string, args: Record<string, any>) => { calls.push([name, args]); return name === 'session_start' ? { id: 'real-1' } : null; });
    const box = createOutbox(memStore(), rpc, netErr);
    await box.queue('session_start', { p_classroom: 'c1' }, 'local-abc');
    await box.queue('session_event', { p_session: 'local-abc', p_payload: { ref: ['local-abc'] } });
    await box.queue('session_end', { p_session: 'local-abc' });
    expect(await box.resolved('local-abc')).toBeUndefined();
    expect(await box.flush()).toEqual({ sent: 3, dropped: 0, left: 0 });
    expect(calls[1][1]).toEqual({ p_session: 'real-1', p_payload: { ref: ['real-1'] } });
    expect(calls[2][1].p_session).toBe('real-1');
    expect(await box.resolved('local-abc')).toBe('real-1');
  });

  it('drops calls for an offline class the server refused to create', async () => {
    const rpc = vi.fn(async (name: string) => { if (name === 'session_start') throw new Error('not allowed'); return null; });
    const box = createOutbox(memStore(), rpc, netErr);
    await box.queue('session_start', {}, 'local-zzz');
    await box.queue('session_event', { p_session: 'local-zzz' });
    expect(await box.flush()).toEqual({ sent: 0, dropped: 2, left: 0 });
    expect(rpc).toHaveBeenCalledTimes(1);
  });

  it('survives a restart: a new outbox continues from the saved queue and id map', async () => {
    const store = memStore();
    const fail = vi.fn(async () => { throw new Error('network down'); });
    const first = createOutbox(store, fail, netErr);
    await first.queue('a', { n: 1 }); await first.queue('b', { n: 2 });
    await first.flush();
    const names: string[] = [];
    const second = createOutbox(store, async (n) => { names.push(n); }, netErr);
    expect(await second.count()).toBe(2);
    await second.flush();
    expect(names).toEqual(['a', 'b']);
  });

  it('keeps order when calls are queued while a flush is running', async () => {
    const seen: number[] = [];
    const box = createOutbox(memStore(), async (_n, a) => { await new Promise((r) => setTimeout(r, 5)); seen.push(a.n); }, netErr);
    await box.queue('x', { n: 1 }); await box.queue('x', { n: 2 });
    const flushing = box.flush();
    const late = box.queue('x', { n: 3 });
    await flushing; await late;
    await box.flush();
    expect(seen).toEqual([1, 2, 3]);
  });

  it('recognises network errors', () => {
    expect(isNetworkError(new Error('TypeError: Failed to fetch'))).toBe(true);
    expect(isNetworkError(new Error('permission denied for function'))).toBe(false);
  });
});
